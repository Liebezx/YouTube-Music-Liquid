import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../src-tauri/src/feature_probe.js", import.meta.url), "utf8");

function createRuntime(initialTitle = "YouTube Music", documentSeed = null) {
  let timerId = 0;
  const timers = [];
  const context = {
    clearTimeout() {},
    console,
    Date,
    document: {
      addEventListener() {},
      documentElement: {},
      querySelector() {
        return null;
      },
      createElement() {
        return { id: "", textContent: "", appendChild() {} };
      },
      getElementById() {
        return null;
      },
      readyState: "complete",
      title: initialTitle,
    },
    setTimeout(callback, delay = 0) {
      timers.push({ callback, delay });
      return ++timerId;
    },
    addEventListener() {},
  };
  if (documentSeed !== null) {
    context.crypto = { getRandomValues(words) { words[0] = documentSeed; words[1] = 0; return words; } };
  }
  context.window = context;
  vm.runInNewContext(source, context);
  context.runImmediateTimers = () => {
    const ready = timers.splice(0).filter((timer) => timer.delay <= 10);
    for (const timer of ready) timer.callback();
  };
  return context;
}

test("late previous-document lyric response cannot complete the first request after reload", async () => {
  const old = createRuntime("YouTube Music", 101);
  const next = createRuntime("YouTube Music", 202);
  const oldPending = old.window.__ytmFeatures.lyrics({title:"Synthetic old"});
  const nextPending = next.window.__ytmFeatures.lyrics({title:"Synthetic next"});
  const oldRequest = JSON.parse(old.document.title.slice("YTMFEATURE:".length));
  const nextTitle = next.document.title;
  const nextRequest = JSON.parse(nextTitle.slice("YTMFEATURE:".length));
  assert.notEqual(oldRequest.id, nextRequest.id);
  assert.ok(Number.isSafeInteger(nextRequest.id));
  next.window.__ytmFeatures.receive(oldRequest.id, {ok:true,body:"old synthetic reply"});
  assert.equal(next.document.title,nextTitle);
  next.window.__ytmFeatures.receive(nextRequest.id,{ok:true,body:"new synthetic reply"});
  assert.equal((await nextPending).body,"new synthetic reply");
  old.window.__ytmFeatures.receive(oldRequest.id,{ok:true,body:"old synthetic reply"});
  await oldPending;
});

test("feature requests release the document title after a native response", async () => {
  const context = createRuntime();
  const pending = context.window.__ytmFeatures.request("https://lrclib.net/api/search");
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));

  context.window.__ytmFeatures.receive(request.id, { ok: true });

  await pending;
  assert.equal(context.document.title, "YouTube Music");
});

test("feature responses do not overwrite a newer track title", async () => {
  const context = createRuntime();
  const pending = context.window.__ytmFeatures.request("https://lrclib.net/api/search");
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  const trackTitle = 'YTMRPC:{"type":"track"}';
  context.document.title = trackTitle;

  context.window.__ytmFeatures.receive(request.id, { ok: true });

  await pending;
  assert.equal(context.document.title, trackTitle);
});

test("setSetting emits feature request and updates config", async () => {
  const context = createRuntime();
  const pending = context.window.__ytmFeatures.setSetting("synced_lyrics", false);
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));

  assert.equal(request.kind, "set_setting");
  assert.equal(request.key, "synced_lyrics");
  assert.equal(request.value, false);
  assert.equal(context.window.__ytmFeatures.config.synced_lyrics, false);

  context.window.__ytmFeatures.receive(request.id, { ok: true });
  await pending;
});

test("triggerAction emits action request", async () => {
  const context = createRuntime();
  const pending = context.window.__ytmFeatures.triggerAction("zoom_reset");
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));

  assert.equal(request.kind, "action");
  assert.equal(request.action, "zoom_reset");

  context.window.__ytmFeatures.receive(request.id, { ok: true });
  await pending;
});

