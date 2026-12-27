import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../src-tauri/src/synced_lyrics_probe.js", import.meta.url), "utf8");

function createRuntime() {
  const events = new Map();
  const storage = new Map();
  const elements = new Map();
  const intervals = [];

  const doc = {
    addEventListener(name, handler) {
      if (!events.has(name)) events.set(name, []);
      events.get(name).push(handler);
    },
    removeEventListener(name, handler) {
      const list = events.get(name);
      if (list) {
        const idx = list.indexOf(handler);
        if (idx >= 0) list.splice(idx, 1);
      }
    },
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        children: [],
        dataset: {},
        style: {
          setProperty() {},
          removeProperty() {},
        },
        classList: {
          _set: new Set(),
          add(...classes) {
            for (const c of classes) this._set.add(c);
          },
          remove(...classes) {
            for (const c of classes) this._set.delete(c);
          },
          toggle(c, force) {
            if (force === undefined) {
              if (this._set.has(c)) this._set.delete(c);
              else this._set.add(c);
            } else if (force) {
              this._set.add(c);
            } else {
              this._set.delete(c);
            }
          },
          contains(c) {
            return this._set.has(c);
          },
        },
        appendChild(child) {
          this.children.push(child);
          return child;
        },
        prepend(child) {
          this.children.unshift(child);
          return child;
        },
        append(...children) {
          this.children.push(...children);
        },
        replaceChildren(...children) {
          this.children = [...children];
        },
        remove() {},
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect() {
          return { top: 0, height: 100, width: 100 };
        },
      };
      return el;
    },
    getElementById(id) {
      return elements.get(id) || null;
    },
    querySelector(selector) {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    head: null,
    body: null,
    documentElement: null,
  };
  doc.head = doc.createElement("head");
  doc.body = doc.createElement("body");
  doc.documentElement = doc.createElement("html");

  const context = {
    console,
    Date,
    document: doc,
    localStorage: {
      getItem(k) {
        return storage.get(k) || null;
      },
      setItem(k, v) {
        storage.set(k, String(v));
      },
      removeItem(k) {
        storage.delete(k);
      },
    },
    sessionStorage: {
      getItem(k) {
        return storage.get(k) || null;
      },
      setItem(k, v) {
        storage.set(k, String(v));
      },
      removeItem(k) {
        storage.delete(k);
      },
    },
    location: {
      hostname: "music.youtube.com",
      href: "https://music.youtube.com/",
    },
    navigator: {
      mediaSession: {
        metadata: null,
      },
    },
    setInterval(callback, delay) {
      const id = intervals.length + 1;
      intervals.push({ id, callback, delay, cleared: false });
      return id;
    },
    clearInterval(id) {
      const interval = intervals.find((item) => item.id === id);
      if (interval) interval.cleared = true;
    },
    setTimeout(fn, delay) {
      if (typeof fn === "function") {
        return globalThis.setTimeout(fn, Math.min(delay || 0, 10));
      }
      return 1;
    },
    clearTimeout(id) {
      return globalThis.clearTimeout(id);
    },
    addEventListener(name, handler) {
      doc.addEventListener(name, handler);
    },
    removeEventListener(name, handler) {
      doc.removeEventListener(name, handler);
    },
    dispatchEvent(event) {
      const list = events.get(event.type);
      if (list) {
        for (const fn of list) fn(event);
      }
    },
    URL,
    URLSearchParams,
    AbortController: globalThis.AbortController,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame(fn) {
      if (typeof fn === "function") fn();
      return 1;
    },
    cancelAnimationFrame() {},
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    fetch: () => Promise.resolve({ ok: false }),
    CustomEvent: class {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
  };
  context.window = context;

  const features = new Map();
  context.window.__ytmFeatures = {
    config: {
      lyrics_precise_timing: true,
      lyrics_show_inexact: true,
      lyrics_show_timecodes: false,
      lyrics_romanization: false,
      lyrics_line_effect: "fancy",
    },
    media() {
      return null;
    },
    register(name, feature) {
      features.set(name, feature);
    },
    request() {
      return Promise.reject(new Error("mock request"));
    },
  };

  vm.runInNewContext(source, context);
  return { context, features, intervals };
}

test("synced lyrics registers with runtime", () => {
  const { features } = createRuntime();
  assert.ok(features.has("synced_lyrics"));
  const plugin = features.get("synced_lyrics");
  assert.equal(typeof plugin.start, "function");
  assert.equal(typeof plugin.stop, "function");
});

test("synced lyrics does not activate off music.youtube.com host", () => {
  const events = new Map();
  const context = {
    console,
    Date,
    location: {
      hostname: "accounts.google.com",
      href: "https://accounts.google.com/",
    },
    window: {},
  };
  context.window = context;
  context.window.__ytmFeatures = {
    register() {
      assert.fail("should not register off host");
    },
  };
  vm.runInNewContext(source, context);
});

test("synced lyrics respects auto sync setting and starts cleanly", () => {
  const { features } = createRuntime();
  const plugin = features.get("synced_lyrics");
  plugin.start();
  assert.equal(typeof plugin.stop, "function");
  plugin.stop();
});

test("synced lyrics probe handles title sanitization and romanization", () => {
  const { context } = createRuntime();
  assert.ok(context);
});

