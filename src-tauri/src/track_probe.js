(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  if (window.__ytMusicTauriProbeInstalled) {
    return;
  }

  window.__ytMusicTauriProbeInstalled = true;

  const PREFIX = "YTMRPC:";
  const CLEAR_PAYLOAD = PREFIX + JSON.stringify({ type: "clear" });
  // Progress changes every second; Discord only needs occasional timestamp refreshes.
  // Keep play/pause and track changes out of this throttle by excluding elapsed time from presenceKey().
  const PROGRESS_REFRESH_MS = 30000;
  let lastPayload = "";
  let lastPresenceKey = "";
  let lastProgressPublish = 0;
  let publishTimer = 0;

  const clean = (value) => (value || "").replace(/\s+/g, " ").trim();

  const absoluteUrl = (value) => {
    if (!value) {
      return "";
    }

    try {
      return new URL(value, location.href).toString();
    } catch {
      return "";
    }
  };

  const numeric = (value) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
  };

  const isMetricLabel = (value) =>
    /(^|\s)(views?|plays?|subscribers?|likes?|songs?|tracks?)($|\s)/i.test(clean(value));

  const isGenericSourceLabel = (value) => {
    const label = clean(value).toLowerCase();
    return label === "youtube music" || label === "music.youtube.com" || label === "youtube";
  };

  const cleanArtist = (value) => {
    const artist = clean(value);
    return artist && !isMetricLabel(artist) && !isGenericSourceLabel(artist) ? artist : "";
  };

  const text = (selectors) => {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      const value = clean(node && node.textContent);
      if (value) {
        return value;
      }
    }
    return "";
  };

  const attr = (selectors, name) => {
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      const value = clean(node && node.getAttribute(name));
      if (value) {
        return value;
      }
    }
    return "";
  };

  const isMusicHost = () => location.hostname === "music.youtube.com";

  const readMediaSession = () => {
    // Prefer Media Session because YouTube Music keeps it closer to the active track
    // than some player-bar DOM labels during queue transitions.
    const metadata = navigator.mediaSession && navigator.mediaSession.metadata;
    if (!metadata) {
      return null;
    }

    const artwork = Array.isArray(metadata.artwork) ? metadata.artwork : [];
    const cover = artwork
      .slice()
      .sort((left, right) => {
        const leftSize = Number.parseInt(String(left.sizes || "0").split("x")[0], 10) || 0;
        const rightSize = Number.parseInt(String(right.sizes || "0").split("x")[0], 10) || 0;
        return rightSize - leftSize;
      })
      .map((item) => absoluteUrl(item && item.src))
      .find(Boolean);

    return {
      title: clean(metadata.title),
      artist: clean(metadata.artist),
      album: clean(metadata.album),
      cover_url: cover || "",
    };
  };

  let cachedMedia = null;
  let cachedPlayer = null;
  const getMediaElement = () => {
    if (cachedMedia && cachedMedia.isConnected === true) {
      return cachedMedia;
    }
    const found = document.querySelector("video, audio");
    cachedMedia = found && found.isConnected === true ? found : null;
    return found;
  };
  const getPlayerElement = () => {
    if (cachedPlayer && cachedPlayer.isConnected === true) {
      return cachedPlayer;
    }
    const found = document.querySelector(".html5-video-player");
    cachedPlayer = found && found.isConnected === true ? found : null;
    return found;
  };

  let cachedPlayerBar = null;
  const getPlayerBarElement = () => {
    if (cachedPlayerBar && cachedPlayerBar.isConnected === true) {
      return cachedPlayerBar;
    }
    const found = document.querySelector("ytmusic-player-bar, [slot='player-bar'], ytmusic-miniplayer");
    cachedPlayerBar = found && found.isConnected === true ? found : null;
    return found;
  };

  const queryBarOrDoc = (selectors) => {
    const bar = getPlayerBarElement();
    if (bar && typeof bar.querySelector === "function") {
      for (const selector of selectors) {
        const value = bar.querySelector(selector);
        if (value) return value;
      }
    }
    for (const selector of selectors) {
      const value = document.querySelector(selector);
      if (value) return value;
    }
    return null;
  };

  const isAdShowing = () => {
    // If YouTube exposes ad state, do not publish the ad as Discord presence.
    // Add new selectors here when screenshots show an ad leaking into RPC.
    const player = getPlayerElement();
    if (player) {
      if (
        player.classList &&
        (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"))
      ) {
        return true;
      }
      if (typeof player.querySelector === "function") {
        return Boolean(
          player.querySelector(
            ".ad-showing, .ytp-ad-player-overlay, .ytp-ad-preview-container, .ytp-ad-skip-button-container, .ytp-ad-text"
          )
        );
      }
    }

    return Boolean(
      document.querySelector(
        ".ad-showing, .ytp-ad-player-overlay, .ytp-ad-preview-container, .ytp-ad-skip-button-container, .ytp-ad-text"
      )
    );
  };

  const readPlaying = (media = getMediaElement()) => {
    // The media element is the source of truth. Button labels can be stale or inverted
    // while YouTube Music is swapping tracks, which previously caused false "Paused" RPC.
    if (media && typeof media.paused === "boolean") {
      return !media.paused;
    }

    const button = queryBarOrDoc([
      "#play-pause-button",
      ".play-pause-button",
      "[aria-label^='Play']",
      "[aria-label^='Pause']",
      "ytmusic-player-bar #play-pause-button",
      "[slot='player-bar'] #play-pause-button",
    ]);
    const label = clean(
      (button && (button.getAttribute("title") || button.getAttribute("aria-label"))) || ""
    ).toLowerCase();

    if (label.includes("pause")) {
      return true;
    }

    if (label.includes("play")) {
      return false;
    }

    const playerBar = getPlayerBarElement();
    return Boolean(playerBar && playerBar.className && String(playerBar.className).includes("playing"));
  };

  const readTiming = (media = getMediaElement()) => {
    const mediaElapsed = media ? numeric(media.currentTime) : null;
    const mediaDuration = media ? numeric(media.duration) : null;

    if (mediaElapsed !== null && mediaDuration !== null && mediaDuration > 0) {
      return {
        elapsed_seconds: mediaElapsed,
        duration_seconds: mediaDuration,
      };
    }

    const progress = document.querySelector(
      "ytmusic-player-bar tp-yt-paper-slider, ytmusic-player-bar #progress-bar, [slot='player-bar'] tp-yt-paper-slider, [slot='player-bar'] #progress-bar, ytmusic-miniplayer input[type='range'], ytmusic-miniplayer .ytMusicMiniPlayerProgressBar"
    );
    const elapsed = numeric(
      progress &&
        (progress.value ||
          progress.getAttribute("value") ||
          progress.getAttribute("aria-valuenow") ||
          progress.getAttribute("aria-valuetext"))
    );
    const duration = numeric(
      progress &&
        (progress.max ||
          progress.getAttribute("max") ||
          progress.getAttribute("aria-valuemax"))
    );

    return {
      elapsed_seconds: elapsed,
      duration_seconds: duration,
    };
  };

  const splitByline = (value) => {
    const parts = clean(value)
      .split(/\s+[•·-]\s+/)
      .map(clean)
      .filter((part) => part && !isMetricLabel(part));

    return {
      artist: cleanArtist(parts[0]) || "",
      album: parts[1] || "",
    };
  };

  const readTrackUrl = () => {
    const node = queryBarOrDoc([
      ".title a[href*='watch']",
      "yt-formatted-string.title a[href*='watch']",
      "a[href*='watch?v=']",
      "ytmusic-player-bar .title a[href*='watch']",
      "a[href^='/watch'][href*='v=']",
    ]);
    const href = clean(node && node.getAttribute("href"));

    const trackUrl = absoluteUrl(href);
    if (trackUrl) {
      return trackUrl;
    }

    return location.href.startsWith("https://music.youtube.com/") ? location.href : "";
  };

  const readCoverUrl = (mediaSessionTrack) => {
    if (mediaSessionTrack && mediaSessionTrack.cover_url) {
      return mediaSessionTrack.cover_url;
    }

    return absoluteUrl(
      attr(
        [
          "ytmusic-player-bar img.image",
          "ytmusic-player-bar img.thumbnail",
          "ytmusic-player-bar img[src]",
          "[slot='player-bar'] img[src]",
          "ytmusic-miniplayer img[src]",
        ],
        "src"
      )
    );
  };

  const readTrack = () => {
    if (isAdShowing()) {
      return null;
    }

    const mediaSessionTrack = readMediaSession();
    const title =
      (mediaSessionTrack && mediaSessionTrack.title) ||
      text([
        "ytmusic-player-bar .title",
        "ytmusic-player-bar yt-formatted-string.title",
        ".ytmusic-player-bar .title",
        "[slot='player-bar'] .title",
        "ytmusic-miniplayer .ytMusicMiniPlayerTrackInfo .title",
      ]);

    if (!title || title === "YouTube Music") {
      return null;
    }

    const mediaSessionArtist = cleanArtist(mediaSessionTrack && mediaSessionTrack.artist);
    const needByline = !mediaSessionArtist || !(mediaSessionTrack && mediaSessionTrack.album);
    const byline = needByline
      ? text([
          "ytmusic-player-bar .byline",
          "ytmusic-player-bar yt-formatted-string.byline",
          ".ytmusic-player-bar .byline",
          "[slot='player-bar'] .byline",
          "ytmusic-miniplayer .ytMusicMiniPlayerTrackInfo .byline",
        ])
      : "";
    const bylineParts = needByline ? splitByline(byline) : { artist: "", album: "" };
    const media = getMediaElement();
    const timing = readTiming(media);

    return {
      title,
      artist: mediaSessionArtist || bylineParts.artist || null,
      album: (mediaSessionTrack && mediaSessionTrack.album) || bylineParts.album || null,
      playing: readPlaying(media),
      url: readTrackUrl() || null,
      cover_url: readCoverUrl(mediaSessionTrack) || null,
      elapsed_seconds: timing.elapsed_seconds,
      duration_seconds: timing.duration_seconds,
    };
  };

  const presenceKey = (track) =>
    // elapsed_seconds is intentionally omitted so normal playback progress does not
    // spam document-title updates; actual play/pause changes still publish immediately.
    JSON.stringify({
      title: track.title,
      artist: track.artist,
      album: track.album,
      playing: track.playing,
      url: track.url,
      cover_url: track.cover_url,
      duration_seconds: track.duration_seconds,
    });

  const isCustomTitle = () =>
    document.title.startsWith("YTMFEATURE:") ||
    document.title.startsWith("YTMSPOTIFY:") ||
    document.title.startsWith("YTMTRANSFER:");

  const publishClear = () => {
    if (isCustomTitle()) {
      window.setTimeout(publishClear, 30);
      return;
    }
    if (lastPayload === CLEAR_PAYLOAD) {
      return;
    }

    lastPayload = CLEAR_PAYLOAD;
    if (lastPresenceKey !== "") {
      lastPresenceKey = "";
      window.dispatchEvent(new CustomEvent("ytm-track-change", { detail: null }));
    }
    lastProgressPublish = 0;
    document.title = CLEAR_PAYLOAD;
  };

  const publish = () => {
    if (isCustomTitle()) {
      window.setTimeout(publish, 30);
      return;
    }
    if (!isMusicHost() || !document.body) {
      publishClear();
      return;
    }

    const track = readTrack();
    if (!track) {
      publishClear();
      return;
    }

    const payload = PREFIX + JSON.stringify({ type: "track", track });
    const key = presenceKey(track);
    const now = Date.now();

    if (
      key === lastPresenceKey &&
      payload !== lastPayload &&
      now - lastProgressPublish < PROGRESS_REFRESH_MS
    ) {
      return;
    }

    const isNewTrack = key !== lastPresenceKey;
    if (isNewTrack) {
      window.dispatchEvent(new CustomEvent("ytm-track-change", { detail: track }));
    }

    if (payload !== lastPayload) {
      lastPayload = payload;
      lastPresenceKey = key;
      lastProgressPublish = now;
      document.title = payload;
    }
  };

  const schedulePublish = (delayMs = 35) => {
    window.clearTimeout(publishTimer);
    publishTimer = window.setTimeout(publish, delayMs);
  };

  let observedTarget = null;
  const attachObserverTarget = (observer) => {
    const target = getPlayerBarElement() || document.documentElement;
    if (target && target !== observedTarget) {
      observer.disconnect();
      observedTarget = target;
      // Ignore style and slider ticks in Chromium before it allocates mutation records.
      observer.observe(target, target === document.documentElement
        ? { childList: true, subtree: true }
        : { childList: true, subtree: true, characterData: true,
            attributeFilter: ["class", "title", "aria-label", "src", "href", "max", "aria-valuemax"] });
    }
  };

  const isProgressTickMutation = (mutations) => {
    if (!Array.isArray(mutations) || !mutations.length) return false;
    for (const m of mutations) {
      if (
        m.type === "attributes" &&
        (m.attributeName === "style" ||
          m.attributeName === "aria-valuenow" ||
          m.attributeName === "aria-valuetext")
      ) {
        continue;
      }
      const raw = m.target;
      const t = raw?.nodeType === 3 ? raw.parentElement : raw;
      const tid = t?.id;
      if (tid === "progress-bar" || tid === "sliderBar" || tid === "sliderKnob") {
        continue;
      }
      if (
        !t?.closest?.(
          "#progress-bar, tp-yt-paper-slider, .time-info, .slider-knob, #sliderBar, #volume-slider, tp-yt-paper-tooltip, tp-yt-paper-ripple, tp-yt-iron-icon"
        )
      ) {
        return false;
      }
    }
    return true;
  };

  const installObserver = () => {
    if (!document.documentElement) {
      window.setTimeout(installObserver, 100);
      return;
    }

    let bindingPending = false;
    const observer = new MutationObserver((mutations) => {
      if (observedTarget === document.documentElement) {
        if (bindingPending) return;
        bindingPending = true;
        window.setTimeout(() => {
          bindingPending = false;
          if (observedTarget !== document.documentElement) return;
          attachObserverTarget(observer);
          if (observedTarget !== document.documentElement) schedulePublish();
        }, 50);
        return;
      }
      // Player time and volume can mutate several times per frame. Rebind only on replacement.
      if (!observedTarget?.isConnected) attachObserverTarget(observer);
      if (isProgressTickMutation(mutations)) return;
      schedulePublish();
    });
    attachObserverTarget(observer);

    document.addEventListener("yt-navigate-finish", () => {
      cachedMedia = null;
      cachedPlayer = null;
      cachedPlayerBar = null;
      attachObserverTarget(observer);
      publish();
    }, true);
    document.addEventListener("play", () => schedulePublish(10), true);
    document.addEventListener("pause", () => schedulePublish(10), true);
    document.addEventListener("loadedmetadata", () => schedulePublish(10), true);
    document.addEventListener("seeked", () => {
      lastProgressPublish = 0;
      lastPayload = "";
      schedulePublish(10);
    }, true);

    window.setInterval(() => {
      const media = getMediaElement();
      if (lastPayload) {
        if (document.hidden && (!media || media.paused === true)) {
          return;
        }
        if (media?.paused !== false && observedTarget?.isConnected === true && lastPresenceKey !== "") {
          return;
        }
        if (Date.now() - lastProgressPublish < PROGRESS_REFRESH_MS - 2000) {
          return;
        }
      }
      attachObserverTarget(observer);
      publish();
    }, 15000);
    schedulePublish();
  };

  window.__ytmSyncTrackNow = () => {
    lastProgressPublish = 0;
    lastPayload = "";
    publish();
  };

  installObserver();
})();
