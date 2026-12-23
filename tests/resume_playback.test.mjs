import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const probeSource = await readFile(
  new URL("../src-tauri/src/resume_playback_probe.js", import.meta.url),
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
    style: {},
    children,
    attributes,
    parentNode: null,
    textContent: "",
    title: "",
    src: "",
    alt: "",
    type: "",
    _paused: true,
    _ended: false,
    _currentTime: 0,
    _duration: 0,
    readyState: 0,
    isConnected: true,
    get paused() {
      return this._paused;
    },
    set paused(v) {
      this._paused = Boolean(v);
    },
    get ended() {
      return this._ended;
    },
    set ended(v) {
      this._ended = Boolean(v);
    },
    get currentTime() {
      return this._currentTime;
    },
    set currentTime(v) {
      this._currentTime = Number(v);
    },
    get duration() {
      return this._duration;
    },
    set duration(v) {
      this._duration = Number(v);
    },
    get firstChild() {
      return children[0] || null;
    },
    setAttribute(name, val) {
      attributes.set(name, String(val));
      if (name === "id") this.id = String(val);
    },
    getAttribute(name) {
      if (name === "src") return this.src || null;
      return attributes.get(name) ?? null;
    },
    classList: {
      add(cls) {
        classes.add(cls);
        elem.className = Array.from(classes).join(" ");
      },
      remove(cls) {
        classes.delete(cls);
        elem.className = Array.from(classes).join(" ");
      },
      contains(cls) {
        return classes.has(cls);
      },
    },
    append(...nodes) {
      for (const node of nodes) elem.appendChild(node);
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
      const list = listeners.get(evt.type) || [];
      for (const fn of list.slice()) {
        fn({ preventDefault() {}, stopPropagation() {}, ...evt });
      }
    },
    querySelector(selector) {
      return findBySelector(elem, selector);
    },
  };

  return elem;
}

function matchesSimple(el, sel) {
  const elClasses = new Set(String(el.className || "").split(/\s+/).filter(Boolean));
  for (const part of String(sel).split(",").map((s) => s.trim()).filter(Boolean)) {
    if (part.startsWith("#") && el.id === part.slice(1)) return true;
    if (part.startsWith(".") && (elClasses.has(part.slice(1)) || el.classList?.contains?.(part.slice(1)))) return true;
    if (!part.startsWith("#") && !part.startsWith(".") && el.tagName === part.toUpperCase()) return true;
  }
  return false;
}

function findBySelector(root, selector) {
  if (!root || !Array.isArray(root.children)) return null;
  for (const child of root.children) {
    if (matchesSimple(child, selector)) return child;
    const nested = findBySelector(child, selector);
    if (nested) return nested;
  }
  return null;
}

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    raw: map,
  };
}

