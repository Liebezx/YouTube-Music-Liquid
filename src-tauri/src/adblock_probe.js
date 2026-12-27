(() => {
  if (location.hostname !== "music.youtube.com") {
    return;
  }
  if (window.__ytMusicTauriAdBlockInstalled) {
    return;
  }
  window.__ytMusicTauriAdBlockInstalled = true;

  const stripAdPayload = (payload) => {
    if (!payload || typeof payload !== "object") return payload;
    delete payload.adPlacements;
    delete payload.playerAds;
    delete payload.adSlots;
    delete payload.adBreakHeartbeatParams;
    return payload;
  };

  const installPlayerJsonFilter = () => {
    if (window.__ytMusicTauriAdJsonFilterInstalled) return;
    window.__ytMusicTauriAdJsonFilterInstalled = true;
    try {
      if (window.ytInitialPlayerResponse && window.__ytMusicTauriAdBlockEnabled !== false) {
        stripAdPayload(window.ytInitialPlayerResponse);
      }
    } catch {}

    if (typeof window.fetch === "function" && typeof Response === "function") {
      const nativeFetch = window.fetch.bind(window);
      // Preserve streaming and response metadata. Never tee or buffer a second
      // copy of a queue just to inspect it before the player can read it.
      const filterResponse = (response) => {
        if (!response?.ok) return response;
        const ct = response.headers?.get?.("content-type") || "";
        if (ct && !ct.includes("json")) return response;
        const { json, text, clone } = response;
        Object.defineProperties(response, {
          json: { configurable: true, writable: true, value() {
            return json.call(this).then(stripAdPayload);
          }},
          text: { configurable: true, writable: true, value() {
            return text.call(this).then(raw => {
              if (!/"(?:adPlacements|playerAds|adSlots|adBreakHeartbeatParams)"\s*:/.test(raw)) return raw;
              try { return JSON.stringify(stripAdPayload(JSON.parse(raw))); }
              catch { return raw; }
            });
          }},
          clone: { configurable: true, writable: true, value() {
            return filterResponse(clone.call(this));
          }},
        });
        return response;
      };
      window.fetch = function (input, init) {
        const result = nativeFetch(input, init);
        if (window.__ytMusicTauriAdBlockEnabled === false) return result;
        const url = typeof input === "string" ? input : input?.url || "";
        if (!/\/youtubei\/v1\/(player|next|get_watch)\b/.test(url)) {
          return result;
        }
        return result.then(filterResponse);
      };
    }
  };
  installPlayerJsonFilter();

  // Retain only elements touched during the current ad, so a detached/reused
  // media element is restored as well. The map is cleared when the ad ends.
  const savedMediaState = new Map();
  let hasSavedMedia = false;
  let adMuteActive = false;
  const style = document.createElement("style");
  style.textContent = `
    ytd-ad-slot-renderer,
    ytd-display-ad-renderer,
    ytd-in-feed-ad-layout-renderer,
    ytd-promoted-sparkles-web-renderer,
    ytmusic-guide-section-renderer:first-of-type ytmusic-guide-entry-renderer:nth-child(n+4),
    ytmusic-guide-entry-renderer:has(a[href*="/upgrade"], a[href*="music_premium"], [aria-label*="Upgrade"]),
    ytmusic-guide-entry-renderer[tab-identifier="FEmusic_premium"],
    ytmusic-mini-guide-entry-renderer:has(a[href*="/upgrade"], a[href*="music_premium"], [aria-label*="Upgrade"]),
    ytmusic-mini-guide-entry-renderer[tab-identifier="FEmusic_premium"],
    ytmusic-mini-guide-renderer ytmusic-mini-guide-entry-renderer:nth-child(n+4),
    #mini-guide #items > *:nth-child(n+4),
    ytmusic-pivot-bar-item-renderer:has(a[href*="/upgrade"], a[href*="music_premium"]),
    ytmusic-compact-link-renderer:has(a[href*="/upgrade"], a[href*="music_premium"]),
    .html5-video-player.ad-showing .ytp-ad-module,
    .html5-video-player.ad-interrupting .ytp-ad-module {
      display: none !important;
    }
    ytmusic-mealbar-promo-renderer {
      opacity: 0 !important;
      pointer-events: none !important;
    }
  `;

  const injectStyle = () => {
    if (window.__ytMusicTauriAdBlockEnabled === false) {
      return;
    }
    const target = document.head || document.documentElement;
    if (target) {
      target.appendChild(style);
    } else {
      window.setTimeout(injectStyle, 50);
    }
  };
  injectStyle();

  const isMusicHost = () => location.hostname === "music.youtube.com";

  let playerClassObserver = null;
  let observedPlayer = null;
  const getPlayer = () => {
    if (observedPlayer && observedPlayer.isConnected === true) {
      return observedPlayer;
    }
    return document.querySelector(".html5-video-player");
  };

  const isAdShowing = () => {
    const player = getPlayer();
    return Boolean(
      player &&
        player.classList &&
        (player.classList.contains("ad-showing") ||
          player.classList.contains("ad-interrupting")),
    );
  };

  let popupObserver = null;
  let mealbarTimer = 0;
  const scheduleMealbar = () => {
    if (mealbarTimer || window.__ytMusicTauriAdBlockEnabled === false) return;
    mealbarTimer = window.setTimeout(() => {
      mealbarTimer = 0;
      dismissMealbar();
    }, 80);
  };
  const dismissMealbar = () => {
    if (window.__ytMusicTauriAdBlockEnabled === false) {
      return;
    }
    const mealbar = document.querySelector("ytmusic-mealbar-promo-renderer");
    if (!mealbar) {
      return;
    }
    if (typeof mealbar.dismiss === "function") {
      mealbar.dismiss();
      return;
    }
    const dismissBtn = mealbar.querySelector(
      "#dismiss-button, [aria-label*='Dismiss' i], yt-button-renderer:last-child button"
    );
    if (dismissBtn) {
      dismissBtn.click();
    }
  };

  const attachPopupObserver = () => {
    if (popupObserver) {
      return;
    }
    const container = document.querySelector("ytmusic-popup-container");
    if (!container) {
      return;
    }
    popupObserver = new MutationObserver(scheduleMealbar);
    popupObserver.observe(container, { childList: true, subtree: true });
  };

  const setAudioEngineAdMute = (muted) => {
    try {
      const engine = window.__ytmFeatures?.audioEngine;
      if (typeof engine?.setAdMuted === "function") {
        engine.setAdMuted(muted);
      }
    } catch {}
  };

  const restoreMedia = () => {
    if (!hasSavedMedia) {
      if (adMuteActive) {
        adMuteActive = false;
        setAudioEngineAdMute(false);
      }
      return;
    }
    // Restore every audio/video element we muted, including ones replaced
    // while an ad was playing. Release the DSP gate only after media state is
    // back to normal. Crossfade gain and its automation remain untouched.
    for (const [media, saved] of savedMediaState) {
      try { media.muted = saved.muted; } catch {}
      if (typeof saved.volume === "number") {
        try { media.volume = saved.volume; } catch {}
      }
      try { media.playbackRate = saved.playbackRate; } catch {}
    }
    savedMediaState.clear();
    hasSavedMedia = false;
    adMuteActive = false;
    setAudioEngineAdMute(false);
  };

  const silenceMediaForAd = (media) => {
    if (!media) return;
    if (!savedMediaState.has(media)) {
      savedMediaState.set(media, {
        muted: Boolean(media.muted),
        volume: typeof media.volume === "number" ? media.volume : 1,
        playbackRate: typeof media.playbackRate === "number" ? media.playbackRate : 1,
      });
      hasSavedMedia = true;
    }
    media.muted = true;
    if (typeof media.volume === "number") {
      try {
        media.volume = 0;
      } catch {}
    }
  };

  const skipAd = () => {
    adMuteActive = true;
    setAudioEngineAdMute(true);

    const moviePlayer =
      document.getElementById?.("movie_player") || getPlayer();
    if (moviePlayer && typeof moviePlayer.skipAd === "function") {
      try { moviePlayer.skipAd(); } catch {}
    }

    const skipButton = document.querySelector(
      ".ytp-ad-skip-button-modern, .ytp-ad-skip-button, .ytp-ad-skip-button-container button, .ytp-ad-skip-button-slot button, button.ytp-ad-skip-button-modern, .ytp-ad-overlay-close-button",
    );
    if (skipButton && !skipButton.disabled) {
      try { skipButton.click(); } catch {}
    }

    for (const media of document.querySelectorAll("video, audio")) {
      silenceMediaForAd(media);
      media.playbackRate = 16;
      if (Number.isFinite(media.duration) && media.duration > 0) {
        try {
          media.currentTime = media.duration;
        } catch {
          try { media.currentTime = media.duration - 0.05; } catch {}
        }
      }
    }
  };

  const attachPlayerObserver = () => {
    if (observedPlayer && observedPlayer.isConnected === true) return;
    const player = document.querySelector(".html5-video-player");
    if (!player || player === observedPlayer) return;
    if (playerClassObserver) {
      playerClassObserver.disconnect?.();
    }
    observedPlayer = player;
    playerClassObserver = new MutationObserver(() => {
      if (window.__ytMusicTauriAdBlockEnabled === false || !isMusicHost()) return;
      if (isAdShowing()) {
        skipAd();
      } else if (hasSavedMedia || adMuteActive) {
        restoreMedia();
      }
    });
    playerClassObserver.observe(player, { attributes: true, attributeFilter: ["class"] });
  };

  let rootObserver = null;
  let rootObserving = false;
  const syncRootObserver = () => {
    if (!rootObserver) return;
    if (observedPlayer && observedPlayer.isConnected === true && popupObserver) {
      if (rootObserving) {
        rootObserver.disconnect?.();
        rootObserving = false;
      }
      return;
    }
    if (!rootObserving && document.documentElement) {
      rootObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
      rootObserving = true;
    }
  };

  const run = (fromTimer = false) => {
    if (window.__ytMusicTauriAdBlockEnabled === false) {
      restoreMedia();
      return;
    }
    const playerConnected = observedPlayer?.isConnected === true;
    const isAd = isAdShowing();
    if (
      document.hidden === true &&
      playerConnected &&
      !hasSavedMedia &&
      !adMuteActive &&
      !isAd
    ) {
      return;
    }
    const hadPopupObserver = Boolean(popupObserver);
    attachPlayerObserver();
    if (!document.hidden) {
      attachPopupObserver();
      if (!fromTimer || !hadPopupObserver) {
        dismissMealbar();
      }
    }
    syncRootObserver();

    if (
      !isMusicHost() ||
      !isAd
    ) {
      restoreMedia();
      return;
    }

    skipAd();
  };

  const install = () => {
    if (!document.documentElement) {
      window.setTimeout(install, 50);
      return;
    }

    if (typeof HTMLMediaElement === "function" && HTMLMediaElement.prototype?.play) {
      const nativePlay = HTMLMediaElement.prototype.play;
      if (!nativePlay.__ytmAdPatched) {
        const guardedPlay = function (...args) {
          if (window.__ytMusicTauriAdBlockEnabled !== false && isMusicHost() && isAdShowing()) {
            silenceMediaForAd(this);
            skipAd();
          }
          return nativePlay.apply(this, args);
        };
        guardedPlay.__ytmAdPatched = true;
        HTMLMediaElement.prototype.play = guardedPlay;
      }
    }

    // coalesce DOM insertion bursts until playerClassObserver + popupObserver mount, then disconnect rootObserver
    let scheduled = false;
    const scheduleRun = () => {
      if (window.__ytMusicTauriAdBlockEnabled === false || !isMusicHost()) return;
      if (scheduled) return;
      if (isAdShowing()) {
        skipAd();
      } else if (observedPlayer && observedPlayer.isConnected === true && popupObserver && !hasSavedMedia && !adMuteActive) {
        syncRootObserver();
        return;
      }
      scheduled = true;
      window.setTimeout(() => {
        scheduled = false;
        run();
      }, 250);
    };
    rootObserver = new MutationObserver(scheduleRun);
    syncRootObserver();

    const onMediaEvent = (e) => {
      if (window.__ytMusicTauriAdBlockEnabled === false || !isMusicHost()) return;
      if (e.target && (e.target.tagName === "VIDEO" || e.target.tagName === "AUDIO")) {
        if (isAdShowing()) {
          silenceMediaForAd(e.target);
          skipAd();
        } else if (hasSavedMedia || adMuteActive) {
          restoreMedia();
        }
      }
    };
    for (const evt of ["loadstart", "loadedmetadata", "durationchange", "play", "playing"]) {
      document.addEventListener(evt, onMediaEvent, true);
    }

    document.addEventListener("yt-navigate-finish", () => run(false), true);
    window.addEventListener("pageshow", () => run(false), true);
    window.setInterval(() => run(true), 20000);
    run(false);
  };

  install();
})();
