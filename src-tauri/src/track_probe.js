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
    const found = document.querySelector("#movie_player") || document.querySelector(".html5-video-player");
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

  // Exact shared media position, distinct from user play/pause intent.
  let clockMedia = null;
  let clockIdentity = "";
  let clockSignal = null;
  let pendingSeek = null;
  let seekEpoch = Date.now();
  const nextSeekEpoch = () => Math.max(seekEpoch + 1, Date.now());
  const mediaIdentity = (media) => {
    try {
      const videoId = getPlayerElement()?.getVideoData?.()?.video_id;
      if (videoId) return "id:" + videoId;
    } catch {}
    const metadata = typeof navigator === "object" ? navigator.mediaSession?.metadata : null;
    if (metadata?.title) return "meta:" + metadata.title + "|" + (metadata.artist || "");
    return media?.currentSrc ? "src:" + media.currentSrc : "";
  };
  let lastSampleMs = null;
  let lastMotionAt = 0;
  let trayClockActive = false;
  let trayClockTimer = 0;
  let lastClockPayload = "";
  let lastClockPublishedAt = -Infinity;
  let lastClockStateKey = "";
  let publishedClockTrack = null;
  let lastEmittedState = "";
  const clockNow = () => typeof performance === "object" ? performance.now() : Date.now();
  const asMillis = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
  };
  const readTiming = (media = getMediaElement()) => {
    let position = asMillis(media?.currentTime);
    let duration = asMillis(media?.duration);
    const player = position === null || duration === null || duration === 0 ? getPlayerElement() : null;
    if (position === null) {
      try { position = asMillis(player?.getCurrentTime?.()); } catch {}
    }
    if (duration === null || duration === 0) {
      try { duration = asMillis(player?.getDuration?.()); } catch {}
    }
    if (position === null || duration === null || duration === 0) {
      const progress = document.querySelector(
        "ytmusic-player-bar tp-yt-paper-slider, ytmusic-player-bar #progress-bar, [slot='player-bar'] tp-yt-paper-slider, [slot='player-bar'] #progress-bar, ytmusic-miniplayer input[type='range'], ytmusic-miniplayer .ytMusicMiniPlayerProgressBar"
      );
      if (position === null) position = asMillis(progress?.value ?? progress?.getAttribute?.("value") ?? progress?.getAttribute?.("aria-valuenow"));
      if (duration === null || duration === 0) duration = asMillis(progress?.max ?? progress?.getAttribute?.("max") ?? progress?.getAttribute?.("aria-valuemax"));
    }
    if (duration !== null && duration <= 0) duration = null;
    return { position_ms: position, duration_ms: duration };
  };
  const readClock = (media = getMediaElement()) => {
    const now = clockNow();
    const identity = mediaIdentity(media);
    const identityChanged = clockIdentity && identity && clockIdentity !== identity;
    if (clockMedia !== media || identityChanged) {
      if (clockMedia || clockIdentity) seekEpoch = nextSeekEpoch();
      clockMedia = media;
      clockSignal = null;
      pendingSeek = null;
      lastSampleMs = null;
      lastMotionAt = now;
    }
    if (identity) clockIdentity = identity;
    const timing = readTiming(media);
    const actual = timing.position_ms;
    if (actual !== null) {
      if (lastSampleMs === null || Math.abs(actual - lastSampleMs) >= 20) {
        lastMotionAt = now;
        if (!media?.seeking && !media?.paused && (!Number.isFinite(Number(media?.readyState)) || Number(media?.readyState) >= 3) && clockSignal === "buffering") {
          clockSignal = null;
        }
      }
      lastSampleMs = actual;
    }

    // A pending seek advances no fictitious media time. Both lyric views use
    // its requested position until actual media confirms the jump.
    if (pendingSeek) {
      const delta = actual === null ? Infinity : Math.abs(actual - pendingSeek.position);
      const superseded = actual === null || pendingSeek.superseded === null ? Infinity : Math.abs(actual - pendingSeek.superseded);
      // An old seeked event close to two overlapping targets may not acknowledge
      // the newest target unless it is within 100ms or clearly closer to it.
      const near = delta <= 650 && (superseded > 650 || delta <= 100 || delta + 80 < superseded);
      const moved = actual !== null && pendingSeek.initial !== null &&
        Math.abs(actual - pendingSeek.initial) >= Math.min(50, Math.abs(pendingSeek.position - pendingSeek.initial) * 0.8);
      const postRequestSample = now - pendingSeek.started >= 100 &&
        (moved || (pendingSeek.initial !== null && Math.abs(pendingSeek.position - pendingSeek.initial) < 80));
      const arrived = pendingSeek.applied && near && !media?.seeking &&
        (pendingSeek.confirmed || postRequestSample);
      if (arrived) {
        pendingSeek = null;
        // Arriving at a seek target is not evidence of playback resuming.
        // Wait for a real playing event or subsequent media progression.
        clockSignal = media?.paused === true || media?.ended === true ? null : "buffering";
        lastMotionAt = now;
      } else if (now - pendingSeek.started > 25000) {
        // Reconcile to actual media, but don't fabricate a new motion timestamp.
        pendingSeek = null;
        clockSignal = media?.paused === true || media?.ended === true ? null : "buffering";
      } else {
        return {
          position_ms: pendingSeek.position, duration_ms: timing.duration_ms,
          state: media?.paused === true ? "paused" : "seeking", seek_epoch: seekEpoch, pending_seek: true,
        };
      }
    }
    let state = "unknown";
    if (media?.ended === true) state = "ended";
    else if (media?.seeking === true || clockSignal === "seeking") state = "seeking";
    else if (media?.paused === true) state = "paused";
    else if (media && media.paused === false) {
      const ready = Number(media.readyState);
      const insufficient = Number.isFinite(ready) && ready < 3;
      const stalled = actual !== null && now - lastMotionAt > 900;
      state = insufficient || clockSignal === "buffering" || stalled ? "buffering" :
        actual === null ? "unknown" : "playing";
    }
    return { ...timing, state, seek_epoch: seekEpoch, pending_seek: false };
  };
  window.__ytmPlaybackClock = () => readClock();
  const emitClockChange = (force = false, sampledClock = null) => {
    const clock = sampledClock ?? readClock();
    const key = clock.state + ":" + clock.seek_epoch + ":" + clock.pending_seek;
    if (force || key !== lastEmittedState) {
      lastEmittedState = key;
      window.dispatchEvent(new CustomEvent("ytm-clock-change", { detail: clock }));
    }
    return clock;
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

  const validVideoId = value => typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);
  const videoIdFromUrl = value => {
    try {
      const parsed = new URL(value, location.href);
      const id = parsed.searchParams.get("v");
      return parsed.origin === "https://music.youtube.com" && parsed.pathname === "/watch" && validVideoId(id) ? id : "";
    } catch { return ""; }
  };
  const currentPlayerVideoId = () => {
    try {
      const player = getPlayerElement();
      const videoId = player?.getVideoData?.()?.video_id;
      if (validVideoId(videoId)) return videoId;
      const responseId = player?.getPlayerResponse?.()?.videoDetails?.videoId;
      if (validVideoId(responseId)) return responseId;
    } catch {}
    return "";
  };
  const readTrackUrl = () => {
    // Never treat an arbitrary watch link from the queue/search/home as the active track.
    const bar = getPlayerBarElement();
    const link = bar?.querySelector?.(".title a[href*='watch?v='], .title a[href*='v=']") ||
      document.querySelector("ytmusic-player-bar .title a[href*='v='], [slot='player-bar'] .title a[href*='v='], ytmusic-miniplayer .title a[href*='v=']");
    const href = absoluteUrl(clean(link?.getAttribute?.("href")));
    const linkedId = videoIdFromUrl(href);
    const liveId = currentPlayerVideoId();
    if (liveId) {
      // Keep queue/list context only when the scoped URL belongs to this video.
      return linkedId === liveId ? href : "https://music.youtube.com/watch?v=" + liveId;
    }
    return linkedId ? href : "";
  };
  window.__ytmCurrentVideoId = currentPlayerVideoId;
  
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
    const clock = readClock(media);
    const trackUrl = readTrackUrl();

    return {
      title,
      artist: mediaSessionArtist || bylineParts.artist || null,
      album: (mediaSessionTrack && mediaSessionTrack.album) || bylineParts.album || null,
      playing: readPlaying(media),
      url: trackUrl || null,
      video_id: videoIdFromUrl(trackUrl) || null,
      cover_url: readCoverUrl(mediaSessionTrack) || null,
      elapsed_seconds: clock.position_ms === null ? null : Math.floor(clock.position_ms / 1000),
      duration_seconds: clock.duration_ms === null ? null : Math.ceil(clock.duration_ms / 1000),
      clock,
    };
  };

  // Same raw identity as our published metadata, used by the lyrics renderer.
  // Read on track transitions only, not on every progress tick.
  window.__ytmLyricsTrack = readTrack;

  const presenceKey = (track) =>
    // elapsed_seconds is intentionally omitted so normal playback progress does not
    // spam document-title updates; actual play/pause changes still publish immediately.
    JSON.stringify({
      title: track.title,
      artist: track.artist,
      album: track.album,
      playing: track.playing,
      url: track.url,
      video_id: track.video_id,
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
    publishedClockTrack = null;
    lastClockPayload = "";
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

  const publish = (force = false) => {
    if (isCustomTitle()) {
      window.setTimeout(() => publish(force), 30);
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
      !force && key === lastPresenceKey &&
      payload !== lastPayload &&
      now - lastProgressPublish < PROGRESS_REFRESH_MS
    ) {
      return;
    }

    const isNewTrack = key !== lastPresenceKey;
    if (isNewTrack) {
      window.dispatchEvent(new CustomEvent("ytm-track-change", { detail: track }));
    }

    if (force || payload !== lastPayload) {
      lastPayload = payload;
      lastPresenceKey = key;
      lastProgressPublish = now;
      publishedClockTrack = { title: track.title, artist: track.artist, url: track.url,
        playing: track.playing, media: clockMedia, identity: clockIdentity };
      document.title = payload;
    }
  };

  let scheduledForce = false;
  const schedulePublish = (delayMs = 35, force = false) => {
    scheduledForce = scheduledForce || force;
    window.clearTimeout(publishTimer);
    publishTimer = window.setTimeout(() => {
      const immediate = scheduledForce;
      scheduledForce = false;
      publish(immediate);
    }, delayMs);
  };

  // Lightweight track-clock channel only while the native tray is visible.
  // Keep metadata/Discord/scrobbling progress throttled as before.
  const publishTrayClock = (sampledClock = null) => {
    if (!trayClockActive || isCustomTitle()) return;
    const media = getMediaElement();
    const clock = sampledClock ?? readClock(media);
    const playing = readPlaying(media);
    const track = publishedClockTrack;
    // Avoid full DOM/media-session metadata read/sort on every progress tick.
    // Identity/media/intent changes immediately fall back to the full publisher.
    if (!track || track.media !== media || track.identity !== clockIdentity || track.playing !== playing) {
      publish(true);
      return;
    }
    const stateKey = clock.state + ":" + clock.seek_epoch + ":" + clock.pending_seek;
    const now = clockNow();
    // Coalesce timeupdate and interval ticks, but never delay a state/seek change.
    if (stateKey === lastClockStateKey && now - lastClockPublishedAt < 300) return;
    if (isAdShowing()) {
      publishClear();
      return;
    }
    emitClockChange(false, clock);
    const payload = PREFIX + JSON.stringify({ type: "clock", update: {
      title: track.title, artist: track.artist, url: track.url, playing, clock,
    } });
    if (payload !== lastClockPayload) {
      lastClockPayload = payload;
      lastClockStateKey = stateKey;
      lastClockPublishedAt = now;
      document.title = payload;
    }
  };
  window.__ytmTrayClockActive = (enabled) => {
    trayClockActive = Boolean(enabled);
    if (trayClockTimer) window.clearInterval(trayClockTimer);
    trayClockTimer = 0;
    lastClockPayload = "";
    lastClockStateKey = "";
    lastClockPublishedAt = -Infinity;
    if (trayClockActive) {
      publish(true);
      trayClockTimer = window.setInterval(publishTrayClock, 350);
    }
  };
  window.__ytmRequestSeek = (targetMs, epoch) => {
    const clock = readClock();
    let target = Math.round(Number(targetMs));
    if (!Number.isFinite(target) || target < 0) return false;
    if (clock.duration_ms !== null) target = Math.min(target, clock.duration_ms);
    seekEpoch = Number.isInteger(epoch) && epoch >= 0 ? Math.max(nextSeekEpoch(), epoch) : nextSeekEpoch();
    const superseded = pendingSeek?.position ?? null;
    pendingSeek = { position: target, started: clockNow(), initial: readTiming(getMediaElement()).position_ms,
      superseded, applied: false, confirmed: false };
    clockSignal = "seeking";
    emitClockChange(true);
    const player = getPlayerElement();
    const media = getMediaElement();
    let applied = false;
    if (typeof player?.seekTo === "function") {
      try { player.seekTo(target / 1000, true); applied = true; } catch {}
    }
    if (!applied && media) {
      try { media.currentTime = target / 1000; applied = true; } catch {}
    }
    if (pendingSeek) pendingSeek.applied = applied;
    if (!applied) {
      pendingSeek = null;
      clockSignal = null;
      emitClockChange(true);
    }
    // Never synthesize seeked: wait for the actual media clock.
    schedulePublish(10, true);
    if (trayClockActive) window.setTimeout(publishTrayClock, 80);
    return applied;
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
      pendingSeek = null;
      clockSignal = null;
      lastSampleMs = null;
      publishedClockTrack = null;
      attachObserverTarget(observer);
      publish();
    }, true);
    const trackMedia = (event) => !event?.target || event.target === getMediaElement();
    const stateEvent = (signal) => (event) => {
      if (!trackMedia(event)) return;
      clockSignal = signal;
      if (signal === null) lastMotionAt = clockNow();
      emitClockChange(true);
      schedulePublish(10, true);
    };
    document.addEventListener("play", stateEvent(null), true);
    document.addEventListener("playing", stateEvent(null), true);
    document.addEventListener("pause", stateEvent(null), true);
    document.addEventListener("ended", stateEvent(null), true);
    document.addEventListener("loadedmetadata", stateEvent(null), true);
    document.addEventListener("durationchange", stateEvent(null), true);
    document.addEventListener("waiting", stateEvent("buffering"), true);
    document.addEventListener("stalled", stateEvent("buffering"), true);
    document.addEventListener("seeking", (event) => {
      if (!trackMedia(event)) return;
      if (!pendingSeek && clockSignal !== "seeking") seekEpoch = nextSeekEpoch();
      stateEvent("seeking")(event);
    }, true);
    document.addEventListener("seeked", (event) => {
      if (!trackMedia(event)) return;
      if (pendingSeek) pendingSeek.confirmed = true;
      const media = getMediaElement();
      // A jump to a new position is not normal progress. Keep the clock frozen
      // until actual time changes again, or Chromium emits "playing".
      lastSampleMs = readTiming(media).position_ms;
      lastMotionAt = clockNow();
      clockSignal = media?.paused === true || media?.ended === true ? null : "buffering";
      emitClockChange(true);
      schedulePublish(10, true);
    }, true);
    document.addEventListener("canplay", (event) => {
      if (!trackMedia(event)) return;
      const clock = emitClockChange();
      if (trayClockActive) publishTrayClock(clock);
    }, true);
    document.addEventListener("timeupdate", (event) => {
      if (!trackMedia(event)) return;
      const clock = emitClockChange();
      if (trayClockActive) publishTrayClock(clock);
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
    publish(true);
  };

  installObserver();
})();