function createHarness(options = {}) {
  const head = createMockElement("head");
  const body = createMockElement("body");
  const navBar = createMockElement("ytmusic-nav-bar");
  const rightContent = createMockElement("div", "right-content");
  const settingsBtn = createMockElement("ytmusic-settings-button");
  rightContent.appendChild(settingsBtn);
  navBar.appendChild(rightContent);
  body.appendChild(navBar);

  const player = createMockElement("div", "movie_player", "html5-video-player");
  player.getVideoData = () => options.videoData || {};
  player.getPlaylistId = () => options.playlistId || "";
  body.appendChild(player);

  const media = createMockElement("video");
  media._paused = options.paused ?? true;
  media._currentTime = options.currentTime ?? 0;
  media._duration = options.duration ?? 0;
  media.readyState = options.readyState ?? 0;
  media.playCalls = 0;
  media.play = () => {
    media.playCalls += 1;
    media._paused = false;
    return Promise.resolve();
  };

  const docListeners = new Map();
  const winListeners = new Map();
  let nextTimerId = 1;
  const timeouts = new Map();
  const intervals = new Map();
  const toasts = [];
  let navigatedTo = null;
  let nowMs = options.nowMs || 1_795_900_000_000;

  const doc = {
    readyState: "complete",
    hidden: false,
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
      if (id === "movie_player") return player;
      return findBySelector(body, `#${id}`) || findBySelector(head, `#${id}`);
    },
    querySelector(selector) {
      if (selector.includes("#right-content")) return rightContent;
      if (selector.includes("video")) return media;
      for (const sel of selector.split(",")) {
        const hit = findBySelector(body, sel.trim());
        if (hit) return hit;
      }
      return null;
    },
    addEventListener(evt, fn) {
      if (!docListeners.has(evt)) docListeners.set(evt, []);
      docListeners.get(evt).push(fn);
    },
  };

  const localStorage = createStorage(options.localStorage || {});
  const sessionStorage = createStorage(options.sessionStorage || {});

  const features = new Map();
  const runtime = {
    media: () => media,
    register(name, def) {
      features.set(name, def);
    },
  };

  const locationObj = {
    hostname: options.hostname ?? "music.youtube.com",
    origin: "https://music.youtube.com",
    pathname: options.pathname ?? "/",
    href: options.href ?? "https://music.youtube.com/",
    assign(target) {
      navigatedTo = target;
    },
  };

  const FakeDate = class extends Date {
    static now() {
      return nowMs;
    }
  };

  const context = {
    Date: FakeDate,
    URL,
    navigator: {
      mediaSession: options.metadata ? { metadata: options.metadata } : {},
    },
    location: locationObj,
    document: doc,
    localStorage,
    sessionStorage,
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
    setInterval(fn, delay = 0) {
      const id = nextTimerId++;
      intervals.set(id, { fn, delay });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    addEventListener(evt, fn) {
      if (!winListeners.has(evt)) winListeners.set(evt, []);
      winListeners.get(evt).push(fn);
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
    addEventListener: context.addEventListener,
    setTimeout: context.setTimeout,
    clearTimeout: context.clearTimeout,
    setInterval: context.setInterval,
    clearInterval: context.clearInterval,
  };

  vm.runInNewContext(probeSource, context);
  const registered = features.get("resume_playback");
  if (registered && options.autoStart !== false) {
    registered.start();
  }

  return {
    body,
    rightContent,
    player,
    media,
    runtime,
    registered,
    localStorage,
    sessionStorage,
    timeouts,
    intervals,
    toasts,
    get navigatedTo() {
      return navigatedTo;
    },
    setNow(next) {
      nowMs = next;
    },
    emitDoc(evt, detail = {}) {
      for (const fn of docListeners.get(evt) || []) fn({ type: evt, ...detail });
    },
    emitWin(evt, detail = {}) {
      for (const fn of winListeners.get(evt) || []) fn({ type: evt, ...detail });
    },
    runTimers(minDelay = 0) {
      for (const [id, entry] of Array.from(timeouts.entries())) {
        if (entry.delay >= minDelay) {
          timeouts.delete(id);
          entry.fn();
        }
      }
    },
  };
}

test("ignores non-YouTube Music hosts", () => {
  const h = createHarness({
    hostname: "accounts.google.com",
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "dQw4w9WgXcQ",
        title: "Never Gonna Give You Up",
        elapsed: 42,
      },
    },
  });
  assert.equal(h.registered, undefined);
  assert.equal(findBySelector(h.body, "#ytm-resume-toast"), null);
});

test("shows startup micro-notification and collapses into header pill on close or timeout", () => {
  const h = createHarness({
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "dQw4w9WgXcQ",
        listId: "PL12345",
        title: "Mitski — I Bet on Losing Dogs",
        artist: "Mitski",
        coverUrl: "https://lh3.googleusercontent.com/cover=w120-h120-rj",
        elapsed: 102,
        duration: 210,
        updatedAt: 1_795_899_000_000,
      },
    },
  });

  const toast = findBySelector(h.body, "#ytm-resume-toast");
  assert.ok(toast, "startup micro-notification must appear");
  assert.equal(findBySelector(toast, ".ytm-resume-kicker").textContent, "Остановились на · 1:42");
  assert.equal(findBySelector(h.rightContent, "#ytm-resume-header-btn"), null);

  const closeBtn = findBySelector(toast, ".ytm-resume-close");
  closeBtn.dispatchEvent({ type: "click" });
  h.runTimers(0);

  assert.equal(findBySelector(h.body, "#ytm-resume-toast"), null);
  const pill = findBySelector(h.rightContent, "#ytm-resume-header-btn");
  assert.ok(pill, "header mini-button must appear after closing toast");
  assert.equal(findBySelector(pill, ".ytm-resume-header-text").textContent, "Продолжить · 1:42");
});

test("auto-collapse timer moves micro-notification to header pill and pauses while hovered", () => {
  const h = createHarness({
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "dQw4w9WgXcQ",
        title: "Track One",
        elapsed: 65,
        updatedAt: 1_795_899_500_000,
      },
    },
  });

  const toast = findBySelector(h.body, "#ytm-resume-toast");
  assert.ok(toast);

  // Hover clears the collapse timeout
  toast.dispatchEvent({ type: "mouseenter" });
  assert.equal(h.timeouts.size, 0, "hovering should pause collapse countdown");

  // Leaving re-arms collapse timeout -> running timers collapses into header pill
  h.setNow(1_795_900_002_000);
  toast.dispatchEvent({ type: "mouseleave" });
  h.runTimers(1000);
  h.runTimers(0);

  assert.equal(findBySelector(h.body, "#ytm-resume-toast"), null);
  assert.ok(findBySelector(h.rightContent, "#ytm-resume-header-btn"));
});

