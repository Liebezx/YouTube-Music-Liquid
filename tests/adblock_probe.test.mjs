import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const probeScript = readFileSync(
  new URL("../src-tauri/src/adblock_probe.js", import.meta.url),
  "utf8",
);

function createHarness({ fetch, adShowing = false, enabled = true, hostname = "music.youtube.com", audioEngine = null, realAudioEngine = false } = {}) {
  const intervals = [];
  const styles = [];
  const playerClasses = new Set(adShowing ? ["ad-showing"] : []);
  let skipClicks = 0;

  const media = {
    currentTime: 2,
    duration: 30,
    muted: false,
    playbackRate: 1,
    volume: 1,
  };
  let mediaList = [media];
  let audioContexts = 0;
  const player = {
    classList: {
      contains: (name) => playerClasses.has(name),
    },
  };
  const skipButton = {
    disabled: false,
    click() {
      skipClicks += 1;
    },
  };
  const location = { hostname };
  const document = {
    head: {
      appendChild(node) {
        styles.push(node);
      },
    },
    documentElement: {},
    createElement() {
      return { textContent: "" };
    },
    addEventListener() {},
    querySelector(selector) {
      if (selector === ".html5-video-player") {
        return player;
      }
      if (selector.includes("ytp-ad-skip")) {
        return playerClasses.has("ad-showing") || playerClasses.has("ad-interrupting")
          ? skipButton
          : null;
      }
      return null;
    },
    querySelectorAll(selector) {
      return selector === "video, audio" ? mediaList : [];
    },
  };
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
    }

    observe() {}
  }
  const window = {
    __ytMusicTauriAdBlockEnabled: enabled,
    addEventListener() {},
    clearTimeout() {},
    setInterval(callback) {
      intervals.push(callback);
      return intervals.length;
    },
    setTimeout(callback) {
      callback();
      return 1;
    },
  };
  if (fetch) window.fetch = fetch;
  window.window = window;

  const vmContext = {
    Response, document, location, MutationObserver, window,
    AudioContext: class {
      constructor() { audioContexts++; throw new Error("Unexpected AudioContext during ad guard"); }
    },
  };
  if (realAudioEngine || audioEngine) {
    window.__ytmFeatures = {media:()=>mediaList[0], config:{equalizer:false,crossfade:false}, audioEngine:audioEngine || undefined};
    if (realAudioEngine) {
      const engineSource = readFileSync(new URL("../src-tauri/src/audio_engine_probe.js",import.meta.url),"utf8");
      vm.runInNewContext(engineSource,vmContext);
    }
  }
  vm.runInNewContext(probeScript,vmContext);

  return {
    window, location,
    media,
    playerClasses,
    setMediaList(next) {mediaList=next;},
    audioContexts:()=>audioContexts,
    run() {
      for (const callback of intervals) {
        callback();
      }
    },
    skipClicks: () => skipClicks,
    styles,
  };
}

test("leaves normal playback state untouched", () => {
  const harness = createHarness();

  harness.run();

  assert.equal(harness.skipClicks(), 0);
  assert.equal(harness.media.currentTime, 2);
  assert.equal(harness.media.muted, false);
  assert.equal(harness.media.playbackRate, 1);
});

test("skips an explicitly detected player ad and restores media state", () => {
  const harness = createHarness({ adShowing: true });

  harness.run();

  assert.ok(harness.skipClicks() > 0);
  assert.equal(harness.media.muted, true);
  assert.ok(harness.media.currentTime >= 29);

  harness.playerClasses.delete("ad-showing");
  harness.run();

  assert.equal(harness.media.muted, false);
  assert.equal(harness.media.playbackRate, 1);
});

test("does not act on Google account pages during logout", () => {
  const harness = createHarness({
    adShowing: true,
    hostname: "accounts.google.com",
  });

  harness.run();

  assert.equal(harness.skipClicks(), 0);
  assert.equal(harness.media.currentTime, 2);
  assert.equal(harness.media.muted, false);
});

test("never hides or removes generic YouTube Music dialogs", () => {
  const harness = createHarness();
  const injectedCss = harness.styles.map((style) => style.textContent).join("\n");

  assert.doesNotMatch(injectedCss, /ytmusic-popup-container|tp-yt-paper-dialog/);
  assert.doesNotMatch(injectedCss, /ytmusic-mealbar-promo-renderer[^}]*display:\s*none/);
  assert.match(injectedCss, /ytmusic-mealbar-promo-renderer[\s\S]*?opacity:\s*0/);
  assert.doesNotMatch(probeScript, /\.remove\s*\(/);
});