test("late feature responses cannot release the active request slot", async () => {
  const context = createRuntime();
  const first = context.window.__ytmFeatures.getSettings();
  const firstTitle = context.document.title;
  const firstRequest = JSON.parse(firstTitle.slice("YTMFEATURE:".length));
  const second = context.window.__ytmFeatures.triggerAction("zoom_reset");

  context.window.__ytmFeatures.receive(firstRequest.id + 100, { ok: true });
  context.runImmediateTimers();
  assert.equal(context.document.title, firstTitle);

  context.window.__ytmFeatures.receive(firstRequest.id, { ok: true });
  context.runImmediateTimers();
  const secondRequest = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  context.window.__ytmFeatures.receive(secondRequest.id, { ok: true });
  await Promise.all([first, second]);
});

test("player bar track metadata allows text selection without default I-beam cursor and suppresses click after drag selection", () => {
  let winHandlers = {};
  let docHandlers = {};
  const injectedStyles = [];
  let selectedText = "Milky";
  const trackNode = {
    closest(selector) {
      return selector.includes(".content-info-wrapper") || selector.includes("ytMusicMiniPlayerTrackInfo") ? {} : null;
    },
  };
  const context = {
    clearTimeout() {},
    console,
    Date,
    document: {
      addEventListener(event, handler) {
        docHandlers[event] = handler;
      },
      documentElement: {
        appendChild(node) {
          injectedStyles.push(node);
        },
      },
      head: null,
      querySelector() {
        return null;
      },
      createElement() {
        return { id: "", textContent: "", appendChild() {} };
      },
      getElementById() {
        return null;
      },
      readyState: "complete",
      title: "YouTube Music",
    },
    getSelection() {
      return selectedText;
    },
    setTimeout() {
      return 1;
    },
    addEventListener(event, handler) {
      winHandlers[event] = handler;
    },
  };
  context.window = context;
  vm.runInNewContext(source, context);

  let ctxPrevented = false;
  let ctxStopped = false;
  winHandlers.contextmenu({
    target: trackNode,
    preventDefault() { ctxPrevented = true; },
    stopPropagation() { ctxStopped = true; },
    stopImmediatePropagation() {},
  });
  assert.equal(ctxPrevented, false);
  assert.equal(ctxStopped, true);

  const css = injectedStyles.find((node) => node.id === "ytm-guard-style")?.textContent || "";
  assert.match(css, /ytmusic-player-bar \.content-info-wrapper[\s\S]*user-select:\s*text !important/);
  assert.match(css, /cursor:\s*default !important/);
  assert.doesNotMatch(css, /content-info-wrapper[\s\S]*cursor:\s*text/);

  let selectPrevented = false;
  docHandlers.selectstart({ target: trackNode, preventDefault() { selectPrevented = true; } });
  assert.equal(selectPrevented, false);

  docHandlers.mousedown({ button: 0, clientX: 10, clientY: 10, target: trackNode });
  docHandlers.mousemove({ clientX: 40, clientY: 10 });
  docHandlers.mouseup();

  let clickPrevented = false;
  let clickStopped = false;
  docHandlers.click({
    target: trackNode,
    preventDefault() { clickPrevented = true; },
    stopPropagation() { clickStopped = true; },
    stopImmediatePropagation() {},
  });
  assert.equal(clickPrevented, true);
  assert.equal(clickStopped, true);

  selectedText = "";
  let plainClickPrevented = false;
  docHandlers.mousedown({ button: 0, clientX: 10, clientY: 10, target: trackNode });
  docHandlers.mouseup();
  docHandlers.click({
    target: trackNode,
    preventDefault() { plainClickPrevented = true; },
    stopPropagation() {},
  });
  assert.equal(plainClickPrevented, false);
});

test("rejected setting writes restore the previous runtime value", async () => {
  const context = createRuntime();
  context.window.__ytmFeatures.configure({ synced_lyrics: true });
  const pending = context.window.__ytmFeatures.setSetting("synced_lyrics", false);
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));

  context.window.__ytmFeatures.receive(request.id, { error: "invalid setting value" });

  await assert.rejects(pending, /invalid setting value/);
  assert.equal(context.window.__ytmFeatures.config.synced_lyrics, true);
});

