(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  const runtime = window.__ytmFeatures;
  if (!runtime || window.__ytmResumePlaybackInstalled) return;
  window.__ytmResumePlaybackInstalled = true;

  const STORAGE_KEY = "ytm_resume_playback_v1";
  const PENDING_SEEK_KEY = "ytm_pending_resume_seek_v1";
  const STYLE_ID = "ytm-resume-playback-style";
  const TOAST_ID = "ytm-resume-toast";
  const HEADER_BTN_ID = "ytm-resume-header-btn";
  const AUTO_COLLAPSE_MS = 12_000;
  const SAVE_INTERVAL_MS = 20_000;
  const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const PENDING_SEEK_TTL_MS = 25_000;

  let enabled = false;
  let installed = false;
  let hasUserPlayedThisSession = false;
  let activeOffer = null;
  let showingHeaderPill = false;
  let lastSavedSignature = "";
  let lastSavedAt = 0;

  let toastEl = null;
  let headerEl = null;
  let navObserver = null;
  let navInsertScheduled = false;
  let saveTimer = 0;
  let collapseTimer = 0;
  let remainingCollapseMs = AUTO_COLLAPSE_MS;
  let collapseStartedAt = 0;
  let pendingSeekState = null;
  let pendingSeekTimer = 0;
  let cachedPlayer = null;

  const STYLES = `
#${TOAST_ID} {
  position: fixed;
  right: 20px;
  bottom: 96px;
  z-index: 2147483635;
  width: max-content;
  max-width: min(392px, calc(100vw - 32px));
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px 12px 10px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(20, 20, 24, 0.94);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 14px 38px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 59, 92, 0.12);
  color: #f3f3f5;
  font-family: Roboto, "Segoe UI", system-ui, sans-serif;
  overflow: hidden;
  animation: ytmx-pop-in 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
  transition: opacity 0.18s ease, transform 0.18s ease;
}
#${TOAST_ID}.leaving {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
  pointer-events: none;
}
#${TOAST_ID} .ytm-resume-cover-wrap {
  width: 42px;
  height: 42px;
  border-radius: 8px;
  overflow: hidden;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.1);
}
#${TOAST_ID} .ytm-resume-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#${TOAST_ID} .ytm-resume-info {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
#${TOAST_ID} .ytm-resume-kicker {
  font-size: 11px;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.64);
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${TOAST_ID} .ytm-resume-track {
  font-size: 13px;
  line-height: 1.25;
  color: #ffffff;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${TOAST_ID} .ytm-resume-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
#${TOAST_ID} .ytm-resume-cta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: none;
  border-radius: 999px;
  background: #ff3b5c;
  color: #ffffff;
  font: 600 12px/1 Roboto, "Segoe UI", system-ui, sans-serif;
  padding: 8px 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, transform 0.14s ease;
}
#${TOAST_ID} .ytm-resume-cta:hover {
  background: #ff1f47;
}
#${TOAST_ID} .ytm-resume-cta:active {
  transform: scale(0.96);
}
#${TOAST_ID} .ytm-resume-close {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.65);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 15px;
  line-height: 1;
  transition: background 0.14s ease, color 0.14s ease;
}
#${TOAST_ID} .ytm-resume-close:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}
#${TOAST_ID} .ytm-resume-bar {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  width: 100%;
  background: rgba(255, 59, 92, 0.72);
  transform-origin: left center;
  animation: ytmResumeCountdown ${AUTO_COLLAPSE_MS}ms linear forwards;
}
#${TOAST_ID}:hover .ytm-resume-bar {
  animation-play-state: paused;
}
@keyframes ytmResumeCountdown {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}

#${HEADER_BTN_ID} {
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  height: 30px !important;
  max-width: 240px !important;
  margin-right: 6px !important;
  padding: 0 6px 0 10px !important;
  border-radius: 999px !important;
  border: 1px solid rgba(255, 59, 92, 0.42) !important;
  background: rgba(255, 59, 92, 0.14) !important;
  color: #ffffff !important;
  font-family: Roboto, "Segoe UI", system-ui, sans-serif !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  box-sizing: border-box !important;
  flex-shrink: 1 !important;
  min-width: 0 !important;
  animation: ytmx-pop-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
}
#${HEADER_BTN_ID} .ytm-resume-header-play {
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  min-width: 0 !important;
  border: none !important;
  background: transparent !important;
  color: inherit !important;
  font: inherit !important;
  padding: 0 !important;
  cursor: pointer !important;
}
#${HEADER_BTN_ID} .ytm-resume-header-text {
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}
#${HEADER_BTN_ID} .ytm-resume-header-dismiss {
  width: 18px !important;
  height: 18px !important;
  border-radius: 50% !important;
  border: none !important;
  background: rgba(255, 255, 255, 0.08) !important;
  color: rgba(255, 255, 255, 0.78) !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  font-size: 12px !important;
  line-height: 1 !important;
  cursor: pointer !important;
  flex-shrink: 0 !important;
  padding: 0 !important;
}
#${HEADER_BTN_ID}:hover {
  background: rgba(255, 59, 92, 0.24) !important;
  border-color: rgba(255, 59, 92, 0.7) !important;
}
#${HEADER_BTN_ID} .ytm-resume-header-dismiss:hover {
  background: rgba(255, 255, 255, 0.2) !important;
  color: #ffffff !important;
}
@media (max-width: 1040px) {
  #${HEADER_BTN_ID} {
    max-width: 120px !important;
  }
}
@media (prefers-reduced-motion: reduce) {
  #${TOAST_ID}, #${TOAST_ID} .ytm-resume-bar, #${HEADER_BTN_ID} {
    animation: none !important;
    transition: none !important;
  }
}
`;

  function cleanText(value, maxLen = 180) {
    const normalized = String(value || "").replace(/\s+/g, " ").trim();
    return normalized.length > maxLen ? normalized.slice(0, maxLen) : normalized;
  }

  function isValidVideoId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);
  }

  function isValidListId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{2,128}$/.test(value);
  }

  function validArtworkUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const parsed = new URL(raw, location.origin);
      if (parsed.protocol !== "https:") return "";
      const host = parsed.hostname.toLowerCase();
      if (
        host === "i.ytimg.com" ||
        host === "lh3.googleusercontent.com" ||
        host === "music.youtube.com" ||
        host.endsWith(".googleusercontent.com") ||
        host.endsWith(".ggpht.com")
      ) {
        return parsed.toString();
      }
    } catch {}
    return "";
  }

  function extractYtImgVideoId(coverUrl) {
    if (!coverUrl || typeof coverUrl !== "string") return "";
    const match = coverUrl.match(/https:\/\/i\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\//i);
    return match ? match[1] : "";
  }

  function formatClock(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const secPad = String(secs).padStart(2, "0");
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, "0")}:${secPad}`;
    }
    return `${mins}:${secPad}`;
  }

  function sanitizeSnapshot(raw, now = Date.now()) {
    if (!raw || typeof raw !== "object") return null;
    const videoId = isValidVideoId(raw.videoId) ? raw.videoId : "";
    const title = cleanText(raw.title, 180);
    if (!videoId || !title || title === "YouTube Music") return null;

    const listId = isValidListId(raw.listId) ? raw.listId : "";
    const artist = cleanText(raw.artist, 140);
    const coverUrl = validArtworkUrl(raw.coverUrl);
    const durationNum = Number(raw.duration);
    const duration = Number.isFinite(durationNum) && durationNum > 0 ? Math.floor(durationNum) : 0;
    const elapsedNum = Number(raw.elapsed);
    let elapsed = Number.isFinite(elapsedNum) && elapsedNum >= 0 ? Math.floor(elapsedNum) : 0;
    if (duration > 15 && elapsed >= duration - 2) {
      elapsed = Math.max(0, duration - 5);
    } else if (duration > 0) {
      elapsed = Math.min(elapsed, duration);
    }

    const updatedAt = Number(raw.updatedAt);
    if (Number.isFinite(updatedAt) && updatedAt > 0 && now - updatedAt > SESSION_MAX_AGE_MS) {
      return null;
    }

    return {
      videoId,
      listId,
      title,
      artist,
      coverUrl,
      elapsed,
      duration,
      updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : now,
    };
  }

  function readStorageJson(storage, key) {
    try {
      const raw = storage?.getItem?.(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function writeStorageJson(storage, key, value) {
    try {
      if (value == null) storage?.removeItem?.(key);
      else storage?.setItem?.(key, JSON.stringify(value));
    } catch {}
  }

  function getPlayer() {
    if (cachedPlayer && cachedPlayer.isConnected === true) {
      return cachedPlayer;
    }
    const found = document.getElementById?.("movie_player") || document.querySelector?.("#movie_player, .html5-video-player") || null;
    cachedPlayer = found && found.isConnected === true ? found : null;
    return found;
  }

  function isAdShowing() {
    const player = getPlayer();
    if (
      player?.classList &&
      (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"))
    ) {
      return true;
    }
    return Boolean(
      document.querySelector?.(
        ".ad-showing, .ytp-ad-player-overlay, .ytp-ad-preview-container, .ytp-ad-skip-button-container"
      )
    );
  }

  function parseWatchParams(href) {
    if (!href) return { videoId: "", listId: "" };
    try {
      const url = new URL(href, location.origin || "https://music.youtube.com");
      const v = url.searchParams.get("v") || "";
      const list = url.searchParams.get("list") || "";
      return {
        videoId: isValidVideoId(v) ? v : "",
        listId: isValidListId(list) ? list : "",
      };
    } catch {
      return { videoId: "", listId: "" };
    }
  }

  function readWatchContext(coverUrl) {
    let videoId = "";
    let listId = "";

    const player = getPlayer();
    try {
      const data = player?.getVideoData?.();
      if (isValidVideoId(data?.video_id)) videoId = data.video_id;
      const pid = player?.getPlaylistId?.();
      if (isValidListId(pid)) listId = pid;
    } catch {}

    try {
      const queueItem = document.querySelector?.("ytmusic-player-queue-item[selected]");
      const endpoint = queueItem?.data?.navigationEndpoint?.watchEndpoint;
      if (!videoId && isValidVideoId(endpoint?.videoId)) videoId = endpoint.videoId;
      if (!listId && isValidListId(endpoint?.playlistId)) listId = endpoint.playlistId;
    } catch {}

    const linkSelectors = [
      "ytmusic-player-bar .title a[href*='watch']",
      "ytmusic-player-bar a[href*='watch?v=']",
      "[slot='player-bar'] a[href*='watch']",
      "ytmusic-player-queue-item[selected] a[href*='watch']",
      "ytmusic-player-page a[href*='watch']",
      "a.ytp-title-link[href*='watch']",
    ];
    for (const sel of linkSelectors) {
      const href = document.querySelector?.(sel)?.getAttribute?.("href");
      if (!href) continue;
      const parsed = parseWatchParams(href);
      if (!videoId && parsed.videoId) videoId = parsed.videoId;
      if (!listId && parsed.listId) listId = parsed.listId;
      if (videoId && listId) break;
    }

    if ((!videoId || !listId) && location.pathname === "/watch") {
      const locParsed = parseWatchParams(location.href);
      if (!videoId && locParsed.videoId) videoId = locParsed.videoId;
      if (!listId && locParsed.listId) listId = locParsed.listId;
    }

    if (!videoId && coverUrl) {
      const fromImg = extractYtImgVideoId(coverUrl);
      if (isValidVideoId(fromImg)) videoId = fromImg;
    }

    return { videoId, listId };
  }

  function readCoverUrl() {
    const artwork = navigator.mediaSession?.metadata?.artwork;
    if (Array.isArray(artwork)) {
      const best = artwork
        .slice()
        .sort((left, right) => {
          const lw = Number.parseInt(String(left?.sizes || "0").split("x")[0], 10) || 0;
          const rw = Number.parseInt(String(right?.sizes || "0").split("x")[0], 10) || 0;
          return rw - lw;
        })
        .map((item) => validArtworkUrl(item?.src))
        .find(Boolean);
      if (best) return best;
    }
    const imgSrc = document.querySelector?.(
      "ytmusic-player-bar img.image, ytmusic-player-bar img[src], [slot='player-bar'] img[src]"
    )?.getAttribute?.("src");
    return validArtworkUrl(imgSrc);
  }

  function readCurrentSnapshot() {
    if (isAdShowing()) return null;
    const media = runtime.media();
    if (media && media.ended === true) return null;

    const meta = navigator.mediaSession?.metadata;
    const title = cleanText(
      meta?.title ||
        document.querySelector?.("ytmusic-player-bar .title, [slot='player-bar'] .title")?.textContent ||
        getPlayer()?.getVideoData?.()?.title,
      180
    );
    if (!title || title === "YouTube Music") return null;

    const bylineRaw = cleanText(
      document.querySelector?.("ytmusic-player-bar .byline, [slot='player-bar'] .byline")?.textContent,
      140
    );
    const bylineArtist = bylineRaw ? bylineRaw.split(/\s+[•·-]\s+/)[0] : "";
    const artist = cleanText(meta?.artist || getPlayer()?.getVideoData?.()?.author || bylineArtist, 140);
    const coverUrl = readCoverUrl();
    const context = readWatchContext(coverUrl);
    if (!context.videoId) return null;

    let elapsed = Number(media?.currentTime);
    let duration = Number(media?.duration);
    if (!Number.isFinite(elapsed)) {
      try {
        elapsed = Number(getPlayer()?.getCurrentTime?.());
      } catch {}
    }
    if (!Number.isFinite(duration)) {
      try {
        duration = Number(getPlayer()?.getDuration?.());
      } catch {}
    }

    return sanitizeSnapshot({
      videoId: context.videoId,
      listId: context.listId,
      title,
      artist,
      coverUrl,
      elapsed: Number.isFinite(elapsed) && elapsed >= 0 ? Math.floor(elapsed) : 0,
      duration: Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : 0,
      updatedAt: Date.now(),
    });
  }

  function saveCurrentSession(force = false) {
    if (!enabled || !hasUserPlayedThisSession) return false;
    const now = Date.now();
    if (!force && now - lastSavedAt < SAVE_INTERVAL_MS) {
      return false;
    }
    const snapshot = readCurrentSnapshot();
    if (!snapshot) return false;

    const signature = `${snapshot.videoId}|${snapshot.listId}|${snapshot.elapsed}`;
    if (!force && signature === lastSavedSignature) {
      return false;
    }

    lastSavedSignature = signature;
    lastSavedAt = now;
    writeStorageJson(typeof localStorage === "object" ? localStorage : null, STORAGE_KEY, snapshot);
    return true;
  }

  function buildWatchUrl(snapshot) {
    const url = new URL("/watch", "https://music.youtube.com");
    url.searchParams.set("v", snapshot.videoId);
    if (isValidListId(snapshot.listId)) {
      url.searchParams.set("list", snapshot.listId);
    }
    if (snapshot.elapsed > 0) {
      url.searchParams.set("t", String(snapshot.elapsed));
    }
    return url.toString();
  }

  function navigateToUrl(targetUrl) {
    if (typeof location.assign === "function") {
      location.assign(targetUrl);
    } else {
      location.href = targetUrl;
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

  function createSvg(viewBox, width, height, pathD) {
    const ns = "http://www.w3.org/2000/svg";
    if (typeof document.createElementNS === "function") {
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", viewBox);
      svg.setAttribute("width", String(width));
      svg.setAttribute("height", String(height));
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", pathD);
      svg.appendChild(path);
      return svg;
    }
    return document.createElement("span");
  }

  function clearCollapseTimer() {
    clearTimeout(collapseTimer);
    collapseTimer = 0;
  }

  function hideToastElement() {
    clearCollapseTimer();
    const el = toastEl || document.getElementById?.(TOAST_ID);
    toastEl = null;
    if (!el) return;
    el.classList?.add?.("leaving");
    setTimeout(() => el.remove?.(), 180);
  }

  function hideHeaderPill() {
    showingHeaderPill = false;
    disconnectNavObserver();
    const el = headerEl || document.getElementById?.(HEADER_BTN_ID);
    headerEl = null;
    el?.remove?.();
  }

  function dismissOffer(moveToHeaderPill) {
    clearCollapseTimer();
    hideToastElement();
    if (moveToHeaderPill && activeOffer && enabled) {
      showingHeaderPill = true;
      mountHeaderPill();
      observeNavBar();
    } else {
      activeOffer = null;
      hideHeaderPill();
    }
  }

  function armCollapseTimer() {
    clearCollapseTimer();
    collapseStartedAt = Date.now();
    collapseTimer = setTimeout(() => {
      dismissOffer(true);
    }, Math.max(200, remainingCollapseMs));
  }

  function showToastBanner(snapshot) {
    if (!enabled || !snapshot || !document.body) return;
    ensureStyle();
    hideToastElement();

    const root = document.createElement("aside");
    root.id = TOAST_ID;
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Продолжить прослушивание");

    const coverWrap = document.createElement("div");
    coverWrap.className = "ytm-resume-cover-wrap";
    const fallbackNote = () => {
      coverWrap.textContent = "";
      const note = createSvg("0 0 24 24", 20, 20, "M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z");
      note.style.color = "rgba(255,255,255,0.65)";
      coverWrap.appendChild(note);
    };
    if (snapshot.coverUrl) {
      const img = document.createElement("img");
      img.className = "ytm-resume-cover";
      img.alt = "";
      img.src = snapshot.coverUrl;
      img.addEventListener("error", fallbackNote, { once: true });
      coverWrap.appendChild(img);
    } else {
      fallbackNote();
    }

    const info = document.createElement("div");
    info.className = "ytm-resume-info";
    const kicker = document.createElement("div");
    kicker.className = "ytm-resume-kicker";
    kicker.textContent =
      snapshot.elapsed >= 2
        ? `Остановились на · ${formatClock(snapshot.elapsed)}`
        : "Последний трек";
    const trackLine = document.createElement("div");
    trackLine.className = "ytm-resume-track";
    const fullTrack = snapshot.artist ? `${snapshot.title} — ${snapshot.artist}` : snapshot.title;
    trackLine.textContent = fullTrack;
    trackLine.title = fullTrack;
    info.append(kicker, trackLine);

    const actions = document.createElement("div");
    actions.className = "ytm-resume-actions";

    const cta = document.createElement("button");
    cta.type = "button";
    cta.className = "ytm-resume-cta";
    const playIcon = createSvg("0 0 24 24", 12, 12, "M8 5v14l11-7z");
    const ctaText = document.createElement("span");
    ctaText.textContent = "Продолжить";
    cta.append(playIcon, ctaText);
    cta.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      resumeOffer();
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ytm-resume-close";
    closeBtn.title = "Свернуть в шапку";
    closeBtn.setAttribute("aria-label", "Свернуть уведомление");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismissOffer(true);
    });

    actions.append(cta, closeBtn);

    const bar = document.createElement("div");
    bar.className = "ytm-resume-bar";

    root.addEventListener("mouseenter", () => {
      if (collapseTimer) {
        remainingCollapseMs = Math.max(200, remainingCollapseMs - (Date.now() - collapseStartedAt));
        clearCollapseTimer();
      }
    });
    root.addEventListener("mouseleave", () => {
      if (toastEl === root && activeOffer) {
        armCollapseTimer();
      }
    });

    root.append(coverWrap, info, actions, bar);
    document.body.appendChild(root);
    toastEl = root;
    remainingCollapseMs = AUTO_COLLAPSE_MS;
    armCollapseTimer();
  }

  function mountHeaderPill() {
    if (!enabled || !showingHeaderPill || !activeOffer) return;
    if (document.getElementById?.(HEADER_BTN_ID)) return;

    const rightContent =
      document.querySelector?.("ytmusic-nav-bar #right-content") ||
      document.querySelector?.("ytmusic-nav-bar .right-content") ||
      document.querySelector?.("#right-content");
    if (!rightContent) return;

    ensureStyle();
    const wrap = document.createElement("div");
    wrap.id = HEADER_BTN_ID;

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "ytm-resume-header-play";
    const summaryTitle = activeOffer.artist
      ? `${activeOffer.title} — ${activeOffer.artist}`
      : activeOffer.title;
    const timeSuffix = activeOffer.elapsed >= 2 ? ` · ${formatClock(activeOffer.elapsed)}` : "";
    playBtn.title = `Продолжить: ${summaryTitle}${timeSuffix}`;
    playBtn.setAttribute("aria-label", playBtn.title);

    const icon = createSvg("0 0 24 24", 12, 12, "M8 5v14l11-7z");
    icon.style.color = "var(--ytmx-accent)";
    icon.style.flexShrink = "0";
    const textSpan = document.createElement("span");
    textSpan.className = "ytm-resume-header-text";
    textSpan.textContent = `Продолжить${timeSuffix}`;
    playBtn.append(icon, textSpan);
    playBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      resumeOffer();
    });

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "ytm-resume-header-dismiss";
    dismissBtn.title = "Скрыть";
    dismissBtn.setAttribute("aria-label", "Скрыть кнопку продолжения");
    dismissBtn.textContent = "×";
    dismissBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismissOffer(false);
    });

    wrap.append(playBtn, dismissBtn);

    const anchor =
      rightContent.querySelector?.("#ytm-spotify-transfer-btn") ||
      rightContent.querySelector?.("#ytm-header-settings-btn") ||
      rightContent.querySelector?.("ytmusic-settings-button") ||
      rightContent.firstChild;
    if (anchor && anchor.parentNode === rightContent) {
      rightContent.insertBefore(wrap, anchor);
    } else {
      rightContent.appendChild(wrap);
    }
    headerEl = wrap;
  }

  function disconnectNavObserver() {
    if (navObserver) {
      navObserver.disconnect?.();
      navObserver = null;
    }
    navInsertScheduled = false;
  }

  function observeNavBar() {
    if (!showingHeaderPill || navObserver || typeof MutationObserver !== "function") return;
    const root = document.querySelector?.("ytmusic-nav-bar") || document.documentElement;
    if (!root) return;
    navObserver = new MutationObserver(() => {
      if (!showingHeaderPill || !activeOffer) {
        disconnectNavObserver();
        return;
      }
      if (document.getElementById?.(HEADER_BTN_ID)) return;
      if (navInsertScheduled) return;
      navInsertScheduled = true;
      setTimeout(() => {
        navInsertScheduled = false;
        mountHeaderPill();
      }, 150);
    });
    navObserver.observe(root, { childList: true, subtree: true });
  }

  function resumeOffer() {
    const target = activeOffer;
    if (!target) return;
    dismissOffer(false);

    const context = readWatchContext("");
    const media = runtime.media();
    if (context.videoId === target.videoId && media) {
      hasUserPlayedThisSession = true;
      if (
        target.elapsed > 0 &&
        (!Number.isFinite(media.duration) || media.duration <= 0 || target.elapsed < media.duration - 1)
      ) {
        try {
          media.currentTime = target.elapsed;
        } catch {}
      }
      try {
        const res = media.play?.();
        if (res && typeof res.catch === "function") res.catch(() => {});
      } catch {}
      saveCurrentSession(true);
      window.__ytmUi?.toast?.(`Продолжаем: ${target.title}`, { key: "resume-playback" });
      return;
    }

    writeStorageJson(typeof sessionStorage === "object" ? sessionStorage : null, PENDING_SEEK_KEY, {
      videoId: target.videoId,
      targetTime: target.elapsed,
      title: target.title,
      expiresAt: Date.now() + PENDING_SEEK_TTL_MS,
    });

    navigateToUrl(buildWatchUrl(target));
  }

  function clearPendingSeek() {
    clearTimeout(pendingSeekTimer);
    pendingSeekTimer = 0;
    pendingSeekState = null;
    writeStorageJson(typeof sessionStorage === "object" ? sessionStorage : null, PENDING_SEEK_KEY, null);
  }

  function tryApplyPendingSeek() {
    if (!pendingSeekState) return false;
    if (Date.now() > pendingSeekState.expiresAt) {
      clearPendingSeek();
      return false;
    }
    if (isAdShowing()) return false;

    const media = runtime.media();
    if (!media || media.readyState < 1) return false;

    const loadedContext = readWatchContext("");
    if (loadedContext.videoId && loadedContext.videoId !== pendingSeekState.videoId) {
      return false;
    }

    const duration = Number(media.duration);
    if (!Number.isFinite(duration) || duration <= 0) return false;

    const goal = pendingSeekState.targetTime;
    const restoredTitle = pendingSeekState.title;
    clearPendingSeek();

    if (goal > 1 && goal < duration - 1) {
      try {
        if (Math.abs((Number(media.currentTime) || 0) - goal) > 2) {
          media.currentTime = goal;
        }
      } catch {}
    }

    try {
      const res = media.play?.();
      if (res && typeof res.catch === "function") res.catch(() => {});
    } catch {}

    hasUserPlayedThisSession = true;
    saveCurrentSession(true);
    if (restoredTitle) {
      window.__ytmUi?.toast?.(`Продолжаем: ${restoredTitle}`, {
        key: "resume-playback",
        duration: 2400,
      });
    }
    return true;
  }

  function armPendingSeek(rawPending) {
    if (!rawPending || !isValidVideoId(rawPending.videoId)) {
      clearPendingSeek();
      return;
    }
    const expiresAt = Number(rawPending.expiresAt);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      clearPendingSeek();
      return;
    }
    pendingSeekState = {
      videoId: rawPending.videoId,
      targetTime: Math.max(0, Math.floor(Number(rawPending.targetTime) || 0)),
      title: cleanText(rawPending.title, 180),
      expiresAt,
    };

    if (tryApplyPendingSeek()) return;

    clearTimeout(pendingSeekTimer);
    const pollSeek = () => {
      if (!pendingSeekState) return;
      if (tryApplyPendingSeek()) return;
      pendingSeekTimer = setTimeout(pollSeek, 200);
    };
    pendingSeekTimer = setTimeout(pollSeek, 200);
  }

  function onPlaybackActive() {
    if (!enabled) return;
    if (pendingSeekState) {
      tryApplyPendingSeek();
      return;
    }
    if (isAdShowing()) return;
    hasUserPlayedThisSession = true;
    if (activeOffer) {
      dismissOffer(false);
    }
  }

  function onPlayingEvent() {
    onPlaybackActive();
    saveCurrentSession(true);
  }

  function onPauseOrSeekEvent() {
    if (!enabled || !hasUserPlayedThisSession || isAdShowing()) return;
    saveCurrentSession(true);
  }

  function onTrackChange(event) {
    cachedPlayer = null;
    if (!enabled) return;
    const detail = event?.detail;
    if (!detail) return;
    if (detail.playing) {
      onPlaybackActive();
    }
    if (hasUserPlayedThisSession) {
      saveCurrentSession(true);
    }
  }

  function onNavigateFinish() {
    cachedPlayer = null;
    if (showingHeaderPill && activeOffer) {
      mountHeaderPill();
    }
    if (pendingSeekState) {
      tryApplyPendingSeek();
    }
  }

  function onPageHide() {
    saveCurrentSession(true);
  }

  function onVisibilityChange() {
    if (document.hidden) {
      saveCurrentSession(true);
    }
  }

  function installListeners() {
    if (installed) return;
    installed = true;

    document.addEventListener("playing", onPlayingEvent, true);
    document.addEventListener("loadedmetadata", () => {
      if (pendingSeekState) tryApplyPendingSeek();
    }, true);
    document.addEventListener("canplay", () => {
      if (pendingSeekState) tryApplyPendingSeek();
    }, true);
    document.addEventListener("pause", onPauseOrSeekEvent, true);
    document.addEventListener("seeked", onPauseOrSeekEvent, true);
    document.addEventListener("yt-navigate-finish", onNavigateFinish, true);
    document.addEventListener("visibilitychange", onVisibilityChange, true);
    window.addEventListener("ytm-track-change", onTrackChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onPageHide);
  }

  function startPeriodicSave() {
    if (saveTimer) return;
    saveTimer = setInterval(() => {
      if (!enabled) return;
      const media = runtime.media();
      const playing = Boolean(media && !media.paused && !media.ended);
      if (document.hidden && (!hasUserPlayedThisSession || !playing)) return;
      if (playing && !isAdShowing()) {
        onPlaybackActive();
      }
      saveCurrentSession(false);
    }, SAVE_INTERVAL_MS);
  }

  function stopPeriodicSave() {
    clearInterval(saveTimer);
    saveTimer = 0;
  }

  function initStartupOffer() {
    const rawPending = readStorageJson(
      typeof sessionStorage === "object" ? sessionStorage : null,
      PENDING_SEEK_KEY
    );
    if (rawPending) {
      armPendingSeek(rawPending);
      return;
    }

    const media = runtime.media();
    if (media && !media.paused && !media.ended && !isAdShowing()) {
      hasUserPlayedThisSession = true;
      return;
    }

    const saved = sanitizeSnapshot(
      readStorageJson(typeof localStorage === "object" ? localStorage : null, STORAGE_KEY)
    );
    if (!saved) return;

    activeOffer = saved;
    const render = () => {
      if (!enabled || !activeOffer || hasUserPlayedThisSession) return;
      showToastBanner(activeOffer);
    };
    if (document.body) {
      render();
    } else {
      document.addEventListener("DOMContentLoaded", render, { once: true });
    }
  }

  function start() {
    enabled = true;
    installListeners();
    startPeriodicSave();
    initStartupOffer();
  }

  function stop() {
    enabled = false;
    stopPeriodicSave();
    clearPendingSeek();
    dismissOffer(false);
  }

  runtime.register("resume_playback", { start, stop });
  runtime.resumePlayback = {
    formatClock,
    sanitizeSnapshot,
    buildWatchUrl,
    extractYtImgVideoId,
    saveNow: () => saveCurrentSession(true),
    resumeOffer,
    dismissOffer,
  };
})();
