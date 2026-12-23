(() => {
  const runtime = window.__ytmFeatures;
  if (!runtime) return;

  const STYLE_ID = "ytm-tauri-ambient-mode-style";
  const BLUR_CLASS = "html5-blur-image";

  const css = `
    #song-video canvas.html5-blur-canvas,
    #song-image .html5-blur-image {
      opacity: 0.72;
      width: 100%;
      height: 100%;
      pointer-events: none;
      position: absolute !important;
      left: 50% !important;
      top: 50% !important;
      transform: translate(-50%, -50%) scale(1.36) !important;
    }
    #song-image img.${BLUR_CLASS} {
      width: 24%;
      height: 24%;
      filter: blur(8px);
      transform: translate(-50%, -50%) scale(3.4) !important;
      border-radius: 50% !important;
      -webkit-mask-image: radial-gradient(ellipse 66% 66% at 50% 50%, rgba(0, 0, 0, 1) 30%, rgba(0, 0, 0, 0.42) 62%, rgba(0, 0, 0, 0) 96%) !important;
      mask-image: radial-gradient(ellipse 66% 66% at 50% 50%, rgba(0, 0, 0, 1) 30%, rgba(0, 0, 0, 0.42) 62%, rgba(0, 0, 0, 0) 96%) !important;
    }

    #song-image {
      position: relative !important;
    }

    #player:not([video-mode]):not(.video-mode):not([player-ui-state='MINIPLAYER']):not([is-mweb-modernization-enabled]) {
      width: 100%;
      margin: 0 auto !important;
      overflow: visible !important;
    }

    .song-button.ytmusic-av-toggle,
    .video-button.ytmusic-av-toggle {
      z-index: 1;
      background-color: transparent;
    }

    #side-panel.side-panel.ytmusic-player-page {
      z-index: 0;
    }
  `;

  let observer = null;
  let layoutObserver = null;
  let observedLayout = null;
  let observedImg = null;
  let interval = null;
  let lastImageSource = null;
  let blurElement = null;
  let ambientCanvas = null;

  function paintPreblurredCanvas(bitmap, songImage) {
    if (!songImage?.isConnected) return false;
    const canvas = ambientCanvas || document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ambientCanvas = canvas;
    ctx.clearRect(0, 0, 48, 48);
    if ("filter" in ctx) ctx.filter = "blur(6px)";
    ctx.drawImage(bitmap, 6, 6, 36, 36);
    if ("filter" in ctx) ctx.filter = "none";
    if (typeof ctx.createRadialGradient === "function") {
      ctx.globalCompositeOperation = "destination-in";
      const mask = ctx.createRadialGradient(24, 24, 9, 24, 24, 24);
      mask.addColorStop(0, "rgba(0, 0, 0, 1)");
      mask.addColorStop(0.62, "rgba(0, 0, 0, 0.48)");
      mask.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, 48, 48);
      ctx.globalCompositeOperation = "source-over";
    }
    canvas.className = BLUR_CLASS;
    if (blurElement && blurElement !== canvas) blurElement.remove();
    blurElement = canvas;
    if (canvas.parentNode !== songImage) {
      songImage.prepend(canvas);
    }
    return true;
  }

  function toTinyCoverUrl(src) {
    if (!src || typeof src !== "string") return src;
    try {
      if (/googleusercontent\.com|ggpht\.com/i.test(src)) {
        return src.replace(/=[ws]\d+(?:-h\d+)?[^/?#]*/i, "=w64-h64-l80-rj");
      }
      if (/i\.ytimg\.com\/vi\//i.test(src)) {
        return src.replace(/\/(?:maxresdefault|sddefault|hqdefault)\.(jpg|webp)/i, "/mqdefault.$1");
      }
    } catch {}
    return src;
  }

  function renderPreblurredCanvas(src, songImage) {
    if (typeof Image !== "function") return false;
    const probeUrl = toTinyCoverUrl(src);
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    const clearHandlers = () => {
      probe.onload = null;
      probe.onerror = null;
    };
    probe.onload = () => {
      clearHandlers();
      if (src !== lastImageSource || !songImage?.isConnected) return;
      try {
        // Zero live CSS blur pass per frame: GPU stretches tiny 48x48 pre-blurred feathered texture for free
        paintPreblurredCanvas(probe, songImage);
      } catch {
        // fallback handled below
      }
    };
    probe.onerror = () => {
      clearHandlers();
      if (typeof fetch !== "function" || typeof URL?.createObjectURL !== "function") return;
      fetch(probeUrl, { mode: "cors" })
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (!blob || src !== lastImageSource || !songImage?.isConnected) return;
          const blobUrl = URL.createObjectURL(blob);
          const bImg = new Image();
          const done = () => {
            URL.revokeObjectURL(blobUrl);
            bImg.onload = null;
            bImg.onerror = null;
          };
          bImg.onload = () => {
            try {
              if (src === lastImageSource) paintPreblurredCanvas(bImg, songImage);
            } finally {
              done();
            }
          };
          bImg.onerror = done;
          bImg.src = blobUrl;
        })
        .catch(() => {});
    };
    probe.src = probeUrl;
    return true;
  }

  function attachLayoutObserver(layout) {
    if (!layout || observedLayout === layout || typeof MutationObserver !== "function") return;
    layoutObserver?.disconnect();
    observedLayout = layout;
    layoutObserver = new MutationObserver(() => {
      syncAmbient();
      if (layout.hasAttribute?.("player-page-open")) {
        startIntervalLoop();
      } else {
        stopIntervalLoop();
      }
    });
    layoutObserver.observe(layout, { attributes: true, attributeFilter: ["player-page-open"] });
  }

  function syncAmbient() {
    if (document.hidden) return;
    const layout = document.querySelector("#layout, ytmusic-app-layout");
    if (layout) attachLayoutObserver(layout);
    const isPageOpen = layout?.hasAttribute("player-page-open");
    const songImage = document.querySelector("#song-image");
    const image = songImage?.querySelector("yt-img-shadow > img");

    if (!isPageOpen || !songImage || !image || !image.src || image.src.startsWith("data:")) {
      if (layout && !isPageOpen) {
        stopIntervalLoop();
        observer?.disconnect();
        observer = null;
        observedImg = null;
      }
      if (blurElement) {
        blurElement.remove();
        blurElement = null;
        lastImageSource = null;
      }
      if (ambientCanvas) {
        ambientCanvas.width = 0;
        ambientCanvas.height = 0;
        ambientCanvas = null;
      }
      return;
    }

    if (image !== observedImg && typeof MutationObserver === "function") {
      observer?.disconnect();
      observedImg = image;
      observer = new MutationObserver(syncAmbient);
      observer.observe(image, { attributes: true, attributeFilter: ["src"] });
    }

    if (blurElement && lastImageSource === image.src) return;

    lastImageSource = image.src;
    if (!blurElement || blurElement.tagName !== "IMG") {
      blurElement?.remove();
      blurElement = document.createElement("img");
      blurElement.className = BLUR_CLASS;
      songImage.prepend(blurElement);
    }
    blurElement.src = toTinyCoverUrl(image.src);
    renderPreblurredCanvas(image.src, songImage);
  }

  let ambientVisListener = null;

  function startIntervalLoop() {
    if (interval || (typeof document !== "undefined" && document.hidden)) return;
    if (observedLayout && !observedLayout.hasAttribute?.("player-page-open")) return;
    interval = setInterval(syncAmbient, 15000);
  }

  function stopIntervalLoop() {
    if (interval) {
      clearInterval(interval);
      interval = null;
    }
  }

  function start() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = css;
      const target = document.head || document.documentElement || document.body;
      if (target) target.appendChild(style);
    }

    syncAmbient();
    window.addEventListener("ytm-track-change", syncAmbient);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      if (ambientVisListener) document.removeEventListener("visibilitychange", ambientVisListener);
      ambientVisListener = () => {
        if (document.hidden) {
          stopIntervalLoop();
          observer?.disconnect();
          observer = null;
          observedImg = null;
          if (blurElement) {
            blurElement.remove();
            blurElement = null;
            lastImageSource = null;
          }
        } else {
          syncAmbient();
          startIntervalLoop();
        }
      };
      document.addEventListener("visibilitychange", ambientVisListener);
    }
    stopIntervalLoop();
    startIntervalLoop();
  }

  function stop() {
    window.removeEventListener("ytm-track-change", syncAmbient);
    if (ambientVisListener && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", ambientVisListener);
      ambientVisListener = null;
    }
    layoutObserver?.disconnect();
    layoutObserver = null;
    observedLayout = null;
    observer?.disconnect();
    observer = null;
    observedImg = null;
    if (interval) clearInterval(interval);
    interval = null;
    if (blurElement) {
      blurElement.remove();
      blurElement = null;
    }
    if (ambientCanvas) {
      ambientCanvas.width = 0;
      ambientCanvas.height = 0;
      ambientCanvas = null;
    }
    lastImageSource = null;
    document.getElementById(STYLE_ID)?.remove();
  }

  runtime.register("ambient_mode", { start, stop });
})();
