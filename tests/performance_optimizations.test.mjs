import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const ambientSource = await readFile(new URL("../src-tauri/src/ambient_mode_probe.js", import.meta.url), "utf8");
const settingsSource = await readFile(new URL("../src-tauri/src/settings_probe.js", import.meta.url), "utf8");
const transferSource = await readFile(new URL("../src-tauri/src/spotify_transfer_probe.js", import.meta.url), "utf8");
const playbackSource = await readFile(new URL("../src-tauri/src/playback_speed_probe.js", import.meta.url), "utf8");
const titlebarSource = await readFile(new URL("../src-tauri/src/cyber_titlebar_probe.js", import.meta.url), "utf8");
const lyricsSource = await readFile(new URL("../src-tauri/src/synced_lyrics_probe.js", import.meta.url), "utf8");
const featureSource = await readFile(new URL("../src-tauri/src/feature_probe.js", import.meta.url), "utf8");

function makeNode(tagName, id = "", className = "") {
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const node = {
    tagName: tagName.toUpperCase(),
    id,
    className,
    style: { setProperty() {} },
    dataset: {},
    children,
    parentNode: null,
    isConnected: true,
    src: "",
    textContent: "",
    innerHTML: "",
    get firstChild() {
      return children[0] || null;
    },
    get firstElementChild() {
      return children[0] || null;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 40, bottom: 40, width: 40, height: 40 }),
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "id") node.id = String(v);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains: (cls) => String(node.className || "").split(/\s+/).includes(cls),
    },
    append(...items) {
      for (const child of items) {
        if (child && typeof child === "object") child.parentNode = node;
        children.push(child);
      }
    },
    replaceChildren(...items) {
      children.length = 0;
      for (const child of items) {
        if (child && typeof child === "object") child.parentNode = node;
        children.push(child);
      }
    },
    appendChild(child) {
      child.parentNode = node;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = node;
      const idx = children.indexOf(ref);
      if (idx >= 0) children.splice(idx, 0, child);
      else children.unshift(child);
      return child;
    },
    prepend(child) {
      child.parentNode = node;
      children.unshift(child);
    },
    remove() {
      if (node.parentNode) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx >= 0) node.parentNode.children.splice(idx, 1);
      }
    },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
  };
  return node;
}

test("ambient mode pauses interval and cover observer while hidden and resumes when visible", () => {
  const docListeners = new Map();
  const intervals = [];
  const observers = [];
  let hidden = false;

  const songImage = makeNode("div", "song-image");
  const shadow = makeNode("yt-img-shadow");
  const coverImg = makeNode("img");
  coverImg.src = "https://lh3.googleusercontent.com/cover=w120-h120-l90-rj";
  shadow.appendChild(coverImg);
  songImage.appendChild(shadow);
  songImage.querySelector = (sel) => (sel.includes("img") ? coverImg : null);

  const layout = makeNode("ytmusic-app-layout", "layout");
  layout.setAttribute("player-page-open", "");

  let nextTimerId = 1;
  let registeredFeature = null;
  const ctx = {
    location: { hostname: "music.youtube.com" },
    URL: { createObjectURL: () => "", revokeObjectURL() {} },
    Image: undefined,
    setInterval(cb, ms) {
      const entry = { id: nextTimerId++, cb, ms, cleared: false };
      intervals.push(entry);
      return entry;
    },
    clearInterval(entry) {
      if (entry) entry.cleared = true;
    },
    MutationObserver: class {
      constructor(cb) {
        this.cb = cb;
        this.disconnected = 0;
        this.targets = [];
        observers.push(this);
      }
      observe(target) {
        this.targets.push(target);
      }
      disconnect() {
        this.disconnected += 1;
      }
    },
    __ytmFeatures: {
      register(_name, impl) {
        registeredFeature = impl;
      },
    },
    document: {
      get hidden() {
        return hidden;
      },
      head: makeNode("head"),
      body: makeNode("body"),
      documentElement: makeNode("html"),
      getElementById: () => null,
      createElement: (tag) => makeNode(tag),
      querySelector(sel) {
        if (sel.includes("#layout")) return layout;
        if (sel === "#song-image") return songImage;
        return null;
      },
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      removeEventListener() {},
    },
    addEventListener() {},
    removeEventListener() {},
  };
  ctx.window = ctx;
  vm.runInNewContext(ambientSource, ctx);

  registeredFeature.start();
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 15000);
  assert.equal(intervals[0].cleared, false);
  assert.equal(observers.length, 2);

  hidden = true;
  for (const fn of docListeners.get("visibilitychange") || []) fn();
  assert.equal(intervals[0].cleared, true, "ambient interval must stop when hidden");
  assert.equal(observers[1].disconnected, 1, "ambient cover observer must disconnect when hidden");

  hidden = false;
  for (const fn of docListeners.get("visibilitychange") || []) fn();
  assert.equal(intervals.length, 2, "ambient interval must restart when visible again");
  assert.equal(intervals[1].cleared, false);

  registeredFeature.stop();
});

