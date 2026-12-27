(() => {
  const api = window.__ytmFeatures;
  if (!api?.reportStall || window.__ytmStallDiagnosticInstalled) return;
  window.__ytmStallDiagnosticInstalled = true;

  const START_MS = 4000, FOLLOW_MS = 20000, FOLLOW_LIMIT_MS = 600000;
  let episode = null, timer = 0;
  const now = () => typeof performance === "object" ? performance.now() : Date.now();
  const ms = (seconds) => typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
    ? Math.min(604800000, Math.round(seconds * 1000)) : null;
  const player = () => document.getElementById?.("movie_player") || document.querySelector?.(".html5-video-player");
  const playerState = (p = player()) => {
    try {
      const value = p?.getPlayerState?.();
      return [-1, 0, 1, 2, 3, 5].includes(value) ? value : -2;
    } catch { return -2; }
  };
  const validMedia = (media) => media && (media.tagName === "VIDEO" || media.tagName === "AUDIO");
  const hasIntent = (media) => validMedia(media) && !media.ended &&
    (!media.paused || media.seeking || media.error || playerState() === 3);

  // Resource Timing is observational only. It often hides status and sizes
  // cross-origin, does not show unfinished requests, and its buffer can fill.
  // Inspect a small bounded set during a diagnosed stall; never store the URL.
  const TRANSPORT_LIMIT = 512, RECENT_RESOURCE_LIMIT = 128;
  const emptyCounts = () => ({completed:0, partial:0, ok:0, client_error:0, server_error:0, other:0, unknown:0, known_bytes_count:0, known_bytes_sum:0, max_duration_ms:0});
  const emptyTiming = source => ({source, inspected:0, truncated:false, media:emptyCounts(), player_api:emptyCounts()});
  function inspectTransport(stats, entries, started) {
    if (!entries) return;
    if (entries.length > RECENT_RESOURCE_LIMIT) stats.truncated = true;
    for (const entry of entries.slice(-RECENT_RESOURCE_LIMIT)) {
      if (!Number.isFinite(entry.responseEnd) || entry.responseEnd < started || entry.responseEnd <= 0) continue;
      if (stats.inspected >= TRANSPORT_LIMIT) { stats.truncated = true; break; }
      stats.inspected++;
      let kind = null;
      try {
        const url = new URL(entry.name);
        if (url.protocol !== "https:") continue;
        const host = url.hostname;
        if ((host === "googlevideo.com" || host.endsWith(".googlevideo.com")) && url.pathname === "/videoplayback") kind = "media";
        else if (host === "music.youtube.com" && /^\/youtubei\/v1\/(player|next|get_watch)$/.test(url.pathname)) kind = "player_api";
      } catch {}
      if (!kind) continue;
      const count = stats[kind];
      count.completed++;
      const status = Number.isInteger(entry.responseStatus) ? entry.responseStatus : 0;
      if (status === 206) count.partial++;
      else if (status >= 200 && status < 300) count.ok++;
      else if (status >= 400 && status < 500) count.client_error++;
      else if (status >= 500 && status < 600) count.server_error++;
      else if (Number.isInteger(status) && status > 0) count.other++;
      else count.unknown++;
      if (Number.isFinite(entry.transferSize) && entry.transferSize > 0) {
        count.known_bytes_count++;
        count.known_bytes_sum = Math.min(2147483647, count.known_bytes_sum + Math.floor(entry.transferSize));
      }
      if (Number.isFinite(entry.duration) && entry.duration >= 0) count.max_duration_ms = Math.max(count.max_duration_ms, Math.min(604800000, Math.round(entry.duration)));
    }
  }
  function transportSnapshot(current) {
    if (!current.transport) {
      const probe = {stats:emptyTiming("observer"), observer:null};
      current.transport = probe;
      try {
        if (typeof PerformanceObserver !== "function") throw Error("unsupported");
        probe.observer = new PerformanceObserver(list => {
          if (probe.observer) inspectTransport(probe.stats, list.getEntries(), current.started);
          if (probe.stats.inspected >= TRANSPORT_LIMIT) { probe.observer?.disconnect(); probe.observer = null; probe.stats.truncated = true; }
        });
        probe.observer.observe({type:"resource", buffered:true});
      } catch { probe.observer?.disconnect(); probe.observer = null; probe.stats = emptyTiming("snapshot"); }
    }
    const probe = current.transport;
    if (probe.stats.source === "observer") {
      if (probe.observer?.takeRecords) inspectTransport(probe.stats, probe.observer.takeRecords(), current.started);
      if (probe.stats.inspected >= TRANSPORT_LIMIT) { probe.observer?.disconnect(); probe.observer = null; probe.stats.truncated = true; }
    } else {
      probe.stats = emptyTiming("snapshot");
      try {
        if (typeof performance?.getEntriesByType !== "function") throw Error("unsupported");
        inspectTransport(probe.stats, performance.getEntriesByType("resource"), current.started);
      } catch { probe.stats = emptyTiming("unavailable"); }
    }
    // The queued bridge request must not change while an observer receives later entries.
    return { ...probe.stats, media: { ...probe.stats.media }, player_api: { ...probe.stats.player_api } };
  }
  function stopTransport(current) {
    current?.transport?.observer?.disconnect();
    if (current?.transport) current.transport.observer = null;
  }
  function snapshot(current, phase, event) {
    const media = current.media;
    const p = player();
    const position = ms(media.currentTime);
    let bufferStart = null, bufferEnd = null, bufferedHere = false, distance = Infinity;
    try {
      const ranges = media.buffered;
      const seconds = media.currentTime;
      if (Number.isFinite(seconds)) {
        for (let i = 0; i < Math.min(ranges?.length || 0, 64); i++) {
          const start = ranges.start(i), end = ranges.end(i);
          const gap = Math.max(start - seconds, seconds - end, 0);
          if (gap < distance) {
            distance = gap;
            bufferStart = ms(start);
            bufferEnd = ms(end);
            bufferedHere = gap <= 0.05;
            if (bufferedHere) break;
          }
        }
      }
    } catch {}
    let graph = false, audioContext = "none";
    try {
      const audio = api.audioEngine?.diagnosticState?.();
      graph = audio?.graph === true;
      if (["none", "running", "suspended", "closed", "interrupted"].includes(audio?.context)) audioContext = audio.context;
      else if (audio?.context) audioContext = "unknown";
    } catch {}
    const bounded = (value, maximum) => Number.isInteger(value) && value >= 0 && value <= maximum ? value : null;
    const rate = Number(media.playbackRate);
    return {
      phase, event, trigger: current.trigger,
      elapsed_ms: Math.min(604800000, Math.max(0, Math.round(now() - current.started))),
      position_ms: position, duration_ms: ms(media.duration),
      buffered_start_ms: bufferStart, buffered_end_ms: bufferEnd, buffered_here: bufferedHere,
      ready_state: bounded(media.readyState, 4), network_state: bounded(media.networkState, 3),
      error_code: bounded(media.error?.code, 4),
      rate_milli: Number.isFinite(rate) ? Math.round(Math.max(-32, Math.min(32, rate)) * 1000) : null,
      paused: !!media.paused, seeking: !!media.seeking, ended: !!media.ended, hidden: !!document.hidden,
      player_state: playerState(p),
      ad_showing: !!p?.classList?.contains?.("ad-showing"),
      ad_interrupting: !!p?.classList?.contains?.("ad-interrupting"),
      ad_block: window.__ytMusicTauriAdBlockEnabled !== false,
      audio_graph: graph, audio_context: audioContext,
      transport: transportSnapshot(current),
    };
  }

  // Passive event-driven diagnostics. No polling during normal playback,
  // no media mutations, no content or URL data, no network request.
  const report = (current, phase, event) => {
    try { api.reportStall(snapshot(current, phase, event)).catch(() => {}); } catch {}
  };
  const motionEvent = (current) => {
    const position = ms(current.media.currentTime), sampledAt = now();
    if (position === null || current.media.seeking) return null;
    if (current.position === null) current.position = position;
    const delta = position - current.position;
    const previous = current.samplePosition ?? current.position;
    const elapsed = Math.max(0, sampledAt - (current.sampleAt ?? sampledAt));
    current.sampleAt = sampledAt; current.samplePosition = position;
    const rate = Math.abs(Number(current.media.playbackRate)) || 1;
    // A seek/discontinuity is not recovery of the stalled stream.
    if (delta <= -150 || position - previous > Math.max(1500, elapsed * rate + 800)) return "position_jump";
    return delta >= 150 ? "progress" : null;
  };
  const clear = () => {
    if (timer) window.clearTimeout(timer);
    timer = 0;
  };
  function end(event) {
    clear();
    const current = episode;
    episode = null;
    if (current?.reported) report(current, "end", event);
    stopTransport(current);
  }
  function tick() {
    timer = 0;
    const current = episode;
    if (!current) return;
    if (api.media() !== current.media) { end("media_changed"); return; }
    const motion = motionEvent(current);
    if (motion) { end(motion); return; }
    if (!hasIntent(current.media)) { end(current.media.ended ? "ended" : "pause"); return; }
    report(current, current.reported ? "ongoing" : "begin", current.event);
    current.reported = true;
    if (now() - current.started < FOLLOW_LIMIT_MS) timer = window.setTimeout(tick, FOLLOW_MS);
  }
  function start(event, media) {
    if (!validMedia(media) || api.media() !== media) return;
    if (!hasIntent(media)) return;
    if (episode && episode.media !== media) end("media_changed");
    // Explicit seek/load changes end the old stall, rather than reporting a jump as recovery.
    if (episode && (event === "seeking" || event === "loadstart")) end(event);
    if (episode) {
      if (episode.trigger === "clock_buffering" && (event === "waiting" || event === "stalled") && now() - episode.started < 200) episode.trigger = event;
      if (event === "seeked") { episode.position = ms(media.currentTime); episode.samplePosition = episode.position; episode.sampleAt = now(); }
      episode.event = event;
      return;
    }
    episode = { media, trigger: event, event, started: now(), position: ms(media.currentTime), samplePosition: ms(media.currentTime), sampleAt: now(), reported: false };
    timer = window.setTimeout(tick, START_MS);
  }
  for (const event of ["waiting", "stalled", "seeking", "seeked", "play", "loadstart", "error"]) {
    document.addEventListener(event, (e) => start(event, e.target), true);
  }
  for (const event of ["playing", "canplay", "canplaythrough", "progress", "loadedmetadata", "timeupdate", "ratechange"]) {
    document.addEventListener(event, (e) => {
      // Hot path: nothing is read or scheduled unless a suspicious interval exists.
      if (!episode || e.target !== episode.media) return;
      const motion = event === "timeupdate" ? motionEvent(episode) : null;
      if (motion) end(motion);
      else episode.event = event;
    }, true);
  }
  for (const event of ["pause", "ended", "emptied", "abort"]) {
    document.addEventListener(event, (e) => {
      if (episode?.media !== e.target) return;
      if (event === "pause" && hasIntent(e.target)) { episode.event = event; return; }
      end(event);
    }, true);
  }
  // Consume the existing measured clock signal: catches a quiet decoder/stream stall
  // which did not fire a waiting event. No new normal-playback timer.
  window.addEventListener("ytm-clock-change", (event) => {
    if (!episode && event.detail?.state === "buffering") start("clock_buffering", api.media());
  }, true);
  document.addEventListener("yt-navigate-finish", () => end("navigation"), true);
  window.addEventListener("pagehide", () => end("pagehide"), true);
})();
