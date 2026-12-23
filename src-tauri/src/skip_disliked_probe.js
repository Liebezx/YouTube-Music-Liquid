(() => {
  const runtime = window.__ytmFeatures;
  if (!runtime) return;

  let observer = null;
  let boundButton = null;
  let buttonPollTimer = 0;

  function skipIfDisliked(button) {
    if (button?.getAttribute("like-status") !== "DISLIKE") return;
    document.querySelector("yt-icon-button.next-button, ytmusic-player-bar #next-button, [slot='player-bar'] .next-button, [slot='player-bar'] #next-button, ytmusic-miniplayer [aria-label^='Next']")?.click();
  }

  function attach() {
    const button = document.querySelector("#like-button-renderer");
    if (button === boundButton) return;
    observer?.disconnect();
    observer = null;
    boundButton = button || null;
    if (button) {
      const mutationObserver = new MutationObserver(() => skipIfDisliked(button));
      mutationObserver.observe(button, { attributes: true, attributeFilter: ["like-status"] });
      observer = mutationObserver;
      skipIfDisliked(button);
    }
  }

  let trackChangeHandler = null;

  function stop() {
    observer?.disconnect();
    observer = null;
    boundButton = null;
    window.clearInterval(buttonPollTimer);
    buttonPollTimer = 0;
    if (trackChangeHandler && typeof window?.removeEventListener === "function") {
      window.removeEventListener("ytm-track-change", trackChangeHandler);
      trackChangeHandler = null;
    }
  }

  function start() {
    attach();
    if (!trackChangeHandler && typeof window?.addEventListener === "function") {
      trackChangeHandler = attach;
      window.addEventListener("ytm-track-change", trackChangeHandler);
    }
    window.clearInterval(buttonPollTimer);
    buttonPollTimer = window.setInterval(() => {
      if (typeof document === "object" && document.hidden) return;
      attach();
    }, 8000);
  }

  runtime.register("skip_disliked", { start, stop });
})();
