import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(
  new URL("../src-tauri/src/sponsorblock_probe.js", import.meta.url),
  "utf8",
);

function createSponsorBlockEnv({ fetchMock, httpMock } = {}) {
  const registered = {};
  const listeners = {};
  let toastEl = null;

  const media = {
    currentTime: 10,
    duration: 200,
    addEventListener(event, fn) {
      listeners[event] = fn;
    },
    removeEventListener(event) {
      delete listeners[event];
    },
  };

  const context = {
    Array,
    Date,
    JSON,
    Map,
    Number,
    URL,
    encodeURIComponent,
    setTimeout(fn) {
      return 1;
    },
    clearTimeout() {},
    setInterval(fn) {
      return 1;
    },
    clearInterval() {},
    location: { href: "https://music.youtube.com/watch?v=vid123" },
    document: {
      querySelector() {
        return {
          getVideoData() {
            return { video_id: "vid123" };
          },
          addEventListener() {},
        };
      },
      getElementById(id) {
        return id === "ytm-tauri-sponsorblock-toast" ? toastEl : null;
      },
      createElement(tag) {
        toastEl = {
          id: "",
          style: {},
          textContent: "",
          remove() {},
        };
        return toastEl;
      },
      body: {
        appendChild() {},
      },
    },
    window: {
      fetch: fetchMock || (async () => ({
        ok: true,
        json: async () => [{ segment: [20, 35] }],
      })),
    },
    __ytmFeatures: {
      media() {
        return media;
      },
      register(name, obj) {
        registered[name] = obj;
      },
      http: httpMock,
    },
  };

  context.window.__ytmFeatures = context.__ytmFeatures;
  vm.runInNewContext(source, context);

  return {
    registered,
    listeners,
    media,
    context,
  };
}

test("sponsorblock registers with feature runtime", () => {
  const env = createSponsorBlockEnv();
  assert.ok(env.registered.sponsorblock);
  assert.equal(typeof env.registered.sponsorblock.start, "function");
  assert.equal(typeof env.registered.sponsorblock.stop, "function");
});

test("sponsorblock skips segment and updates media currentTime", async () => {
  let fetchCount = 0;
  const env = createSponsorBlockEnv({
    fetchMock: async () => {
      fetchCount += 1;
      return {
        ok: true,
        json: async () => [{ segment: [25, 45] }],
      };
    },
  });

  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(fetchCount, 1);

  env.media.currentTime = 25;
  env.listeners.timeupdate();
  assert.equal(env.media.currentTime, 45);

  env.registered.sponsorblock.stop();
});

test("sponsorblock uses in-memory cache on repeat calls", async () => {
  let fetchCount = 0;
  const env = createSponsorBlockEnv({
    fetchMock: async () => {
      fetchCount += 1;
      return {
        ok: true,
        json: async () => [{ segment: [10, 20] }],
      };
    },
  });

  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchCount, 1);

  env.registered.sponsorblock.stop();
  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(fetchCount, 1);
  env.registered.sponsorblock.stop();
});

test("sponsorblock caches empty segments on 404", async () => {
  let fetchCount = 0;
  const env = createSponsorBlockEnv({
    fetchMock: async () => {
      fetchCount += 1;
      return {
        ok: false,
        status: 404,
        json: async () => ({}),
      };
    },
  });

  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchCount, 1);

  env.registered.sponsorblock.stop();
  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(fetchCount, 1);
  env.registered.sponsorblock.stop();
});

test("sponsorblock does not cache transient server errors", async () => {
  let fetchCount = 0;
  const env = createSponsorBlockEnv({
    fetchMock: async () => {
      fetchCount += 1;
      return {
        ok: false,
        status: 500,
        json: async () => ({ error: "internal server error" }),
      };
    },
  });

  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fetchCount, 1);

  env.registered.sponsorblock.stop();
  env.registered.sponsorblock.start();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(fetchCount, 2);
  env.registered.sponsorblock.stop();
});

function createLifecycleEnv(fetchMock, httpMock) {
  const registered = {};
  const globalListeners = new Map();
  const intervals = new Map();
  const calls = [];
  let nextTimer = 1;
  let videoId = "a";
  let toast;
  const target = () => ({
    listeners: new Map(),
    addEventListener(type, callback) { this.listeners.set(type, callback); },
    removeEventListener(type, callback) {
      if (this.listeners.get(type) === callback) this.listeners.delete(type);
    },
  });
  const newPlayer = () => ({
    ...target(),
    getVideoData() { return { video_id: videoId }; },
  });
  const newMedia = () => ({ ...target(), currentTime: 0, duration: 200 });
  let player = newPlayer();
  let media = newMedia();

  const context = {
    AbortController, URL, encodeURIComponent,
    location: { href: "https://music.youtube.com/watch?v=a" },
    setTimeout() { return nextTimer++; },
    clearTimeout() {},
    setInterval(callback) { const id = nextTimer++; intervals.set(id, callback); return id; },
    clearInterval(id) { intervals.delete(id); },
    document: {
      querySelector() { return player; },
      getElementById() { return toast || null; },
      createElement() { return (toast = { style: {}, remove() { toast = null; } }); },
      body: { appendChild() {} },
    },
    window: {
      fetch(url, options) {
        const id = new URL(url).searchParams.get("videoID");
        calls.push({ id, signal: options?.signal });
        return fetchMock(id, options);
      },
      addEventListener(type, callback) { globalListeners.set(type, callback); },
      removeEventListener(type, callback) {
        if (globalListeners.get(type) === callback) globalListeners.delete(type);
      },
      __ytmFeatures: {
        media() { return media; },
        register(name, value) { registered[name] = value; },
        http: httpMock,
      },
    },
  };
  vm.runInNewContext(source, context);
  return {
    api: registered.sponsorblock, calls, intervals, globalListeners,
    get media() { return media; }, get player() { return player; },
    setVideoId(id) { videoId = id; },
    replace() { player = newPlayer(); media = newMedia(); },
    track() { player?.listeners.get("videodatachange")?.(); },
  };
}