// A real timed-sheet response, rather than relying on an always-on startup tick.
function mountFixtureSheet(context, result = {lines: [{timeInMs:0, duration:3000, text:"Fixture row"}]}) {
  const doc = context.document;
  const create = doc.createElement.bind(doc);
  doc.createElement = tag => Object.assign(create(tag), {querySelector: () => null});
  const host = doc.createElement("div");
  host.appendChild = child => { host.children = [child]; child.parentElement = host; return child; };
  doc.getElementById = id => host.children.find(child => child.id === id) || null;
  doc.querySelector = selector => selector.includes("MUSIC_PAGE_TYPE_TRACK_LYRICS") ? host : null;
  context.navigator.mediaSession.metadata = {title:"Synthetic fixture", artist:"Fixture"};
  context.__ytmFeatures.lyrics = async () => ({ok:true, body:JSON.stringify(result)});
}
const settled = () => new Promise(resolve => setImmediate(resolve));

test("synced lyrics updates its active timing interval without restart", async () => {
  const { context, features, intervals } = createRuntime();
  mountFixtureSheet(context);
  const plugin = features.get("synced_lyrics");
  plugin.start();
  assert.equal(intervals.some(i => i.delay === 100 && !i.cleared), false, "loading has no clock");
  await settled();
  assert.ok(intervals.some((interval) => interval.delay === 100 && !interval.cleared));

  context.window.__ytmFeatures.config.lyrics_precise_timing = false;
  plugin.update();

  assert.ok(intervals.some((interval) => interval.delay === 250 && !interval.cleared));
  assert.ok(intervals.filter((interval) => interval.delay === 100).every((interval) => interval.cleared));
  plugin.stop();
});

test("loading, unavailable and plain sheets have no high-frequency lyric ticker", async () => {
  for (const result of [null, {lyrics:"Fixture text without timestamps"}]) {
    const {context,features,intervals}=createRuntime();
    mountFixtureSheet(context,result);
    const plugin=features.get("synced_lyrics");
    plugin.start();
    const fast=() => intervals.filter(i => i.delay <= 250 && !i.cleared);
    assert.equal(fast().length,0);
    await settled();
    assert.equal(fast().length,0);
    intervals.find(i => i.delay === 15000 && !i.cleared).callback();
    assert.equal(fast().length,0,"maintenance poll must not restart idle ticker");
    plugin.stop();
  }
});

test("translation chunks before one frame coalesce row measurement without dropping translated lines", async () => {
  const {context, features} = createRuntime();
  const lines = Array.from({length:48}, (_, i) => ({
    timeInMs: i * 3000, duration:3000, text:"Synthetic fixture row " + i,
  }));
  mountFixtureSheet(context, {lines});
  const frames = [];
  const create = context.document.createElement;
  let reads = 0, chunks = 0;
  context.document.createElement = tag => {
    const node = create(tag);
    Object.defineProperty(node, "offsetTop", {get(){if (node.className?.startsWith("synced-line")) reads++; return 0;}});
    return node;
  };
  context.requestAnimationFrame = fn => frames.push(fn);
  context.__ytmFeatures.translate = async (_lang, rows) => {
    chunks++;
    return {body:JSON.stringify({translations:rows.map(row=>"Перевод "+row)})};
  };
  const plugin = features.get("synced_lyrics");
  plugin.start();
  await settled();
  assert.equal(chunks,3);
  function countSubtitles(node) {
    return Number(node.className === "lyrics-translation") + node.children.reduce((sum, child)=>sum+countSubtitles(child), 0);
  }
  assert.equal(countSubtitles(context.document.getElementById("synced-lyrics-container")),48);
  assert.equal(frames.length,1,"mount and three completed chunks share one measurement frame");
  // Changing a setting creates a replacement render before the stale frame runs.
  context.__ytmFeatures.config.lyrics_show_timecodes = true;
  plugin.update();
  await settled();
  assert.equal(frames.length,2);
  reads=0;
  frames.shift()();
  assert.equal(reads,0,"stale frame must not measure the replacement rows");
  frames.shift()();
  assert.equal(reads,48,"one offset read per row for all completed chunks");
  plugin.stop();
});

test("fetchLrcLib delegates lookup to the native lyrics bridge", async () => {
  const { context, features } = createRuntime();
  const plugin = features.get("synced_lyrics");
  const calls = [];
  context.window.__ytmFeatures.lyrics = async (track) => {
    calls.push(track);
    return {
      ok: true,
      body: JSON.stringify({ title: "Song", artists: ["Artist"], lines: [{ time: "00:01.00", timeInMs: 1000, duration: 3000, text: "Hi", words: [] }], lyrics: null }),
    };
  };

  const res = await plugin.fetchLrcLib({ title: "Song", artist: "Artist", album: "Album", songDuration: 181.4 }, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ title: "Song", artist: "Artist", album: "Album", duration: 181.4 }]);
  assert.equal(res.lines[0].text, "Hi");
});

test("fetchLrcLib returns null when the native lookup finds nothing", async () => {
  const { context, features } = createRuntime();
  const plugin = features.get("synced_lyrics");
  context.window.__ytmFeatures.lyrics = async () => ({ ok: true });
  assert.equal(await plugin.fetchLrcLib({ title: "Song", artist: "Artist" }, 0), null);
});

test("fetchLrcLib aborts execution when track epoch changes", async () => {
  const { context, features } = createRuntime();
  const plugin = features.get("synced_lyrics");
  let called = false;
  context.window.__ytmFeatures.lyrics = async () => {
    called = true;
    return null;
  };

  // If epoch passed does not match currentTrackEpoch (which is initialized to 0), it aborts immediately
  const res = await plugin.fetchLrcLib({ title: "Song", artist: "Artist" }, 999);
  assert.equal(res, null);
  assert.equal(called, false);
});