test("rejects untrusted artwork URLs, invalid IDs, and expired sessions", () => {
  const expired = createHarness({
    nowMs: 1_800_000_000_000,
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "dQw4w9WgXcQ",
        title: "Old Song",
        elapsed: 10,
        updatedAt: 1_795_000_000_000, // > 30 days older? let's check exact delta: 5e9 ms (~57 days)
      },
    },
  });
  assert.equal(findBySelector(expired.body, "#ytm-resume-toast"), null);

  const sanitized = expired.runtime.resumePlayback.sanitizeSnapshot({
    videoId: "dQw4w9WgXcQ",
    listId: "bad list with spaces!",
    title: "Song <script>",
    coverUrl: "https://evil.example.com/art.jpg",
    elapsed: 199,
    duration: 200,
  });
  assert.equal(sanitized.listId, "");
  assert.equal(sanitized.coverUrl, "");
  assert.equal(sanitized.elapsed, 195, "near-end timestamp clamps safely back from track end");
});

test("clicking continue writes pending seek and navigates to watch URL with list and timestamp", () => {
  const h = createHarness({
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "fRyhqobl0sk",
        listId: "RDAMVMfRyhqobl0sk",
        title: "Holiday Song",
        elapsed: 84,
        duration: 240,
        updatedAt: 1_795_899_900_000,
      },
    },
  });

  const cta = findBySelector(h.body, ".ytm-resume-cta");
  assert.ok(cta);
  cta.dispatchEvent({ type: "click" });

  assert.equal(
    h.navigatedTo,
    "https://music.youtube.com/watch?v=fRyhqobl0sk&list=RDAMVMfRyhqobl0sk&t=84",
  );
  const pending = JSON.parse(h.sessionStorage.getItem("ytm_pending_resume_seek_v1"));
  assert.equal(pending.videoId, "fRyhqobl0sk");
  assert.equal(pending.targetTime, 84);
});

test("pending seek suppresses startup banner and restores exact playback position after load", () => {
  const h = createHarness({
    pathname: "/watch",
    href: "https://music.youtube.com/watch?v=fRyhqobl0sk&t=84",
    videoData: { video_id: "fRyhqobl0sk", title: "Holiday Song" },
    metadata: { title: "Holiday Song", artist: "Artist" },
    sessionStorage: {
      ytm_pending_resume_seek_v1: {
        videoId: "fRyhqobl0sk",
        targetTime: 84,
        title: "Holiday Song",
        expiresAt: 1_795_900_020_000,
      },
    },
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "fRyhqobl0sk",
        title: "Holiday Song",
        elapsed: 84,
        updatedAt: 1_795_899_990_000,
      },
    },
  });

  assert.equal(findBySelector(h.body, "#ytm-resume-toast"), null, "banner must not flash during pending seek");

  // Ad showing should wait cleanly
  h.player.classList.add("ad-showing");
  h.media.readyState = 4;
  h.media.duration = 240;
  h.emitDoc("canplay");
  assert.equal(h.media.currentTime, 0);

  // Ad finishes -> metadata/canplay applies exact seek and plays
  h.player.classList.remove("ad-showing");
  h.emitDoc("canplay");

  assert.equal(h.media.currentTime, 84);
  assert.equal(h.media.playCalls, 1);
  assert.equal(h.sessionStorage.getItem("ytm_pending_resume_seek_v1"), null);
  assert.equal(h.toasts[0]?.msg, "Продолжаем: Holiday Song");
});

test("new playback dismisses resume offer and saves active track while ignoring ads", () => {
  const h = createHarness({
    videoData: { video_id: "abc123def45", title: "Fresh Track", author: "Band" },
    playlistId: "PLxyz",
    metadata: {
      title: "Fresh Track",
      artist: "Band",
      artwork: [{ src: "https://lh3.googleusercontent.com/newart=w120-h120-rj", sizes: "120x120" }],
    },
    localStorage: {
      ytm_resume_playback_v1: {
        videoId: "dQw4w9WgXcQ",
        title: "Old Offer",
        elapsed: 33,
        updatedAt: 1_795_899_000_000,
      },
    },
  });

  assert.ok(findBySelector(h.body, "#ytm-resume-toast"));

  // Playing a new track dismisses offer and persists new snapshot
  h.media.paused = false;
  h.media.currentTime = 57;
  h.media.duration = 210;
  h.emitDoc("playing");
  h.runTimers(0);

  assert.equal(findBySelector(h.body, "#ytm-resume-toast"), null);
  assert.equal(findBySelector(h.rightContent, "#ytm-resume-header-btn"), null);

  const saved = JSON.parse(h.localStorage.getItem("ytm_resume_playback_v1"));
  assert.equal(saved.videoId, "abc123def45");
  assert.equal(saved.listId, "PLxyz");
  assert.equal(saved.title, "Fresh Track");
  assert.equal(saved.elapsed, 57);

  // Ad must never overwrite saved song
  h.player.classList.add("ad-showing");
  h.media.currentTime = 3;
  h.emitDoc("pause");
  const afterAd = JSON.parse(h.localStorage.getItem("ytm_resume_playback_v1"));
  assert.equal(afterAd.videoId, "abc123def45");
  assert.equal(afterAd.elapsed, 57);
});
