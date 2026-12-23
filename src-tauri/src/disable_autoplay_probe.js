(() => {
  const runtime = window.__ytmFeatures;
  if (!runtime) return;

  let active = false;
  let boundMedia = null;
  let mediaPollTimer = null;

  function onVideoEnded() {
    if (!active) return;
    const player = document.querySelector("#movie_player, .html5-video-player, ytmusic-player");
    if (typeof player?.pauseVideo === "function") {
      player.pauseVideo();
    }
  }

  let trackChangeHandler = null;

  function start() {
    active = true;
    bindMedia();
    if (!trackChangeHandler && typeof window?.addEventListener === "function") {
      trackChangeHandler = bindMedia;
      window.addEventListener("ytm-track-change", trackChangeHandler);
    }
    if (mediaPollTimer) clearInterval(mediaPollTimer);
    mediaPollTimer = setInterval(() => {
      if (typeof document === "object" && document.hidden) return;
      bindMedia();
    }, 8000);
  }

  function stop() {
    active = false;
    if (mediaPollTimer) clearInterval(mediaPollTimer);
    mediaPollTimer = null;
    if (trackChangeHandler && typeof window?.removeEventListener === "function") {
      window.removeEventListener("ytm-track-change", trackChangeHandler);
      trackChangeHandler = null;
    }
    if (boundMedia) boundMedia.removeEventListener("ended", onVideoEnded);
    boundMedia = null;
  }

  function bindMedia() {
    const media = runtime.media();
    if (media === boundMedia) return;
    if (boundMedia) boundMedia.removeEventListener("ended", onVideoEnded);
    boundMedia = media || null;
    if (boundMedia) boundMedia.addEventListener("ended", onVideoEnded);
  }

  runtime.register("disable_autoplay", { start, stop });
})();