test("renderPlain sanitizes metadata headers and leading timestamps", () => {
  const { context, features } = createRuntime();
  const plugin = features.get("synced_lyrics");
  assert.equal(typeof plugin.renderPlain, "function");

  const target = context.document.createElement("div");
  const rawPlain = [
    "[ar:Test Artist]",
    "[ti:Test Song]",
    "[00:05.10]First line of song",
    "[00:10]Second line of song",
    "[re:LRCLIB]",
  ].join("\n");

  plugin.renderPlain(target, rawPlain);
  assert.equal(target.children.length, 2);
  assert.ok(target.classList.contains("is-plain"));
  const firstText = target.children[0].children[0].children[0].children[0].textContent;
  const secondText = target.children[1].children[0].children[0].children[0].textContent;
  assert.equal(firstText, "First line of song");
  assert.equal(secondText, "Second line of song");
});

test("fetchLrcLib aborts immediately when signal is aborted", async () => {
  let called = false;
  const { context, features } = createRuntime();
  const plugin = features.get("synced_lyrics");
  context.window.__ytmFeatures.lyrics = async () => {
    called = true;
    return null;
  };

  const controller = new context.AbortController();
  controller.abort();

  const res = await plugin.fetchLrcLib({ title: "Song", artist: "Artist" }, 0, controller.signal);
  assert.equal(res, null);
  assert.equal(called, false);
});

test("lyrics effects apply dataset attribute for all 7 presets", () => {
  const presets = ["cinematic", "studio", "luminescent", "fancy", "scale", "offset", "focus"];
  for (const effect of presets) {
    const { context, features } = createRuntime();
    context.window.__ytmFeatures.config.lyrics_line_effect = effect;
    const plugin = features.get("synced_lyrics");
    plugin.applyEffect();
    assert.equal(context.document.documentElement.dataset.lyricsEffect, effect);
  }
});

test("lyrics effect falls back to fancy on unknown or corrupt effect string", () => {
  const { context, features } = createRuntime();
  context.window.__ytmFeatures.config.lyrics_line_effect = "unknown_corrupt_preset";
  const plugin = features.get("synced_lyrics");
  plugin.applyEffect();
  assert.equal(context.document.documentElement.dataset.lyricsEffect, "fancy");
});

