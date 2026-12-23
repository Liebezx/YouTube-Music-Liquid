(() => {
  if (location.hostname !== "music.youtube.com") {
    return;
  }
  if (window.__ytMusicTauriNonstopInstalled) {
    return;
  }
  window.__ytMusicTauriNonstopInstalled = true;

  const KEEPALIVE_MS = 30000;
  let lastDismissAt = 0;
  let playingObserved = false;
  let popupObserver = null;
  let rootObserver = null;

  const touchLastActive = () => {
    try {
      window._lact = Date.now();
    } catch {}
  };

  const findMedia = () => {
    const list = document.querySelectorAll?.("video, audio");
    if (!list || !list.length) return null;
    for (const item of list) {
      if (item && item.paused === false && item.ended !== true) {
        return item;
      }
    }
    return list[0] || null;
  };

  const isPlaying = () => {
    const media = findMedia();
    if (!media) return false;
    const active = media.paused === false && media.ended !== true;
    if (active) {
      playingObserved = true;
    }
    return active;
  };

  const isDialogHidden = (renderer) => {
    if (!renderer) return true;
    if (
      renderer.getAttribute?.("aria-hidden") === "true" ||
      renderer.style?.display === "none"
    ) {
      return true;
    }
    const dialog = renderer.closest?.("tp-yt-paper-dialog, dialog, [role='dialog']");
    if (dialog) {
      if (
        dialog.getAttribute?.("aria-hidden") === "true" ||
        dialog.style?.display === "none"
      ) {
        return true;
      }
      if (dialog.hasAttribute?.("opened") === false && dialog.open === false) {
        return true;
      }
    }
    if (typeof renderer.getBoundingClientRect === "function") {
      const rect = renderer.getBoundingClientRect();
      if (
        rect &&
        rect.width === 0 &&
        rect.height === 0 &&
        renderer.offsetParent === null &&
        !dialog?.hasAttribute?.("opened")
      ) {
        return true;
      }
    }
    return false;
  };

  const resumeIfNeeded = () => {
    if (!playingObserved) return;
    const media = findMedia();
    if (media && media.paused && !media.ended) {
      try {
        const res = media.play?.();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      } catch {}
    }
    try {
      const player = document.getElementById?.("movie_player");
      if (player && typeof player.getPlayerState === "function" && player.getPlayerState() === 2) {
        player.playVideo?.();
      }
    } catch {}
  };

  const confirmYouThere = () => {
    if (location.hostname !== "music.youtube.com") return false;
    const renderers = document.querySelectorAll?.(
      "ytmusic-you-there-renderer, yt-you-there-renderer",
    );
    if (!renderers || !renderers.length) return false;

    let dismissed = false;
    for (const renderer of renderers) {
      if (isDialogHidden(renderer)) continue;
      const now = Date.now();
      if (now - lastDismissAt < 800) continue;

      const dialog = renderer.closest?.("tp-yt-paper-dialog, dialog, [role='dialog']");
      const btn =
        renderer.querySelector?.(
          "yt-button-renderer[dialog-confirm] button, [dialog-confirm] button, [dialog-confirm], #confirm-button button, button, yt-button-renderer",
        ) ||
        dialog?.querySelector?.(
          "yt-button-renderer[dialog-confirm] button, [dialog-confirm] button, [dialog-confirm], #confirm-button button",
        );
      if (btn && !btn.disabled && typeof btn.click === "function") {
        lastDismissAt = now;
        touchLastActive();
        try {
          btn.click();
          dismissed = true;
        } catch {}
      } else if (typeof renderer.onConfirmClick_ === "function") {
        lastDismissAt = now;
        touchLastActive();
        try {
          renderer.onConfirmClick_();
          dismissed = true;
        } catch {}
      }
    }

    if (dismissed) {
      resumeIfNeeded();
      window.setTimeout(resumeIfNeeded, 150);
    }
    return dismissed;
  };

  const attachPopupObserver = () => {
    if (popupObserver) return true;
    const container = document.querySelector?.("ytmusic-popup-container");
    if (!container || typeof MutationObserver !== "function") return false;
    popupObserver = new MutationObserver((mutations) => {
      if (
        Array.isArray(mutations) &&
        mutations.length &&
        mutations.every((m) =>
          Boolean(m?.target?.closest?.("ytmusic-menu-popup-renderer, tp-yt-paper-tooltip"))
        )
      ) {
        return;
      }
      confirmYouThere();
    });
    popupObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["opened", "aria-hidden", "style"],
    });
    if (rootObserver) {
      rootObserver.disconnect?.();
      rootObserver = null;
    }
    confirmYouThere();
    return true;
  };

  const install = () => {
    const root = document.body || document.documentElement;
    if (!root) {
      window.setTimeout(install, 50);
      return;
    }

    if (!attachPopupObserver() && typeof MutationObserver === "function" && !rootObserver) {
      let bootTarget = null;
      let bootSubtree = false;
      const observeRootBoot = () => {
        if (attachPopupObserver()) return;
        const appRoot = document.querySelector?.("ytmusic-app");
        const nextTarget = appRoot || root;
        const nextSubtree = !appRoot;
        if (!nextTarget || (bootTarget === nextTarget && bootSubtree === nextSubtree)) return;
        bootTarget = nextTarget;
        bootSubtree = nextSubtree;
        rootObserver?.disconnect?.();
        rootObserver.observe(nextTarget, { childList: true, subtree: nextSubtree });
      };
      rootObserver = new MutationObserver(() => {
        if (attachPopupObserver()) return;
        observeRootBoot();
        confirmYouThere();
      });
      observeRootBoot();
    }

    document.addEventListener?.(
      "play",
      (e) => {
        if (e?.target && (e.target.tagName === "VIDEO" || e.target.tagName === "AUDIO")) {
          playingObserved = true;
          touchLastActive();
        }
      },
      true,
    );

    document.addEventListener?.(
      "pause",
      (e) => {
        if (e?.target && (e.target.tagName === "VIDEO" || e.target.tagName === "AUDIO")) {
          if (confirmYouThere()) return;
          window.setTimeout(confirmYouThere, 120);
        }
      },
      true,
    );

    window.setInterval(() => {
      if (location.hostname !== "music.youtube.com") return;
      if (isPlaying()) {
        touchLastActive();
      }
      confirmYouThere();
    }, KEEPALIVE_MS);

    touchLastActive();
  };

  install();
})();