test("clearOrphanedInert removes inert attribute when no dialog is visible", () => {
  let inertRemoved = false;
  let pointerDownHandler = null;
  const layout = {
    removeAttribute(attr) {
      if (attr === "inert") inertRemoved = true;
    },
  };
  const context = {
    clearTimeout() {},
    console,
    Date,
    document: {
      addEventListener() {},
      documentElement: {},
      querySelector(selector) {
        if (selector === "ytmusic-app-layout[inert]") return layout;
        return null;
      },
      querySelectorAll() {
        return [];
      },
      createElement() {
        return { id: "", textContent: "", appendChild() {} };
      },
      getElementById() {
        return null;
      },
      readyState: "complete",
      title: "YouTube Music",
    },
    setTimeout() {
      return 1;
    },
    setInterval() {
      return 1;
    },
    addEventListener(event, handler) {
      if (event === "pointerdown") pointerDownHandler = handler;
    },
  };
  context.window = context;
  vm.runInNewContext(source, context);

  assert.equal(typeof pointerDownHandler, "function");
  pointerDownHandler();
  assert.equal(inertRemoved, true);
});


test("removed updater does not expose a bridge method", () => {
  assert.equal(createRuntime().window.__ytmFeatures.getUpdateStatus, undefined);
});

test("acknowledged slow requests free the bridge for queued settings", async () => {
  const context = createRuntime();
  const features = context.window.__ytmFeatures;
  const lyrics = features.lyrics({ title: "Song", artist: "Artist" });
  const lyricsRequest = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(lyricsRequest.kind, "lyrics");
  assert.equal(lyricsRequest.value.title, "Song");

  const setting = features.setSetting("synced_lyrics", true);
  features.ack(lyricsRequest.id);
  context.runImmediateTimers();
  const settingRequest = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(settingRequest.kind, "set_setting");

  features.receive(lyricsRequest.id, { ok: true, body: "{}" });
  assert.equal(context.document.title.startsWith("YTMFEATURE:"), true);
  features.receive(settingRequest.id, { ok: true });
  await Promise.all([lyrics, setting]);
  assert.equal(context.document.title, "YouTube Music");
});

test("translate emits translate request with target and lines", async () => {
  const context = createRuntime();
  const pending = context.window.__ytmFeatures.translate("ru", ["First", "Second"]);
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(request.kind, "translate");
  assert.equal(request.value.target, "ru");
  assert.deepEqual(request.value.lines, ["First", "Second"]);
  context.window.__ytmFeatures.receive(request.id, {
    ok: true,
    body: JSON.stringify({ translations: ["Первая", "Вторая"] }),
  });
  const res = await pending;
  assert.deepEqual(JSON.parse(res.body).translations, ["Первая", "Вторая"]);
});

test("lyrics requests preempt queued background translate requests", async () => {
  const context = createRuntime();
  const features = context.window.__ytmFeatures;
  const activeReq = features.request("https://lrclib.net/api/search");
  const req1 = JSON.parse(context.document.title.slice("YTMFEATURE:".length));

  const tr = features.translate("ru", ["Line 1"]);
  const lyr = features.lyrics({ title: "Partners in Crime", artist: "Set It Off", duration: 212 });

  features.ack(req1.id);
  context.runImmediateTimers();
  const nextReq = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(nextReq.kind, "lyrics");

  features.ack(nextReq.id);
  context.runImmediateTimers();
  const afterReq = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(afterReq.kind, "translate");

  features.receive(req1.id, { ok: true });
  features.receive(nextReq.id, { ok: true, body: "{}" });
  features.receive(afterReq.id, { ok: true, body: JSON.stringify({ translations: ["Строка 1"] }) });
  await Promise.all([activeReq, tr, lyr]);
});