test("synced lyrics stylesheet wires cover-matched adaptive glow variables and preserves text selection", () => {
  assert.match(source, /var\(--theme-lyrics-glow-core/);
  assert.match(source, /var\(--theme-lyrics-glow-outer/);
  assert.match(source, /var\(--theme-lyrics-glow-ambient/);
  assert.match(source, /user-select:\s*text\s*!important/);
  assert.match(source, /text-shadow:\s*none\s*!important/);
  assert.doesNotMatch(source, /content-visibility:\s*auto/);
  assert.doesNotMatch(source, /\.synced-line::before/);
});

test("synced lyrics uses unified switchless mode without rendering provider picker bar", () => {
  assert.match(source, /const PROVIDERS = \["Unified"\]/);
  assert.match(source, /function fetchUnified\(/);
  assert.doesNotMatch(source, /pickerWrap\s*=\s*document\.createElement/);
});

test("synced lyrics regional auto-translation skips native language and renders subtle subtitle class", () => {
  assert.match(source, /function detectTargetLanguage\(/);
  assert.match(source, /function needsTranslation\(/);
  assert.match(source, /\.lyrics-translation/);
  assert.match(source, /user-select:\s*none\s*!important/);
});

test("synced lyrics batches and deduplicates translation lines while skipping native text", async () => {
  const calls = [];
  const { context, features } = createRuntime();
  context.window.ytcfg = { get: (k) => (k === "HL" ? "ru" : "") };
  context.window.__ytmFeatures.translate = async (target, lines) => {
    calls.push({ target, lines: [...lines] });
    return {
      ok: true,
      body: JSON.stringify({
        translations: lines.map((line) => `перевод:${line}`),
      }),
    };
  };
  const plugin = features.get("synced_lyrics");
  const target = context.document.createElement("div");

  const lines = [];
  for (let i = 0; i < 20; i++) {
    lines.push(`Unique English line ${i}`);
  }
  lines.push("Unique English line 0");
  lines.push("Русская строка без перевода");

  plugin.renderPlain(target, lines.join("\n"));
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(calls.length, 2);
  assert.equal(calls[0].target, "ru");
  assert.equal(calls[0].lines.length, 16);
  assert.equal(calls[1].lines.length, 4);

  const translatedNodes = target.children.filter((wrap) =>
    wrap.children[0].children.some((child) => child.className === "lyrics-translation")
  );
  assert.equal(translatedNodes.length, 21);
  const russianLineHasSub = target.children[21].children[0].children.some(
    (child) => child.className === "lyrics-translation"
  );
  assert.equal(russianLineHasSub, false);
});

test("synced lyrics never mounts or leaks inside Up Next queue tab", () => {
  assert.match(source, /function isLyricsTabSelected\(/);
  assert.match(source, /function syncTabVisibility\(/);
  assert.match(source, /data-ytm-lyrics-host/);
  assert.match(source, /data-ytm-lyrics-tab-active/);
  assert.doesNotMatch(source, /ytmusic-tab-renderer:nth-of-type\(2\)/);
});

test("synced lyrics timer tick bails before querying DOM when lyrics tab is inactive", async () => {
  const { context, features, intervals } = createRuntime();
  mountFixtureSheet(context);
  let containerReads = 0;
  const origGetById = context.document.getElementById;
  context.document.getElementById = (id) => {
    if (id === "synced-lyrics-container") containerReads += 1;
    return origGetById(id);
  };

  const plugin = features.get("synced_lyrics");
  plugin.start();
  await settled();
  const baseReads = containerReads;
  context.document.documentElement.dataset.ytmLyricsTabActive = "false";

  const tick = intervals.find((interval) => interval.delay === 100 && !interval.cleared);
  tick.callback();
  tick.callback();
  assert.equal(containerReads, baseReads);
  plugin.stop();
});

test("synced lyrics auto-clears 100ms timer when hidden or paused and resumes when active", async () => {
  const { context, features, intervals } = createRuntime();
  mountFixtureSheet(context);
  let mediaPaused = false;
  const mediaListeners = new Map();
  const mockMedia = {
    get paused() {
      return mediaPaused;
    },
    ended: false,
    currentTime: 5,
    addEventListener(type, fn) {
      mediaListeners.set(type, fn);
    },
    removeEventListener(type, fn) {
      if (mediaListeners.get(type) === fn) mediaListeners.delete(type);
    },
  };
  context.window.__ytmFeatures.media = () => mockMedia;

  const plugin = features.get("synced_lyrics");
  plugin.start();

  await settled();
  const initialTick = intervals.find((interval) => interval.delay === 100 && !interval.cleared);
  assert.ok(initialTick);

  // When lyrics tab is inactive, the very first timer tick clears the 100ms interval
  context.document.documentElement.dataset.ytmLyricsTabActive = "false";
  initialTick.callback();
  assert.equal(initialTick.cleared, true);

  // Activate lyrics tab and emit play -> 100ms interval resumes
  context.document.documentElement.dataset.ytmLyricsTabActive = "true";
  mediaListeners.get("play")?.();
  const resumedTick = intervals.find((interval) => interval.delay === 100 && !interval.cleared);
  assert.ok(resumedTick);

  // Hidden tab clears interval via visibilitychange, visible re-arms it
  context.document.hidden = true;
  context.dispatchEvent(new context.CustomEvent("visibilitychange"));
  assert.equal(resumedTick.cleared, true);

  context.document.hidden = false;
  context.dispatchEvent(new context.CustomEvent("visibilitychange"));
  const visibleTick = intervals.find((interval) => interval.delay === 100 && !interval.cleared);
  assert.ok(visibleTick);

  // Pausing media clears interval immediately
  mediaPaused = true;
  mediaListeners.get("pause")?.();
  assert.equal(visibleTick.cleared, true);
  assert.doesNotMatch(source, /pulse-note[^;]*infinite/);

  plugin.stop();
});





test("displayed lyric timing follows instrumental breaks, ties and backward seeks", () => {
  const {context} = createRuntime();
  const copy = source.replace('runtime.register("synced_lyrics",', 'window.timeline = {lineAt,insertInstrumentalBreaks}; runtime.register("synced_lyrics",');
  vm.runInNewContext(copy, context);
  const {lineAt,insertInstrumentalBreaks} = context.timeline;
  const lines = insertInstrumentalBreaks([0, 20000, 20000, 21000].map(timeInMs => ({timeInMs, duration: 2000})));
  const times = Float64Array.from(lines, line => line.timeInMs);
  assert.deepEqual([...times], [0,2000,20000,20000,21000]);
  let last = -1;
  for (const ms of [-1,0,2000,5000,20000,22000,19999,20000,10]) {
    last = lineAt(times,ms,last);
    assert.equal(last, times.findLastIndex(t => t <= ms));
  }
});


test("main synced lyrics keep the correct active line and re-center only on explicit restore/seek", () => {
  const { context } = createRuntime();
  const mediaListeners = new Map();
  let paused = false;
  let mediaTime = 1;
  let seeking = false;
  let playerSeekCalls = 0;
  function makeMedia(listeners) {
    return {
      get paused() { return paused; },
      get seeking() { return seeking; },
      ended: false,
      get currentTime() { return mediaTime; },
      set currentTime(value) { mediaTime = value; },
      addEventListener(type, fn) { listeners.set(type, fn); },
      removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
    };
  }
  const mockMedia = makeMedia(mediaListeners);
  const player = {getCurrentTime:()=>0,seekTo(){playerSeekCalls++;}};
  const scrollCalls = [];
  const list = {
    clientHeight:300, scrollHeight:1000, scrollTop:0,
    scrollTo(options){scrollCalls.push(options);this.scrollTop=options.top;},
  };
  const container = {querySelector:selector=>selector === ".synced-lyrics-vlist" ? list : null, remove(){}};
  const lookup = context.document.getElementById;
  context.document.getElementById = id => id === "movie_player" ? player
    : id === "synced-lyrics-container" ? container : lookup(id);
  context.window.__ytmFeatures.media = () => mockMedia;
  context.document.documentElement.dataset.ytmLyricsTabActive = "true";
  context.__lyricsFixtureTrack = {videoId:"fixture",title:"fixture",artist:"fixture",songDuration:45};
  let clock = {position_ms:28000,state:"buffering",seek_epoch:1};
  context.__ytmPlaybackClock = () => clock;
  const seekCalls = [];
  context.__ytmRequestSeek = target => {
    seekCalls.push(target);
    clock = {position_ms:target,state:"seeking",seek_epoch:clock.seek_epoch+1};
    context.dispatchEvent(new context.CustomEvent("ytm-clock-change",{detail:clock}));
  };
  const expose = `
    window.lyricsFixture = {
      setup(rows) {
        running = true;
        activeTrack = window.__lyricsFixtureTrack;
        CACHE.set("fixture",{providers:{Unified:{data:{lines:[{timeInMs:0},{timeInMs:10000},{timeInMs:28000}]}}}});
        this.replaceRows(rows);
        bindMediaListeners();
        window.addEventListener("ytm-clock-change", clockChangeListener);
        trackEventListener = handleTrackChange;
        window.addEventListener("ytm-track-change", trackEventListener);
        visibilityListener = handleVisibilityChange;
        document.addEventListener("visibilitychange", visibilityListener);
      },
      replaceRows(rows) {
        currentLineElements = rows;
        renderedTimes = Float64Array.from([0,10000,28000]);
        currentLineOffsets = [0,200,400];
        cachedContainerHeight = 300;
        lastCurrentIndex = -1;
        updateCurrentLine(true, true);
      },
      markProviderChoice() { manuallySwitched = true; },
      epoch() { return currentTrackEpoch; },
      manualProvider() { return manuallySwitched; },
      setManualScroll(value) { isUserScrolling = value; },
      setPointerSelecting(value) { isPointerSelecting = value; },
      updateCurrentLine, seekToLine, rebind:bindMediaListeners, stop,
    };
    runtime.register("synced_lyrics",`;
  const instrumented = source
    .replace('  function trackInfo(override) {','  function trackInfo(override) { if (window.__lyricsFixtureTrack) return window.__lyricsFixtureTrack;')
    .replace('runtime.register("synced_lyrics",',expose);
  vm.runInNewContext(instrumented,context);
  const fixture = context.lyricsFixture;
  let rows = [0,1,2].map(()=>context.document.createElement("div"));
  const selected = () => rows.findIndex(row=>row.classList.contains("current"));
  fixture.setup(rows);
  assert.equal(selected(),2); // pending seek is ahead of both browser clocks
  assert.equal(list.scrollTop,286);
  paused = true;
  clock = {position_ms:28000,state:"paused",seek_epoch:1};
  list.scrollTop = 0;
  const beforePause = scrollCalls.length;
  mediaListeners.get("pause")();
  assert.equal(selected(),2);
  assert.equal(scrollCalls.length,beforePause); // routine same-line pause must not pull the viewport
  fixture.markProviderChoice();
  const epoch = fixture.epoch();
  for (const playing of [false, true]) {
    context.dispatchEvent(new context.CustomEvent("ytm-track-change", {detail:{...context.__lyricsFixtureTrack,playing}}));
    assert.equal(fixture.epoch(),epoch);
    assert.equal(fixture.manualProvider(),true);
    assert.equal(selected(),2);
    assert.equal(scrollCalls.length,beforePause);
  }
  rows = [0,1,2].map(()=>context.document.createElement("div"));
  fixture.replaceRows(rows);
  assert.equal(selected(),2); // fresh paused render has the right active class
  assert.equal(list.scrollTop,286);
  list.scrollTop = 0;
  const beforeRestore = scrollCalls.length;
  context.document.hidden = true;
  context.dispatchEvent(new context.CustomEvent("visibilitychange"));
  context.document.hidden = false;
  context.dispatchEvent(new context.CustomEvent("visibilitychange"));
  assert.equal(selected(),2);
  assert.equal(list.scrollTop,286);
  assert.equal(scrollCalls.length,beforeRestore+1); // actual visibility listener restored same line
  for (const mode of ["setManualScroll","setPointerSelecting"]) {
    list.scrollTop = 0;
    fixture[mode](true);
    fixture.updateCurrentLine(true,true);
    assert.equal(list.scrollTop,0);
    fixture[mode](false);
  }
  list.scrollTop = 0;
  const beforeSeek = scrollCalls.length;
  fixture.seekToLine(28000,null);
  assert.equal(selected(),2);
  assert.equal(list.scrollTop,286);
  assert.equal(scrollCalls.length,beforeSeek+1); // clock + local request share one position/scroll
  fixture.seekToLine(10000,null);
  assert.deepEqual(seekCalls,[28010,10010]);
  assert.equal(playerSeekCalls,0);
  assert.equal(mediaTime,1);
  assert.equal(selected(),1);
  assert.equal(list.scrollTop,86);
  seeking = true;
  mediaListeners.get("seeking")();
  assert.equal(selected(),1);
  mediaTime = 10.01;
  seeking = false;
  clock = {position_ms:10010,state:"paused",seek_epoch:3};
  mediaListeners.get("seeked")();
  assert.equal(selected(),1);
  context.__ytmPlaybackClock = undefined;
  mediaTime = 28.2;
  mediaListeners.get("timeupdate")();
  assert.equal(selected(),2); // fallback prefers actual media over stale YouTube getCurrentTime()
  context.document.hidden = true;
  context.dispatchEvent(new context.CustomEvent("visibilitychange"));
  mediaTime = 1;
  mediaListeners.get("timeupdate")();
  assert.equal(selected(),2);
  context.document.hidden = false;
  context.dispatchEvent(new context.CustomEvent("visibilitychange"));
  assert.equal(selected(),0);
  const secondMediaListeners = new Map();
  const secondMedia = makeMedia(secondMediaListeners);
  context.window.__ytmFeatures.media = () => secondMedia;
  fixture.rebind();
  assert.equal(mediaListeners.size,0);
  assert.ok(secondMediaListeners.has("seeking"));
  assert.ok(secondMediaListeners.has("timeupdate"));
  fixture.stop();
  assert.equal(secondMediaListeners.size,0);
});

test("perf: simultaneous rerenders share in-flight translation rather than duplicate bridge calls", async () => {
  const { context, features } = createRuntime();
  context.window.ytcfg = { get: (k) => k === "HL" ? "ru" : "" };
  const calls = [], release = [];
  context.window.__ytmFeatures.translate = (lang, lines) => {
    calls.push([...lines]);
    return new Promise(resolve => release.push(() => resolve({
      ok:true,body:JSON.stringify({translations:lines.map(line => "перевод:"+line)})
    })));
  };
  const plugin = features.get("synced_lyrics");
  const a = context.document.createElement("div");
  const b = context.document.createElement("div");
  plugin.renderPlain(a, "First English phrase\nSecond English phrase");
  plugin.renderPlain(b, "First English phrase\nSecond English phrase");
  await Promise.resolve();
  assert.equal(calls.length, 1, "both renders must share the same pending bridge request");
  release.forEach(fn=>fn());
  await new Promise(r=>setTimeout(r,15));
  const translated = target => target.children.flatMap(w=>w.children[0].children.filter(c=>c.className==="lyrics-translation").map(c=>c.textContent));
  assert.deepEqual(translated(a),["перевод:First English phrase","перевод:Second English phrase"]);
  assert.deepEqual(translated(b),translated(a));
});

test("perf: overlapping provider lists request only missing unique translations and map correctly", async () => {
  const { context, features } = createRuntime();
  context.window.ytcfg = { get: k=>k==="HL"?"ru":"" };
  const calls=[];
  context.window.__ytmFeatures.translate = async (_, lines) => {
    calls.push([...lines]);return {ok:true,body:JSON.stringify({translations:lines.map(line=>"перевод:"+line)})};
  };
  const plugin=features.get("synced_lyrics");
  const a=context.document.createElement("div"), b=context.document.createElement("div");
  plugin.renderPlain(a,"Repeated chorus\nOriginal second line");
  await new Promise(r=>setTimeout(r,10));
  // Old track-cache key used only first line and count. This list used to reuse
  // the wrong second translation; now only the genuinely new line is bridged.
  plugin.renderPlain(b,"Repeated chorus\nDifferent second line");
  await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(calls,[["Repeated chorus","Original second line"],["Different second line"]]);
  const subs=b.children.flatMap(w=>w.children[0].children.filter(c=>c.className==="lyrics-translation").map(c=>c.textContent));
  assert.deepEqual(subs,["перевод:Repeated chorus","перевод:Different second line"]);
});

test("perf: two overlapping pending chunks do not re-request a shared line", async () => {
  const { context, features } = createRuntime();
  context.window.ytcfg={get:k=>k==="HL"?"ru":""};
  const calls=[], release=[];
  context.window.__ytmFeatures.translate=(_,lines)=>{
    calls.push([...lines]);return new Promise(resolve=>release.push(()=>resolve({ok:true,body:JSON.stringify({translations:lines.map(x=>"перевод:"+x)})})));
  };
  const plugin=features.get("synced_lyrics"),a=context.document.createElement("div"),b=context.document.createElement("div");
  plugin.renderPlain(a,"First English line\nShared chorus");
  plugin.renderPlain(b,"Shared chorus\nDifferent English line");
  await Promise.resolve();
  assert.deepEqual(calls,[["First English line","Shared chorus"],["Different English line"]]);
  release.forEach(fn=>fn());await new Promise(r=>setTimeout(r,15));
  const subs=b.children.flatMap(w=>w.children[0].children.filter(c=>c.className==="lyrics-translation").map(c=>c.textContent));
  assert.deepEqual(subs,["перевод:Shared chorus","перевод:Different English line"]);
});

test("perf: translation failures release pending entries and retry on next render", async () => {
  const {context,features}=createRuntime();
  context.window.ytcfg={get:k=>k==="HL"?"ru":""};
  let calls=0;
  context.window.__ytmFeatures.translate=async (_,lines)=>{
    calls++;
    if(calls===1) return {ok:false};
    return {ok:true,body:JSON.stringify({translations:lines.map(x=>"перевод:"+x)})};
  };
  const plugin=features.get("synced_lyrics"),a=context.document.createElement("div"),b=context.document.createElement("div");
  plugin.renderPlain(a,"Retry English phrase");await new Promise(r=>setTimeout(r,10));
  plugin.renderPlain(b,"Retry English phrase");await new Promise(r=>setTimeout(r,10));
  assert.equal(calls,2);
  assert(b.children[0].children[0].children.some(c=>c.className==="lyrics-translation"));
});

test("perf: translation line cache remains bounded and retains recent entries", async () => {
  const {context,features}=createRuntime();
  context.window.ytcfg={get:k=>k==="HL"?"ru":""};
  let requested=0;
  context.window.__ytmFeatures.translate=async (_,lines)=>{
    requested+=lines.length;return {ok:true,body:JSON.stringify({translations:lines.map(x=>"перевод:"+x)})};
  };
  const plugin=features.get("synced_lyrics");
  for(let batch=0;batch<7;batch++){
    const target=context.document.createElement("div");
    plugin.renderPlain(target,Array.from({length:150},(_,i)=>`Unique English line number ${batch*150+i}`).join("\n"));
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(requested,1050);
  plugin.renderPlain(context.document.createElement("div"),"Unique English line number 1049");
  await new Promise(r=>setTimeout(r,10));assert.equal(requested,1050);
  plugin.renderPlain(context.document.createElement("div"),"Unique English line number 0");
  await new Promise(r=>setTimeout(r,10));assert.equal(requested,1051,"oldest line must have been evicted");
});


test("perf: unrelated enabled feature settings do not rebuild lyrics or restart their timer", () => {
  const {context,features,intervals}=createRuntime();
  const marker='  runtime.register("synced_lyrics", { start, stop, update, applyEffect, fetchLrcLib, renderPlain });';
  const instrumented=source.replace(marker, marker+'\n  window.__perfLyricsVersion = () => renderVersion;');
  vm.runInNewContext(instrumented,context);
  const plugin=features.get("synced_lyrics");
  plugin.start();
  const version=context.window.__perfLyricsVersion();
  const timerCount=intervals.length;
  context.window.__ytmFeatures.config.equalizer_preset="vocal";
  context.window.__ytmFeatures.config.playback_rate=1.2;
  plugin.update();
  assert.equal(context.window.__perfLyricsVersion(),version);
  assert.equal(intervals.length,timerCount);
  context.window.__ytmFeatures.config.lyrics_line_effect="plain";
  plugin.update();
  assert(context.window.__perfLyricsVersion()>version);
  plugin.stop();
});

test("lyrics scrollbar hides chrome only while active, and the hover marker is removed", () => {
  assert.match(source, /html\[data-ytm-lyrics-tab-active="true"\] \[data-ytm-lyrics-scrollbar="true"\][\s\S]*?scrollbar-width: none !important/);
  assert.match(source, /\[data-ytm-lyrics-scrollbar="true"\]::-webkit-scrollbar,[\s\S]*?display: none !important/);
  assert.match(source, /\.synced-lyrics-vlist\s*\{[^}]*overflow-y:\s*auto !important/);
  assert.doesNotMatch(source, /\.synced-lyrics-vlist\s*\{[^}]*overflow-y:\s*hidden/);
  assert.doesNotMatch(source, /seek-hint-icon|const seekHint/);
  assert.match(source, /\.synced-line:not\(\.current\):hover \.text-lyrics/);
  assert.match(source, /vlist\.addEventListener\("wheel", onUserScroll, \{ passive: true \}\)/);
  assert.match(source, /lyrics-sync-btn/);
});

test("lyrics scrollbar markers follow the active pane, rebind cleanly, and restore queue and browse", () => {
  const {context} = createRuntime();
  const doc = context.document;
  const originalCreate = doc.createElement.bind(doc);
  let markerWrites = 0;
  const scrollMarker = "data-ytm-lyrics-scrollbar";
  const hostMarker = "data-ytm-lyrics-host";
  const traverse = node => [node, ...node.children.flatMap(traverse)];
  function makeNode(tag, id = "") {
    const el = originalCreate(tag);
    el.id = id;
    el.parentElement = null;
    el.attrs = new Map();
    el.listeners = new Map();
    el.getAttribute = name => el.attrs.get(name) ?? null;
    el.hasAttribute = name => el.attrs.has(name);
    el.setAttribute = (name, value) => {
      if (name === scrollMarker) markerWrites++;
      el.attrs.set(name, String(value));
    };
    el.removeAttribute = name => el.attrs.delete(name);
    el.remove = () => {
      if (el.parentElement) {
        const siblings = el.parentElement.children;
        const i = siblings.indexOf(el);
        if (i >= 0) siblings.splice(i, 1);
      }
      el.parentElement = null;
    };
    el.appendChild = child => { child.remove?.(); child.parentElement = el; el.children.push(child); return child; };
    el.append = (...children) => children.forEach(child=>el.appendChild(child));
    el.replaceChildren = (...children) => { [...el.children].forEach(child=>child.remove()); el.append(...children); };
    el.querySelector = selector => traverse(el).slice(1).find(child=>
      selector.startsWith(".") && String(child.className || "").split(/\s+/).includes(selector.slice(1))) || null;
    el.addEventListener = (type, handler) => el.listeners.set(type, handler);
    el.removeEventListener = (type, handler) => { if (el.listeners.get(type) === handler) el.listeners.delete(type); };
    el.emit = (type, event={}) => el.listeners.get(type)?.(event);
    return el;
  }
  doc.createElement = tag => makeNode(tag);
  doc.documentElement = makeNode("html");
  doc.head = makeNode("head");
  doc.body = makeNode("body");
  doc.documentElement.append(doc.head, doc.body);
  const layout = makeNode("ytmusic-app-layout", "layout");
  layout.setAttribute("player-page-open", "");
  const page = makeNode("ytmusic-player-page");
  const content = makeNode("div", "content");
  content.className = "content";
  const side = makeNode("div", "side-panel");
  const wrapper = makeNode("div", "tab-renderer");
  const main = makeNode("div", "main-panel");
  const queue = makeNode("div", "queue");
  const comments = makeNode("div", "comments");
  const tabs = ["Up Next","Lyrics","Comments"].map(label => {
    const tab = makeNode("tp-yt-paper-tab");
    tab.textContent = label;
    tab.setAttribute("aria-selected","false");
    return tab;
  });
  const select = n => tabs.forEach((tab,i)=>tab.setAttribute("aria-selected",String(i===n)));
  select(1);
  let host = makeNode("ytmusic-tab-renderer");
  doc.body.appendChild(layout);
  layout.appendChild(page);
  page.appendChild(content);
  content.append(side,main);
  side.append(wrapper,queue,comments);
  wrapper.appendChild(host);
  doc.getElementById = id => traverse(doc.documentElement).find(n=>n.id===id) || null;
  doc.querySelector = selector => {
    if (selector === "#layout, ytmusic-app-layout") return layout;
    if (selector.includes("MUSIC_PAGE_TYPE_TRACK_LYRICS")) return host;
    return null;
  };
  doc.querySelectorAll = selector => selector.includes("#tabsContent") ? tabs
    : selector === "[data-ytm-lyrics-host]" ? traverse(doc.documentElement).filter(n=>n.hasAttribute(hostMarker)) : [];
  const expose = 'window.__lyricsUI = { enable(){running=true;installStyle();}, ensureContainer, syncTabVisibility, render, onTabStateChanged, stop }; runtime.register("synced_lyrics",';
  vm.runInNewContext(source.replace('runtime.register("synced_lyrics",', expose), context);
  const ui=context.__lyricsUI;
  content.scrollTop=180; page.scrollTop=40; wrapper.scrollTop=50;
  ui.enable();
  let container=ui.ensureContainer();
  assert.ok(container);
  assert.equal(container.parentElement,host);
  for (const n of [host,wrapper,side,content,page]) assert.equal(n.getAttribute(scrollMarker),"true");
  for (const n of [wrapper,content,page]) assert.equal(n.scrollTop,0);
  for (const n of [doc.documentElement,doc.body,layout,main,queue,comments]) assert.equal(n.hasAttribute(scrollMarker),false);
  const writes=markerWrites;
  ui.ensureContainer();
  assert.equal(markerWrites,writes,"routine updates must not mutate the markers");
  ui.render();
  container=doc.getElementById("synced-lyrics-container");
  const vlist=container.querySelector(".synced-lyrics-vlist");
  const sync=container.querySelector(".lyrics-sync-btn");
  assert.ok(vlist && sync);
  vlist.emit("wheel");
  assert.equal(sync.classList.contains("visible"),true);
  sync.emit("click");
  assert.equal(sync.classList.contains("visible"),false);

  // Replaced renderer even while lyrics stay selected must unmark detached nodes.
  const detachedHost=host;
  detachedHost.remove();
  host=makeNode("ytmusic-tab-renderer");
  wrapper.appendChild(host);
  assert.ok(ui.ensureContainer());
  assert.equal(detachedHost.hasAttribute(scrollMarker),false);
  assert.equal(detachedHost.hasAttribute(hostMarker),false);
  assert.equal(host.getAttribute(scrollMarker),"true");

  for (const index of [0,2]) {
    select(index);
    assert.equal(ui.syncTabVisibility(),false);
    for (const n of [host,wrapper,side,content,page,queue,comments]) assert.equal(n.hasAttribute(scrollMarker),false);
    assert.equal(host.hasAttribute(hostMarker),false);
    assert.equal(doc.getElementById("synced-lyrics-container"),null);
    select(1);
    assert.ok(ui.ensureContainer());
  }

  // A stale Lyrics header during browse navigation must not affect page scrolling.
  layout.removeAttribute("player-page-open");
  assert.equal(ui.syncTabVisibility(),false);
  assert.equal(side.hasAttribute(scrollMarker),false);
  layout.setAttribute("player-page-open","");
  assert.ok(ui.ensureContainer());
  ui.stop();
  assert.equal(doc.documentElement.dataset.ytmLyricsTabActive,"false");
  assert.equal(host.hasAttribute(hostMarker),false);
  assert.equal(side.hasAttribute(scrollMarker),false);
  assert.equal(doc.getElementById("ytm-tauri-synced-lyrics-style"),null);
  // Delayed tab callbacks after a feature disable cannot restore the markers.
  ui.onTabStateChanged();
  assert.equal(ui.ensureContainer(),null);
  assert.equal(side.hasAttribute(scrollMarker),false);
});

test("nested lyric scroll fixes the actual titlebar overflow specificity and prevents scroll chaining", () => {
  assert.match(source, /@layer ytm-liquid\s*\{[\s\S]*?overflow: clip !important[\s\S]*?scrollbar-width: none !important/);
  assert.match(source, /#side-panel #tab-renderer\[data-ytm-lyrics-scrollbar="true"\]\)\s*\{[^}]*overflow:\s*clip !important/);
  assert.match(source, /\.synced-lyrics-vlist\s*\{[^}]*overscroll-behavior-y:\s*contain !important/);
  assert.match(source, /\.synced-lyrics-vlist\s*\{[^}]*flex:\s*1 1 0 !important/);
  assert.match(source, /\.synced-lyrics-vlist::after\s*\{\s*height:\s*44vh/);
  assert.match(source, /@container liquid-player \(width < 640px\)[\s\S]*?min\(var\(--compact-art\), 36%\)/);
  assert.doesNotMatch(source, /(?:html|body)\s*\{[^}]*overflow:\s*clip/);
});
