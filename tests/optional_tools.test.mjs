import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = (name) => readFile(new URL("../src-tauri/src/" + name, import.meta.url), "utf8");
const loader = await source("optional_tools.js");
function start(pathname = "/", ready = true) {
  const window = Object.assign(new EventTarget(), {
    navigation: new EventTarget(), transferCount: 0, playlistCount: 0,
  });
  const document = Object.assign(new EventTarget(), {
    body: ready ? {} : null, readyState: ready ? "complete" : "loading",
  });
  const location = { pathname };
  window.__ytmFeatures = {
    async triggerAction(action) {
      if (action === "load_transfer") {
        window.transferCount++;
        window.__ytmSpotify = {};
      } else if (action === "load_playlist") {
        window.playlistCount++;
        window.__ytmPlaylistManager = {};
      } else throw new Error(action);
    },
  };
  vm.runInNewContext(loader, { window, document, location });
  return { window, document, location };
}

test("home creates no tools, timers or mutation observers; transfer loads once", () => {
  const { window, document } = start();
  document.dispatchEvent(new Event("yt-navigate-finish"));
  assert.equal(window.transferCount, 0);
  assert.equal(window.playlistCount, 0);
  window.__ytmLoadTransfer();
  window.__ytmLoadTransfer();
  assert.equal(window.transferCount, 1);
  assert.equal(window.playlistCount, 0);
});

test("opening a playlist directly waits for a body", () => {
  const { window, document } = start("/playlist", false);
  window.navigation.dispatchEvent(new Event("currententrychange"));
  assert.equal(window.playlistCount, 0);
  document.body = {};
  document.dispatchEvent(new Event("DOMContentLoaded"));
  assert.equal(window.playlistCount, 1);
  assert.equal(window.transferCount, 0);
});

for (const event of ["yt-navigate-finish", "popstate", "currententrychange"]) {
  test("playlist first visited through " + event + " mounts exactly once", () => {
    const { window, document, location } = start();
    location.pathname = "/playlist";
    const target = event === "popstate" ? window : event === "currententrychange" ? window.navigation : document;
    target.dispatchEvent(new Event(event));
    assert.equal(window.playlistCount, 1);
    document.dispatchEvent(new Event("yt-navigate-finish"));
    window.dispatchEvent(new Event("popstate"));
    window.navigation.dispatchEvent(new Event("currententrychange"));
    assert.equal(window.playlistCount, 1);
    assert.equal(window.transferCount, 0);
  });
}

test("actual tool scripts parse together and stay dormant on home", async () => {
  const transfer = (await source("ytm_transfer_probe.js")) + "\n" + (await source("spotify_transfer_probe.js"));
  const playlist = (await source("playlist_manager_data.js")) + "\n" + (await source("playlist_manager_probe.js"));
  new vm.Script(transfer);
  new vm.Script(playlist);
  const scripts = loader;
  const window = new EventTarget();
  vm.runInNewContext(scripts, {
    window, document: new EventTarget(), location: { pathname: "/" },
  });
  assert.equal(typeof window.__ytmLoadTransfer, "function");
  assert.equal(window.__ytmSpotify, undefined);
  assert.equal(window.__ytmPlaylistManager, undefined);
});

test("home hydration coalesces player searches and skips style and volume attributes", async () => {
  let searches = 0, callback, options, bar;
  const timers = [];
  const document = {
    documentElement: {}, addEventListener() {},
    querySelector() { searches++; return bar; }
  };
  const ctx = {
    document, MutationObserver: class {
      constructor(fn) { callback = fn; }
      disconnect() {}
      observe(target, config) { options = config; }
    },
    window: { setTimeout(fn, ms) { timers.push({fn, ms}); }, clearTimeout() {}, setInterval() {} }
  };
  vm.runInNewContext(await readFile(new URL("../src-tauri/src/track_probe.js",import.meta.url),"utf8"),ctx);
  assert.equal(options.attributes, undefined);
  for (let i = 0; i < 1000; i++) callback([{type:"childList"}]);
  assert.equal(searches, 1);
  const bindings = timers.filter(t => t.ms === 50);
  assert.equal(bindings.length, 1);
  bar = {isConnected: true};
  bindings[0].fn();
  assert.equal(searches, 2);
  assert.ok(options.attributeFilter.includes("src"));
  assert.ok(!options.attributeFilter.includes("style"));
  assert.ok(!options.attributeFilter.includes("aria-valuenow"));
});

test("an interrupted transfer launch can be retried", async () => {
  const { window } = start();
  const trigger = window.__ytmFeatures.triggerAction;
  window.__ytmFeatures.triggerAction = async () => { throw new Error("timeout"); };
  assert.equal(await window.__ytmLoadTransfer(), false);
  window.__ytmFeatures.triggerAction = trigger;
  assert.equal(await window.__ytmLoadTransfer(), true);
  assert.equal(window.transferCount, 1);
});
