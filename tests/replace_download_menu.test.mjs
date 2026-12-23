import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const probeSource = await readFile(
  new URL("../src-tauri/src/replace_download_menu_probe.js", import.meta.url),
  "utf8",
);

function createMockElement(tagName, id = "", className = "") {
  const children = [];
  const attributes = new Map();
  const listeners = new Map();
  const classes = new Set(String(className || "").split(/\s+/).filter(Boolean));

    const elem = {
    tagName: tagName.toUpperCase(),
    id,
    className,
    style: {
      props: new Map(),
      setProperty(k, v) {
        this.props.set(k, v);
      },
      getPropertyValue(k) {
        return this.props.get(k) || "";
      },
      removeProperty(k) {
        this.props.delete(k);
      },
    },
    dataset: {},
    children,
    attributes,
    parentNode: null,
    textContent: "",
    title: "",
    type: "",
    data: null,
    isConnected: true,
    get nextSibling() {
      if (!elem.parentNode) return null;
      const idx = elem.parentNode.children.indexOf(elem);
      return idx >= 0 ? elem.parentNode.children[idx + 1] || null : null;
    },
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
        return classes.has(cls) || String(elem.className || "").split(/\s+/).includes(cls);
      },
    },
    append(...nodes) {
      for (const n of nodes) elem.appendChild(n);
    },
    appendChild(child) {
      child.parentNode = elem;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) child.remove();
      child.parentNode = elem;
      const idx = children.indexOf(ref);
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    remove() {
      if (!elem.parentNode) return;
      const idx = elem.parentNode.children.indexOf(elem);
      if (idx >= 0) elem.parentNode.children.splice(idx, 1);
      elem.parentNode = null;
    },
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of (listeners.get(evt.type) || []).slice()) {
        fn({ preventDefault() {}, stopPropagation() {}, ...evt });
      }
    },
    closest(selector) {
      let cur = elem;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(selector) {
      return queryAll(elem, selector)[0] || null;
    },
    querySelectorAll(selector) {
      return queryAll(elem, selector);
    },
  };

  return elem;
}

function matchesSingle(el, sel) {
  const s = sel.trim();
  if (!s) return false;
  if (s.startsWith("#")) return el.id === s.slice(1);
  if (s.startsWith(".")) return String(el.className || "").split(/\s+/).includes(s.slice(1));
  const attrMatch = s.match(/^\[([^=\]]+)="([^"]*)"\]$/);
  if (attrMatch) return el.getAttribute(attrMatch[1]) === attrMatch[2];
  return el.tagName === s.toUpperCase();
}

function matchesSelector(el, selector) {
  for (const branch of String(selector).split(",")) {
    const parts = branch.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1 && matchesSingle(el, parts[0])) return true;
    if (parts.length === 2 && matchesSingle(el, parts[1])) {
      let p = el.parentNode;
      while (p) {
        if (matchesSingle(p, parts[0])) return true;
        p = p.parentNode;
      }
    }
  }
  return false;
}

function queryAll(root, selector, acc = []) {
  for (const child of root.children || []) {
    if (matchesSelector(child, selector)) acc.push(child);
    queryAll(child, selector, acc);
  }
  return acc;
}

