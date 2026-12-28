(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  if (window.__ytmFeatures) return;

  const features = new Map();
  const requests = new Map();
  const queue = [];
  // A native worker may finish after this document was replaced. Keep IDs
  // unique across document lifetimes, within JavaScript's safe integer range.
  let requestId = (() => {
    try {
      const words = new Uint32Array(2);
      window.crypto.getRandomValues(words);
      return (words[0] & 0xfffff) * 0x100000000 + words[1];
    } catch { return Math.floor(Math.random() * 2 ** 52); }
  })();
  let sending = false;
  let config = window.__ytmFeatureConfig && typeof window.__ytmFeatureConfig === "object" ? { ...window.__ytmFeatureConfig } : {};

  function releaseTitle(item) {
    if (item.reassertTimer) {
      clearTimeout(item.reassertTimer);
      item.reassertTimer = 0;
    }
    if (document.title === item.title) {
      document.title = item.previousTitle;
    }
  }

  function enqueue(item) {
    if (item.message?.kind === "set_theme") {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i]?.message?.kind === "set_theme") {
          const [stale] = queue.splice(i, 1);
          stale.resolve({ ok: true, superseded: true });
        }
      }
    }
    if (item.message?.kind === "translate" || item.message?.kind === "stall_diagnostic") {
      queue.push(item);
    } else {
      // Interactive requests (lyrics lookup, settings changes, actions) preempt background translation chunks
      const firstTranslateIdx = queue.findIndex((queued) => queued.message?.kind === "translate");
      if (firstTranslateIdx >= 0) {
        queue.splice(firstTranslateIdx, 0, item);
      } else {
        queue.push(item);
      }
    }
    flushQueue();
  }

  function flushQueue() {
    if (sending || !queue.length) return;
    sending = true;
    const item = queue.shift();
    item.timeout = setTimeout(() => {
      requests.delete(item.id);
      if (item.reassertTimer) {
        clearTimeout(item.reassertTimer);
        item.reassertTimer = 0;
      }
      if (!item.acked) {
        releaseTitle(item);
        sending = false;
        flushQueue();
      }
      item.reject(new Error("feature request timed out"));
    }, 5_000);
    requests.set(item.id, item);
    item.message.ts = Date.now();
    item.previousTitle = document.title.startsWith("YTMFEATURE:") ? "YouTube Music" : document.title;
    item.title = `YTMFEATURE:${JSON.stringify(item.message)}`;
    document.title = item.title;

    let reassertCount = 0;
    const checkTitlePreserved = () => {
      item.reassertTimer = 0;
      if (item.acked || !requests.has(item.id) || reassertCount >= 6) return;
      if (document.title !== item.title) {
        if (!document.title.startsWith("YTMFEATURE:") && !document.title.startsWith("YTMSPOTIFY:")) {
          item.previousTitle = document.title;
        }
        reassertCount++;
        document.title = item.title;
      }
      item.reassertTimer = setTimeout(checkTitlePreserved, 90);
    };
    item.reassertTimer = setTimeout(checkTitlePreserved, 90);
  }

  let cachedMediaElement = null;
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    const clearCachedMedia = () => {
      cachedMediaElement = null;
    };
    document.addEventListener("yt-navigate-finish", clearCachedMedia, true);
    document.addEventListener("emptied", clearCachedMedia, true);
  }

  const api = {
    get config() {
      return config;
    },
    media() {
      if (cachedMediaElement && cachedMediaElement.isConnected === true) {
        return cachedMediaElement;
      }
      const found = document.querySelector?.("video, audio") || null;
      cachedMediaElement = found && found.isConnected === true ? found : null;
      return found;
    },
    app() {
      return document.querySelector("ytmusic-app");
    },
    register(name, feature) {
      features.set(name, { ...feature, active: false });
      if (document.readyState !== "loading" || document.documentElement) apply(name);
    },
    configure(next) {
      config = next && typeof next === "object" ? { ...next } : {};
      for (const name of features.keys()) apply(name);
      try {
        window.dispatchEvent(new CustomEvent("ytm-settings-changed", { detail: { ...config } }));
      } catch {}
    },
    getAppStatus() {
      const id = ++requestId;
      return new Promise((resolve, reject) => {
        enqueue({ id, message: { id, kind: "get_app_status" }, resolve, reject });
      });
    },
    claimUpdateNotice(version, checkedAt) {
      const id = ++requestId;
      const message = {id, kind: "claim_update_notice", value: {version, checked_at: checkedAt}};
      return new Promise((resolve, reject) => {
        enqueue({id, message, resolve, reject});
      });
    },
    getSettings() {
      const id = ++requestId;
      const message = { id, kind: "get_settings" };
      return new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
    },
    setSetting(key, value) {
      const hadPrevious = Object.prototype.hasOwnProperty.call(config, key);
      const previousValue = config[key];
      config[key] = value;
      for (const name of features.keys()) apply(name);
      try {
        window.dispatchEvent(new CustomEvent("ytm-settings-changed", { detail: { ...config } }));
      } catch {}

      const id = ++requestId;
      const message = { id, kind: "set_setting", key, value };
      const pending = new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
      return pending.then(
        (response) => {
          if (response?.settings) api.configure(response.settings);
          return response;
        },
        (error) => {
          if (hadPrevious) config[key] = previousValue;
          else delete config[key];
          for (const name of features.keys()) apply(name);
          try {
            window.dispatchEvent(new CustomEvent("ytm-settings-changed", { detail: { ...config } }));
          } catch {}
          throw error;
        },
      );
    },
    triggerAction(action) {
      const id = ++requestId;
      const message = { id, kind: "action", action };
      return new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
    },
    setTheme(theme) {
      const id = ++requestId;
      const payload = theme && typeof theme === "object" && theme.primary
        ? {
            primary: theme.primary,
            secondary: theme.secondary || theme.primary,
            isMono: Boolean(theme.isMono),
          }
        : null;
      const message = { id, kind: "set_theme", value: payload };
      return new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
    },
    request(url, init = {}) {
      const id = ++requestId;
      const message = {
        id,
        kind: "http",
        url,
        method: String(init.method || "GET").toUpperCase(),
        body: typeof init.body === "string" ? init.body : null,
        headers: init.headers && typeof init.headers === "object" ? init.headers : {},
      };

      return new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
    },
    lyrics(track) {
      const id = ++requestId;
      const message = { id, kind: "lyrics", value: track && typeof track === "object" ? track : {} };
      return new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
    },
    translate(target, lines) {
      const id = ++requestId;
      const message = {
        id,
        kind: "translate",
        value: {
          target: String(target || "ru"),
          lines: Array.isArray(lines) ? lines.map((line) => String(line || "")) : [],
        },
      };
      return new Promise((resolve, reject) => {
        enqueue({ id, message, resolve, reject });
      });
    },
    reportStall(value) {
      const id = ++requestId;
      const message = { id, kind: "stall_diagnostic", value };
      return new Promise((resolve, reject) => enqueue({ id, message, resolve, reject }));
    },
    // frees title channel
    ack(id) {
      const pending = requests.get(id);
      if (!pending || pending.acked) return;
      pending.acked = true;
      if (pending.reassertTimer) {
        clearTimeout(pending.reassertTimer);
        pending.reassertTimer = 0;
      }
      clearTimeout(pending.timeout);
      pending.timeout = setTimeout(() => {
        requests.delete(id);
        pending.reject(new Error("feature request timed out"));
      }, 60_000);
      releaseTitle(pending);
      sending = false;
      if (queue.length) {
        setTimeout(flushQueue, 10);
      }
    },
    receive(id, response) {
      const pending = requests.get(id);
      if (!pending) return;
      clearTimeout(pending.timeout);
      requests.delete(id);
      if (response?.error) pending.reject(new Error(response.error));
      else pending.resolve(response);
      if (pending.acked) return;
      releaseTitle(pending);
      sending = false;
      if (queue.length) {
        setTimeout(flushQueue, 10);
      }
    },
  };

  function apply(name) {
    const feature = features.get(name);
    if (!feature) return;

    const enabled = Boolean(config[name]);
    if (enabled === feature.active) {
      // Disabled modules must stay stopped. Several update hooks initialize DSP,
      // bind media or rebuild an observer; start() applies the latest settings
      // when a module is enabled, and stop() is its cleanup boundary.
      if (enabled) {
        try {
          feature.update?.(config, api);
        } catch {}
      }
      return;
    }

    if (enabled) {
      if (!document.documentElement && document.readyState === "loading") {
        // The single DOMContentLoaded handler below starts all pending features.
        return;
      }
      try {
        feature.start?.(config, api);
        feature.active = true;
      } catch {}
    } else {
      try {
        feature.stop?.(api);
      } catch {}
      feature.active = false;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    for (const [name, feature] of features) {
      if (!feature.active && config[name]) apply(name);
    }
  }, { once: true });

  const PLAYER_BAR_TEXT_SELECTORS = [
    "ytmusic-player-bar .content-info-wrapper",
    "[slot='player-bar'] .content-info-wrapper",
    "[slot='player-bar'] .ytMusicMiniPlayerTrackInfo",
    "[slot='player-bar'] .ytMusicSmallViewportMiniplayerTrackInfo",
    "ytmusic-player-bar .time-info",
    "[slot='player-bar'] .ytMusicMiniPlayerTimeInfo",
  ];

  const PLAYER_BAR_TEXT_CLOSEST = PLAYER_BAR_TEXT_SELECTORS.join(", ");

  const CONTENT_TEXT_SELECTORS = [
    ...PLAYER_BAR_TEXT_SELECTORS,
    "#synced-lyrics-container",
    ".synced-lyrics-wrapper",
    ".synced-lyrics-vlist",
    ".synced-line",
    ".text-lyrics",
    ".lyrics-line",
    "ytmusic-description-shelf-renderer",
    "ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS']",
    "#tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS']",
    ".description.ytmusic-description-shelf-renderer",
    "ytmusic-c4-tabbed-header-renderer",
    "ytmusic-visual-header-renderer",
    "ytmusic-header-renderer",
    "ytmusic-responsive-header-renderer",
    "ytmusic-detail-header-renderer",
    "ytmusic-editable-playlist-detail-header-renderer",
    "ytmusic-immersive-header-renderer",
    "ytmusic-full-bleed-header-renderer",
    "ytmusic-carousel-shelf-basic-header-renderer",
    "ytmusic-data-bound-header-renderer",
    "ytmusic-shelf-renderer .header",
    "ytmusic-carousel-shelf-renderer .header",
    "ytmusic-music-card-shelf-header-basic-renderer",
    "ytmusic-card-shelf-renderer",
    "ytmusic-playlist-panel-renderer .header",
    "yt-page-header-renderer",
    "yt-page-header-view-model",
    "ytmusic-browse-response #header",
    "ytmusic-browse-response h1",
    "ytmusic-browse-response h2",
    "ytmusic-browse-response h3",
    "ytmusic-browse-response yt-formatted-string",
    "ytmusic-browse-response yt-attributed-string",
    "ytmusic-search-page yt-formatted-string",
    "ytmusic-search-page yt-attributed-string",
    "ytmusic-player-page yt-formatted-string",
    "ytmusic-player-page yt-attributed-string",
    "ytmusic-responsive-list-item-renderer",
    "ytmusic-two-row-item-renderer",
    "ytmusic-multi-row-list-item-renderer",
    "ytmusic-list-item-renderer",
    "ytmusic-player-queue-item",
    "ytmusic-playlist-panel-video-renderer",
    "ytmusic-message-renderer",
    "ytmusic-comment-renderer",
    "ytd-comment-renderer",
  ];

  const ALLOW_TEXT_CLOSEST = [
    ...CONTENT_TEXT_SELECTORS,
    "ytmusic-search-box",
  ].join(", ");

  const UI_CONTROL_NO_SELECT_SELECTORS = [
    "#liebe-cyber-titlebar",
    "#ytm-settings-modal",
    "#ytm-pm-dialog",
    "ytmusic-nav-bar",
    "tp-yt-app-drawer",
    "ytmusic-guide-renderer",
    "ytmusic-pivot-bar-renderer",
    "ytmusic-menu-popup-renderer",
    "ytmusic-menu-renderer",
    "ytmusic-chip-cloud-renderer",
    "ytmusic-play-button-renderer",
    "ytmusic-like-button-renderer",
    "ytmusic-toggle-button-renderer",
    "button",
    "yt-button-renderer",
    "ytmusic-button-renderer",
    "yt-button-view-model",
    ".yt-spec-button-shape-next",
    "yt-touch-feedback-shape",
    "tp-yt-paper-button",
    "tp-yt-paper-icon-button",
    "yt-icon-button",
    "tp-yt-paper-tab",
    "tp-yt-paper-slider",
    "tp-yt-paper-ripple",
    "#progress-bar",
    "#volume-slider",
    "yt-icon",
    "svg",
    "img",
    "[role='button']",
    "[role='tab']",
    "[role='menuitem']",
    ".lyrics-translation",
  ];

  const UI_CONTROL_SELECTOR = UI_CONTROL_NO_SELECT_SELECTORS.join(", ");

  const APP_CHROME_CONTEXT_CLOSEST = [
    "#liebe-cyber-titlebar",
    "#ytm-settings-modal",
    "#ytm-pm-dialog",
    "ytmusic-menu-popup-renderer",
  ].join(", ");

  const getEventElements = (event) => {
    const nodes = typeof event?.composedPath === "function" ? event.composedPath() : [event?.target];
    const elements = [];
    for (const raw of nodes) {
      if (!raw) continue;
      const el = raw.nodeType === 3 ? raw.parentElement : raw;
      if (el) elements.push(el);
    }
    return elements;
  };

  const hasClosest = (event, selector) =>
    getEventElements(event).some((el) => typeof el.closest === "function" && el.closest(selector));

  const isEditableEl = (el) => {
    if (!el) return false;
    const tag = el.tagName?.toUpperCase?.();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el.isContentEditable);
  };

  const isEditableTarget = (event) => getEventElements(event).some(isEditableEl);

  const isAllowedTarget = (event) => {
    const elements = getEventElements(event);
    let seenRoots = null;
    for (const el of elements) {
      if (isEditableEl(el)) return true;
      if (typeof el.closest === "function") {
        // Deduplicate closest() per ShadowRoot/document tree: el.closest() already walks ancestors in that tree.
        const root = typeof el.getRootNode === "function" ? el.getRootNode() : null;
        if (root) {
          if (!seenRoots) seenRoots = new Set();
          if (seenRoots.has(root)) continue;
          seenRoots.add(root);
        }
        // Walk innermost-to-outermost so interactive buttons inside headers/cards stay unselectable.
        if (el.closest("ytmusic-search-box")) return true;
        if (el.closest(UI_CONTROL_SELECTOR)) return false;
        if (el.closest(ALLOW_TEXT_CLOSEST)) return true;
      }
    }
    return false;
  };

  const blockContextMenu = (e) => {
    const hasSelection =
      typeof window?.getSelection === "function" && String(window.getSelection() || "").length > 0;
    if (hasSelection && !hasClosest(e, APP_CHROME_CONTEXT_CLOSEST)) {
      // Keep browser native context menu ("Copy") instead of YouTube Music's custom track menu
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      return;
    }
    if (isEditableTarget(e) || hasClosest(e, "ytmusic-search-box")) return;
    if (hasClosest(e, "#synced-lyrics-container, .description.ytmusic-description-shelf-renderer")) return;
    e.preventDefault();
    e.stopPropagation();
    return false;
  };

  // block context menu except in editable fields, search box, or active text selections
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("contextmenu", blockContextMenu, true);
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    let textSelectDrag = null;
    let suppressNextClickUntil = 0;

    const setSelectingCursor = (active) => {
      const root = document.documentElement;
      if (!root?.classList) return;
      if (active) root.classList.add("ytm-selecting-text");
      else root.classList.remove("ytm-selecting-text");
    };

    let moveListening = false;
    const onTextSelectMouseMove = (e) => {
      if (!textSelectDrag || textSelectDrag.moved) return;
      const dx = (Number(e.clientX) || 0) - textSelectDrag.x;
      const dy = (Number(e.clientY) || 0) - textSelectDrag.y;
      if (dx * dx + dy * dy >= 9) {
        textSelectDrag.moved = true;
      }
    };
    const setMoveListening = (active) => {
      if (active === moveListening) return;
      moveListening = active;
      if (active) {
        document.addEventListener("mousemove", onTextSelectMouseMove, true);
      } else {
        document.removeEventListener?.("mousemove", onTextSelectMouseMove, true);
      }
    };

    const endTextSelectDrag = () => {
      if (textSelectDrag?.moved) {
        const selected = typeof window?.getSelection === "function" ? String(window.getSelection() || "") : "";
        if (selected.length > 0) {
          suppressNextClickUntil = Date.now() + 350;
        }
      }
      textSelectDrag = null;
      setMoveListening(false);
      setSelectingCursor(false);
    };

    document.addEventListener("contextmenu", blockContextMenu, true);
    document.addEventListener("selectstart", (e) => {
      if (isAllowedTarget(e)) return;
      e.preventDefault();
      return false;
    }, true);
    document.addEventListener("dragstart", (e) => {
      if (textSelectDrag || isAllowedTarget(e)) {
        e.preventDefault();
      }
    }, true);
    document.addEventListener("mousedown", (e) => {
      suppressNextClickUntil = 0;
      if (e?.button !== 0 || isEditableTarget(e) || !isAllowedTarget(e)) {
        textSelectDrag = null;
        setMoveListening(false);
        setSelectingCursor(false);
        return;
      }
      textSelectDrag = { x: Number(e.clientX) || 0, y: Number(e.clientY) || 0, moved: false };
      setMoveListening(true);
      setSelectingCursor(true);
    }, true);
    document.addEventListener("mouseup", endTextSelectDrag, true);
    document.addEventListener("dragend", endTextSelectDrag, true);
    document.addEventListener("pointercancel", endTextSelectDrag, true);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("blur", endTextSelectDrag);
    }
    document.addEventListener("click", (e) => {
      if (Date.now() <= suppressNextClickUntil && isAllowedTarget(e)) {
        suppressNextClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
      }
    }, true);
  }

  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const contentWhere = `:where(${CONTENT_TEXT_SELECTORS.join(", ")})`;
    const noSelectSelectors = [
      "#liebe-cyber-titlebar, #liebe-cyber-titlebar *",
      "ytmusic-nav-bar, ytmusic-nav-bar *",
      "tp-yt-app-drawer, tp-yt-app-drawer *",
      "ytmusic-guide-renderer, ytmusic-guide-renderer *",
      "ytmusic-pivot-bar-renderer, ytmusic-pivot-bar-renderer *",
      "ytmusic-menu-popup-renderer, ytmusic-menu-popup-renderer *",
      "ytmusic-menu-renderer, ytmusic-menu-renderer *",
      "ytmusic-chip-cloud-renderer, ytmusic-chip-cloud-renderer *",
      "ytmusic-play-button-renderer, ytmusic-play-button-renderer *",
      "ytmusic-like-button-renderer, ytmusic-like-button-renderer *",
      "ytmusic-toggle-button-renderer, ytmusic-toggle-button-renderer *",
      "button, button *",
      "yt-button-renderer, yt-button-renderer *",
      "ytmusic-button-renderer, ytmusic-button-renderer *",
      "yt-button-view-model, yt-button-view-model *",
      ".yt-spec-button-shape-next, .yt-spec-button-shape-next *",
      "yt-touch-feedback-shape, yt-touch-feedback-shape *",
      "tp-yt-paper-button, tp-yt-paper-button *",
      "tp-yt-paper-icon-button, tp-yt-paper-icon-button *",
      "yt-icon-button, yt-icon-button *",
      "tp-yt-paper-tab, tp-yt-paper-tab *",
      "tp-yt-paper-slider, tp-yt-paper-slider *",
      "tp-yt-paper-ripple, tp-yt-paper-ripple *",
      "#progress-bar, #progress-bar *",
      "#volume-slider, #volume-slider *",
      "yt-icon, yt-icon *",
      "svg, svg *",
      "img",
      "[role='button'], [role='button'] *",
      "[role='tab'], [role='tab'] *",
      "[role='menuitem'], [role='menuitem'] *",
      ".lyrics-translation, .lyrics-translation *",
    ].join(",\n      ");

    const guardStyle = document.createElement("style");
    guardStyle.id = "ytm-guard-style";
    guardStyle.textContent = `
      html, body {
        -webkit-user-select: none !important;
        -moz-user-select: none !important;
        -ms-user-select: none !important;
        user-select: none !important;
      }
      html.ytm-selecting-text,
      html.ytm-selecting-text * {
        cursor: text !important;
      }
      input, textarea, [contenteditable="true"], [contenteditable=""],
      ytmusic-search-box, ytmusic-search-box * {
        -webkit-user-select: text !important;
        -moz-user-select: text !important;
        -ms-user-select: text !important;
        user-select: text !important;
      }
      input, textarea, [contenteditable="true"], [contenteditable=""],
      ytmusic-search-box input {
        cursor: text !important;
      }
      ${contentWhere},
      ${contentWhere} * {
        -webkit-user-select: text !important;
        -moz-user-select: text !important;
        -ms-user-select: text !important;
        user-select: text !important;
        -webkit-user-drag: none !important;
        user-drag: none !important;
        cursor: default !important;
      }
      ${contentWhere} a,
      ${contentWhere} a * {
        cursor: pointer !important;
      }
      ytmusic-player-bar .content-info-wrapper,
      ytmusic-player-bar .content-info-wrapper *,
      [slot="player-bar"] .content-info-wrapper,
      [slot="player-bar"] .content-info-wrapper *,
      [slot="player-bar"] .ytMusicMiniPlayerTrackInfo,
      [slot="player-bar"] .ytMusicMiniPlayerTrackInfo *,
      [slot="player-bar"] .ytMusicSmallViewportMiniplayerTrackInfo,
      [slot="player-bar"] .ytMusicSmallViewportMiniplayerTrackInfo *,
      ytmusic-player-bar .time-info,
      [slot="player-bar"] .ytMusicMiniPlayerTimeInfo {
        -webkit-user-select: text !important;
        -moz-user-select: text !important;
        -ms-user-select: text !important;
        user-select: text !important;
        -webkit-user-drag: none !important;
        user-drag: none !important;
        cursor: default !important;
      }
      ytmusic-player-bar .content-info-wrapper a,
      ytmusic-player-bar .content-info-wrapper a *,
      [slot="player-bar"] .content-info-wrapper a,
      [slot="player-bar"] .content-info-wrapper a *,
      [slot="player-bar"] .ytMusicMiniPlayerTrackInfo a,
      [slot="player-bar"] .ytMusicMiniPlayerTrackInfo a *,
      [slot="player-bar"] .ytMusicSmallViewportMiniplayerTrackInfo a,
      [slot="player-bar"] .ytMusicSmallViewportMiniplayerTrackInfo a * {
        cursor: pointer !important;
      }
      ${noSelectSelectors} {
        -webkit-user-select: none !important;
        -moz-user-select: none !important;
        -ms-user-select: none !important;
        user-select: none !important;
      }
      #synced-lyrics-container,
      #synced-lyrics-container *,
      .synced-line,
      .synced-line *,
      .synced-lyrics-wrapper,
      .synced-lyrics-wrapper *,
      .text-lyrics,
      .text-lyrics *,
      .lyrics-line,
      .lyrics-line *,
      .synced-lyrics-vlist,
      .synced-lyrics-vlist *,
      ytmusic-description-shelf-renderer,
      ytmusic-description-shelf-renderer *,
      ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'],
      ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] *,
      #tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'],
      #tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] *,
      .description.ytmusic-description-shelf-renderer,
      .description.ytmusic-description-shelf-renderer * {
        -webkit-user-select: text !important;
        -moz-user-select: text !important;
        -ms-user-select: text !important;
        user-select: text !important;
      }
      ${contentWhere} ::selection,
      #synced-lyrics-container ::selection,
      ytmusic-description-shelf-renderer ::selection,
      ytmusic-player-bar ::selection,
      [slot="player-bar"] ::selection {
        background: rgba(255, 255, 255, 0.28) !important;
        color: #ffffff !important;
      }
    `;
    const injectGuard = () => {
      const target = document.head || document.documentElement || document.body;
      if (target && typeof target.appendChild === "function") {
        if (!document.getElementById?.("ytm-guard-style")) target.appendChild(guardStyle);
      } else {
        setTimeout(injectGuard, 50);
      }
    };
    injectGuard();
  }

  function isRendered(element) {
    if (typeof element.getClientRects === "function") {
      return element.getClientRects().length > 0;
    }
    return element.offsetParent !== null;
  }

  // unblock clicks
  function clearOrphanedInert() {
    if (document?.hidden === true || typeof document?.querySelector !== "function") {
      return;
    }
    const layout = document.querySelector("ytmusic-app-layout[inert]");
    if (!layout) {
      return;
    }
    const dialog = document.querySelector(
      "tp-yt-paper-dialog:not([style*='display: none']), ytmusic-dialog:not([style*='display: none']), #ytm-settings-modal.open, #ytm-restart-dialog"
    );
    if (dialog && isRendered(dialog)) {
      return;
    }
    layout.removeAttribute("inert");
    if (typeof document.querySelectorAll === "function") {
      for (const backdrop of document.querySelectorAll("tp-yt-iron-overlay-backdrop.opened")) {
        backdrop.classList?.remove?.("opened");
        backdrop.removeAttribute?.("opened");
        if (backdrop.style) {
          backdrop.style.pointerEvents = "none";
        }
      }
    }
  }

  if (typeof window?.addEventListener === "function") {
    window.addEventListener("pointerdown", clearOrphanedInert, true);
    window.addEventListener("focus", clearOrphanedInert);
  }
  if (typeof document?.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") clearOrphanedInert();
    });
  }
  if (typeof setInterval === "function") {
    setInterval(clearOrphanedInert, 30000);
  }

  window.__ytmFeatures = api;
  api.configure(window.__ytmFeatureConfig || {});
})();