const settleSponsor = () => new Promise(resolve => setImmediate(resolve));
const sponsorResponse = (segment) => ({ ok: true, json: async () => [{ segment }] });

test("disabling SponsorBlock detaches player/media and ignores queued callbacks", async () => {
  const env = createLifecycleEnv(async () => sponsorResponse([10, 20]));
  env.api.start();
  await settleSponsor();
  const oldPlayerCallback = env.player.listeners.get("videodatachange");
  const oldMediaCallback = env.media.listeners.get("timeupdate");
  env.api.stop();
  assert.equal(env.player.listeners.size, 0);
  assert.equal(env.media.listeners.size, 0);
  assert.equal(env.globalListeners.size, 0);
  assert.equal(env.intervals.size, 0);
  env.setVideoId("b");
  oldPlayerCallback();
  env.media.currentTime = 10;
  oldMediaCallback({ target: env.media });
  await settleSponsor();
  assert.equal(env.calls.length, 1, "disabled feature must not fetch another video");
  assert.equal(env.media.currentTime, 10, "disabled feature must not skip");
  assert.equal(env.media.listeners.size, 0);
});

test("a late segment response from the old track cannot skip the new track", async () => {
  const resolveFetch = new Map();
  const env = createLifecycleEnv(id => new Promise(resolve => resolveFetch.set(id, resolve)));
  env.api.start();
  env.setVideoId("b");
  env.track();
  assert.equal(env.calls[0].signal.aborted, true);
  resolveFetch.get("b")(sponsorResponse([30, 40]));
  await settleSponsor();
  // Simulate a backend that ignores AbortSignal and completes out of order.
  resolveFetch.get("a")(sponsorResponse([10, 20]));
  await settleSponsor();
  env.media.currentTime = 10;
  env.media.listeners.get("timeupdate")({ target: env.media });
  assert.equal(env.media.currentTime, 10);
  env.media.currentTime = 30;
  env.media.listeners.get("timeupdate")({ target: env.media });
  assert.equal(env.media.currentTime, 40);
  env.api.stop();
});

test("stopping cancels the fetch and does not attempt fallback HTTP for an abort", async () => {
  let fallbackCalls = 0;
  const env = createLifecycleEnv((_id, options) => new Promise((_, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  }), async () => { fallbackCalls++; return { ok: true, body: "[]" }; });
  env.api.start();
  assert.equal(env.calls.length, 1);
  env.api.stop();
  await settleSponsor();
  assert.equal(env.calls[0].signal.aborted, true);
  assert.equal(fallbackCalls, 0);
  assert.equal(env.media.listeners.size, 0);
  assert.equal(env.player.listeners.size, 0);
});

test("replacement player/media rebinds once, including repeated start", async () => {
  const env = createLifecycleEnv(async () => sponsorResponse([10, 20]));
  env.api.start();
  env.api.start();
  await settleSponsor();
  assert.equal(env.intervals.size, 1);
  assert.equal(env.player.listeners.size, 1);
  assert.equal(env.media.listeners.size, 2);
  assert.equal(env.calls.length, 1);
  const oldPlayer = env.player;
  const oldMedia = env.media;
  const oldMediaCallback = oldMedia.listeners.get("timeupdate");
  env.replace();
  env.setVideoId("b");
  env.globalListeners.get("ytm-track-change")();
  await settleSponsor();
  assert.equal(oldPlayer.listeners.size, 0);
  assert.equal(oldMedia.listeners.size, 0);
  assert.equal(env.player.listeners.size, 1);
  assert.equal(env.media.listeners.size, 2);
  assert.equal(env.calls.length, 2);
  env.media.currentTime = 10;
  oldMediaCallback({ target: oldMedia });
  assert.equal(env.media.currentTime, 10, "stale media event must not skip the replacement");
  env.media.listeners.get("timeupdate")({ target: env.media });
  assert.equal(env.media.currentTime, 20);
  env.api.stop();
});

test("404/no-segment cache is bounded without losing recent cached items", async () => {
  const env = createLifecycleEnv(async () => ({ ok: false, status: 404 }));
  env.api.start();
  await settleSponsor();
  for (let i = 0; i < 25; i++) {
    env.setVideoId("no-" + i);
    env.track();
    await settleSponsor();
  }
  assert.equal(env.calls.length, 26);
  env.setVideoId("a"); // oldest negative cache item must have been evicted
  env.track();
  await settleSponsor();
  assert.equal(env.calls.length, 27);
  env.setVideoId("no-24"); // recent no-segment cache must still be used
  env.track();
  await settleSponsor();
  assert.equal(env.calls.length, 27);
  env.api.stop();
});