function createHarness(options = {}) {
  const head = createMockElement("head");
  const body = createMockElement("body");
  const popupContainer = createMockElement("ytmusic-popup-container");
  const dropdown = createMockElement("tp-yt-iron-dropdown");
  dropdown.closed = false;
  dropdown.close = () => {
    dropdown.closed = true;
  };
  const menu = createMockElement("ytmusic-menu-popup-renderer");
  const listbox = createMockElement("tp-yt-paper-listbox", "items");
  menu.appendChild(listbox);
  dropdown.appendChild(menu);
  popupContainer.appendChild(dropdown);
  body.appendChild(popupContainer);

  const docListeners = new Map();
  const clipboardWrites = [];
  const toasts = [];
  const features = new Map();
  let nextTimerId = 1;
  const timeouts = new Map();

  const runtime = {
    register(name, def) {
      features.set(name, def);
    },
  };

  const doc = {
    head,
    body,
    documentElement: createMockElement("html"),
    createElement(tag) {
      return createMockElement(tag);
    },
    createElementNS(_ns, tag) {
      return createMockElement(tag);
    },
    getElementById(id) {
      return queryAll(head, `#${id}`)[0] || queryAll(body, `#${id}`)[0] || null;
    },
    querySelector(sel) {
      return queryAll(body, sel)[0] || queryAll(head, sel)[0] || null;
    },
    querySelectorAll(sel) {
      return [...queryAll(body, sel), ...queryAll(head, sel)];
    },
    addEventListener(evt, fn) {
      if (!docListeners.has(evt)) docListeners.set(evt, []);
      docListeners.get(evt).push(fn);
    },
  };

  const context = {
    Date,
    navigator: {
      mediaSession: options.mediaSession || {},
      clipboard: {
        writeText(value) {
          clipboardWrites.push(value);
          return Promise.resolve();
        },
      },
    },
    location: { hostname: options.hostname ?? "music.youtube.com" },
    document: doc,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setTimeout(fn, delay = 0) {
      const id = nextTimerId++;
      timeouts.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    window: null,
  };

  context.window = {
    __ytmFeatures: runtime,
    __ytmUi: {
      toast(msg, opts) {
        toasts.push({ msg, opts });
      },
    },
    requestAnimationFrame(fn) {
      fn();
    },
  };

  vm.runInNewContext(probeSource, context);
  const reg = features.get("replace_download_menu");
  if (reg && options.autoStart !== false) reg.start();

  return {
    body,
    dropdown,
    menu,
    listbox,
    runtime,
    reg,
    clipboardWrites,
    toasts,
    emitDoc(evt, target) {
      for (const fn of docListeners.get(evt) || []) {
        fn({ type: evt, key: evt === "keydown" ? "Enter" : undefined, target, preventDefault() {}, stopPropagation() {} });
      }
    },
  };
}

test("hides download item and inserts copy-track button copying clicked queue item", async () => {
  const h = createHarness({
    mediaSession: { metadata: { title: "Playing Other Song", artist: "Other Artist" } },
  });

  // Queue item with Polymer data + menu trigger button
  const queueItem = createMockElement("ytmusic-player-queue-item");
  queueItem.data = {
    playlistPanelVideoRenderer: {
      title: { runs: [{ text: "На дне пучины" }] },
      longBylineText: {
        runs: [
          {
            text: "Nagart",
            navigationEndpoint: {
              browseEndpoint: {
                browseEndpointContextSupportedConfigs: {
                  browseEndpointContextMusicConfig: { pageType: "MUSIC_PAGE_TYPE_ARTIST" },
                },
              },
            },
          },
          { text: " • " },
          { text: "3:42" },
        ],
      },
    },
  };
  const triggerBtn = createMockElement("button", "dots");
  queueItem.appendChild(triggerBtn);
  h.body.appendChild(queueItem);

  const shareItem = createMockElement("ytmusic-menu-navigation-item-renderer");
  const downloadItem = createMockElement("ytmusic-menu-service-item-download-renderer");
  const playlistItem = createMockElement("ytmusic-menu-navigation-item-renderer");
  h.listbox.append(shareItem, downloadItem, playlistItem);

  h.dropdown.positionTarget = triggerBtn;
  h.runtime.replaceDownloadMenu.syncAllMenus();

  assert.equal(downloadItem.getAttribute("data-ytm-hidden-download"), "1");
  assert.equal(downloadItem.getAttribute("hidden"), "");
  assert.equal(downloadItem.style.getPropertyValue("display"), "none");
  assert.ok(probeSource.includes("#items > [${HIDDEN_DOWNLOAD_ATTR}=\"1\"]"));

  const copyBtn = h.listbox.children.find((el) => el.getAttribute("data-ytm-copy-track-item") === "1");
  assert.ok(copyBtn, "copy menu item must be inserted");
  assert.equal(copyBtn.nextSibling, downloadItem, "copy item must take download item's exact slot");
  assert.equal(copyBtn.querySelector(".ytm-copy-label").textContent, "Скопировать название трека");

  copyBtn.dispatchEvent({ type: "click" });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(h.clipboardWrites[0], "Nagart - На дне пучины");
  assert.equal(h.dropdown.closed, true);
  assert.equal(h.toasts[0]?.msg, "Скопировано: Nagart - На дне пучины");
});

test("detects text-based download item in playlists, skips noise labels, and restores on stop", async () => {
  const h = createHarness();

  const row = createMockElement("ytmusic-responsive-list-item-renderer");
  const titleEl = createMockElement("yt-formatted-string", "", "title");
  titleEl.textContent = "I Bet on Losing Dogs";
  const bylineEl = createMockElement("yt-formatted-string", "", "byline");
  bylineEl.textContent = "Песня • Mitski • 2:50 • 12M plays";
  row.append(titleEl, bylineEl);
  h.body.appendChild(row);

  const textDownload = createMockElement("ytmusic-menu-service-item-renderer");
  const label = createMockElement("yt-formatted-string");
  label.textContent = "Download";
  textDownload.appendChild(label);
  h.listbox.appendChild(textDownload);

  h.emitDoc("pointerdown", titleEl);
  h.runtime.replaceDownloadMenu.syncAllMenus();

  const copyBtn = h.listbox.children.find((el) => el.getAttribute("data-ytm-copy-track-item") === "1");
  assert.ok(copyBtn);
  copyBtn.dispatchEvent({ type: "click" });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(h.clipboardWrites[0], "Mitski - I Bet on Losing Dogs");

  // Stopping feature cleanly restores original Download item
  h.reg.stop();
  assert.equal(textDownload.getAttribute("data-ytm-hidden-download"), null);
  assert.equal(textDownload.getAttribute("hidden"), null);
  assert.equal(h.listbox.children.find((el) => el.getAttribute("data-ytm-copy-track-item") === "1"), undefined);
});

test("avoids duplicating artist when track title already starts with artist prefix", () => {
  const h = createHarness({ hostname: "music.youtube.com" });
  const text = h.runtime.replaceDownloadMenu.formatTrackCopyText({
    artist: "Nagart",
    title: "Nagart - Звон монет",
  });
  assert.equal(text, "Nagart - Звон монет");
});

test("repeated syncAllMenus performs zero redundant DOM writes to prevent 60fps observer loops", () => {
  const h = createHarness({
    mediaSession: { metadata: { title: "Старое кино", artist: "Перемотка" } },
  });
  const dl = createMockElement("ytmusic-menu-service-item-download-renderer");
  h.listbox.appendChild(dl);

  h.runtime.replaceDownloadMenu.syncAllMenus();

  const copyBtn = h.listbox.children.find((el) => el.getAttribute("data-ytm-copy-track-item") === "1");
  assert.ok(copyBtn);
  const labelSpan = copyBtn.children.find((c) => c.className === "ytm-copy-label");
  assert.ok(labelSpan);

  let mutations = 0;
  const origSetAttr = dl.setAttribute.bind(dl);
  dl.setAttribute = (...args) => { mutations += 1; return origSetAttr(...args); };
  const origCopySetAttr = copyBtn.setAttribute.bind(copyBtn);
  copyBtn.setAttribute = (...args) => { mutations += 1; return origCopySetAttr(...args); };
  const origInsert = h.listbox.insertBefore.bind(h.listbox);
  h.listbox.insertBefore = (...args) => { mutations += 1; return origInsert(...args); };
  let labelWrites = 0;
  let curText = labelSpan.textContent;
  Object.defineProperty(labelSpan, "textContent", {
    get() { return curText; },
    set(v) { labelWrites += 1; curText = v; },
  });

  h.runtime.replaceDownloadMenu.syncAllMenus();
  h.runtime.replaceDownloadMenu.syncAllMenus();
  assert.equal(mutations, 0);
  assert.equal(labelWrites, 0);
});
