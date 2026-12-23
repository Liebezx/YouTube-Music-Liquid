import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const titlebarSource = await readFile(
  new URL("../src-tauri/src/cyber_titlebar_probe.js", import.meta.url),
  "utf8",
);

function createMockElement(tagName, id = "", className = "") {
  const children = [];
  const attributes = new Map();
  const elem = {
    tagName: tagName.toUpperCase(),
    id,
    className,
    style: {},
    children,
    attributes,
    parentNode: null,
    innerHTML: "",
    textContent: "",
    opened: false,
    positionTarget: null,
    setAttribute(name, val) {
      attributes.set(name, String(val));
      if (name === "id") this.id = String(val);
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    classList: {
      contains(cls) {
        return String(elem.className || "").split(/\s+/).includes(cls);
      },
    },
    appendChild(child) {
      child.parentNode = elem;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = elem;
      const idx = children.indexOf(ref);
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    closest(sel) {
      let cur = elem;
      while (cur) {
        for (const part of String(sel).split(",").map((s) => s.trim())) {
          if (part.startsWith("#") && cur.id === part.slice(1)) return cur;
          if (!part.startsWith("#") && !part.startsWith(".") && cur.tagName === part.toUpperCase()) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return queryAll(elem, sel)[0] || null;
    },
    querySelectorAll(sel) {
      return queryAll(elem, sel);
    },
    addEventListener() {},
  };
  return elem;
}

function queryAll(root, selector, acc = []) {
  const branches = String(selector).split(",").map((s) => s.trim().split(/\s+/));
  for (const child of root.children || []) {
    for (const parts of branches) {
      const target = parts[parts.length - 1];
      const matches =
        (target.startsWith("#") && child.id === target.slice(1)) ||
        (!target.startsWith("#") && !target.startsWith(".") && child.tagName === target.toUpperCase());
      if (matches) {
        if (parts.length === 1 || child.closest(parts.slice(0, -1).join(" "))) {
          acc.push(child);
          break;
        }
      }
    }
    queryAll(child, selector, acc);
  }
  return acc;
}

function createHarness() {
  const head = createMockElement("head");
  const body = createMockElement("body");
  const popupContainer = createMockElement("ytmusic-popup-container");
  const dropdown = createMockElement("tp-yt-iron-dropdown");
  dropdown.close = () => {
    dropdown.opened = false;
    dropdown.removeAttribute("opened");
  };
  const menuPopup = createMockElement("ytmusic-menu-popup-renderer");
  dropdown.appendChild(menuPopup);
  popupContainer.appendChild(dropdown);
  body.appendChild(popupContainer);

  const winListeners = new Map();
  const doc = {
    readyState: "complete",
    hidden: false,
    title: "YouTube Music",
    head,
    body,
    documentElement: createMockElement("html"),
    createElement(tag) {
      return createMockElement(tag);
    },
    getElementById(id) {
      return queryAll(head, `#${id}`)[0] || queryAll(body, `#${id}`)[0] || null;
    },
    querySelector(sel) {
      return queryAll(body, sel)[0] || null;
    },
    querySelectorAll(sel) {
      return queryAll(body, sel);
    },
    addEventListener() {},
  };

  const context = {
    Date,
    URL,
    navigator: {},
    location: { hostname: "music.youtube.com" },
    screen: { availWidth: 1920, availHeight: 1080 },
    document: doc,
    setTimeout() { return 1; },
    clearTimeout() {},
    setInterval() { return 1; },
    addEventListener(evt, fn) {
      if (!winListeners.has(evt)) winListeners.set(evt, []);
      winListeners.get(evt).push(fn);
    },
    window: null,
  };
  context.window = context;
  vm.runInNewContext(titlebarSource, context);

  function dispatchWin(type, target, path = null) {
    let defaultPrevented = false;
    let propagationStopped = false;
    const evt = {
      type,
      button: type === "pointerdown" || type === "mousedown" ? 0 : undefined,
      target,
      composedPath: () => path || [target],
      preventDefault() { defaultPrevented = true; },
      stopPropagation() { propagationStopped = true; },
      stopImmediatePropagation() { propagationStopped = true; },
    };
    for (const fn of winListeners.get(type) || []) fn(evt);
    return { defaultPrevented, propagationStopped };
  }

  return { body, dropdown, menuPopup, popupContainer, context, dispatchWin };
}

test("clicking same three-dot trigger closes open menu and swallows mousedown+click so it stays closed", () => {
  const h = createHarness();
  const menuRenderer = createMockElement("ytmusic-menu-renderer");
  const iconBtn = createMockElement("yt-icon-button");
  const innerBtn = createMockElement("button");
  iconBtn.appendChild(innerBtn);
  menuRenderer.appendChild(iconBtn);
  h.body.appendChild(menuRenderer);

  // First click opens dropdown
  const firstDown = h.dispatchWin("pointerdown", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  assert.equal(firstDown.defaultPrevented, false);
  h.dispatchWin("mousedown", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  h.dispatchWin("mouseup", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  h.dispatchWin("click", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  h.dropdown.opened = true;
  h.dropdown.setAttribute("opened", "");
  h.dropdown.positionTarget = iconBtn;

  // Second click on same three-dots button closes dropdown and blocks reopen click
  const pd = h.dispatchWin("pointerdown", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  assert.equal(pd.defaultPrevented, true);
  assert.equal(pd.propagationStopped, true);
  assert.equal(h.dropdown.opened, false);

  const md = h.dispatchWin("mousedown", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  assert.equal(md.defaultPrevented, true, "mousedown must also stay swallowed until click");
  assert.equal(md.propagationStopped, true);

  const mu = h.dispatchWin("mouseup", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  assert.equal(mu.defaultPrevented, true);

  const clk = h.dispatchWin("click", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  assert.equal(clk.defaultPrevented, true);
  assert.equal(clk.propagationStopped, true);

  // Subsequent click opens it again normally
  const nextDown = h.dispatchWin("pointerdown", innerBtn, [innerBtn, iconBtn, menuRenderer]);
  assert.equal(nextDown.defaultPrevented, false);
});

test("clicking a different three-dot button does not suppress switching to the other item's menu", () => {
  const h = createHarness();
  const menu1 = createMockElement("ytmusic-menu-renderer");
  const btn1 = createMockElement("yt-icon-button");
  menu1.appendChild(btn1);
  const menu2 = createMockElement("ytmusic-menu-renderer");
  const btn2 = createMockElement("yt-icon-button");
  menu2.appendChild(btn2);
  h.body.appendChild(menu1);
  h.body.appendChild(menu2);

  h.dispatchWin("pointerdown", btn1, [btn1, menu1]);
  h.dropdown.opened = true;
  h.dropdown.setAttribute("opened", "");
  h.dropdown.positionTarget = btn1;

  const secondMenuDown = h.dispatchWin("pointerdown", btn2, [btn2, menu2]);
  assert.equal(secondMenuDown.defaultPrevented, false);
  const secondMenuClick = h.dispatchWin("click", btn2, [btn2, menu2]);
  assert.equal(secondMenuClick.defaultPrevented, false);
});

test("titlebar dblclick maximize is skipped when YTM player-page is open", () => {
  // The probe creates its header via document.createElement("header") and then
  // sets innerHTML (which won't be parsed in a mock).  We intercept the header
  // element and hand it a querySelector that returns a pre-wired dragEl so the
  // dblclick listener gets registered and we can call it directly.
  let lastCmd = null;
  let dblclickHandler = null;

  const dragEl = {
    className: "titlebar-drag",
    parentNode: null,
    children: [],
    // closest() is called by the handler to check "button, input, a, .titlebar-btn"
    closest: () => null,
    addEventListener(evt, fn) {
      if (evt === "dblclick") dblclickHandler = fn;
    },
  };

  const fakeHeader = {
    id: "", tagName: "HEADER", className: "", innerHTML: "", style: {},
    children: [], attributes: new Map(),
    setAttribute(k, v) { this.attributes.set(k, String(v)); if (k === "id") this.id = String(v); },
    getAttribute(k) { return this.attributes.get(k) ?? null; },
    hasAttribute(k) { return this.attributes.has(k); },
    removeAttribute(k) { this.attributes.delete(k); },
    classList: { contains: () => false },
    appendChild(c) { c.parentNode = fakeHeader; fakeHeader.children.push(c); return c; },
    insertBefore(c) { c.parentNode = fakeHeader; fakeHeader.children.unshift(c); return c; },
    // This is the key: return our wired dragEl for the class-based lookup.
    querySelector(sel) {
      if (String(sel).includes("titlebar-drag")) return dragEl;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };

  const bodyChildren = [];
  let playerPageOpen = false;

  const genericEl = () => ({
    tagName: "DIV", id: "", className: "", innerHTML: "", style: {},
    children: [], attributes: new Map(),
    setAttribute(k, v) { this.attributes.set(k, String(v)); },
    getAttribute(k) { return this.attributes.get(k) ?? null; },
    hasAttribute(k) { return this.attributes.has(k); },
    removeAttribute(k) { this.attributes.delete(k); },
    classList: { contains: () => false },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c) { this.children.unshift(c); return c; },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  });

  const doc = {
    readyState: "complete", hidden: false,
    get title() { return "YouTube Music"; },
    set title(v) { if (v && v.startsWith("YTMCMD:")) lastCmd = v.replace("YTMCMD:", ""); },
    head: Object.assign(genericEl(), { appendChild() {} }),
    documentElement: Object.assign(genericEl(), { style: { setProperty() {} } }),
    createElement(tag) {
      // Return our intercepted header when the probe creates its header element.
      if (tag === "header") return fakeHeader;
      return genericEl();
    },
    getElementById(id) {
      // The probe calls getElementById("liebe-titlebar") to guard against double-install.
      if (id === "liebe-titlebar") return null;  // not installed yet
      if (id === "liebe-titlebar-style") return null;
      return null;
    },
    querySelector(sel) {
      if (String(sel).includes("player-page-open")) {
        return playerPageOpen ? { id: "layout" } : null;
      }
      return null;
    },
    querySelectorAll: () => [],
    body: {
      firstChild: null,
      children: bodyChildren,
      appendChild(c) { bodyChildren.push(c); return c; },
      insertBefore(c) { bodyChildren.unshift(c); return c; },
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    addEventListener() {},
  };

  const ctx = {
    Date, URL,
    navigator: {},
    location: { hostname: "music.youtube.com" },
    screen: { availWidth: 1920, availHeight: 1080 },
    document: doc,
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1,
    addEventListener() {},
  };
  ctx.window = ctx;
  vm.runInNewContext(titlebarSource, ctx);

  assert.ok(dblclickHandler !== null,
    "probe must register a dblclick handler on .titlebar-drag");

  function fireDblclick() {
    dblclickHandler({
      type: "dblclick",
      target: dragEl,
      // target.closest("button, input, a, .titlebar-btn") must return null
      closest: () => null,
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {},
    });
  }

  // Case 1: player-page closed → maximize must fire.
  lastCmd = null;
  playerPageOpen = false;
  fireDblclick();
  assert.equal(lastCmd, "maximize",
    "dblclick on drag area sends 'maximize' when player page is closed");

  // Case 2: player-page open → maximize must NOT fire.
  lastCmd = null;
  playerPageOpen = true;
  fireDblclick();
  assert.notEqual(lastCmd, "maximize",
    "dblclick must NOT send 'maximize' while YTM player-page fullscreen is open");
});


test("player-page-open disables pointer-events on song-image to prevent dblclick navigation", () => {
  assert.ok(
    titlebarSource.includes("pointer-events: none") &&
    (titlebarSource.includes("player-page-open] #song-image") ||
     titlebarSource.includes("player-page-open]") && titlebarSource.includes("#song-image")),
    "CSS must set pointer-events:none on #song-image when player-page is open"
  );
});

test("hides ytmusic-player fullscreen button while preserving miniplayer button and blocks fullscreen triggers", () => {
  const rawCss = titlebarSource.match(/const css = `([\s\S]*?)`;/)?.[1] || "";
  const cssBlock = rawCss.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(cssBlock, /#song-media-window\s+\.fullscreen-button[\s\S]*?\{[^}]*display:\s*none\s*!important/);
  assert.doesNotMatch(cssBlock, /\.player-minimize-button[^{]*\{[^}]*display:\s*none/);

  const docListeners = new Map();
  const makeNode = (tagName, id = "", className = "") => ({
    tagName: tagName.toUpperCase(),
    id,
    className,
    style: {},
    children: [],
    parentNode: null,
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child) {
      child.parentNode = this;
      this.children.unshift(child);
      return child;
    },
    setAttribute(k, v) { if (k === "id") this.id = String(v); },
    getAttribute() { return null; },
    hasAttribute() { return false; },
    removeAttribute() {},
    classList: { contains: (cls) => String(className).split(/\s+/).includes(cls) },
    closest(sel) {
      let cur = this;
      while (cur) {
        const cls = String(cur.className || "").split(/\s+/);
        for (const branch of String(sel).split(",").map((s) => s.trim())) {
          if (branch.includes(".fullscreen-button") && cls.includes("fullscreen-button")) return cur;
          if (branch.includes("ytmusic-search-box") && cur.tagName === "YTMUSIC-SEARCH-BOX") return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  });

  const body = makeNode("body");
  const head = makeNode("head");
  const player = makeNode("ytmusic-player", "player", "style-scope ytmusic-player-page");
  const songMediaWindow = makeNode("div", "song-media-window", "song-media-controls style-scope ytmusic-player");
  const topRow = makeNode("div", "", "top-row-buttons style-scope ytmusic-player");
  const miniBtn = makeNode("yt-icon-button", "", "player-minimize-button style-scope ytmusic-player");
  const miniInner = makeNode("button", "button", "style-scope yt-icon-button");
  const fsBtn = makeNode("yt-icon-button", "", "fullscreen-button style-scope ytmusic-player");
  const fsInner = makeNode("button", "button", "style-scope yt-icon-button");
  miniBtn.appendChild(miniInner);
  fsBtn.appendChild(fsInner);
  topRow.appendChild(miniBtn);
  topRow.appendChild(fsBtn);
  songMediaWindow.appendChild(topRow);
  player.appendChild(songMediaWindow);
  body.appendChild(player);

  const searchInput = makeNode("input");
  const searchBox = makeNode("ytmusic-search-box");
  searchBox.appendChild(searchInput);

  const ctx = {
    Date,
    URL,
    navigator: {},
    location: { hostname: "music.youtube.com" },
    screen: { availWidth: 1920, availHeight: 1080 },
    document: {
      readyState: "complete",
      hidden: false,
      title: "YouTube Music",
      head,
      body,
      documentElement: makeNode("html"),
      createElement: (tag) => makeNode(tag),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
    },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    addEventListener() {},
  };
  ctx.window = ctx;
  vm.runInNewContext(titlebarSource, ctx);

  const fire = (type, extra) => {
    let prevented = false;
    let stopped = false;
    const evt = {
      type,
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; },
      stopImmediatePropagation() { stopped = true; },
      ...extra,
    };
    for (const fn of docListeners.get(type) || []) fn(evt);
    return { prevented, stopped };
  };

  const fsClick = fire("click", { target: fsInner });
  assert.equal(fsClick.prevented, true);
  assert.equal(fsClick.stopped, true);

  const miniClick = fire("click", { target: miniInner });
  assert.equal(miniClick.prevented, false);

  const fKeyOutside = fire("keydown", { key: "f", code: "KeyF", target: body });
  assert.equal(fKeyOutside.prevented, true);

  const ctrlF = fire("keydown", { key: "f", code: "KeyF", ctrlKey: true, target: body });
  assert.equal(ctrlF.prevented, false);

  const fInSearch = fire("keydown", { key: "f", code: "KeyF", target: searchInput });
  assert.equal(fInSearch.prevented, false);
});

test("nav-bar search box & 3-dots popup menu CSS prevent overlap and enable clean scrolling", () => {
  assert.match(titlebarSource, /ytmusic-nav-bar ytmusic-search-box:not\(\[is-mobile-view\]\)\[opened\]/);
  assert.match(titlebarSource, /ytmusic-nav-bar ytmusic-search-box:not\(\[is-mobile-view\]\)\[has-query\]/);
  assert.match(titlebarSource, /max-width:\s*min\(520px,\s*100%\)\s*!important/);
  assert.match(titlebarSource, /ytmusic-nav-bar \.center-content[\s\S]*flex:\s*1 1 auto\s*!important/);
  assert.match(titlebarSource, /ytmusic-nav-bar #right-content[\s\S]*z-index:\s*5\s*!important/);
  assert.match(titlebarSource, /ytmusic-menu-popup-renderer[\s\S]*overflow-y:\s*auto\s*!important/);
  assert.match(titlebarSource, /tp-yt-paper-listbox\.ytmusic-menu-popup-renderer[\s\S]*border:\s*none\s*!important/);
  assert.match(titlebarSource, /:not\(#ytm-tauri-playback-speed\)/);
});

test("clampMenuDropdownViewport keeps 3-dots popup below titlebar and inside viewport bounds", () => {
  const { context, popupContainer, dropdown, menuPopup } = createHarness();
  dropdown.opened = true;
  dropdown.setAttribute("opened", "");

  context.innerWidth = 1100;
  context.innerHeight = 760;

  let ddRect = { top: 4, left: 900, width: 290, height: 380 };
  let menuRect = { top: 4, left: 900, width: 290, height: 380 };
  dropdown.getBoundingClientRect = () => ddRect;
  menuPopup.getBoundingClientRect = () => menuRect;
  menuPopup.scrollHeight = 480;

  // 1) Top behind titlebar & right edge overflow -> pushed down to y=42 and left inside 1100px
  assert.equal(context.__ytmClampMenuDropdown(dropdown), true);
  assert.equal(dropdown.style.top, "42px");
  assert.equal(dropdown.style.left, "802px");
  assert.equal(menuPopup.style.maxHeight, "708px");
  assert.equal(menuPopup.style.overflowY, "auto");

  // 2) Bottom overflow (trigger near bottom) -> shifted up so bottom items remain unclipped
  dropdown.style.top = "420px";
  dropdown.style.left = "500px";
  ddRect = { top: 420, left: 500, width: 290, height: 330 };
  menuRect = { top: 420, left: 500, width: 290, height: 330 };
  menuPopup.scrollHeight = 480; // natural height = 482 -> maxBottom(750) - 482 = 268
  assert.equal(context.__ytmClampMenuDropdown(dropdown), true);
  assert.equal(dropdown.style.top, "268px");
  assert.equal(dropdown.style.left, "500px");

  // 3) Very short viewport (height 360) -> pins top below titlebar and caps maxHeight cleanly
  context.innerHeight = 360;
  ddRect = { top: 200, left: 100, width: 290, height: 150 };
  menuRect = { top: 200, left: 100, width: 290, height: 150 };
  menuPopup.scrollHeight = 480;
  assert.equal(context.__ytmClampMenuDropdown(dropdown), true);
  assert.equal(dropdown.style.top, "42px");
  assert.equal(menuPopup.style.maxHeight, "308px");

  // Verify popup hierarchy works even when observing container directly
  assert.ok(popupContainer.children.includes(dropdown));
});

test("player-page side-panel removes right gutter & scrollbar arrows and smooths overflowing queue chips", () => {
  assert.match(titlebarSource, /--ytmusic-player-page-horizontal-padding:/);
  assert.match(titlebarSource, /::-webkit-scrollbar-button\s*\{[\s\S]*display:\s*none\s*!important/);
  assert.match(titlebarSource, /ytmusic-player-page #tab-renderer[\s\S]*padding-right:\s*10px\s*!important/);
  assert.match(titlebarSource, /#chips\[data-ytm-chip-fade="right"\][\s\S]*mask-image:/);
  assert.match(titlebarSource, /#steering-chips \.ytm-chips-nav[\s\S]*opacity:\s*0\s*!important[\s\S]*pointer-events:\s*none\s*!important/);
  assert.doesNotMatch(titlebarSource, /#steering-chips:focus-within/);
  assert.match(titlebarSource, /#steering-chips:hover \.ytm-chips-nav:not\(\[hidden\]\)/);
  assert.match(titlebarSource, /#steering-chips \.ytm-chips-nav:focus-visible:not\(\[hidden\]\)[\s\S]*opacity:\s*1\s*!important[\s\S]*pointer-events:\s*auto\s*!important/);

  const { context } = createHarness();
  const steeringChips = createMockElement("ytmusic-chip-cloud-renderer", "steering-chips");
  const chips = createMockElement("iron-selector", "chips");
  const listeners = new Map();
  chips.scrollLeft = 0;
  chips.clientWidth = 300;
  chips.scrollWidth = 780;
  chips.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  steeringChips.appendChild(chips);
  steeringChips.querySelector = (sel) => {
    if (sel === "#chips") return chips;
    if (sel.startsWith(".")) {
      const cls = sel.slice(1);
      return steeringChips.children.find((c) => c.classList?.contains(cls)) || null;
    }
    return null;
  };

  // Initial sync creates nav arrows with right fade only
  assert.equal(context.__ytmSyncSteeringChips(steeringChips), true);
  const prevBtn = steeringChips.querySelector(".ytm-chips-prev");
  const nextBtn = steeringChips.querySelector(".ytm-chips-next");
  assert.ok(prevBtn);
  assert.ok(nextBtn);
  assert.equal(chips.getAttribute("data-ytm-chip-fade"), "right");
  assert.equal(prevBtn.hidden, true);
  assert.equal(nextBtn.hidden, false);

  // Scrolled midway -> both fades & both arrows visible
  chips.scrollLeft = 180;
  assert.equal(context.__ytmSyncSteeringChips(steeringChips), true);
  assert.equal(chips.getAttribute("data-ytm-chip-fade"), "both");
  assert.equal(prevBtn.hidden, false);
  assert.equal(nextBtn.hidden, false);

  // Wheel deltaY over chips scrolls horizontally without requiring shift-scroll
  let wheelPrevented = false;
  for (const fn of listeners.get("wheel") || []) {
    fn({ deltaY: 120, deltaX: 0, preventDefault() { wheelPrevented = true; } });
  }
  assert.equal(wheelPrevented, true);
  assert.equal(chips.scrollLeft, 300);

  // Scrolled to end -> left fade & prev arrow only
  chips.scrollLeft = 480;
  assert.equal(context.__ytmSyncSteeringChips(steeringChips), true);
  assert.equal(chips.getAttribute("data-ytm-chip-fade"), "left");
  assert.equal(prevBtn.hidden, false);
  assert.equal(nextBtn.hidden, true);

  // Clicking prev scrolls smoothly back when scrollBy fallback runs
  const origCreateElement = context.document.createElement;
  const makeButtonInteractive = (btn) => {
    const btnListeners = new Map();
    btn.blurCount = 0;
    btn.mousedownPrevented = false;
    btn.blur = () => {
      btn.blurCount += 1;
    };
    btn.addEventListener = (type, fn) => {
      if (!btnListeners.has(type)) btnListeners.set(type, []);
      btnListeners.get(type).push(fn);
    };
    btn.click = () => {
      for (const fn of btnListeners.get("mousedown") || []) {
        fn({ preventDefault() { btn.mousedownPrevented = true; }, stopPropagation() {} });
      }
      for (const fn of btnListeners.get("click") || []) fn({ preventDefault() {}, stopPropagation() {} });
    };
    return btn;
  };
  context.document.createElement = (tag) => makeButtonInteractive(origCreateElement(tag));

  const prevOnlyHarness = createMockElement("ytmusic-chip-cloud-renderer", "steering-chips-click");
  const chipsClick = createMockElement("iron-selector", "chips");
  chipsClick.scrollLeft = 240;
  chipsClick.clientWidth = 300;
  chipsClick.scrollWidth = 780;
  prevOnlyHarness.appendChild(chipsClick);
  prevOnlyHarness.querySelector = (sel) => {
    if (sel === "#chips") return chipsClick;
    if (sel.startsWith(".")) {
      const cls = sel.slice(1);
      return prevOnlyHarness.children.find((c) => c.classList?.contains(cls)) || null;
    }
    return null;
  };
  assert.equal(context.__ytmSyncSteeringChips(prevOnlyHarness), true);
  const interactivePrev = prevOnlyHarness.querySelector(".ytm-chips-prev");
  interactivePrev.click();
  assert.equal(interactivePrev.mousedownPrevented, true);
  assert.equal(interactivePrev.blurCount, 1);
  assert.equal(chipsClick.scrollLeft, 30);
  // Repeat after Polymer swaps only the chip strip: an existing button must
  // move the new strip, preferring a boundary over a raw fractional step.
  const replacement = createMockElement("iron-selector", "chips");
  replacement.clientWidth = 300;
  replacement.scrollWidth = 810;
  replacement.scrollLeft = 240;
  replacement.getBoundingClientRect = () => ({left:36});
  for (const x of [0, 84, 172, 240, 339, 436, 515, 699]) {
    const chip = createMockElement("ytmusic-chip-cloud-chip-renderer");
    chip.getBoundingClientRect = () => ({left:38 + x - replacement.scrollLeft,width:70});
    replacement.appendChild(chip);
  }
  const query = prevOnlyHarness.querySelector;
  prevOnlyHarness.querySelector = sel => sel === "#chips" ? replacement : query(sel);
  const next = query(".ytm-chips-next");
  let scroll;
  replacement.scrollTo = options => { scroll = options; };
  next.click();
  assert.equal(scroll.left,436);
  assert.equal(scroll.behavior,"smooth");
  context.matchMedia = () => ({matches:true});
  context.window.matchMedia = context.matchMedia;
  interactivePrev.click();
  assert.equal(scroll.left,0);
  assert.equal(scroll.behavior,"instant");
  assert.equal(chipsClick.scrollLeft,30);
  prevOnlyHarness.clientWidth = 840;
  context.__ytmSyncSteeringChips(prevOnlyHarness);
  assert.equal(next.hidden,true);
  assert.equal(interactivePrev.hidden,true);
  assert.equal(replacement.getAttribute("data-ytm-chip-fade"),null);
  context.document.createElement = origCreateElement;

  // When all chips fit -> no fade mask and no arrows shown
  chips.scrollWidth = 280;
  chips.scrollLeft = 0;
  assert.equal(context.__ytmSyncSteeringChips(steeringChips), true);
  assert.equal(chips.getAttribute("data-ytm-chip-fade"), null);
  assert.equal(prevBtn.hidden, true);
  assert.equal(nextBtn.hidden, true);
});

test("player uses post-guide width and keeps a full queue when stacked or artwork is disabled", () => {
  assert.match(titlebarSource, /container:\s*liquid-player \/ inline-size/);
  assert.doesNotMatch(titlebarSource, /--ytmusic-player-page-side-panel-width:\s*clamp/);
  assert.match(titlebarSource, /@container liquid-player \(width < 640px\)[\s\S]*?#main-panel\s*\{[^}]*flex: 0 0 100%[^}]*\}[\s\S]*?#side-panel\s*\{[^}]*width: 100%/);
  assert.match(titlebarSource, /\.video-toggle-force-hide #side-panel\s*\{[^}]*width: 100%/);
  assert.match(titlebarSource, /--panel-gap: clamp\(/);
  assert.doesNotMatch(titlebarSource, /--panel-gap: var\(--panel-gap\)/);
});
