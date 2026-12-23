(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  const runtime = window.__ytmFeatures;
  if (!runtime || window.__ytmReplaceDownloadMenuInstalled) return;
  window.__ytmReplaceDownloadMenuInstalled = true;

  const STYLE_ID = "ytm-replace-download-menu-style";
  const COPY_ITEM_ATTR = "data-ytm-copy-track-item";
  const HIDDEN_DOWNLOAD_ATTR = "data-ytm-hidden-download";
  const TRIGGER_TTL_MS = 5000;

  const SOURCE_SELECTOR = [
    "ytmusic-player-queue-item",
    "ytmusic-responsive-list-item-renderer",
    "ytmusic-two-row-item-renderer",
    "ytmusic-list-item-renderer",
    "ytmusic-player-bar",
    "[slot='player-bar']",
    "ytmusic-miniplayer",
    "ytmusic-responsive-header-renderer",
    "ytmusic-detail-header-renderer",
    "ytmusic-editable-playlist-detail-header-renderer",
  ].join(", ");

  const STYLES = `
ytmusic-menu-popup-renderer #items > [${HIDDEN_DOWNLOAD_ATTR}="1"],
ytmusic-menu-popup-renderer tp-yt-paper-listbox > [${HIDDEN_DOWNLOAD_ATTR}="1"],
ytmusic-menu-popup-renderer ytmusic-menu-service-item-download-renderer[${HIDDEN_DOWNLOAD_ATTR}="1"],
ytmusic-menu-popup-renderer [${HIDDEN_DOWNLOAD_ATTR}="1"] {
  display: none !important;
}
ytmusic-menu-popup-renderer [${COPY_ITEM_ATTR}="1"] {
  min-height: 30px !important;
  height: 30px !important;
  max-height: 30px !important;
  display: flex !important;
  align-items: center !important;
  box-sizing: border-box !important;
  padding: 0 12px !important;
  margin: 1px 5px !important;
  border-radius: 6px !important;
  width: calc(100% - 10px) !important;
  background: transparent !important;
  border: none !important;
  color: #f1f1f1 !important;
  font-family: "YouTube Sans", Roboto, "Segoe UI", system-ui, sans-serif !important;
  font-size: 13px !important;
  font-weight: 400 !important;
  line-height: 19px !important;
  text-align: left !important;
  cursor: pointer !important;
  outline: none !important;
  user-select: none !important;
  transition: background 0.1s ease !important;
}
ytmusic-menu-popup-renderer [${COPY_ITEM_ATTR}="1"]:hover,
ytmusic-menu-popup-renderer [${COPY_ITEM_ATTR}="1"]:focus-visible {
  background: rgba(255, 255, 255, 0.1) !important;
}
ytmusic-menu-popup-renderer [${COPY_ITEM_ATTR}="1"]:active {
  background: rgba(255, 255, 255, 0.16) !important;
}
ytmusic-menu-popup-renderer [${COPY_ITEM_ATTR}="1"] .ytm-copy-icon {
  width: 17px !important;
  height: 17px !important;
  min-width: 17px !important;
  margin: 0 12px 0 0 !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  color: rgba(255, 255, 255, 0.78) !important;
  flex-shrink: 0 !important;
}
ytmusic-menu-popup-renderer [${COPY_ITEM_ATTR}="1"] .ytm-copy-label {
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  flex: 1 1 auto !important;
  color: #f1f1f1 !important;
}
`;

  let enabled = false;
  let installed = false;
  let popupObserver = null;
  let observingPopupOnly = false;
  let syncScheduled = false;
  let lastTriggerNode = null;
  let lastTriggerAt = 0;

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function ytText(value) {
    if (typeof value === "string") return clean(value);
    if (!value || typeof value !== "object") return "";
    if (typeof value.simpleText === "string") return clean(value.simpleText);
    if (Array.isArray(value.runs)) {
      return clean(value.runs.map((run) => (run && run.text) || "").join(""));
    }
    return "";
  }

  function isNoiseSegment(segment) {
    const text = clean(segment);
    if (!text) return true;
    const lower = text.toLowerCase();
    if (/^(?:\d{1,3}:)?\d{1,2}:\d{2}$/.test(text)) return true;
    if (/^(?:19|20)\d{2}$/.test(text)) return true;
    if (/^(?:песня|song|видео|video|клип|трек|track|сингл|single|альбом|album|плейлист|playlist|ep|подкаст|podcast|выпуск|episode|исполнитель|artist)$/i.test(lower)) {
      return true;
    }
    if (/(?:просл\.|прослуш|просм|views?|plays?|subscribers?|подписч|треков|песен|songs?|tracks?|миллион|тыс\.?\s*про)/i.test(lower)) {
      return true;
    }
    if (lower === "youtube music" || lower === "music.youtube.com" || lower === "youtube") {
      return true;
    }
    return false;
  }

  function extractArtistsFromRuns(runs) {
    if (!Array.isArray(runs) || !runs.length) return "";
    const explicitArtists = [];
    for (const run of runs) {
      const pageType = String(
        run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
          ?.browseEndpointContextMusicConfig?.pageType || ""
      );
      if (
        pageType === "MUSIC_PAGE_TYPE_ARTIST" ||
        pageType === "MUSIC_PAGE_TYPE_USER_CHANNEL"
      ) {
        const name = clean(run.text);
        if (name && !isNoiseSegment(name) && !explicitArtists.includes(name)) {
          explicitArtists.push(name);
        }
      }
    }
    if (explicitArtists.length) {
      return explicitArtists.join(", ");
    }

    const beforeBullet = [];
    for (const run of runs) {
      const txt = String(run?.text || "");
      const trimmed = clean(txt);
      if (!trimmed) continue;
      if (trimmed === "•" || trimmed === "·") {
        if (beforeBullet.length) break;
        continue;
      }
      if (trimmed === "," || trimmed === "&" || trimmed === "и") {
        if (beforeBullet.length) beforeBullet.push(trimmed);
        continue;
      }
      if (isNoiseSegment(trimmed)) {
        if (beforeBullet.length) break;
        continue;
      }
      beforeBullet.push(trimmed);
    }
    return clean(
      beforeBullet
        .join(" ")
        .replace(/\s+,/g, ",")
        .replace(/,\s*$/, "")
    );
  }

  function extractArtistFromBylineText(raw) {
    const text = clean(raw);
    if (!text) return "";
    const segments = text
      .split(/\s*[•·]\s*/)
      .map(clean)
      .filter((seg) => !isNoiseSegment(seg));
    return segments[0] || "";
  }

  function extractFromPlayerBar(root) {
    const meta = navigator.mediaSession?.metadata;
    const domTitle = clean(
      root?.querySelector?.(".title, yt-formatted-string.title")?.textContent
    );
    const title = clean(meta?.title) || domTitle;
    const domArtist = extractArtistFromBylineText(
      root?.querySelector?.(".byline, yt-formatted-string.byline")?.textContent
    );
    const metaArtist = clean(meta?.artist);
    const artist = metaArtist && !isNoiseSegment(metaArtist) ? metaArtist : domArtist;
    return title ? { artist, title, kind: "track" } : null;
  }

  function extractFromQueueItem(node) {
    const data = node.data?.playlistPanelVideoRenderer || node.data;
    const dataTitle = data ? ytText(data.title) : "";
    const domTitle = clean(
      node.querySelector?.(".song-title, yt-formatted-string.song-title, .title")?.textContent
    );
    const title = dataTitle || domTitle;
    if (!title) return null;

    const runs =
      data?.longBylineText?.runs ||
      data?.shortBylineText?.runs ||
      null;
    const dataArtist = runs ? extractArtistsFromRuns(runs) : "";
    const domArtist = extractArtistFromBylineText(
      node.querySelector?.(".byline, yt-formatted-string.byline")?.textContent
    );
    return {
      artist: dataArtist || domArtist,
      title,
      kind: "track",
    };
  }

  function extractFromResponsiveListItem(node) {
    const data = node.data;
    let title = "";
    let artist = "";

    if (data && typeof data === "object") {
      const flex = Array.isArray(data.flexColumns) ? data.flexColumns : [];
      const col0 = flex[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
      title = ytText(col0) || ytText(data.title);
      for (let i = 1; i < flex.length; i += 1) {
        const runs = flex[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
        const candidate = extractArtistsFromRuns(runs);
        if (candidate) {
          artist = candidate;
          break;
        }
      }
    }

    if (!title) {
      title = clean(
        node.querySelector?.(
          ".title-column .title, .title-column yt-formatted-string, yt-formatted-string.title, .title"
        )?.textContent
      );
    }
    if (!artist) {
      const bylineEl =
        node.querySelector?.(
          ".secondary-flex-columns yt-formatted-string, .secondary-flex-columns .flex-column, .byline"
        );
      artist = extractArtistFromBylineText(bylineEl?.textContent);
    }

    return title ? { artist, title, kind: "track" } : null;
  }

  function extractFromTwoRowItem(node) {
    const data = node.data;
    const title =
      (data ? ytText(data.title) : "") ||
      clean(node.querySelector?.(".title, yt-formatted-string.title")?.textContent);
    if (!title) return null;

    const runs = data?.subtitle?.runs;
    const artist =
      (runs ? extractArtistsFromRuns(runs) : "") ||
      extractArtistFromBylineText(
        node.querySelector?.(".subtitle, yt-formatted-string.subtitle")?.textContent
      );
    return { artist, title, kind: "track" };
  }

  function extractFromHeader(node) {
    const title = clean(
      node.querySelector?.("h1, .title, yt-formatted-string.title")?.textContent
    );
    if (!title) return null;
    const artist = extractArtistFromBylineText(
      node.querySelector?.(".subtitle, .second-subtitle, yt-formatted-string.subtitle")?.textContent
    );
    return { artist, title, kind: "collection" };
  }

  function extractInfoFromNode(node) {
    if (!node || !node.tagName) return null;
    const tag = node.tagName.toLowerCase();
    if (tag === "ytmusic-player-queue-item") return extractFromQueueItem(node);
    if (tag === "ytmusic-responsive-list-item-renderer" || tag === "ytmusic-list-item-renderer") {
      return extractFromResponsiveListItem(node);
    }
    if (tag === "ytmusic-two-row-item-renderer") return extractFromTwoRowItem(node);
    if (tag === "ytmusic-player-bar" || tag === "ytmusic-miniplayer" || node.getAttribute?.("slot") === "player-bar") {
      return extractFromPlayerBar(node);
    }
    if (
      tag === "ytmusic-responsive-header-renderer" ||
      tag === "ytmusic-detail-header-renderer" ||
      tag === "ytmusic-editable-playlist-detail-header-renderer"
    ) {
      return extractFromHeader(node);
    }
    return null;
  }

  function formatTrackCopyText(info) {
    if (!info || !info.title) return "";
    const title = clean(info.title);
    const artist = clean(info.artist);
    if (!artist) return title;
    const lowerTitle = title.toLowerCase();
    const lowerArtist = artist.toLowerCase();
    if (
      lowerTitle.startsWith(`${lowerArtist} - `) ||
      lowerTitle.startsWith(`${lowerArtist} — `)
    ) {
      return title;
    }
    return `${artist} - ${title}`;
  }

  function resolveMenuSource(menu) {
    const dropdown = menu.closest?.("tp-yt-iron-dropdown");
    const posTarget = dropdown?.positionTarget;
    if (posTarget && typeof posTarget.closest === "function") {
      const matched = posTarget.closest(SOURCE_SELECTOR);
      const info = extractInfoFromNode(matched);
      if (info) return info;
    }

    if (
      lastTriggerNode &&
      lastTriggerNode.isConnected !== false &&
      Date.now() - lastTriggerAt <= TRIGGER_TTL_MS
    ) {
      const info = extractInfoFromNode(lastTriggerNode);
      if (info) return info;
    }

    const bar = document.querySelector?.("ytmusic-player-bar, [slot='player-bar'], ytmusic-miniplayer");
    return extractFromPlayerBar(bar);
  }

  function isDownloadMenuItem(node) {
    if (!node || !node.tagName) return false;
    const tag = node.tagName.toLowerCase();
    if (tag === "ytmusic-menu-service-item-download-renderer") {
      return true;
    }
    if (tag === "ytmusic-menu-service-item-renderer" || tag === "ytmusic-menu-navigation-item-renderer") {
      const data = node.data;
      const iconType = String(data?.icon?.iconType || "").toUpperCase();
      if (
        iconType === "DOWNLOAD" ||
        iconType === "OFFLINE_PIN" ||
        iconType === "MUSIC_DOWNLOAD" ||
        iconType === "GET_APP" ||
        iconType === "DOWNLOAD_FOR_OFFLINE"
      ) {
        return true;
      }
      if (
        data?.serviceEndpoint?.offlineVideoEndpoint ||
        data?.navigationEndpoint?.offlinePlaylistEndpoint ||
        data?.serviceEndpoint?.offlinePlaylistEndpoint
      ) {
        return true;
      }
      const label = clean(
        node.querySelector?.("yt-formatted-string, .text")?.textContent || node.textContent
      ).toLowerCase();
      if (label === "скачать" || label === "download" || label === "завантажити") {
        return true;
      }
    }
    return false;
  }

  function createCopyIcon() {
    const wrap = document.createElement("span");
    wrap.className = "ytm-copy-icon";
    if (typeof document.createElementNS === "function") {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "18");
      svg.setAttribute("height", "18");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(ns, "path");
      path.setAttribute(
        "d",
        "M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z"
      );
      svg.appendChild(path);
      wrap.appendChild(svg);
    }
    return wrap;
  }

  function copyText(text) {
    const cleanValue = clean(text);
    if (!cleanValue) return Promise.resolve(false);

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(cleanValue).then(
        () => true,
        () => copyFallback(cleanValue)
      );
    }
    return Promise.resolve(copyFallback(cleanValue));
  }

  function copyFallback(value) {
    try {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      area.style.pointerEvents = "none";
      document.body?.appendChild(area);
      area.select?.();
      const ok = Boolean(document.execCommand?.("copy"));
      area.remove?.();
      return ok;
    } catch {
      return false;
    }
  }

  function closePopupMenu(menu) {
    const dropdown = menu.closest?.("tp-yt-iron-dropdown");
    if (dropdown) {
      if (typeof dropdown.close === "function") {
        dropdown.close();
        return;
      }
      if ("opened" in dropdown) {
        dropdown.opened = false;
        return;
      }
      dropdown.removeAttribute?.("opened");
    }
    try {
      document.body?.click?.();
    } catch {}
  }

  function hideDownloadItem(node) {
    if (node.getAttribute?.(HIDDEN_DOWNLOAD_ATTR) !== "1") {
      node.setAttribute(HIDDEN_DOWNLOAD_ATTR, "1");
    }
    const hasHidden =
      typeof node.hasAttribute === "function"
        ? node.hasAttribute("hidden")
        : node.getAttribute?.("hidden") !== null;
    if (!hasHidden) {
      node.setAttribute("hidden", "");
    }
    if (node.getAttribute?.("aria-hidden") !== "true") {
      node.setAttribute("aria-hidden", "true");
    }
    if (node.style?.getPropertyValue?.("display") !== "none") {
      node.style?.setProperty?.("display", "none", "important");
    }
  }

  function buildCopyMenuItem(menu) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute(COPY_ITEM_ATTR, "1");
    button.setAttribute("role", "menuitem");

    const icon = createCopyIcon();
    const label = document.createElement("span");
    label.className = "ytm-copy-label";
    label.textContent = "Скопировать название трека";
    button.append(icon, label);

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const resolved = resolveMenuSource(menu);
      const copyPayload = formatTrackCopyText(resolved) || clean(button.dataset?.copyPayload);
      closePopupMenu(menu);

      if (!copyPayload) {
        window.__ytmUi?.toast?.("Не удалось определить название трека", {
          kind: "error",
          key: "copy-track-name",
        });
        return;
      }

      copyText(copyPayload).then((ok) => {
        if (ok) {
          window.__ytmUi?.toast?.(`Скопировано: ${copyPayload}`, {
            kind: "success",
            key: "copy-track-name",
            duration: 2400,
          });
        } else {
          window.__ytmUi?.toast?.("Не удалось скопировать в буфер обмена", {
            kind: "error",
            key: "copy-track-name",
          });
        }
      });
    });

    return button;
  }

  function updateCopyButtonLabel(button, menu) {
    const resolved = resolveMenuSource(menu);
    const payload = formatTrackCopyText(resolved);
    const targetText =
      resolved?.kind === "collection" ? "Скопировать название" : "Скопировать название трека";
    const label = button.querySelector?.(".ytm-copy-label");
    if (label && label.textContent !== targetText) {
      label.textContent = targetText;
    }
    if (button.dataset && button.dataset.copyPayload !== payload) {
      button.dataset.copyPayload = payload;
    }
    const nextTitle = payload ? `Скопировать: ${payload}` : "Скопировать название трека";
    if (button.title !== nextTitle) {
      button.title = nextTitle;
    }
    if (button.getAttribute?.("aria-label") !== nextTitle) {
      button.setAttribute("aria-label", nextTitle);
    }
  }

  function syncMenu(menu) {
    if (!menu) return;
    const dropdown = menu.closest?.("tp-yt-iron-dropdown");
    if (
      dropdown &&
      (dropdown.getAttribute?.("aria-hidden") === "true" || dropdown.style?.display === "none")
    ) {
      return;
    }
    const container =
      menu.querySelector?.("tp-yt-paper-listbox, #items") ||
      menu;
    const items = Array.from(container.children || []);
    const downloadItem = items.find(isDownloadMenuItem);
    let copyButton = items.find((item) => item.getAttribute?.(COPY_ITEM_ATTR) === "1");

    if (!downloadItem) {
      if (copyButton && copyButton.parentNode) {
        copyButton.remove();
      }
      return;
    }

    hideDownloadItem(downloadItem);

    if (!copyButton) {
      copyButton = buildCopyMenuItem(menu);
    }

    if (copyButton.nextSibling !== downloadItem || copyButton.parentNode !== downloadItem.parentNode) {
      downloadItem.parentNode.insertBefore(copyButton, downloadItem);
    }
    updateCopyButtonLabel(copyButton, menu);
  }

  function syncAllMenus() {
    if (!enabled) return;
    try {
      const menus = document.querySelectorAll?.("ytmusic-menu-popup-renderer");
      if (!menus || !menus.length) return;
      for (const menu of menus) {
        syncMenu(menu);
      }
    } finally {
      // Discard our own DOM edits so popupObserver never self-triggers a 60fps loop.
      popupObserver?.takeRecords?.();
    }
  }

  function ensureStyle() {
    if (document.getElementById?.(STYLE_ID)) return;
    const target = document.head || document.documentElement;
    if (!target) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLES;
    target.appendChild(style);
  }

  function isOwnMenuMutation(mutations) {
    if (!Array.isArray(mutations) || !mutations.length) return false;
    return mutations.every((m) => {
      const target = m?.target;
      if (!target?.closest) return false;
      return Boolean(
        target.closest(`[${COPY_ITEM_ATTR}="1"], [${HIDDEN_DOWNLOAD_ATTR}="1"]`)
      );
    });
  }

  function scheduleSync(mutations) {
    if (!enabled) return;
    if (isOwnMenuMutation(mutations)) return;
    if (!observingPopupOnly && popupObserver) {
      const popup = document.querySelector?.("ytmusic-popup-container");
      if (popup) {
        observingPopupOnly = true;
        popupObserver.disconnect?.();
        popupObserver.observe(popup, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["opened", "hidden"],
        });
      }
    }
    if (syncScheduled) return;
    syncScheduled = true;
    const defer =
      typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame
        : (fn) => setTimeout(fn, 16);
    defer(() => {
      syncScheduled = false;
      syncAllMenus();
    });
  }

  function captureSource(event) {
    if (!enabled) return;
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return;
    if (target.closest("ytmusic-menu-popup-renderer")) return;
    const source = target.closest(SOURCE_SELECTOR);
    if (source) {
      lastTriggerNode = source;
      lastTriggerAt = Date.now();
    }
  }

  function installListeners() {
    if (installed) return;
    installed = true;
    document.addEventListener("pointerdown", captureSource, true);
    document.addEventListener("mousedown", captureSource, true);
    document.addEventListener("contextmenu", captureSource, true);
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter" || event.key === " " || event.key === "ContextMenu") {
          captureSource(event);
        }
      },
      true
    );
  }

  function attachObserver() {
    if (popupObserver || typeof MutationObserver !== "function") return;
    const popup = document.querySelector?.("ytmusic-popup-container");
    const root = popup || document.body || document.documentElement;
    if (!root) {
      setTimeout(attachObserver, 50);
      return;
    }
    observingPopupOnly = Boolean(popup);
    popupObserver = new MutationObserver(scheduleSync);
    popupObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["opened", "hidden"],
    });
  }

  function restoreOriginals() {
    for (const copyBtn of Array.from(document.querySelectorAll?.(`[${COPY_ITEM_ATTR}="1"]`) || [])) {
      copyBtn.remove?.();
    }
    for (const hiddenItem of Array.from(document.querySelectorAll?.(`[${HIDDEN_DOWNLOAD_ATTR}="1"]`) || [])) {
      hiddenItem.removeAttribute?.(HIDDEN_DOWNLOAD_ATTR);
      hiddenItem.removeAttribute?.("hidden");
      hiddenItem.removeAttribute?.("aria-hidden");
      hiddenItem.style?.removeProperty?.("display");
    }
  }

  function start() {
    enabled = true;
    ensureStyle();
    installListeners();
    attachObserver();
    syncAllMenus();
  }

  function stop() {
    enabled = false;
    popupObserver?.disconnect?.();
    popupObserver = null;
    observingPopupOnly = false;
    syncScheduled = false;
    restoreOriginals();
    document.getElementById?.(STYLE_ID)?.remove?.();
  }

  runtime.register("replace_download_menu", { start, stop });
  runtime.replaceDownloadMenu = {
    isDownloadMenuItem,
    extractInfoFromNode,
    formatTrackCopyText,
    syncAllMenus,
  };
})();