test("settings and transfer header installers stop polling and observing as soon as buttons mount", () => {
  const navBar = makeNode("ytmusic-nav-bar");
  const left = makeNode("div", "left-content");
  left.appendChild(makeNode("ytmusic-logo", "logo"));
  const right = makeNode("div", "right-content");
  navBar.appendChild(left);
  navBar.appendChild(right);

  const settingsIntervals = [];
  const settingsObservers = [];
  const settingsDoc = {
    readyState: "complete",
    head: makeNode("head"),
    body: makeNode("body"),
    documentElement: makeNode("html"),
    createElement: (tag) => makeNode(tag),
    getElementById(id) {
      return right.children.find((c) => c.id === id) || null;
    },
    querySelector(sel) {
      if (sel.includes("#right-content")) return right;
      if (sel === "ytmusic-nav-bar") return navBar;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const settingsCtx = {
    location: { hostname: "music.youtube.com" },
    document: settingsDoc,
    localStorage: { getItem: () => null, setItem() {} },
    setInterval(cb) {
      const entry = { cb, cleared: false };
      settingsIntervals.push(entry);
      return entry;
    },
    clearInterval(entry) {
      if (entry) entry.cleared = true;
    },
    setTimeout: () => 1,
    clearTimeout() {},
    addEventListener() {},
    MutationObserver: class {
      constructor() {
        this.disconnected = 0;
        this.observed = 0;
        settingsObservers.push(this);
      }
      observe() {
        this.observed += 1;
      }
      disconnect() {
        this.disconnected += 1;
      }
    },
  };
  settingsCtx.window = settingsCtx;
  vm.runInNewContext(settingsSource, settingsCtx);

  assert.ok(right.children.some((c) => c.id === "ytm-header-settings-btn"));
  assert.equal(settingsIntervals.length, 0, "settings installer skips starting 500ms interval when button mounts immediately");
  assert.equal(settingsObservers[0].observed, 0, "settings observer does not stay active when mounted");

  const transferNav = makeNode("ytmusic-nav-bar");
  transferNav.querySelector = () => null;
  const transferObservers = [];
  const transferCtx = {
    Date,
    console,
    location: { hostname: "music.youtube.com" },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    addEventListener() {},
    MutationObserver: class {
      constructor() {
        this.observed = 0;
        this.disconnected = 0;
        transferObservers.push(this);
      }
      observe() {
        this.observed += 1;
      }
      disconnect() {
        this.disconnected += 1;
      }
    },
    document: {
      readyState: "complete",
      head: makeNode("head"),
      body: makeNode("body"),
      documentElement: makeNode("html"),
      createElement: (tag) => makeNode(tag),
      getElementById(id) {
        return transferNav.children.find((c) => c.id === id) || null;
      },
      querySelector(sel) {
        if (sel.includes("ytmusic-nav-bar")) return transferNav;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener() {},
    },
  };
  transferCtx.window = transferCtx;
  vm.runInNewContext(transferSource, transferCtx);
  assert.ok(transferNav.children.some((c) => c.id === "ytm-spotify-transfer-btn"));
  assert.equal(transferObservers[0].observed, 0, "transfer nav observer does not start once button is already mounted");
});

test("playback speed fallback interval skips DOM and media polling when document is hidden", () => {
  let mediaReads = 0;
  let hidden = true;
  const intervals = [];
  const media = {
    playbackRate: 1,
    addEventListener() {},
    removeEventListener() {},
  };
  let feature = null;
  const ctx = {
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    localStorage: { getItem: () => null, setItem() {} },
    setInterval(cb, ms) {
      const e = { cb, ms, cleared: false };
      intervals.push(e);
      return e;
    },
    clearInterval(e) {
      if (e) e.cleared = true;
    },
    __ytmFeatures: {
      media() {
        mediaReads += 1;
        return media;
      },
      register(_name, impl) {
        feature = impl;
      },
    },
    document: {
      get hidden() {
        return hidden;
      },
      documentElement: makeNode("html"),
      createElement: (tag) => makeNode(tag),
      querySelector: () => null,
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(playbackSource, ctx);
  feature.start({ playback_rate: 1.25 });

  const readsAfterStart = mediaReads;
  const poll = intervals.find((e) => !e.cleared);
  assert.equal(poll.ms, 8000);
  poll.cb();
  assert.equal(mediaReads, readsAfterStart, "hidden poll tick must not query media");

  hidden = false;
  poll.cb();
  assert.equal(mediaReads, readsAfterStart + 1, "visible poll tick runs normal check");
  feature.stop();
});

test("titlebar boot observers avoid document-wide subtree watch when ytmusic-app exists and skip redundant chip attributes", () => {
  const obsRecords = [];
  const ytApp = makeNode("ytmusic-app");
  const head = makeNode("head");
  const body = makeNode("body");
  body.appendChild(ytApp);

  const ctx = {
    Date,
    URL,
    navigator: {},
    location: { hostname: "music.youtube.com" },
    screen: { availWidth: 1920, availHeight: 1080 },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    MutationObserver: class {
      constructor() {
        this.calls = [];
        obsRecords.push(this);
      }
      observe(target, opts) {
        this.calls.push({ target, opts });
      }
      disconnect() {}
    },
    document: {
      readyState: "complete",
      hidden: false,
      title: "YouTube Music",
      head,
      body,
      documentElement: makeNode("html"),
      createElement: (tag) => makeNode(tag),
      getElementById: () => null,
      querySelector(sel) {
        if (sel === "ytmusic-app") return ytApp;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener() {},
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(titlebarSource, ctx);

  assert.ok(obsRecords.length >= 2);
  for (const obs of obsRecords) {
    for (const call of obs.calls) {
      assert.equal(call.target, ytApp, "boot observers must narrow to ytmusic-app when available");
      assert.equal(call.opts.subtree, false, "ytmusic-app boot observer must use subtree: false");
    }
  }

  let attrWrites = 0;
  const steering = makeNode("ytmusic-chip-cloud-renderer", "steering-chips");
  const chips = makeNode("iron-selector", "chips");
  const prevSet = chips.setAttribute.bind(chips);
  chips.setAttribute = (k, v) => {
    attrWrites += 1;
    prevSet(k, v);
  };
  chips.scrollLeft = 0;
  chips.clientWidth = 200;
  chips.scrollWidth = 600;
  steering.appendChild(chips);
  steering.querySelector = (sel) => {
    if (sel === "#chips") return chips;
    if (sel === ".ytm-chips-prev") return steering.children.find((c) => c.className.includes("ytm-chips-prev")) || null;
    if (sel === ".ytm-chips-next") return steering.children.find((c) => c.className.includes("ytm-chips-next")) || null;
    return null;
  };

  assert.equal(ctx.__ytmSyncSteeringChips(steering), true);
  assert.equal(attrWrites, 1);
  assert.equal(ctx.__ytmSyncSteeringChips(steering), true);
  assert.equal(attrWrites, 1, "unchanged chip fade state must not rewrite DOM attributes");
});

test("ambient mode stops interval when player-page-open closes and resumes on reopen", () => {
  const layout = makeNode("ytmusic-app-layout", "layout");
  layout.setAttribute("player-page-open", "");
  const songImage = makeNode("div", "song-image");
  const coverImg = makeNode("img");
  coverImg.src = "https://lh3.googleusercontent.com/art=w120-h120-l90-rj";
  songImage.querySelector = (sel) => (sel.includes("img") ? coverImg : null);

  let layoutObserver = null;
  const intervals = [];
  let feature = null;
  const ctx = {
    location: { hostname: "music.youtube.com" },
    URL: { createObjectURL: () => "", revokeObjectURL() {} },
    Image: undefined,
    setInterval(cb, ms) {
      const e = { cb, ms, cleared: false };
      intervals.push(e);
      return e;
    },
    clearInterval(e) {
      if (e) e.cleared = true;
    },
    MutationObserver: class {
      constructor(cb) {
        this.cb = cb;
      }
      observe(target) {
        if (target === layout) layoutObserver = this;
      }
      disconnect() {}
    },
    __ytmFeatures: {
      register(_name, impl) {
        feature = impl;
      },
    },
    document: {
      hidden: false,
      head: makeNode("head"),
      body: makeNode("body"),
      documentElement: makeNode("html"),
      getElementById: () => null,
      createElement: (tag) => makeNode(tag),
      querySelector(sel) {
        if (sel.includes("#layout")) return layout;
        if (sel === "#song-image") return songImage;
        return null;
      },
      addEventListener() {},
      removeEventListener() {},
    },
    addEventListener() {},
    removeEventListener() {},
  };
  ctx.window = ctx;
  vm.runInNewContext(ambientSource, ctx);

  feature.start();
  assert.ok(layoutObserver, "must watch layout player-page-open attribute");
  assert.equal(intervals[0].cleared, false);

  layout.removeAttribute("player-page-open");
  layoutObserver.cb();
  assert.equal(intervals[0].cleared, true, "ambient interval must stop when player page closes");

  layout.setAttribute("player-page-open", "");
  layoutObserver.cb();
  assert.equal(intervals.length, 2, "ambient interval must resume when player page reopens");
  assert.equal(intervals[1].cleared, false);
  feature.stop();
});

test("synced lyrics marks inactive when player-page is closed and skips fetching until Lyrics tab activates", async () => {
  const layout = makeNode("ytmusic-app-layout", "layout");
  const upNextTab = makeNode("tp-yt-paper-tab");
  upNextTab.textContent = "Далее";
  upNextTab.setAttribute("aria-selected", "true");
  const lyricsTab = makeNode("tp-yt-paper-tab");
  lyricsTab.textContent = "Текст";
  lyricsTab.setAttribute("aria-selected", "false");
  const docEl = makeNode("html");
  const body = makeNode("body");
  const head = makeNode("head");

  const lyricsCalls = [];
  let plugin = null;
  let tabsObserver = null;

  const ctx = {
    console,
    Date,
    URL,
    URLSearchParams,
    AbortController: globalThis.AbortController,
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame(fn) { fn?.(); return 1; },
    cancelAnimationFrame() {},
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: () => 1,
    clearTimeout() {},
    MutationObserver: class {
      constructor(cb) { this.cb = cb; }
      observe(target) {
        if (target?.id === "tabsContent" || target === layout) tabsObserver = this;
      }
      disconnect() {}
    },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } },
    location: { hostname: "music.youtube.com", href: "https://music.youtube.com/watch?v=testVid1" },
    navigator: { mediaSession: { metadata: { title: "Song", artist: "Artist" } } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    __ytmFeatures: {
      config: { lyrics_precise_timing: true, lyrics_auto_sync: true, lyrics_line_effect: "fancy" },
      media: () => null,
      register(_n, p) { plugin = p; },
      lyrics: async (q) => {
        lyricsCalls.push(q);
        return { ok: true, body: "" };
      },
    },
    document: {
      hidden: false,
      head,
      body,
      documentElement: docEl,
      getElementById: () => null,
      createElement: (tag) => makeNode(tag),
      querySelector(sel) {
        if (sel.includes("#layout")) return layout;
        if (sel.includes("#tabsContent") && sel.includes("nth-of-type")) return lyricsTab;
        if (sel.includes("ytmusic-player-bar .title")) return Object.assign(makeNode("yt-formatted-string"), { textContent: "Song" });
        if (sel.includes("ytmusic-player-bar .byline")) return Object.assign(makeNode("yt-formatted-string"), { textContent: "Artist" });
        return null;
      },
      querySelectorAll(sel) {
        if (sel.includes("tp-yt-paper-tab")) return [upNextTab, lyricsTab];
        return [];
      },
      addEventListener() {},
      removeEventListener() {},
    },
    addEventListener() {},
    removeEventListener() {},
  };
  ctx.window = ctx;
  vm.runInNewContext(lyricsSource, ctx);

  // Even if Lyrics tab header looks selected internally, collapsed player-page must report inactive
  lyricsTab.setAttribute("aria-selected", "true");
  upNextTab.setAttribute("aria-selected", "false");
  plugin.start();
  assert.equal(docEl.dataset.ytmLyricsTabActive, "false");
  assert.equal(lyricsCalls.length, 0, "must not fetch lyrics while player page is closed / inactive");

  // Switching to player-page-open with Lyrics active immediately triggers the deferred lookup
  layout.setAttribute("player-page-open", "");
  assert.ok(tabsObserver);
  tabsObserver.cb();
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(docEl.dataset.ytmLyricsTabActive, "true");
  assert.equal(lyricsCalls.length, 1, "must fetch lyrics once Lyrics tab is visible and selected");
  plugin.stop();
});

test("steering chips observer narrows strictly to chip strip rather than observing all side-panel mutations", () => {
  const sidePanel = makeNode("div", "side-panel");
  const steering = makeNode("ytmusic-chip-cloud-renderer", "steering-chips");
  const chips = makeNode("iron-selector", "chips");
  chips.scrollLeft = 0;
  chips.clientWidth = 240;
  chips.scrollWidth = 520;
  steering.appendChild(chips);
  steering.querySelector = (sel) => (sel === "#chips" ? chips : null);
  sidePanel.appendChild(steering);
  sidePanel.querySelector = (sel) => (sel.includes("#steering-chips") ? steering : null);

  const observedTargets = [];
  const ctx = {
    Date,
    URL,
    navigator: {},
    location: { hostname: "music.youtube.com" },
    screen: { availWidth: 1920, availHeight: 1080 },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    MutationObserver: class {
      observe(target, opts) {
        observedTargets.push({ target, opts });
      }
      disconnect() {}
    },
    document: {
      readyState: "complete",
      hidden: false,
      title: "YouTube Music",
      head: makeNode("head"),
      body: makeNode("body"),
      documentElement: makeNode("html"),
      createElement: (tag) => makeNode(tag),
      getElementById: () => null,
      querySelector(sel) {
        if (sel.includes("#side-panel")) return sidePanel;
        if (sel.includes("#steering-chips")) return steering;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener() {},
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(titlebarSource, ctx);

  assert.ok(observedTargets.some((o) => o.target === chips && o.opts.subtree === false));
  assert.equal(
    observedTargets.some((o) => o.target === sidePanel && o.opts.subtree === true),
    false,
    "must never observe entire #side-panel subtree when #steering-chips exists",
  );
});

test("feature_probe attaches mousemove only during active text selection drag and deduplicates closest per root", () => {
  const activeListeners = new Map();
  const rootNode = { host: null };
  let ancestorClosestCalls = 0;
  const backgroundAncestor = {
    tagName: "BODY",
    getRootNode: () => rootNode,
    closest() {
      ancestorClosestCalls += 1;
      return null;
    },
  };
  const textTarget = {
    tagName: "SPAN",
    getRootNode: () => rootNode,
    closest(sel) {
      return sel.includes("ytmusic-responsive-list-item-renderer") ? backgroundAncestor : null;
    },
  };
  const outerMiss = {
    tagName: "DIV",
    getRootNode: () => rootNode,
    closest: () => null,
  };

  const ctx = {
    console,
    Date,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    addEventListener() {},
    getSelection: () => "",
    document: {
      readyState: "complete",
      title: "YouTube Music",
      head: makeNode("head"),
      documentElement: makeNode("html"),
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: (tag) => makeNode(tag),
      addEventListener(type, fn) {
        activeListeners.set(type, fn);
      },
      removeEventListener(type, fn) {
        if (activeListeners.get(type) === fn) activeListeners.delete(type);
      },
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(featureSource, ctx);

  assert.equal(activeListeners.has("mousemove"), false, "mousemove must not stay attached while idle");

  // Background path with multiple elements in same root only queries closest once
  activeListeners.get("mousedown")({
    button: 0,
    composedPath: () => [outerMiss, backgroundAncestor],
  });
  assert.equal(ancestorClosestCalls, 0);
  assert.equal(activeListeners.has("mousemove"), false);

  // Allowed text target mounts mousemove for drag and unmounts on mouseup
  activeListeners.get("mousedown")({
    button: 0,
    clientX: 10,
    clientY: 10,
    composedPath: () => [textTarget, backgroundAncestor],
  });
  assert.equal(activeListeners.has("mousemove"), true);
  activeListeners.get("mouseup")({});
  assert.equal(activeListeners.has("mousemove"), false);
});

test("cyber_titlebar_probe avoids duplicate track-theme queries on ytm-track-change", () => {
  const winListeners = new Map();
  const queriedSelectors = [];
  const songImg = { src: "https://lh3.googleusercontent.com/cover=w120-h120-l90-rj" };

  const doc = {
    readyState: "complete",
    hidden: false,
    title: "YouTube Music",
    head: makeNode("head"),
    body: makeNode("body"),
    documentElement: makeNode("html"),
    createElement: (tag) => makeNode(tag),
    getElementById: () => makeNode("div", "liebe-titlebar"),
    querySelector(sel) {
      queriedSelectors.push(sel);
      if (sel.includes("#song-image")) return songImg;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const ctx = {
    console,
    Date,
    Map,
    Image: class {
      set src(_) {}
    },
    navigator: { mediaSession: { metadata: { title: "Track", artist: "Artist" } } },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    requestAnimationFrame: () => 1,
    document: doc,
    chrome: {
      webview: {
        postMessage() {},
      },
    },
    addEventListener(type, fn) {
      winListeners.set(type, fn);
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(titlebarSource, ctx);

  queriedSelectors.length = 0;
  winListeners.get("ytm-track-change")?.({
    detail: { cover_url: "https://lh3.googleusercontent.com/cover2=w120-h120-l90-rj" },
  });

  const coverQueries = queriedSelectors.filter((s) => s.includes("#song-image"));
  const barQueries = queriedSelectors.filter((s) => s.includes("ytmusic-player-bar"));
  assert.equal(coverQueries.length, 1, "ytm-track-change must sync cover once, not twice");
  assert.equal(barQueries.length, 0, "must skip player-bar fallback query when #song-image resolves");
});
