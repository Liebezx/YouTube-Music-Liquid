(() => {
  const runtime = window.__ytmFeatures;
  if (!runtime) return;

  const API_URL = "https://sponsor.ajay.app";
  const DEFAULT_CATEGORIES = ["sponsor", "intro", "outro", "interaction", "selfpromo", "music_offtopic"];

  let active = false;
  let currentVideoId = null;
  let currentSegments = [];
  let boundMedia = null;
  let boundPlayer = null;
  let requestGeneration = 0;
  let requestController = null;
  let toastTimer = 0;
  const segmentCache = new Map();
  const CACHE_LIMIT = 20;

  function cacheSegments(videoId, segments) {
    segmentCache.delete(videoId);
    while (segmentCache.size >= CACHE_LIMIT) {
      segmentCache.delete(segmentCache.keys().next().value);
    }
    segmentCache.set(videoId, segments);
  }

  function abortRequest() {
    requestController?.abort();
    requestController = null;
  }

  async function fetchSegments(videoId, signal) {
    if (!videoId) return [];
    if (segmentCache.has(videoId)) {
      return segmentCache.get(videoId);
    }

    const url = `${API_URL}/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${encodeURIComponent(JSON.stringify(DEFAULT_CATEGORIES))}`;
    try {
      let res;
      try {
        res = signal ? await window.fetch(url, { signal }) : await window.fetch(url);
      } catch {
        if (signal?.aborted) return [];
        if (typeof runtime?.http === "function") {
          const bridged = await runtime.http(url, { method: "GET" });
          if (bridged && bridged.ok && bridged.body) {
            res = { ok: true, json: async () => JSON.parse(bridged.body) };
          }
        }
      }
      if (!res || signal?.aborted) {
        return [];
      }
      if (res.status === 404) {
        cacheSegments(videoId, []);
        return [];
      }
      if (!res.ok) {
        return [];
      }
      const data = await res.json();
      if (!Array.isArray(data) || signal?.aborted) {
        return [];
      }
      const segments = data
        .map((item) => item.segment)
        .filter((seg) => Array.isArray(seg) && seg.length === 2 && Number.isFinite(seg[0]) && Number.isFinite(seg[1]))
        .sort((a, b) => a[0] - b[0]);

      cacheSegments(videoId, segments);
      return segments;
    } catch {
      return [];
    }
  }


  function showSkipToast(category) {
    let toast = document.getElementById("ytm-tauri-sponsorblock-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "ytm-tauri-sponsorblock-toast";
      toast.style.cssText = "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:2147483646;padding:8px 16px;border-radius:18px;background:rgba(20,20,20,0.88);color:#81c784;font:600 13px -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;pointer-events:none;transition:opacity 0.2s;box-shadow:0 4px 12px rgba(0,0,0,0.4)";
      const target = document.body || document.documentElement;
      if (target) target.appendChild(toast);
    }
    toast.textContent = "Skipped non-music segment";
    toast.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toast) toast.style.opacity = "0";
    }, 1200);
  }

  function onTimeUpdate(event) {
    if (!active || !boundMedia || !currentSegments.length ||
        (event?.target && event.target !== boundMedia)) return;
    const time = boundMedia.currentTime;
    for (const segment of currentSegments) {
      if (time >= segment[0] && time < segment[1] - 0.2) {
        boundMedia.currentTime = segment[1];
        showSkipToast();
        break;
      }
    }
  }

  async function onTrackChange() {
    if (!active) return;
    let videoId;
    try {
      const player = boundPlayer || document.querySelector("#movie_player, .html5-video-player, ytmusic-player");
      videoId = player?.getVideoData?.()?.video_id || new URL(location.href).searchParams.get("v");
    } catch {
      return;
    }
    if (videoId === currentVideoId) return;
    currentVideoId = videoId;
    currentSegments = [];
    const generation = ++requestGeneration;
    abortRequest();
    if (!videoId) return;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    requestController = controller;
    const segments = await fetchSegments(videoId, controller?.signal);
    // A result from an old track, player, or enabled session must never skip
    // part of the new track, even when its backend could not be cancelled.
    if (active && generation === requestGeneration && videoId === currentVideoId) {
      currentSegments = segments;
      if (requestController === controller) requestController = null;
    }
  }

  function attachMedia() {
    const media = active ? runtime.media() || null : null;
    if (media === boundMedia) return;
    if (boundMedia) {
      boundMedia.removeEventListener("timeupdate", onTimeUpdate);
      boundMedia.removeEventListener("emptied", syncTrackAndMedia);
    }
    boundMedia = media;
    if (boundMedia) {
      boundMedia.addEventListener("timeupdate", onTimeUpdate);
      boundMedia.addEventListener("emptied", syncTrackAndMedia);
    }
  }

  function attachPlayer() {
    const player = active ? document.querySelector("#movie_player, .html5-video-player, ytmusic-player") : null;
    if (player === boundPlayer) return;
    boundPlayer?.removeEventListener?.("videodatachange", syncTrackAndMedia);
    boundPlayer = player;
    boundPlayer?.addEventListener?.("videodatachange", syncTrackAndMedia);
  }

  let pollInterval = null;
  let trackChangeListener = null;

  function syncTrackAndMedia() {
    if (!active) return;
    attachPlayer();
    attachMedia();
    onTrackChange();
  }

  function start() {
    if (active) return;
    active = true;
    syncTrackAndMedia();
    if (!trackChangeListener && typeof window?.addEventListener === "function") {
      trackChangeListener = syncTrackAndMedia;
      window.addEventListener("ytm-track-change", trackChangeListener);
    }

    if (pollInterval) clearInterval(pollInterval);
    pollInterval = setInterval(() => {
      if (typeof document === "object" && document.hidden) return;
      syncTrackAndMedia();
    }, 10_000);
  }

  function stop() {
    active = false;
    requestGeneration++;
    abortRequest();
    if (pollInterval) clearInterval(pollInterval);
    pollInterval = null;
    if (trackChangeListener && typeof window?.removeEventListener === "function") {
      window.removeEventListener("ytm-track-change", trackChangeListener);
      trackChangeListener = null;
    }
    attachPlayer();
    attachMedia();
    currentSegments = [];
    currentVideoId = null;
    clearTimeout(toastTimer);
    toastTimer = 0;
    document.getElementById("ytm-tauri-sponsorblock-toast")?.remove();
  }

  runtime.register("sponsorblock", { start, stop });
})();