test("runtime.media caches connected elements and clearOrphanedInert skips hidden frames", () => {
  let queryCount = 0;
  let inertChecks = 0;
  let intervalCb = null;
  let mediaEl = { id: "m1", isConnected: true };
  let hidden = true;
  const doc = {
    get hidden() {
      return hidden;
    },
    addEventListener() {},
    documentElement: {},
    querySelector(selector) {
      if (selector === "video, audio") {
        queryCount += 1;
        return mediaEl;
      }
      if (selector === "ytmusic-app-layout[inert]") {
        inertChecks += 1;
      }
      return null;
    },
    createElement() {
      return { id: "", textContent: "", appendChild() {} };
    },
    getElementById() {
      return null;
    },
    readyState: "complete",
    title: "YouTube Music",
  };
  const context = {
    clearTimeout() {},
    console,
    Date,
    document: doc,
    setTimeout() {
      return 1;
    },
    setInterval(cb) {
      intervalCb = cb;
      return 1;
    },
    addEventListener() {},
  };
  context.window = context;
  vm.runInNewContext(source, context);

  assert.equal(context.window.__ytmFeatures.media(), mediaEl);
  assert.equal(context.window.__ytmFeatures.media(), mediaEl);
  assert.equal(queryCount, 1);

  mediaEl.isConnected = false;
  const replacement = { id: "m2", isConnected: true };
  mediaEl = replacement;
  assert.equal(context.window.__ytmFeatures.media(), replacement);
  assert.equal(queryCount, 2);

  intervalCb();
  assert.equal(inertChecks, 0);
  hidden = false;
  intervalCb();
  assert.equal(inertChecks, 1);
});

test("setTheme emits set_theme request and deduplicates queued updates ahead of translate", async () => {
  const context = createRuntime();
  const translatePromise = context.window.__ytmFeatures.translate("ru", ["hello"]);
  const activeTranslate = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(activeTranslate.kind, "translate");

  const staleTheme = context.window.__ytmFeatures.setTheme({
    primary: { r: 255, g: 0, b: 0 },
    secondary: { r: 120, g: 0, b: 0 },
    isMono: false,
  });
  const latestTheme = context.window.__ytmFeatures.setTheme({
    primary: { r: 40, g: 130, b: 230 },
    secondary: { r: 20, g: 70, b: 140 },
    isMono: false,
  });
  const queuedTranslate = context.window.__ytmFeatures.translate("ru", ["world"]);

  const staleResult = await staleTheme;
  assert.equal(staleResult?.ok, true);
  assert.equal(staleResult?.superseded, true);

  context.window.__ytmFeatures.receive(activeTranslate.id, { ok: true });
  await translatePromise;
  context.runImmediateTimers();

  const dispatchedTheme = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(dispatchedTheme.kind, "set_theme");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(dispatchedTheme.value)), {
    primary: { r: 40, g: 130, b: 230 },
    secondary: { r: 20, g: 70, b: 140 },
    isMono: false,
  });

  context.window.__ytmFeatures.receive(dispatchedTheme.id, { ok: true });
  await latestTheme;
  context.runImmediateTimers();

  const nextTranslate = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(nextTranslate.kind, "translate");
  context.window.__ytmFeatures.receive(nextTranslate.id, { ok: true });
  await queuedTranslate;

  const resetPromise = context.window.__ytmFeatures.setTheme(null);
  context.runImmediateTimers();
  const resetReq = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(resetReq.kind, "set_theme");
  assert.equal(resetReq.value, null);
  context.window.__ytmFeatures.receive(resetReq.id, { ok: true });
  await resetPromise;
});

