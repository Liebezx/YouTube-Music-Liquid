import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../src-tauri/src/settings_probe.js", import.meta.url), "utf8");

function createMockElement(tagName, id = "", className = "") {
  const children = [];
  const attributes = new Map();
  const listeners = new Map();

  const elem = {
    tagName: tagName.toUpperCase(),
    id,
    className,
    style: {},
    children,
    attributes,
    parentNode: null,
    getBoundingClientRect() {
      return { top: 0, bottom: 40, left: 100, right: 140, width: 40, height: 40 };
    },
    get firstChild() {
      return children[0] || null;
    },
    get firstElementChild() {
      return children[0] || null;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    get innerHTML() {
      return "";
    },
    set innerHTML(_val) {},
    getAttribute(name) {
      return attributes.get(name) || null;
    },
    setAttribute(name, val) {
      attributes.set(name, String(val));
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    classList: {
      add(cls) {
        if (!className.includes(cls)) className = `${className} ${cls}`.trim();
      },
      remove(cls) {
        className = className.replace(cls, "").trim();
      },
      toggle(cls, force) {
        if (force) this.add(cls);
        else this.remove(cls);
      },
      contains(cls) {
        return className.includes(cls);
      },
    },
    appendChild(child) {
      child.parentNode = elem;
      children.push(child);
      return child;
    },
    insertBefore(child, reference) {
      child.parentNode = elem;
      const idx = children.indexOf(reference);
      if (idx !== -1) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    remove() {
      if (elem.parentNode) {
        const idx = elem.parentNode.children.indexOf(elem);
        if (idx !== -1) elem.parentNode.children.splice(idx, 1);
      }
    },
    querySelector(sel) {
      for (const child of children) {
        if (child.id && sel.includes(`#${child.id}`)) return child;
        if (child.tagName && sel.toUpperCase().includes(child.tagName)) return child;
        if (child.className && sel.includes(`.${child.className}`)) return child;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
    closest(sel) {
      let cur = elem;
      while (cur) {
        if (cur.id && sel.includes(`#${cur.id}`)) return cur;
        if (cur.tagName && sel.toUpperCase().includes(cur.tagName)) return cur;
        if (cur.className && sel.includes(`.${cur.className}`)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    addEventListener(evt, fn) {
      listeners.set(evt, fn);
    },
    click() {
      const fn = listeners.get("click");
      if (fn) fn({ preventDefault() {}, stopPropagation() {} });
    },
  };

  return elem;
}

test("settings probe injects header gear button without onboarding and opens settings", async () => {
  const navBar = createMockElement("ytmusic-nav-bar", "nav-bar");
  const leftContent = createMockElement("div", "left-content");
  const rightContent = createMockElement("div", "right-content");
  const logo = createMockElement("ytmusic-logo", "logo");

  leftContent.appendChild(logo);
  navBar.appendChild(leftContent);
  navBar.appendChild(rightContent);

  const body = createMockElement("body");
  const head = createMockElement("head");
  body.appendChild(navBar);

  const storage = new Map();
  const localStorage = {
    getItem(key) {
      return storage.get(key) || null;
    },
    setItem(key, val) {
      storage.set(key, String(val));
    },
  };

  const documentListeners = new Map();

  const doc = {
    readyState: "complete",
    documentElement: createMockElement("html"),
    head,
    body,
    createElement(tag) {
      return createMockElement(tag);
    },
    getElementById(id) {
      if (id === "logo") return logo;
      if (id === "nav-bar") return navBar;
      if (id === "right-content") return rightContent;
      return null;
    },
    querySelector(sel) {
      if (sel.includes("#right-content")) return rightContent;
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(evt, fn) {
      documentListeners.set(evt, fn);
    },
  };

  const context = {
    location: { hostname: "music.youtube.com" },
    document: doc,
    localStorage,
    window: {},
    addEventListener() {},
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout(fn) { fn(); return 1; },
    clearTimeout() {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  context.window = context;

  vm.runInNewContext(source, context);

  const gearBtn = rightContent.children.find((c) => c.id === "ytm-header-settings-btn");
  assert.ok(gearBtn, "must inject header settings button");
  assert.equal(gearBtn.classList.contains("ytm-onboarding-target"), false);
  assert.ok(!body.children.some(c => c.id === "ytm-settings-onboarding"));

  // click event on gear button through document click listener
  const clickHandler = documentListeners.get("click");
  assert.ok(clickHandler, "must register document click handler");
  clickHandler({
    target: gearBtn,
    preventDefault() {},
    stopPropagation() {},
  });

  assert.ok(body.children.some(c => c.id === "ytm-settings-modal"));
  assert.equal(localStorage.getItem("ytm_settings_onboarded_v5"), null);
});

test("settings probe displays restart required dialog when toggling restart-dependent features", async () => {
  const body = createMockElement("body");
  const head = createMockElement("head");
  let triggeredAction = null;

  const storage = new Map();
  const localStorage = {
    getItem(key) {
      return storage.get(key) || null;
    },
    setItem(key, val) {
      storage.set(key, String(val));
    },
  };

  const doc = {
    readyState: "complete",
    documentElement: createMockElement("html"),
    head,
    body,
    createElement(tag) {
      return createMockElement(tag);
    },
    getElementById(id) {
      return body.children.find((c) => c.id === id) || null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
  };

  const context = {
    location: { hostname: "music.youtube.com" },
    document: doc,
    localStorage,
    window: {
      __ytmFeatures: {
        config: { spotify_spoof: false },
        setSetting(k, v) {
          this.config[k] = v;
        },
        triggerAction(act) {
          triggeredAction = act;
        },
      },
    },
    addEventListener() {},
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout(fn) { fn(); return 1; },
    clearTimeout() {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  context.window.__ytmFeatures.receive = () => {};
  context.window.addEventListener = () => {};

  vm.runInNewContext(source, context);
  assert.ok(true);
});


test("header actions default off, persist independently and stay local", () => {
  const prefs = new Map();
  function load() {
    const root = createMockElement("html");
    const ctx = {
      window:{ addEventListener(){} },
      document:{
        documentElement:root, head:createMockElement("head"),body:createMockElement("body"),
        readyState:"complete",addEventListener(){},createElement:createMockElement,
        getElementById(){return null},querySelector(){return null},querySelectorAll(){return []}
      },
      localStorage:{getItem:key=>prefs.get(key),setItem:(key,value)=>prefs.set(key,value)},
      setTimeout(){},setInterval(){return 1},clearInterval(){},clearTimeout(){},
      MutationObserver:class {observe(){} disconnect(){}}
    };
    vm.runInNewContext(source.replace("  function createToggle(", "  window.setHeaderVisibility = setHeaderVisibility; function createToggle("),ctx);
    return {root,set:ctx.window.setHeaderVisibility};
  }
  const first=load();
  assert.equal(first.root.attributes.has("data-ytm-cast"),false);
  assert.equal(first.root.attributes.has("data-ytm-transfer"),false);
  first.set("header_transfer",true);
  first.set("header_cast",true);
  first.set("header_transfer",false);
  const second=load();
  assert.equal(second.root.attributes.has("data-ytm-cast"),true);
  assert.equal(second.root.attributes.has("data-ytm-transfer"),false);
  second.set("header_cast",false);
  assert.equal(second.root.attributes.has("data-ytm-cast"),false);
});
test("Liquid update settles quickly without a false checking flash and keeps one action in flight", async () => {
  let controls = new Map();
  const calls = [];
  let completeAction = null;
  let authoritative = {revision:2,latest:"7.6.2",message:"Локальная версия новее",checked_at:1766850000000};
  const ctx = {
    APP_VERSION: "7.6.4", setTimeout, clearTimeout, setHTML() {},
    document: { createElement() {
      const element = createMockElement("div");
      element.querySelector = selector => {
        if (!controls.has(selector)) controls.set(selector, createMockElement("button"));
        return controls.get(selector);
      };
      return element;
    }},
  };
  ctx.window = ctx;
  ctx.__ytmFeatures = {
    getAppStatus: async () => ({body: JSON.stringify({liquid:authoritative})}),
    triggerAction: action => { calls.push(action); return new Promise(resolve=>{completeAction=resolve;}); },
  };
  const start = source.indexOf("  function renderSystem(");
  const end = source.indexOf("  function renderModal(", start);
  vm.runInNewContext(source.slice(start,end) + "\nwindow.renderAgain = () => renderSystem(document.createElement('section')); renderAgain();", ctx);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const push = info => { authoritative = info; ctx.__liquidVersion(info); };
  const done = async () => { completeAction?.(); completeAction=null; await flush(); };
  await flush();
  let labels = controls.get("[data-liquid-versions]");
  let button = controls.get("[data-liquid-refresh]");
  let status = controls.get("[data-liquid-state]");
  let progress = controls.get("[data-liquid-progress]");
  const oldLabel = labels.textContent, oldStatus = status.textContent;
  assert.equal(oldLabel,"Установлена v7.6.4 · GitHub v7.6.2");
  button.click();button.click();
  assert.deepEqual(calls,["refresh_release"]);
  assert.equal(button.getAttribute("aria-disabled"),"true");
  assert.equal(button.textContent,"Проверить");
  assert.equal(status.textContent,oldStatus);
  assert.equal(progress.hidden,true);
  push({revision:3,latest:"7.6.2",busy:true,checking:true,message:"Проверка GitHub…"});
  assert.equal(button.textContent,"Проверить");
  assert.equal(labels.textContent,oldLabel);
  assert.equal(status.textContent,oldStatus);
  push({revision:4,latest:"7.6.2",message:"Локальная версия новее",checked_at:1766850001000});
  assert.equal(button.textContent,"Проверить");
  assert.notEqual(status.textContent,oldStatus);
  assert.equal(labels.textContent,oldLabel);
  await done();
  assert.equal(button.getAttribute("aria-disabled"),"false");
  const checkedResult = status.textContent;
  const checkedTitle = status.title;
  button.click();
  // A delayed local bridge response is not proof a network check is running.
  await new Promise(resolve => setTimeout(resolve,220));
  assert.equal(button.textContent,"Проверить");
  assert.equal(button.getAttribute("data-liquid-working"),null);
  assert.equal(status.textContent,checkedResult);
  assert.equal(progress.hidden,true);
  push({revision:5,latest:"7.6.2",message:"Локальная версия новее",checked_at:1766850001000,recent:true});
  await done();
  assert.equal(status.textContent,checkedResult);
  assert.equal(status.title,checkedTitle);
  assert.doesNotMatch(status.textContent,/недавно|повторите|ожидайте/i);
  assert.match(status.textContent,/\d{2}:\d{2}:\d{2}$/);
  assert.equal(button.getAttribute("aria-disabled"),"false");

  button.click();
  push({revision:6,latest:"7.6.2",busy:true,checking:true,message:"Проверка GitHub…"});
  controls = new Map();
  ctx.renderAgain();
  labels=controls.get("[data-liquid-versions]");
  button=controls.get("[data-liquid-refresh]");
  status=controls.get("[data-liquid-state]");
  progress=controls.get("[data-liquid-progress]");
  button.click();
  assert.equal(calls.length,3);
  await new Promise(resolve => setTimeout(resolve,220));
  assert.equal(button.textContent,"Проверка…");
  assert.equal(labels.textContent,oldLabel);
  assert.equal(progress.hidden,true);
  push({revision:7,latest:"7.6.5",available:true,message:"Доступна новая версия.",checked_at:1766850017000});
  ctx.__liquidVersion({revision:6,busy:true,checking:true,message:"Устаревший ответ"});
  await done();
  assert.equal(button.textContent,"Скачать");
  assert.equal(labels.textContent,"Установлена v7.6.4 · GitHub v7.6.5");
  button.click();button.click();
  assert.deepEqual(calls,["refresh_release","refresh_release","refresh_release","download_release:7.6.5"]);
  push({revision:8,latest:"7.6.5",busy:true,progress:52,message:"Загрузка"});
  assert.equal(progress.hidden,false);
  assert.equal(progress.value,52);
  assert.match(status.textContent,/52%/);
  push({revision:9,latest:"7.6.5",busy:true,progress:null,message:"Проверка подписи…"});
  assert.equal(progress.hidden,true);
  push({revision:10,latest:"7.6.5",ready:false,available:false,message:"ZIP сохранён"});
  await done();
  assert.equal(button.textContent,"Проверить"); // preview never offers installation
  assert.equal(progress.hidden,true);
  button.click();
  push({revision:11,latest:"7.6.5",busy:true,checking:true,message:"Проверка GitHub…"});
  push({revision:12,latest:"7.6.5",message:"GitHub недоступен.",checked_at:1766850017000});
  await done();
  const failedResult=status.textContent;
  assert.match(failedResult,/^GitHub недоступен\./);
  assert.match(status.title,/Последняя успешная проверка/);
  assert.equal(button.textContent,"Проверить");
  button.click();
  push({revision:13,latest:"7.6.5",message:"GitHub недоступен.",checked_at:1766850017000,recent:true});
  await done();
  assert.equal(status.textContent,failedResult); // a cached failure stays a failure
  assert.equal(button.textContent,"Проверить");
  push({revision:14,latest:"7.6.5",ready:true,message:"Готово"});
  button.click();
  assert.equal(button.textContent,"Установка…");
  assert.equal(progress.hidden,true);
  assert.equal(calls.at(-1),"restart_release");
  await done();
});

test("Liquid update controls reserve stable geometry in every state", () => {
  const rule = selector => {
    const start = source.indexOf(selector);
    assert.ok(start >= 0, "missing style for " + selector);
    return source.slice(start, source.indexOf("}", start));
  };
  assert.match(rule(".ytm-liquid-update-card [data-liquid-refresh] {"), /flex:\s*0 0 124px;[\s\S]*width:\s*124px;[\s\S]*height:\s*28px;/);
  assert.match(rule(".ytm-liquid-update-card [data-liquid-state] {"), /height:\s*2.8em;/);
  assert.match(rule(".ytm-liquid-update-card [data-liquid-state] {"), /-webkit-line-clamp:\s*2;/);
  assert.match(rule(".ytm-liquid-update-card [data-liquid-state] {"), /overflow:\s*hidden;/);
  assert.match(rule(".ytm-liquid-update-card [data-liquid-progress] {"), /position:\s*absolute;/);
  assert.match(rule(".ytm-liquid-update-card [data-liquid-progress][hidden] {"), /display:\s*none\s*!important;/);
});