test("disconnects documentElement observer once player and popup observers attach", () => {
  const observerRecords = [];
  let popupMounted = false;
  let playerConnected = true;

  const player = {
    get isConnected() {
      return playerConnected;
    },
    classList: { contains: () => false },
  };
  const popup = { nodeName: "YTMUSIC-POPUP-CONTAINER" };

  class TrackingObserver {
    constructor(cb) {
      this.cb = cb;
      this.active = false;
      this.disconnects = 0;
      observerRecords.push(this);
    }
    observe(target) {
      this.target = target;
      this.active = true;
    }
    disconnect() {
      this.active = false;
      this.disconnects += 1;
    }
  }

  const intervals = [];
  const docEl = { id: "html" };
  const doc = {
    hidden: false,
    head: { appendChild() {} },
    documentElement: docEl,
    createElement: () => ({ textContent: "" }),
    addEventListener() {},
    querySelector(sel) {
      if (sel === ".html5-video-player") return player;
      if (sel === "ytmusic-popup-container") return popupMounted ? popup : null;
      return null;
    },
    querySelectorAll: () => [],
  };
  const win = {
    __ytMusicTauriAdBlockEnabled: true,
    addEventListener() {},
    clearTimeout() {},
    setInterval(cb) {
      intervals.push(cb);
      return intervals.length;
    },
    setTimeout(cb) {
      cb();
      return 1;
    },
  };
  win.window = win;

  vm.runInNewContext(probeScript, {
    document: doc,
    location: { hostname: "music.youtube.com" },
    MutationObserver: TrackingObserver,
    window: win,
  });

  const rootObs = observerRecords.find((obs) => obs.target === docEl);
  assert.ok(rootObs);
  assert.equal(rootObs.active, true, "remains attached until popup container mounts");

  popupMounted = true;
  intervals[0]();
  assert.equal(rootObs.active, false, "disconnects root documentElement observer once attached");
  assert.ok(rootObs.disconnects >= 1);

  playerConnected = false;
  intervals[0]();
  assert.equal(rootObs.active, true, "re-attaches if player element is replaced");
});

test("player response is consumed once and only on demand, including explicit clones", async () => {
  let clones = 0;
  const raw = JSON.stringify({videoDetails:{title:"demo"}, adSlots:[1]});
  const response = Response.json(JSON.parse(raw));
  const nativeClone = response.clone;
  response.clone = function () { clones++; return nativeClone.call(this); };
  const {window} = createHarness({fetch: async () => response});
  const result = await window.fetch("/youtubei/v1/player");
  assert.equal(result, response);
  assert.equal(result.bodyUsed, false);
  assert.equal(clones, 0);
  const copy = result.clone();
  assert.equal(clones, 1);
  assert.deepEqual(await result.json(), {videoDetails:{title:"demo"}});
  assert.deepEqual(JSON.parse(await copy.text()), {videoDetails:{title:"demo"}});
  await assert.rejects(result.json());
});

test("disabled, unrelated and non-JSON responses retain their original readers", async () => {
  for (const [enabled, url, response] of [
    [false, "/youtubei/v1/player", Response.json({adSlots:[1]})],
    [true, "/youtubei/v1/browse", Response.json({adSlots:[1]})],
    [true, "/youtubei/v1/next", new Response("test")],
  ]) {
    const {window} = createHarness({enabled, fetch: async () => response});
    const result = await window.fetch(url);
    assert.equal(result.json, Response.prototype.json);
    assert.equal(result.text, Response.prototype.text);
  }
});


test("ad guard uses the real existing-node-only mute API when DSP is disabled", () => {
  const harness=createHarness({realAudioEngine:true,adShowing:true});
  harness.run();
  assert.equal(harness.media.muted,true);
  assert.equal(harness.audioContexts(),0);
  assert.equal(harness.window.__ytmFeatures.audioEngine.diagnosticState().graph,false);
  harness.playerClasses.delete("ad-showing");
  harness.run();
  assert.equal(harness.media.muted,false);
  assert.equal(harness.media.playbackRate,1);
  assert.equal(harness.audioContexts(),0);
  assert.equal(harness.window.__ytmFeatures.audioEngine.diagnosticState().context,"none");
});

test("ad restore includes detached/reused media and never resets the fader", () => {
  const flags=[];
  let legacyFaderCalls=0;
  const harness=createHarness({adShowing:false,audioEngine:{
    setAdMuted(value){flags.push(value);},
    setFaderGain(){legacyFaderCalls++;},
  }});
  harness.media.volume=0.8;
  harness.media.playbackRate=1.2;
  harness.playerClasses.add("ad-showing");
  harness.run();
  assert.equal(harness.media.muted,true);
  assert.equal(harness.media.playbackRate,16);
  const replacement={currentTime:2,duration:30,muted:true,volume:0.35,playbackRate:0.9};
  harness.setMediaList([replacement]);
  harness.run();
  assert.equal(replacement.volume,0);
  harness.playerClasses.delete("ad-showing");
  harness.run();
  assert.equal(harness.media.muted,false);
  assert.equal(harness.media.volume,0.8);
  assert.equal(harness.media.playbackRate,1.2);
  assert.equal(replacement.muted,true); // preserve user's original mute
  assert.equal(replacement.volume,0.35);
  assert.equal(replacement.playbackRate,0.9);
  assert.equal(flags.at(-1),false);
  assert.equal(legacyFaderCalls,0);
  harness.setMediaList([harness.media]);
  harness.run();
  assert.equal(harness.media.playbackRate,1.2);
});