test("channel nick and song rows toggle I-beam cursor while pressed, keep buttons unselectable, and allow copying", () => {
  let winHandlers = {};
  let docHandlers = {};
  const injectedStyles = [];
  const rootClasses = new Set();
  let selectedText = "";

  const headerTextNode = {
    tagName: "YT-FORMATTED-STRING",
    closest(sel) {
      return sel.includes("ytmusic-c4-tabbed-header-renderer") ? headerTextNode : null;
    },
  };
  const headerButtonNode = {
    tagName: "BUTTON",
    closest(sel) {
      if (sel.includes("button")) return headerButtonNode;
      if (sel.includes("ytmusic-c4-tabbed-header-renderer")) return headerTextNode;
      return null;
    },
  };
  const trackRowLink = {
    tagName: "A",
    closest(sel) {
      return sel.includes("ytmusic-responsive-list-item-renderer") ? trackRowLink : null;
    },
  };

  const context = {
    clearTimeout() {},
    console,
    Date,
    document: {
      addEventListener(event, handler) {
        docHandlers[event] = handler;
      },
      documentElement: {
        classList: {
          add(cls) { rootClasses.add(cls); },
          remove(cls) { rootClasses.delete(cls); },
          contains(cls) { return rootClasses.has(cls); },
        },
        appendChild(node) {
          injectedStyles.push(node);
        },
      },
      head: null,
      querySelector() { return null; },
      createElement() { return { id: "", textContent: "", appendChild() {} }; },
      getElementById() { return null; },
      readyState: "complete",
      title: "YouTube Music",
    },
    getSelection() { return selectedText; },
    setTimeout() { return 1; },
    addEventListener(event, handler) { winHandlers[event] = handler; },
  };
  context.window = context;
  vm.runInNewContext(source, context);

  const css = injectedStyles.find((n) => n.id === "ytm-guard-style")?.textContent || "";
  assert.match(css, /html\.ytm-selecting-text[\s\S]*cursor:\s*text !important/);
  assert.match(css, /ytmusic-c4-tabbed-header-renderer/);
  assert.match(css, /ytmusic-responsive-list-item-renderer/);

  // 1. Channel header nick allows selection & sets I-beam cursor class only while held
  let selectPrevented = false;
  docHandlers.selectstart({ target: headerTextNode, preventDefault() { selectPrevented = true; } });
  assert.equal(selectPrevented, false);

  assert.equal(rootClasses.has("ytm-selecting-text"), false);
  docHandlers.mousedown({ button: 0, clientX: 50, clientY: 50, target: headerTextNode });
  assert.equal(rootClasses.has("ytm-selecting-text"), true);
  selectedText = "Llebe";
  docHandlers.mousemove({ clientX: 90, clientY: 50 });
  docHandlers.mouseup();
  assert.equal(rootClasses.has("ytm-selecting-text"), false);

  // Right-click with selection keeps native browser Copy menu
  let ctxPrevented = false;
  let ctxStopped = false;
  winHandlers.contextmenu({
    target: headerTextNode,
    preventDefault() { ctxPrevented = true; },
    stopPropagation() { ctxStopped = true; },
    stopImmediatePropagation() {},
  });
  assert.equal(ctxPrevented, false);
  assert.equal(ctxStopped, true);

  // 2. Dragging across a song link suppresses dragstart & accidental click navigation
  let dragPrevented = false;
  docHandlers.dragstart({ target: trackRowLink, preventDefault() { dragPrevented = true; } });
  assert.equal(dragPrevented, true);

  docHandlers.mousedown({ button: 0, clientX: 20, clientY: 20, target: trackRowLink });
  assert.equal(rootClasses.has("ytm-selecting-text"), true);
  docHandlers.mousemove({ clientX: 60, clientY: 20 });
  docHandlers.mouseup();
  assert.equal(rootClasses.has("ytm-selecting-text"), false);

  let clickPrevented = false;
  docHandlers.click({
    target: trackRowLink,
    preventDefault() { clickPrevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() {},
  });
  assert.equal(clickPrevented, true);

  // 3. Button inside header stays unselectable and never triggers I-beam cursor
  let btnSelectPrevented = false;
  docHandlers.selectstart({ target: headerButtonNode, preventDefault() { btnSelectPrevented = true; } });
  assert.equal(btnSelectPrevented, true);

  docHandlers.mousedown({ button: 0, clientX: 10, clientY: 10, target: headerButtonNode });
  assert.equal(rootClasses.has("ytm-selecting-text"), false);
});

test("disabled feature updates never allocate audio work or restore stopped bindings", () => {
  const context = createRuntime();
  const features = context.window.__ytmFeatures;
  const disabled = { equalizer: false, custom_output_device: false, playback_speed: false, synced_lyrics: false };
  features.configure(disabled);
  const stats = Object.fromEntries(Object.keys(disabled).map(name => [
    name, { start: 0, update: 0, stop: 0 },
  ]));
  // In the real modules these hooks initialize AudioContext/setSinkId, bind
  // playback rate, or restart the lyric observer. Merely registering an
  // inactive module and updating an unrelated setting must not call them.
  for (const name of Object.keys(disabled)) {
    features.register(name, {
      start() { stats[name].start++; },
      update() { stats[name].update++; },
      stop() { stats[name].stop++; },
    });
  }
  features.configure({ ...disabled, notifications: true });
  for (const name of Object.keys(disabled)) {
    assert.deepEqual(stats[name], { start: 0, update: 0, stop: 0 });
  }

  features.configure({ ...disabled, equalizer: true, custom_output_device: true });
  assert.deepEqual(stats.equalizer, { start: 1, update: 0, stop: 0 });
  assert.deepEqual(stats.custom_output_device, { start: 1, update: 0, stop: 0 });
  features.configure({ ...disabled, equalizer: true, custom_output_device: true, equalizer_preset: "rock" });
  assert.deepEqual(stats.equalizer, { start: 1, update: 1, stop: 0 });
  assert.deepEqual(stats.custom_output_device, { start: 1, update: 1, stop: 0 });
  features.configure(disabled);
  assert.deepEqual(stats.equalizer, { start: 1, update: 1, stop: 1 });
  assert.deepEqual(stats.custom_output_device, { start: 1, update: 1, stop: 1 });

  features.configure({ ...disabled, notifications: false });
  assert.deepEqual(stats.equalizer, { start: 1, update: 1, stop: 1 });
  assert.deepEqual(stats.custom_output_device, { start: 1, update: 1, stop: 1 });
  assert.deepEqual(stats.playback_speed, { start: 0, update: 0, stop: 0 });
  assert.deepEqual(stats.synced_lyrics, { start: 0, update: 0, stop: 0 });

  features.configure({ ...disabled, equalizer: true });
  assert.deepEqual(stats.equalizer, { start: 2, update: 1, stop: 1 });
  assert.deepEqual(stats.custom_output_device, { start: 1, update: 1, stop: 1 });
});

test("a disabled feature stays stopped on a rejected setting, then starts on enable", async () => {
  const context = createRuntime();
  const features = context.window.__ytmFeatures;
  const log = [];
  features.configure({ equalizer: false });
  features.register("equalizer", {
    start() { log.push("start"); },
    update() { log.push("update"); },
    stop() { log.push("stop"); },
  });
  const denied = features.setSetting("equalizer", true);
  assert.deepEqual(log, ["start"]);
  const first = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  features.receive(first.id, { error: "rejected" });
  await assert.rejects(denied, /rejected/);
  assert.deepEqual(log, ["start", "stop"]);
  features.configure({ equalizer: false, notifications: true });
  assert.deepEqual(log, ["start", "stop"]);

  const approved = features.setSetting("equalizer", true);
  context.runImmediateTimers();
  const second = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  features.receive(second.id, { ok: true });
  await approved;
  assert.deepEqual(log, ["start", "stop", "start"]);
});

test("reportStall uses the low priority local bridge and releases the title", async () => {
  const context = createRuntime();
  const pending = context.window.__ytmFeatures.reportStall({phase:"begin",position_ms:59000});
  const request = JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(request.kind,"stall_diagnostic");
  assert.deepEqual(request.value,{phase:"begin",position_ms:59000});
  assert.equal(request.url,undefined);
  context.window.__ytmFeatures.receive(request.id,{ok:true});
  await pending;
  assert.equal(context.document.title,"YouTube Music");
});
