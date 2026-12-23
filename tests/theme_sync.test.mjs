import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const titlebarSource = await readFile(
  new URL("../src-tauri/src/cyber_titlebar_probe.js", import.meta.url),
  "utf8",
);

function createSolidRgbaBuffer(r, g, b, pixels = 32 * 32) {
  const data = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < pixels * 4; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return data;
}

function createThemeTestContext(coverRgbaByUrl) {
  const winListeners = new Map();
  const docListeners = new Map();
  const cssVars = new Map();
  const themeCalls = [];
  let hidden = false;
  let barImgSrc = "";

  const makeEl = (tagName = "div") => ({
    tagName: tagName.toUpperCase(),
    id: "",
    className: "",
    textContent: "",
    innerHTML: "",
    children: [],
    get firstChild() {
      return this.children[0] || null;
    },
    style: {
      setProperty(k, v) {
        cssVars.set(k, String(v));
      },
      getPropertyValue(k) {
        return cssVars.get(k) || "";
      },
    },
    setAttribute() {},
    getAttribute() {
      return null;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.unshift(child);
      return child;
    },
    querySelector() {
      return null;
    },
    addEventListener() {},
  });

  const head = makeEl("head");
  const body = makeEl("body");
  const root = makeEl("html");

  let drawnSrc = "";
  const canvasCtx = {
    clearRect() {},
    drawImage(img) {
      drawnSrc = img.src || "";
    },
    getImageData() {
      const rgb = coverRgbaByUrl(drawnSrc);
      return { data: createSolidRgbaBuffer(rgb[0], rgb[1], rgb[2]) };
    },
  };

  class MockImage {
    constructor() {
      this.crossOrigin = "";
      this.onload = null;
      this.onerror = null;
      this._src = "";
    }
    set src(val) {
      this._src = val;
      if (this.onload) this.onload();
    }
    get src() {
      return this._src;
    }
  }

  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const context = {
    console,
    Date,
    Image: MockImage,
    CustomEvent: MockCustomEvent,
    screen: { availWidth: 1920, availHeight: 1040 },
    innerWidth: 1280,
    innerHeight: 800,
    navigator: { mediaSession: { metadata: null } },
    setInterval() {
      return 1;
    },
    clearInterval() {},
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
    __ytmFeatures: {
      setTheme(payload) {
        themeCalls.push(JSON.parse(JSON.stringify(payload)));
        return Promise.resolve({ ok: true });
      },
    },
    document: {
      readyState: "complete",
      title: "YouTube Music",
      documentElement: root,
      head,
      body,
      get hidden() {
        return hidden;
      },
      getElementById(id) {
        if (id === "liebe-cyber-titlebar") return { id };
        return null;
      },
      querySelector(sel) {
        if (sel.includes("ytmusic-player-bar") && barImgSrc) {
          return { src: barImgSrc };
        }
        return null;
      },
      createElement(tag) {
        if (tag === "canvas") {
          return {
            width: 0,
            height: 0,
            getContext() {
              return canvasCtx;
            },
          };
        }
        return makeEl(tag);
      },
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of winListeners.get(ev.type) || []) fn(ev);
    },
  };
  context.window = context;
  vm.runInNewContext(titlebarSource, context);

  return {
    context,
    cssVars,
    themeCalls,
    setHidden(v) {
      hidden = v;
    },
    setBarImgSrc(src) {
      barImgSrc = src;
    },
    emitTrackChange(detail) {
      context.dispatchEvent(new MockCustomEvent("ytm-track-change", { detail }));
    },
  };
}

test("dynamic cover theme syncs palette to native tray popup and deduplicates normalized sizes", () => {
  const env = createThemeTestContext((src) => {
    if (src.includes("blue_cover")) return [32, 118, 224];
    if (src.includes("gold_cover")) return [236, 192, 42];
    return [140, 140, 140];
  });

  env.setBarImgSrc("https://lh3.googleusercontent.com/blue_cover=w60-h60-l90-rj");
  env.emitTrackChange({ cover_url: "https://lh3.googleusercontent.com/blue_cover=w60-h60-l90-rj" });

  assert.equal(env.themeCalls.length, 1);
  assert.deepEqual(env.themeCalls[0], {
    primary: { r: 32, g: 118, b: 224 },
    secondary: { r: 23, g: 85, b: 161 },
    isMono: false,
  });
  assert.ok(env.cssVars.get("--theme-tint")?.startsWith("rgb("));

  // Switching to larger resolution variant of the same cover reuses palette without duplicate IPC
  env.setBarImgSrc("https://lh3.googleusercontent.com/blue_cover=w544-h544-l90-rj");
  env.emitTrackChange({ cover_url: "https://lh3.googleusercontent.com/blue_cover=w544-h544-l90-rj" });
  assert.equal(env.themeCalls.length, 1);

  // Switching to a gold cover while minimized to tray (document.hidden === true) STILL updates tray theme
  env.setHidden(true);
  env.emitTrackChange({ cover_url: "https://lh3.googleusercontent.com/gold_cover=w544-h544-l90-rj" });
  assert.equal(env.themeCalls.length, 2);
  assert.deepEqual(env.themeCalls[1], {
    primary: { r: 236, g: 192, b: 42 },
    secondary: { r: 170, g: 138, b: 30 },
    isMono: false,
  });

  // Clearing cover resets native tray theme to null
  env.setBarImgSrc("");
  env.setHidden(false);
  env.emitTrackChange(null);
  assert.equal(env.themeCalls.length, 3);
  assert.equal(env.themeCalls[2], null);
});

test("liquid controls follow the cover and keep dark icons legible", () => {
  const covers = [[5, 2, 93], [0, 80, 61], [255, 15, 34], [244, 204, 55], [127, 127, 127]];
  const env = createThemeTestContext(src => covers[Number(/color(\d)/.exec(src)[1])]);
  const luminance = rgb => rgb.reduce((sum, channel, i) => {
    const c = channel / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  }, 0);
  const colors = new Set();
  covers.forEach((_, i) => {
    const url = "https://lh3.googleusercontent.com/color" + i + "=w60-h60-l90-rj";
    env.setBarImgSrc(url);
    env.emitTrackChange({cover_url: url});
    const accent = env.cssVars.get("--track-accent");
    colors.add(accent);
    const rgb = accent.match(/\d+/g).map(Number);
    assert.ok((luminance(rgb) + .05) / (luminance([9,17,22]) + .05) > 4.5, accent);
  });
  assert.ok(colors.size >= 4);
  env.setBarImgSrc("");
  env.emitTrackChange(null);
  assert.equal(env.cssVars.get("--track-accent"), "rgb(199, 211, 227)");
});

test("progress ticks reuse the observed bar and rebind when replaced", async () => {
  let callback, attached, searches = 0;
  let bar = {isConnected: true};
  const ctx = {
    document: {
      documentElement: {}, addEventListener() {},
      querySelector() { searches++; return bar; }
    },
    MutationObserver: class {
      constructor(fn) { callback = fn; }
      disconnect() {}
      observe(node) { attached = node; }
    },
    window: { clearTimeout() {}, setTimeout() {}, setInterval() {} }
  };
  vm.runInNewContext(await readFile(new URL("../src-tauri/src/track_probe.js",import.meta.url),"utf8"),ctx);
  const ticks = [{type:"attributes",attributeName:"aria-valuenow"}];
  for (let i=0;i<10000;i++) callback(ticks);
  assert.equal(searches,1);
  assert.equal(attached,bar);
  bar.isConnected = false;
  bar = {isConnected: true};
  callback(ticks);
  assert.equal(searches,2);
  assert.equal(attached,bar);
});
