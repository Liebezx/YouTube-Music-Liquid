import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = readFileSync(
  new URL("../src-tauri/src/nonstop_probe.js", import.meta.url),
  "utf8",
);

function createHarness({ hostname = "music.youtube.com", paused = false } = {}) {
  const intervals = [];
  const listeners = new Map();
  const observers = [];
  let popup = { nodeName: "YTMUSIC-POPUP-CONTAINER" };
  let youThereRenderers = [];
  let playCalls = 0;

  const media = {
    tagName: "VIDEO",
    paused,
    ended: false,
    play() {
      playCalls += 1;
      media.paused = false;
      return Promise.resolve();
    },
  };

  const document = {
    body: {},
    documentElement: {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    querySelector(selector) {
      if (selector === "ytmusic-popup-container") return popup;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === "video, audio") return [media];
      if (selector.includes("ytmusic-you-there-renderer")) return youThereRenderers;
      return [];
    },
  };

  class MutationObserver {
    constructor(cb) {
      this.cb = cb;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
  }

  const window = {
    _lact: 1000,
    setTimeout(cb) {
      cb();
      return 1;
    },
    setInterval(cb) {
      intervals.push(cb);
      return intervals.length;
    },
  };
  window.window = window;

  vm.runInNewContext(script, {
    Date,
    MutationObserver,
    document,
    location: { hostname },
    window,
  });

  return {
    window,
    media,
    observers,
    playCalls: () => playCalls,
    setYouThere(list) {
      youThereRenderers = list;
    },
    emit(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    tick() {
      for (const fn of intervals) fn();
    },
  };
}

test("updates _lact keepalive only while actively playing", () => {
  const h = createHarness({ paused: false });
  h.window._lact = 0;
  h.tick();
  assert.ok(h.window._lact > 0);

  h.media.paused = true;
  h.window._lact = 12345;
  h.tick();
  assert.equal(h.window._lact, 12345);
});

test("dismisses visible ytmusic-you-there-renderer prompt and resumes playback", () => {
  const h = createHarness({ paused: false });
  h.emit("play", { target: h.media });

  let confirmClicks = 0;
  const renderer = {
    getAttribute: () => null,
    style: {},
    offsetParent: {},
    getBoundingClientRect: () => ({ width: 320, height: 140 }),
    closest: () => ({
      getAttribute: () => null,
      hasAttribute: (attr) => attr === "opened",
      style: {},
    }),
    querySelector(sel) {
      assert.match(sel, /dialog-confirm/);
      return {
        disabled: false,
        click() {
          confirmClicks += 1;
        },
      };
    },
  };

  h.media.paused = true;
  h.setYouThere([renderer]);
  h.emit("pause", { target: h.media });

  assert.equal(confirmClicks, 1);
  assert.ok(h.playCalls() >= 1);
  assert.equal(h.media.paused, false);
});

test("ignores hidden dialog renderers and leaves manual pauses alone", () => {
  const h = createHarness({ paused: false });
  h.emit("play", { target: h.media });

  let hiddenClicks = 0;
  const hiddenRenderer = {
    getAttribute: (a) => (a === "aria-hidden" ? "true" : null),
    style: {},
    querySelector: () => ({
      disabled: false,
      click() {
        hiddenClicks += 1;
      },
    }),
  };

  h.media.paused = true;
  h.setYouThere([hiddenRenderer]);
  h.emit("pause", { target: h.media });

  assert.equal(hiddenClicks, 0);
  assert.equal(h.playCalls(), 0);
  assert.equal(h.media.paused, true);
});

test("does not activate outside music.youtube.com", () => {
  const h = createHarness({ hostname: "accounts.google.com" });
  assert.equal(h.window.__ytMusicTauriNonstopInstalled, undefined);
  assert.equal(h.window._lact, 1000);
});

test("popup observer skips 3-dot menu and tooltip mutations without checking hidden dialogs", () => {
  const h = createHarness({ hostname: "music.youtube.com" });
  const menuTarget = {
    closest: (sel) => (sel.includes("ytmusic-menu-popup-renderer") ? {} : null),
  };
  const dialogTarget = {
    closest: () => null,
  };
  let queried = 0;
  h.setYouThere([
    {
      getAttribute(a) {
        if (a === "aria-hidden") queried += 1;
        return "true";
      },
      style: {},
    },
  ]);

  assert.ok(h.observers.length >= 1);
  for (const obs of h.observers) {
    obs.cb([{ target: menuTarget }]);
  }
  assert.equal(queried, 0);

  for (const obs of h.observers) {
    obs.cb([{ target: dialogTarget }]);
  }
  assert.ok(queried >= 1);
});
