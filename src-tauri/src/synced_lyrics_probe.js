(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  const runtime = window.__ytmFeatures;
  if (!runtime) return;

  const PROVIDERS = ["Unified"];
  const STYLE_ID = "ytm-tauri-synced-lyrics-style";
  const CONTAINER_ID = "synced-lyrics-container";
  const STAR_KEY = "ytmd-sl-starred-";
  const CACHE_LIMIT = 8;
  const CACHE = new Map();
  // Bound cached successful line translations; reuse across rerenders/tracks.
  const TRANSLATION_LINE_LIMIT = 1024;
  const TRANSLATION_CACHE = new Map();
  const TRANSLATION_PENDING = new Map();

  let headerObserver = null;
  let observedHeader = null;
  let updateInterval = 0;
  let trackPollInterval = 0;
  let activeTrack = null;
  let currentTrackEpoch = 0;
  let currentAbortController = null;
  let currentLineElements = [];
  let renderedTimes = [];
  let currentLineOffsets = null;
  let cachedContainerHeight = 0;
  let resizeObserver = null;
  let currentProvider = PROVIDERS[0];
  let manuallySwitched = false;
  let renderVersion = 0;
  let lastCurrentIndex = -1;
  let isUserScrolling = false;
  let userScrollTimeout = 0;
  let running = false;
  let boundPlayer = null;
  let boundMedia = null;
  let isPointerSelecting = false;
  let pointerEndListener = null;
  let lyricsScrollbarNodes = [];

  const state = () => CACHE.get(lyricCacheKey(activeTrack))?.providers || null;
  const config = () => runtime.config || {};
  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();

  const styles = `
/* hide original tab contents ONLY while the Lyrics tab itself is active */
html[data-ytm-lyrics-tab-active="true"] [data-ytm-lyrics-host="true"] > *:not(#${CONTAINER_ID}),
html[data-ytm-lyrics-tab-active="true"] #tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] > *:not(#${CONTAINER_ID}),
html[data-ytm-lyrics-tab-active="true"] ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] > *:not(#${CONTAINER_ID}),
html[data-ytm-lyrics-tab-active="true"] ytmusic-player-page ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] > *:not(#${CONTAINER_ID}) {
  display: none !important;
}

#${CONTAINER_ID} {
  display: none !important;
}

html[data-ytm-lyrics-tab-active="true"] [data-ytm-lyrics-host="true"] > #${CONTAINER_ID},
html[data-ytm-lyrics-tab-active="true"] #${CONTAINER_ID} {
  display: flex !important;
  flex-direction: column !important;
  flex: 1 1 0 !important;
  height: 0 !important;
  min-height: 0 !important;
  max-height: 100% !important;
  width: 100% !important;
  overflow: clip !important;
  box-sizing: border-box !important;
  position: relative !important;
  z-index: 10 !important;
  background: transparent !important;
  -webkit-user-select: text !important;
  user-select: text !important;
}

/* The tab headers reserve their natural height; the entire nested renderer
   chain takes only the remaining space. Override the native/titlebar
   #side-panel #tab-renderer rules only on our marked active branch. */
html[data-ytm-lyrics-tab-active="true"] #side-panel[data-ytm-lyrics-scrollbar="true"] {
  display: flex !important;
  flex-direction: column !important;
  min-height: 0 !important;
}
html[data-ytm-lyrics-tab-active="true"] #side-panel[data-ytm-lyrics-scrollbar="true"] > :is(#tabs, tp-yt-paper-tabs, #tab-header) {
  flex: 0 0 auto !important;
}
html[data-ytm-lyrics-tab-active="true"] #side-panel[data-ytm-lyrics-scrollbar="true"] :is([data-ytm-lyrics-scrollbar="true"], #tab-renderer[data-ytm-lyrics-scrollbar="true"]),
html[data-ytm-lyrics-tab-active="true"] [data-ytm-lyrics-host="true"] {
  display: flex !important;
  flex-direction: column !important;
  flex: 1 1 0 !important;
  height: 0 !important;
  min-height: 0 !important;
  max-height: 100% !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
}

/* On narrow windows the titlebar layout intentionally stacks art and text.
   Fit both rows inside the available height, rather than its usual 260px
   minimum that would make the entire player page scroll. */
@container liquid-player (width < 640px) {
  html[data-ytm-lyrics-tab-active="true"] .content[data-ytm-lyrics-scrollbar="true"] > #main-panel {
    height: min(var(--compact-art), 36%) !important;
  }
  html[data-ytm-lyrics-tab-active="true"] .content[data-ytm-lyrics-scrollbar="true"] > #side-panel[data-ytm-lyrics-scrollbar="true"] {
    height: max(0px, calc(100% - min(var(--compact-art), 36%) - var(--panel-gap))) !important;
    max-height: 100% !important;
  }
  html[data-ytm-lyrics-tab-active="true"] .video-toggle-force-hide .content[data-ytm-lyrics-scrollbar="true"] > #side-panel[data-ytm-lyrics-scrollbar="true"] {
    height: 100% !important;
  }
}

#tabsContent > tp-yt-paper-tab,
#tabsContent > .tab-header {
  pointer-events: auto !important;
  cursor: pointer !important;
}

@property --lyrics-duration {
  syntax: '<time>';
  inherits: false;
  initial-value: 2s;
}

:root {
  /* layout */
  --global-margin: clamp(8px, 0.7vmax, 14px);
  --lyrics-padding: 0.22em;

  /* typography (explicit px so YouTube Music's 10px html root & zoom-out never shrink lyrics) */
  --lyrics-font-family: Satoshi, Avenir, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, "Open Sans", "Helvetica Neue", sans-serif;
  --lyrics-font-size: max(clamp(20px, 1.95vmax, 32px), calc(16px / var(--ytm-zoom, 1)));
  --lyrics-line-height: var(--ytmusic-body-line-height, 1.45);
  --lyrics-width: 100%;

  /* inactive lyrics */
  --lyrics-inactive-font-weight: 400;
  --lyrics-inactive-opacity: 0.33;
  --lyrics-inactive-scale: 1;
  --lyrics-inactive-offset: 0;

  /* active lyrics */
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1;
  --lyrics-active-offset: 0;

  --lyrics-duration: 2s;

  /* animations */
  --lyrics-animations: lyrics-glow var(--lyrics-glow-duration, 2s) forwards, lyrics-wobble var(--lyrics-wobble-duration, 1s) forwards;
  --lyrics-scale-duration: 0.166s;
  --lyrics-opacity-transition: 0.33s;
  --lyrics-glow-duration: var(--lyrics-duration, 2s);
  --lyrics-wobble-duration: calc(var(--lyrics-duration, 2s) / 2);

  /* colors (inherited from dynamic theme variables) */
  --lyrics-active-color: var(--theme-lyrics-tint, #ffffff);
  --lyrics-active-shadow:
    0 0 1px rgba(255, 255, 255, 0.32),
    0 0 10px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.45)),
    0 0 22px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.40)),
    0 0 28px var(--theme-lyrics-glow-ambient, rgba(175, 188, 210, 0.20));

  /* effects defaults */
  --lyrics-inactive-blur: 0.4px;
  --lyrics-active-blur: 0px;
  --lyrics-hover-blur: 0px;
  --lyrics-hover-opacity: 0.88;
  --lyrics-letter-spacing: -0.012em;
  --lyrics-vlist-mask: linear-gradient(to bottom, black 0%, black 84%, transparent 100%);
}

/* line effects */
html[data-lyrics-effect="cinematic"], :root[data-lyrics-effect="cinematic"] {
  --lyrics-font-size: max(clamp(20px, 2.0vmax, 32px), calc(16px / var(--ytm-zoom, 1)));
  --lyrics-line-height: 1.4;
  --lyrics-width: 100%;
  --lyrics-padding: 0.28em;
  --lyrics-inactive-font-weight: 600;
  --lyrics-inactive-opacity: 0.32;
  --lyrics-inactive-scale: 0.96;
  --lyrics-inactive-offset: 0;
  --lyrics-inactive-blur: 1.4px;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.12;
  --lyrics-active-offset: 0;
  --lyrics-active-blur: 0px;
  --lyrics-hover-blur: 0.3px;
  --lyrics-hover-opacity: 0.82;
  --lyrics-animations: none;
  --lyrics-scale-duration: 0.44s;
  --lyrics-opacity-transition: 0.34s;
  --lyrics-vlist-mask: linear-gradient(to bottom, transparent 0%, black 7%, black 85%, transparent 100%);
  --lyrics-active-shadow:
    0 0 1px rgba(255, 255, 255, 0.30),
    0 0 10px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.46)),
    0 0 20px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.42));
}

html[data-lyrics-effect="studio"], :root[data-lyrics-effect="studio"] {
  --lyrics-font-size: max(clamp(19px, 1.9vmax, 29px), calc(15.5px / var(--ytm-zoom, 1)));
  --lyrics-line-height: 1.42;
  --lyrics-width: 100%;
  --lyrics-padding: 0.24em;
  --lyrics-letter-spacing: -0.016em;
  --lyrics-inactive-font-weight: 600;
  --lyrics-inactive-opacity: 0.34;
  --lyrics-inactive-scale: 0.955;
  --lyrics-inactive-offset: 0;
  --lyrics-inactive-blur: 0px;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.095;
  --lyrics-active-offset: 0;
  --lyrics-active-blur: 0px;
  --lyrics-hover-blur: 0px;
  --lyrics-hover-opacity: 0.88;
  --lyrics-animations: none;
  --lyrics-scale-duration: 0.44s;
  --lyrics-opacity-transition: 0.32s;
  --lyrics-vlist-mask: linear-gradient(to bottom, black 0%, black 85%, transparent 100%);
  --lyrics-active-shadow:
    0 0 1px rgba(255, 255, 255, 0.34),
    0 0 10px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.48)),
    0 0 20px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.42));
}

html[data-lyrics-effect="luminescent"], :root[data-lyrics-effect="luminescent"] {
  --lyrics-font-size: max(clamp(20px, 1.98vmax, 31px), calc(16px / var(--ytm-zoom, 1)));
  --lyrics-line-height: 1.4;
  --lyrics-width: 100%;
  --lyrics-padding: 0.26em;
  --lyrics-inactive-font-weight: 600;
  --lyrics-inactive-opacity: 0.32;
  --lyrics-inactive-scale: 0.96;
  --lyrics-inactive-offset: 0;
  --lyrics-inactive-blur: 0px;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.125;
  --lyrics-active-offset: 0;
  --lyrics-active-blur: 0px;
  --lyrics-hover-blur: 0px;
  --lyrics-hover-opacity: 0.86;
  --lyrics-animations: lyrics-luminescent-shimmer 1.1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  --lyrics-scale-duration: 0.44s;
  --lyrics-opacity-transition: 0.32s;
  --lyrics-vlist-mask: linear-gradient(to bottom, black 0%, black 85%, transparent 100%);
  --lyrics-active-shadow:
    0 0 1px rgba(255, 255, 255, 0.36),
    0 0 12px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.52)),
    0 0 24px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.50));
}

html[data-lyrics-effect="fancy"], :root[data-lyrics-effect="fancy"] {
  --lyrics-font-size: max(clamp(22px, 2.15vmax, 34px), calc(17px / var(--ytm-zoom, 1)));
  --lyrics-line-height: 1.333;
  --lyrics-width: 100%;
  --lyrics-padding: 0.42em;
  --lyrics-inactive-font-weight: 700;
  --lyrics-inactive-opacity: 0.33;
  --lyrics-inactive-scale: 0.94;
  --lyrics-inactive-offset: 0;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.08;
  --lyrics-active-offset: 0;
  --lyrics-animations: lyrics-glow var(--lyrics-glow-duration, 2s) forwards, lyrics-wobble var(--lyrics-wobble-duration, 1s) forwards;
  --lyrics-scale-duration: 0.42s;
  --lyrics-vlist-mask: linear-gradient(to bottom, black 0%, black 85%, transparent 100%);
  --lyrics-active-shadow:
    0 0 1px rgba(255, 255, 255, 0.34),
    0 0 12px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.50)),
    0 0 24px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.48));
}

html[data-lyrics-effect="scale"], :root[data-lyrics-effect="scale"] {
  --lyrics-font-size: max(clamp(19px, 1.9vmax, 30px), calc(15.5px / var(--ytm-zoom, 1)));
  --lyrics-width: 100%;
  --lyrics-padding: 0.22em;
  --lyrics-animations: none;
  --lyrics-inactive-font-weight: 500;
  --lyrics-inactive-opacity: 0.34;
  --lyrics-inactive-scale: 0.96;
  --lyrics-inactive-offset: 0;
  --lyrics-inactive-blur: 0px;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.18;
  --lyrics-active-offset: 0;
  --lyrics-scale-duration: 0.42s;
  --lyrics-active-shadow:
    0 0 10px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.46)),
    0 0 22px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.40));
}

html[data-lyrics-effect="offset"], :root[data-lyrics-effect="offset"] {
  --lyrics-font-size: max(clamp(19px, 1.9vmax, 30px), calc(15.5px / var(--ytm-zoom, 1)));
  --lyrics-width: 100%;
  --lyrics-padding: 0.22em;
  --lyrics-animations: none;
  --lyrics-inactive-font-weight: 500;
  --lyrics-inactive-opacity: 0.34;
  --lyrics-inactive-scale: 1;
  --lyrics-inactive-offset: 0;
  --lyrics-inactive-blur: 0px;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.04;
  --lyrics-active-offset: 4%;
  --lyrics-active-shadow:
    0 0 10px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.44)),
    0 0 20px var(--theme-lyrics-glow-outer, rgba(210, 218, 232, 0.38));
}

html[data-lyrics-effect="focus"], :root[data-lyrics-effect="focus"] {
  --lyrics-font-size: max(clamp(19px, 1.9vmax, 30px), calc(15.5px / var(--ytm-zoom, 1)));
  --lyrics-width: 100%;
  --lyrics-padding: 0.22em;
  --lyrics-animations: none;
  --lyrics-inactive-font-weight: 500;
  --lyrics-inactive-opacity: 0.33;
  --lyrics-inactive-scale: 1;
  --lyrics-inactive-offset: 0;
  --lyrics-inactive-blur: 0px;
  --lyrics-active-font-weight: 700;
  --lyrics-active-opacity: 1;
  --lyrics-active-scale: 1.06;
  --lyrics-active-offset: 0;
  --lyrics-active-shadow:
    0 0 16px var(--theme-lyrics-glow-outer, rgba(255, 255, 255, 0.42));
}

.lyrics-renderer {
  display: flex !important;
  flex-direction: column !important;
  flex: 1 1 0 !important;
  height: 0 !important;
  min-height: 0 !important;
  width: 100% !important;
  overflow: clip !important;
}

.lyrics-picker-sticky {
  position: sticky;
  top: 0;
  z-index: 100;
  background: linear-gradient(to bottom, rgba(10,10,10,0.92), rgba(10,10,10,0.58), transparent);
  transform: translateY(var(--lyrics-picker-top, -60px));
  opacity: var(--lyrics-picker-opacity, 0);
  pointer-events: var(--lyrics-picker-pointer, none);
  transition: transform 280ms cubic-bezier(0.25, 1, 0.5, 1), opacity 220ms ease-in-out;
}

.lyrics-picker {
  height: 4.5em;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-around;
  padding-block: 0.6em;
  box-sizing: border-box;
}

.lyrics-picker-left,
.lyrics-picker-right {
  display: flex;
  justify-content: center;
  align-items: center;
  transition: background-color 0.3s ease;
  border-radius: 50%;
  width: 36px;
  height: 36px;
  background: rgba(255, 255, 255, 0.08);
  border: 0;
  color: #fff;
  cursor: pointer;
  font-size: 1.4rem;
}
.lyrics-picker-left:hover,
.lyrics-picker-right:hover {
  background: rgba(255, 255, 255, 0.2);
}

.lyrics-picker-content {
  display: flex;
  width: 50%;
  min-width: 180px;
  flex-direction: column;
  justify-content: space-around;
  align-items: center;
  gap: 4px;
}

.lyrics-picker-content-label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
}

.lyrics-picker-item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 1.25rem;
  font-weight: 600;
  color: #ffffff;
}

.lyrics-picker-star {
  border: 0;
  background: transparent;
  color: #ffca28;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  padding: 0 4px;
}

.lyrics-picker-status {
  font-size: 15px;
  display: inline-flex;
  align-items: center;
}
.lyrics-picker-status.done { color: #81c784; }
.lyrics-picker-status.fetching { color: #ffb74d; }
.lyrics-picker-status.error { color: #e57373; }
.lyrics-picker-status.warning { color: #ffb74d; }

.lyrics-picker-content-dots {
  display: flex;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.lyrics-picker-dot {
  display: inline-block;
  cursor: pointer;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,0.4);
  background: transparent;
  transition: background 0.2s, transform 0.2s;
}
.lyrics-picker-dot.active {
  background: #ffffff;
  border-color: #ffffff;
  transform: scale(1.2);
}

.synced-lyrics-vlist {
  flex: 1 1 0 !important;
  display: block !important;
  height: 0 !important;
  min-height: 0 !important;
  overflow-y: auto !important;
  overflow-x: hidden !important;
  overscroll-behavior-y: contain !important;
  padding: 0 18px 0 14px !important;
  box-sizing: border-box !important;
  contain: layout style !important;
}
/* Scrollable spacers preserve centering even in a very short lyric viewport;
   large vertical padding would set a minimum box size and overflow the pane. */
.synced-lyrics-vlist::before,
.synced-lyrics-vlist::after { content: ""; display: block; pointer-events: none; }
.synced-lyrics-vlist::before { height: 18px; }
.synced-lyrics-vlist::after { height: 44vh; }

/* Only the active host's ancestor chain is locked. The ID-specific selector
   also wins over the titlebar's !important auto-overflow rules. The actual
   lyric list remains the single scroll owner. Never apply to html/body. */
/* Liquid's existing scrollbar overrides are in this named layer. Important
   layered declarations outrank unlayered ones, so use the same layer. */
@layer ytm-liquid {
html[data-ytm-lyrics-tab-active="true"] :is([data-ytm-lyrics-scrollbar="true"], #side-panel #tab-renderer[data-ytm-lyrics-scrollbar="true"]) {
  overflow: clip !important;
  overscroll-behavior: none !important;
  min-height: 0 !important;
}
html[data-ytm-lyrics-tab-active="true"] [data-ytm-lyrics-scrollbar="true"],
html[data-ytm-lyrics-tab-active="true"] #side-panel #tab-renderer[data-ytm-lyrics-scrollbar="true"],
html[data-ytm-lyrics-tab-active="true"] #${CONTAINER_ID} .synced-lyrics-vlist {
  scrollbar-width: none !important;
}
html[data-ytm-lyrics-tab-active="true"] [data-ytm-lyrics-scrollbar="true"]::-webkit-scrollbar,
html[data-ytm-lyrics-tab-active="true"] #side-panel #tab-renderer[data-ytm-lyrics-scrollbar="true"]::-webkit-scrollbar,
html[data-ytm-lyrics-tab-active="true"] #${CONTAINER_ID} .synced-lyrics-vlist::-webkit-scrollbar {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}
}

.synced-lyrics-vlist.is-plain .text-lyrics {
  filter: none !important;
  opacity: 0.92 !important;
  scale: 1 !important;
}
.synced-lyrics-vlist.is-plain .text-lyrics > span > span {
  opacity: 0.92 !important;
}

.synced-line {
  width: var(--lyrics-width, 100%);
  max-width: 100%;
  box-sizing: border-box;
  margin: var(--global-margin) 0;
  contain: layout style;
  transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
  display: block;
  position: relative;
  overflow: visible;
}

.synced-line .text-lyrics {
  cursor: pointer;
  padding-left: 18px;
  padding-right: 28px;
  box-sizing: border-box;
  overflow-wrap: break-word;
}

.synced-line,
.synced-line *,
.text-lyrics,
.text-lyrics * {
  -webkit-user-select: text !important;
  user-select: text !important;
}

#${CONTAINER_ID} ::selection,
#${CONTAINER_ID} *::selection {
  background: rgba(255, 255, 255, 0.30) !important;
  color: #ffffff !important;
  text-shadow: none !important;
}

.text-lyrics {
  font-family: var(--lyrics-font-family) !important;
  font-size: var(--lyrics-font-size) !important;
  font-weight: var(--lyrics-inactive-font-weight) !important;
  line-height: var(--lyrics-line-height) !important;
  letter-spacing: var(--lyrics-letter-spacing, normal) !important;
  padding-top: var(--lyrics-padding);
  padding-bottom: var(--lyrics-padding);
  scale: var(--lyrics-inactive-scale);
  translate: var(--lyrics-inactive-offset);
  transition:
    scale var(--lyrics-scale-duration) cubic-bezier(0.16, 1, 0.3, 1),
    translate 0.36s cubic-bezier(0.16, 1, 0.3, 1),
    opacity var(--lyrics-opacity-transition);
  display: block;
  text-align: left;
  transform-origin: 18px 50%;
  color: #ffffff !important;
}

.text-lyrics > span > span {
  display: inline-block;
  white-space: pre-wrap;
  opacity: var(--lyrics-inactive-opacity);
  text-shadow: none;
  transition:
    opacity var(--lyrics-opacity-transition),
    color 0.35s ease;
  color: #ffffff !important;
}

/* Smooth Apple-Music-style depth gradient on neighbor lines right before/after current (O(1) JS class, no :has scan) */
.synced-line.near-current .text-lyrics {
  scale: 0.99;
}
.synced-line.near-current .text-lyrics > span > span {
  opacity: 0.56;
}

.synced-line.current .text-lyrics {
  font-weight: var(--lyrics-active-font-weight) !important;
  scale: var(--lyrics-active-scale);
  translate: var(--lyrics-active-offset);
  color: var(--lyrics-active-color, var(--theme-lyrics-tint, #ffffff)) !important;
  opacity: 1 !important;
}

.synced-line.current .text-lyrics > span > span {
  opacity: var(--lyrics-active-opacity);
  animation: var(--lyrics-animations);
  color: var(--lyrics-active-color, var(--theme-lyrics-tint, #ffffff)) !important;
  text-shadow: var(--lyrics-active-shadow);
}

.text-lyrics > .romaji {
  color: var(--ytmusic-text-secondary, rgba(255, 255, 255, 0.7)) !important;
  font-size: calc(var(--lyrics-font-size) * 0.7) !important;
  font-style: italic !important;
  display: block;
  margin-top: 4px;
  opacity: 0.58;
}
.synced-line.current .text-lyrics > .romaji {
  opacity: 1;
  text-shadow: 0 0 12px var(--theme-lyrics-glow-outer, rgba(255, 255, 255, 0.35));
}

@keyframes lyrics-tr-fade-in {
  from { opacity: 0; transform: translateY(2px); }
  to { opacity: 1; }
}

#${CONTAINER_ID} .text-lyrics > .lyrics-translation {
  display: block;
  margin-top: 3px;
  font-size: max(clamp(12px, 1.05vmax, 15.5px), calc(11.5px / var(--ytm-zoom, 1))) !important;
  line-height: 1.32 !important;
  font-weight: 400 !important;
  letter-spacing: 0.005em !important;
  color: rgba(255, 255, 255, 0.36) !important;
  text-shadow: none !important;
  filter: none !important;
  -webkit-user-select: none !important;
  user-select: none !important;
  transition: color 0.36s cubic-bezier(0.16, 1, 0.3, 1);
  animation: lyrics-tr-fade-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

#${CONTAINER_ID} .synced-line.near-current .text-lyrics > .lyrics-translation {
  color: rgba(255, 255, 255, 0.46) !important;
}

#${CONTAINER_ID} .synced-line.current .text-lyrics > .lyrics-translation {
  color: rgba(255, 255, 255, 0.66) !important;
  text-shadow: none !important;
}

.text-lyrics > .timecode {
  color: var(--ytmusic-text-secondary, rgba(255, 255, 255, 0.5));
  font-size: 0.45em;
  font-weight: 500;
  display: block;
  margin-bottom: 2px;
}

/* Center only the loading/unavailable message. The scrolling spacers and
   layout of real lyric rows are untouched. */
#${CONTAINER_ID} .synced-lyrics-vlist.is-status {
  display: flex !important;
  align-items: center;
  justify-content: center;
  overflow: hidden !important;
}
#${CONTAINER_ID} .synced-lyrics-vlist.is-status::before,
#${CONTAINER_ID} .synced-lyrics-vlist.is-status::after { display: none; }
#${CONTAINER_ID} .ytm-lyrics-status {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  width: 100%;
  box-sizing: border-box;
  color: rgba(255, 255, 255, 0.7);
  font-family: var(--lyrics-font-family);
  font-size: max(16px, calc(15px / var(--ytm-zoom, 1)));
  user-select: text;
  text-align: center;
}

.error-container {
  padding: 24px;
  margin-bottom: 5%;
}
.error-box {
  background-color: rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  padding: 12px;
  color: #ff8a80;
  font-family: monospace;
  font-size: 14px;
  white-space: pre-wrap;
  word-break: break-all;
}
.retry-btn {
  margin-top: 14px;
  border: 0;
  border-radius: 18px;
  padding: 8px 20px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  font-size: 14px;
}

@keyframes lyrics-wobble {
  from { transform: translateY(0px); }
  33.33% { transform: translateY(1.75px); }
  66.66% { transform: translateY(-1.75px); }
  to { transform: translateY(0px); }
}

@keyframes lyrics-glow {
  0% { opacity: 0.76; }
  to { opacity: var(--lyrics-active-opacity, 1); }
}

@keyframes lyrics-luminescent-shimmer {
  0% { opacity: 0.72; }
  45% { opacity: 1; }
  100% { opacity: var(--lyrics-active-opacity, 1); }
}

.line-seek-pulse {
  animation: line-seek-flash 0.45s ease-out !important;
}

@keyframes line-seek-flash {
  0% {
    transform: scale(1.04);
    filter: brightness(1.45) drop-shadow(0 0 14px var(--theme-lyrics-glow-core, rgba(255, 255, 255, 0.9)));
  }
  100% {
    transform: scale(1);
    filter: brightness(1) drop-shadow(0 0 0 transparent);
  }
}

.synced-line:not(.current):hover .text-lyrics {
  filter: blur(var(--lyrics-hover-blur, 0px));
}
.synced-line:not(.current):hover .text-lyrics > span > span {
  opacity: var(--lyrics-hover-opacity, 0.85);
  text-shadow: 0 0 12px var(--theme-lyrics-glow-outer, rgba(255, 255, 255, 0.35));
  transition-delay: 0s !important;
}


.synced-line.instrumental .text-lyrics {
  opacity: 0.45;
  letter-spacing: 0.15em;
  font-size: calc(var(--lyrics-font-size) * 0.85) !important;
}

.synced-line.instrumental.current .text-lyrics {
  opacity: 1;
  animation: pulse-note 1.8s 2 ease-in-out;
}

@keyframes pulse-note {
  0%, 100% { transform: scale(1); opacity: 0.85; }
  50% { transform: scale(1.08); opacity: 1; }
}

.lyrics-sync-btn {
  position: absolute;
  bottom: 24px;
  right: 28px;
  background: rgba(24, 24, 24, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 24px;
  padding: 7px 16px 7px 12px;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  z-index: 105;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
  opacity: 0;
  pointer-events: none;
  transform: translateY(10px) scale(0.95);
  transition: opacity 0.22s ease, transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), background 0.15s ease;
  font-family: inherit;
}
.lyrics-sync-btn.visible {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0) scale(1);
}
.lyrics-sync-btn:hover {
  background: rgba(45, 45, 45, 0.98);
  border-color: rgba(255, 255, 255, 0.35);
}
.lyrics-sync-btn:active {
  transform: scale(0.96);
}
.lyrics-sync-btn svg {
  width: 14px;
  height: 14px;
  fill: currentColor;
}
`;

  function installStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      const target = document.head || document.documentElement || document.body;
      if (target) {
        target.appendChild(style);
      } else {
        document.addEventListener("DOMContentLoaded", () => {
          const t = document.head || document.documentElement || document.body;
          if (running && t && !document.getElementById(STYLE_ID)) t.appendChild(style);
        }, { once: true });
      }
    }
    style.textContent = styles;
  }

  function getTabHeaders() {
    return Array.from(document.querySelectorAll(
      "#tabsContent > tp-yt-paper-tab, #tabsContent > .tab-header, ytmusic-player-page tp-yt-paper-tabs tp-yt-paper-tab, ytmusic-player-page #tabsContent tp-yt-paper-tab, #tab-header"
    ));
  }

  function getLyricsTabHeader(tabs = getTabHeaders()) {
    for (const tab of tabs) {
      if (/lyrics|текст|слова|тексти|paroles|songtext|letra|testo|歌詞|가사/i.test(tab.textContent || "")) return tab;
    }
    return tabs[1] || document.querySelector("#tabsContent > .tab-header:nth-of-type(2), #tabsContent > tp-yt-paper-tab:nth-of-type(2)");
  }

  function isTabHeaderSelected(tab) {
    if (!tab) return false;
    return tab.getAttribute("aria-selected") === "true" ||
      Boolean(tab.classList?.contains?.("iron-selected")) ||
      tab.active === true;
  }

  function isLyricsTabSelected() {
    const layout = document.querySelector("#layout, ytmusic-app-layout");
    if (
      layout &&
      typeof layout.hasAttribute === "function" &&
      !layout.hasAttribute("player-page-open")
    ) {
      return false;
    }
    const tabs = getTabHeaders();
    if (isTabHeaderSelected(getLyricsTabHeader(tabs))) return true;
    if (tabs.some(isTabHeaderSelected)) return false;
    return Boolean(document.querySelector('[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"]'));
  }

  function clearLyricsScrollbars() {
    for (const node of lyricsScrollbarNodes) node.removeAttribute?.("data-ytm-lyrics-scrollbar");
    lyricsScrollbarNodes = [];
  }

  function syncLyricsScrollbars(host) {
    // The titlebar layout has a second scrollable .content above #side-panel.
    // Include the exact active branch through that player-page, never its
    // navigation/layout ancestors or siblings (cover, queue, comments).
    const nodes = [host];
    let boundary = 0;
    for (let node = host.parentElement; node; node = node.parentElement) {
      if (node === document.body || node === document.documentElement) break;
      nodes.push(node);
      if (node.id === "side-panel") boundary = nodes.length - 1;
      if (node.tagName === "YTMUSIC-PLAYER-PAGE" || node.id === "player-page") {
        boundary = nodes.length - 1;
        break;
      }
    }
    nodes.splice(boundary + 1);
    if (nodes.length === lyricsScrollbarNodes.length &&
        nodes.every((node, index) => node === lyricsScrollbarNodes[index])) return;
    clearLyricsScrollbars();
    lyricsScrollbarNodes = nodes;
    for (const node of nodes) {
      // Repair stale outer scroll positions left by the previous layout before
      // clipping these wrappers; never touch the separate lyric list offset.
      if (node.scrollTop) node.scrollTop = 0;
      node.setAttribute?.("data-ytm-lyrics-scrollbar", "true");
    }
  }

  function clearLyricsHosts() {
    // Also clean a detached/replaced host, not just elements still in document.
    lyricsScrollbarNodes[0]?.removeAttribute?.("data-ytm-lyrics-host");
    clearLyricsScrollbars();
    const hosts = document.querySelectorAll?.("[data-ytm-lyrics-host]");
    if (hosts) {
      for (const h of hosts) h.removeAttribute("data-ytm-lyrics-host");
    }
  }

  function syncTabVisibility() {
    const selected = running && isLyricsTabSelected();
    const root = document.documentElement;
    const value = String(selected);
    if (root?.dataset && root.dataset.ytmLyricsTabActive !== value) root.dataset.ytmLyricsTabActive = value;
    if (!selected) {
      stopUpdateInterval();
      resizeObserver?.disconnect();
      resizeObserver = null;
      clearLyricsHosts();
      const existing = document.getElementById(CONTAINER_ID);
      if (existing) existing.remove();
      currentLineElements = [];
      renderedTimes = [];
      currentLineOffsets = null;
      lastCurrentIndex = -1;
    }
    return selected;
  }

  // Called only after ensureContainer has verified the active pane.
  function getLyricsTabRenderer() {
    return document.querySelector(
      'ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"], #tab-renderer > ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"], #tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"], ytmusic-player-page ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"], ytmusic-player-page #tab-renderer, #side-panel #tab-renderer, ytmusic-player-page ytmusic-tab-renderer'
    );
  }

  const KANA_MAP = {
    "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o",
    "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
    "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so",
    "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
    "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no",
    "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
    "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo",
    "や": "ya", "ゆ": "yu", "よ": "yo",
    "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro",
    "わ": "wa", "を": "wo", "ん": "n",
    "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go",
    "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
    "だ": "da", "ぢ": "ji", "づ": "zu", "デ": "de", "ど": "do",
    "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
    "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po",
    "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo",
    "しゃ": "sha", "しゅ": "shu", "しょ": "sho",
    "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho",
    "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
    "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo",
    "みゃ": "mya", "みゅ": "myu", "みょ": "myo",
    "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo",
    "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
    "じゃ": "ja", "じゅ": "ju", "ジョ": "jo",
    "びゃ": "bya", "びゅ": "byu", "びょ": "byo",
    "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
    "ア": "a", "イ": "i", "ウ": "u", "エ": "e", "オ": "o",
    "カ": "ka", "キ": "ki", "ク": "ku", "ケ": "ke", "コ": "ko",
    "サ": "sa", "シ": "shi", "ス": "su", "セ": "se", "ソ": "so",
    "タ": "ta", "チ": "chi", "ツ": "tsu", "テ": "te", "ト": "to",
    "ナ": "na", "ニ": "ni", "ヌ": "nu", "ネ": "ne", "ノ": "no",
    "ハ": "ha", "ヒ": "hi", "フ": "fu", "ヘ": "he", "ホ": "ho",
    "マ": "ma", "ミ": "mi", "ム": "mu", "メ": "me", "モ": "mo",
    "ヤ": "ya", "ユ": "yu", "ヨ": "yo",
    "ラ": "ra", "リ": "ri", "ル": "ru", "レ": "re", "ロ": "ro",
    "ワ": "wa", "ヲ": "wo", "ン": "n",
    "ガ": "ga", "ギ": "gi", "グ": "gu", "ゲ": "ge", "ゴ": "go",
    "ザ": "za", "ジ": "ji", "ズ": "zu", "ゼ": "ze", "ゾ": "zo",
    "ダ": "da", "ヂ": "ji", "ヅ": "zu", "デ": "de", "ド": "do",
    "バ": "ba", "ビ": "bi", "ブ": "bu", "ベ": "be", "ボ": "bo",
    "パ": "pa", "ピ": "pi", "プ": "pu", "ペ": "pe", "ポ": "po",
    "キャ": "kya", "キュ": "kyu", "キョ": "kyo",
    "シャ": "sha", "シュ": "shu", "ショ": "sho",
    "チャ": "cha", "チュ": "chu", "チョ": "cho",
    "ニャ": "nya", "ニュ": "nyu", "ニョ": "nyo",
    "ヒャ": "hya", "ヒュ": "hyu", "ヒョ": "hyo",
    "ミャ": "mya", "ミュ": "myu", "ミョ": "myo",
    "リャ": "rya", "リュ": "ryu", "リョ": "ryo",
    "ギャ": "gya", "ギュ": "gyu", "ギョ": "gyo",
    "ジャ": "ja", "ジュ": "ju", "ジョ": "jo",
    "ビャ": "bya", "ビュ": "byu", "ビョ": "byo",
    "ピャ": "pya", "ピュ": "pyu", "ピョ": "pyo",
    "ー": "-",
  };

  const HANGUL_INITS = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
  const HANGUL_MEDS = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
  const HANGUL_FINS = ["", "k", "k", "ks", "n", "nj", "nh", "t", "l", "lg", "lm", "lb", "ls", "lt", "lp", "lh", "m", "p", "ps", "s", "ss", "ng", "j", "ch", "k", "t", "p", "h"];

  function romanizeText(text) {
    if (!text) return "";
    let out = "";
    let i = 0;
    while (i < text.length) {
      const code = text.charCodeAt(i);
      if (code >= 0xac00 && code <= 0xd7a3) {
        const syl = code - 0xac00;
        const init = Math.floor(syl / 588);
        const med = Math.floor((syl % 588) / 28);
        const fin = syl % 28;
        out += HANGUL_INITS[init] + HANGUL_MEDS[med] + HANGUL_FINS[fin];
        i++;
        continue;
      }
      if (i + 1 < text.length) {
        const pair = text.slice(i, i + 2);
        if (KANA_MAP[pair]) {
          out += KANA_MAP[pair];
          i += 2;
          continue;
        }
      }
      const char = text[i];
      if ((char === "っ" || char === "ッ") && i + 1 < text.length) {
        const nextPair = text.slice(i + 1, i + 3);
        const nextSingle = text[i + 1];
        const nextRom = KANA_MAP[nextPair] || KANA_MAP[nextSingle];
        if (nextRom) {
          out += nextRom[0];
          i++;
          continue;
        }
      }
      out += KANA_MAP[char] || char;
      i++;
    }
    return out !== text ? out : "";
  }

  // Use the displayed timeline: instrumental breaks also occupy a row.
  function lineAt(times, ms, last) {
    if (last >= 0 && times[last] <= ms && (last + 1 === times.length || ms < times[last + 1])) return last;
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (times[mid] <= ms) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  function insertInstrumentalBreaks(lines) {
    if (!lines || !lines.length) return lines || [];
    const result = [];
    if (lines[0].timeInMs > 7500) {
      result.push({
        time: "00:00.00",
        timeInMs: 0,
        duration: lines[0].timeInMs,
        text: "♪ Instrumental ♪",
        isInstrumental: true,
        words: [],
      });
    }
    for (let i = 0; i < lines.length; i++) {
      result.push(lines[i]);
      if (i < lines.length - 1) {
        const lineDur = lines[i].duration < 60000 ? lines[i].duration : 3000;
        const gap = lines[i + 1].timeInMs - (lines[i].timeInMs + lineDur);
        if (gap > 9500) {
          const startTime = lines[i].timeInMs + lineDur;
          result.push({
            time: formatTime(startTime),
            timeInMs: startTime,
            duration: gap,
            text: "♪ Instrumental ♪",
            isInstrumental: true,
            words: [],
          });
        }
      }
    }
    return result;
  }

  let cachedPlayer = null;
  function getPlayer() {
    if (cachedPlayer && cachedPlayer.isConnected === true) {
      return cachedPlayer;
    }
    const found = document.getElementById("movie_player") || document.querySelector("#movie_player, .html5-video-player");
    cachedPlayer = found && found.isConnected === true ? found : null;
    return found;
  }

  const validVideoId = value => typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);
  const videoIdFromUrl = value => {
    try {
      const url = new URL(value, location.origin || location.href);
      const id = url.searchParams.get("v");
      return url.origin === "https://music.youtube.com" && url.pathname === "/watch" && validVideoId(id) ? id : "";
    } catch { return ""; }
  };
  function currentVideoId() {
    try {
      if (typeof window.__ytmCurrentVideoId === "function") {
        const id = window.__ytmCurrentVideoId();
        if (validVideoId(id)) return id;
      }
      const player = getPlayer();
      const id = player?.getVideoData?.()?.video_id;
      if (validVideoId(id)) return id;
      const responseId = player?.getPlayerResponse?.()?.videoDetails?.videoId;
      if (validVideoId(responseId)) return responseId;
    } catch {}
    return "";
  }
  const canonicalDuration = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Math.ceil(Number(value)) : 0;
  const lyricCacheKey = info => info ? JSON.stringify([
    validVideoId(info.videoId) ? info.videoId : "",
    clean(info.title).toLowerCase(), clean(info.artist).toLowerCase(), clean(info.album).toLowerCase(),
    canonicalDuration(info.songDuration),
  ]) : "";
  function infoFromMetadata(track, liveId) {
    if (!track?.title) return null;
    const id = validVideoId(track.video_id) ? track.video_id : videoIdFromUrl(track.url);
    if (liveId && id && liveId !== id) return null;
    return {
      videoId: liveId || id,
      title: clean(track.title),
      artist: clean(track.artist),
      album: clean(track.album),
      songDuration: canonicalDuration(track.duration_seconds),
    };
  }
  function trackInfo(override) {
    // Shared metadata preserves raw song/version names and matches the tray.
    const liveId = currentVideoId();
    if (typeof window.__ytmLyricsTrack === "function") {
      try { return infoFromMetadata(window.__ytmLyricsTrack(), liveId); } catch { return null; }
    }
    if (override?.title) return infoFromMetadata(override, liveId);

    // This feature can register before track_probe has been injected.
    const player = getPlayer();
    const media = runtime.media();
    const title = clean(navigator.mediaSession?.metadata?.title ||
      document.querySelector("ytmusic-player-bar .title, [slot='player-bar'] .title")?.textContent ||
      document.querySelector("ytmusic-player-bar yt-formatted-string.title, [slot='player-bar'] yt-formatted-string.title")?.textContent ||
      player?.getVideoData?.()?.title);
    if (!title || title === "YouTube Music") return null;
    const artist = clean(navigator.mediaSession?.metadata?.artist ||
      document.querySelector("ytmusic-player-bar .byline a, [slot='player-bar'] .byline a")?.textContent ||
      document.querySelector("ytmusic-player-bar .byline, [slot='player-bar'] .byline")?.textContent?.split(/[•·]/)[0] ||
      player?.getVideoData?.()?.author);
    const album = clean(navigator.mediaSession?.metadata?.album ||
      document.querySelector("ytmusic-player-bar .byline, [slot='player-bar'] .byline")?.textContent?.split(/[•·]/)[1] ||
      player?.getPlayerResponse?.()?.videoDetails?.album || "");
    const duration = canonicalDuration(media?.duration ||
      player?.getVideoData?.()?.length_seconds || player?.getPlayerResponse?.()?.videoDetails?.lengthSeconds);
    const watchHref = document.querySelector("ytmusic-player-bar .title a[href*='v='], [slot='player-bar'] .title a[href*='v='], ytmusic-miniplayer .title a[href*='v=']")?.getAttribute?.("href");
    return { videoId: liveId || videoIdFromUrl(watchHref), title, artist, album, songDuration: duration };
  }

  function blankProviderState() {
    return Object.fromEntries(PROVIDERS.map((name) => [name, { state: "idle", data: null, error: null }]));
  }

  function touchCache(videoId, entry) {
    CACHE.delete(videoId);
    CACHE.set(videoId, entry);
  }

  function pruneCache() {
    while (CACHE.size > CACHE_LIMIT) {
      let staleKey = null;
      for (const key of CACHE.keys()) {
        if (key !== lyricCacheKey(activeTrack)) {
          staleKey = key;
          break;
        }
      }
      if (!staleKey) return;
      CACHE.delete(staleKey);
    }
  }

  const REMEMBER_KEY = "ytmd-sl-selected-";

  function readRemembered(videoId) {
    if (!videoId) return null;
    try {
      const val = localStorage.getItem(REMEMBER_KEY + videoId) || sessionStorage.getItem(REMEMBER_KEY + videoId);
      return PROVIDERS.includes(val) ? val : null;
    } catch {
      return null;
    }
  }

  function saveRemembered(videoId, provider) {
    if (!videoId || !provider) return;
    try {
      localStorage.setItem(REMEMBER_KEY + videoId, provider);
      sessionStorage.setItem(REMEMBER_KEY + videoId, provider);
    } catch {}
  }

  function ensureTrack(info, epoch = currentTrackEpoch, signal = null) {
    let entry = CACHE.get(lyricCacheKey(info));
    const nextDuration = canonicalDuration(info.songDuration);

    if (!entry) {
      const initialProvider = PROVIDERS[0];
      entry = {
        status: "loading",
        songDuration: nextDuration,
        providers: blankProviderState(),
        selectedProvider: initialProvider,
      };
      touchCache(lyricCacheKey(info), entry);
      pruneCache();
      currentProvider = initialProvider;
      for (const name of PROVIDERS) fetchProvider(name, info, entry, epoch, signal);
    } else {
      touchCache(lyricCacheKey(info), entry);
      if (entry.selectedProvider && PROVIDERS.includes(entry.selectedProvider)) {
        currentProvider = entry.selectedProvider;
      } else {
        currentProvider = PROVIDERS[0];
      }
      // recover idle or aborted fetch
      for (const name of PROVIDERS) {
        const p = entry.providers[name];
        // A recent shared miss is quiet. A later existing tab/visibility/track
        // sync may pick up an improved native result, without any new polling.
        const expiredMiss = p?.state === "done" && !p.data &&
          Number.isFinite(p.completedAt) && Date.now() - p.completedAt >= 30000;
        if (!p || p.state === "idle" || expiredMiss || (p.state === "fetching" && p.epoch !== epoch)) {
          fetchProvider(name, info, entry, epoch, signal);
        }
      }
    }
    return entry;
  }

  async function fetchProvider(name, info, entry, epoch = currentTrackEpoch, signal = null) {
    const provider = entry.providers[name];
    if (provider.state === "fetching" || (provider.state === "done" && provider.data)) {
      if (provider.state === "fetching" && provider.epoch !== epoch) {
        provider.state = "idle";
      } else {
        return;
      }
    }
    const requestId = (provider.requestId || 0) + 1;
    provider.requestId = requestId;
    provider.epoch = epoch;
    provider.state = "fetching";
    provider.data = null;
    provider.error = null;
    if (epoch === currentTrackEpoch && CACHE.get(lyricCacheKey(info)) === entry) {
      render();
    }
    let timeout = 0;
    try {
      const data = await Promise.race([
        providerSearch(name, info, epoch, signal),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Lyrics lookup timed out.")), 12000); }),
      ]);
      if (provider.requestId !== requestId) return;
      if (!stillCurrent(info, epoch, signal)) {
        // abort cleanup
        provider.state = "idle";
        provider.data = null;
        return;
      }
      provider.state = "done";
      provider.data = data;
      provider.completedAt = Date.now();
    } catch (error) {
      if (provider.requestId !== requestId) return;
      if (error?.name === "AbortError" || signal?.aborted || epoch !== currentTrackEpoch) {
        // abort cleanup
        provider.state = "idle";
        provider.data = null;
        return;
      }
      provider.state = "error";
      provider.error = error instanceof Error ? error : new Error(String(error));
    } finally { if (timeout) clearTimeout(timeout); }
    entry.status = PROVIDERS.every((providerName) => entry.providers[providerName].state !== "fetching") ? "done" : "loading";
    if (lyricCacheKey(activeTrack) === lyricCacheKey(info) && CACHE.get(lyricCacheKey(info)) === entry) {
      if (!entry.selectedProvider || !usable(entry.selectedProvider)) {
        autoPickProvider();
      }
      render();
    }
  }

  function providerBias(name) {
    const item = state()?.[name];
    if (!item) return -99;
    return (item.state === "done" ? 1 : -1)
      + (item.data?.lines?.length ? 2 : -1)
      + (item.data?.lines?.length && name === "YTMusic" ? 1 : 0)
      + (item.data?.lyrics ? 1 : -1);
  }

  function usable(name) {
    const data = state()?.[name]?.data;
    return Boolean(data?.lines?.length || data?.lyrics);
  }

  function autoPickProvider() {
    if (manuallySwitched || !activeTrack) return;
    const starred = readStarred(activeTrack.videoId);
    if (starred && usable(starred)) {
      currentProvider = starred;
      const entry = CACHE.get(lyricCacheKey(activeTrack));
      if (entry) entry.selectedProvider = currentProvider;
      saveRemembered(activeTrack.videoId, currentProvider);
      return;
    }
    const remembered = readRemembered(activeTrack.videoId);
    if (remembered && usable(remembered)) {
      currentProvider = remembered;
      const entry = CACHE.get(lyricCacheKey(activeTrack));
      if (entry) entry.selectedProvider = currentProvider;
      return;
    }
    const available = PROVIDERS.filter(usable).sort((a, b) => providerBias(b) - providerBias(a));
    if (available.length && (providerBias(available[0]) > providerBias(currentProvider) || !usable(currentProvider))) {
      currentProvider = available[0];
      const entry = CACHE.get(lyricCacheKey(activeTrack));
      if (entry) entry.selectedProvider = currentProvider;
      saveRemembered(activeTrack.videoId, currentProvider);
    }
  }

  function readStarred(videoId) {
    if (!videoId) return null;
    try {
      const value = JSON.parse(localStorage.getItem(STAR_KEY + videoId) || "null");
      return PROVIDERS.includes(value?.provider) ? value.provider : null;
    } catch {
      return null;
    }
  }

  function toggleStar() {
    if (!activeTrack?.videoId) return;
    const key = STAR_KEY + activeTrack.videoId;
    if (readStarred(activeTrack.videoId) === currentProvider) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify({ provider: currentProvider }));
    }
    const entry = CACHE.get(lyricCacheKey(activeTrack));
    if (entry) entry.selectedProvider = currentProvider;
    saveRemembered(activeTrack.videoId, currentProvider);
    render();
  }

  function selectProvider(index, manual = true) {
    currentProvider = PROVIDERS[(index + PROVIDERS.length) % PROVIDERS.length];
    if (manual) manuallySwitched = true;
    if (activeTrack) {
      const entry = CACHE.get(lyricCacheKey(activeTrack));
      if (entry) entry.selectedProvider = currentProvider;
      saveRemembered(activeTrack.videoId, currentProvider);
    }
    render();
  }

  function providerSearch(name, info, epoch = currentTrackEpoch, signal = null) {
    switch (name) {
      case "Unified": return fetchUnified(info, epoch, signal);
      case "LRCLib": return fetchLrcLib(info, epoch, signal);
      default: return fetchUnified(info, epoch, signal);
    }
  }

  function stillCurrent(info, epoch, signal) {
    if (epoch !== currentTrackEpoch || signal?.aborted) return false;
    const liveId = currentVideoId();
    if (validVideoId(info.videoId) && liveId && info.videoId !== liveId) return false;
    if (activeTrack && lyricCacheKey(activeTrack) !== lyricCacheKey(info)) return false;
    // A corrected title/artist or a switched video can appear before the
    // DOM track-change event. Do not paint that just-completed old lookup.
    if (activeTrack && typeof window.__ytmLyricsTrack === "function") {
      try {
        return lyricCacheKey(infoFromMetadata(window.__ytmLyricsTrack(), liveId)) === lyricCacheKey(info);
      } catch { return false; }
    }
    return true;
  }

  async function resolveYtmBrowseId(info, epoch, signal) {
    if (!validVideoId(info.videoId) || currentVideoId() !== info.videoId || !stillCurrent(info, epoch, signal)) return null;
    let timeout;
    try {
      // Old watch-page DOM data may describe the previous song even when both
      // Media Session and the actual playing video have already advanced.
      const manager = runtime.app?.()?.networkManager;
      if (!manager?.fetch) return null;
      const fetchPromise = Promise.resolve(manager.fetch("/next?prettyPrint=false", { videoId: info.videoId, signal })).catch(() => null);
      const timeoutPromise = new Promise(resolve => { timeout = setTimeout(() => resolve(null), 150); });
      const data = await Promise.race([fetchPromise, timeoutPromise]);
      if (!data || currentVideoId() !== info.videoId || !stillCurrent(info, epoch, signal)) return null;
      const watch = data.contents?.singleColumnMusicWatchNextResultsRenderer;
      const ids = [data.currentVideoEndpoint?.watchEndpoint?.videoId, watch?.currentVideoEndpoint?.watchEndpoint?.videoId,
        data.playerResponse?.videoDetails?.videoId].filter(validVideoId);
      if (!ids.length || ids.some(id => id !== info.videoId)) return null;
      const tabs = watch?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs;
      if (!Array.isArray(tabs)) return null;
      const tab = tabs.find(item => item?.tabRenderer?.endpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === "MUSIC_PAGE_TYPE_TRACK_LYRICS");
      return tab?.tabRenderer?.endpoint?.browseEndpoint?.browseId || null;
    } catch { return null; }
    finally { if (timeout) clearTimeout(timeout); }
  }

  const lyricsQuery = info => ({
    title: String(info.title || ""),
    artist: String(info.artist || ""),
    album: info.album ? String(info.album) : null,
    duration: Number(info.songDuration) > 0 ? Number(info.songDuration) : 0,
    video_id: validVideoId(info.videoId) ? info.videoId : null,
  });

  async function fetchUnified(info, epoch = currentTrackEpoch, signal = null) {
    if (!stillCurrent(info, epoch, signal) || typeof runtime.lyrics !== "function") return null;
    const browseId = await resolveYtmBrowseId(info, epoch, signal);
    if (!stillCurrent(info, epoch, signal)) return null;
    const query = lyricsQuery(info);
    if (browseId) query.browse_id = String(browseId);
    return nativeLyrics(query, info, epoch, signal);
  }

  async function fetchLrcLib(info, epoch = currentTrackEpoch, signal = null) {
    if (!stillCurrent(info, epoch, signal) || typeof runtime.lyrics !== "function") return null;
    return nativeLyrics(lyricsQuery(info), info, epoch, signal);
  }

  async function nativeLyrics(query, info, epoch, signal) {
    const response = await runtime.lyrics(query);
    if (!stillCurrent(info, epoch, signal) || !response?.body) return null;
    try {
      const data = JSON.parse(response.body);
      return data && (data.lines?.length || data.lyrics) ? data : null;
    } catch { return null; }
  }

  function formatTime(ms) {
    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.floor((ms % 60_000) / 1_000);
    const centiseconds = Math.floor((ms % 1_000) / 10);
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centiseconds).padStart(2, "0")}`;
  }

  function ensureContainer() {
    if (!syncTabVisibility()) {
      return null;
    }
    let container = document.getElementById(CONTAINER_ID);
    const tabRenderer = getLyricsTabRenderer();
    if (!tabRenderer) {
      clearLyricsHosts();
      if (container) container.remove();
      return null;
    }

    if (tabRenderer.getAttribute?.("data-ytm-lyrics-host") !== "true") {
      clearLyricsHosts();
      tabRenderer.setAttribute?.("data-ytm-lyrics-host", "true");
    }
    syncLyricsScrollbars(tabRenderer);
    if (!container) {
      container = document.createElement("div");
      container.id = CONTAINER_ID;
    }
    if (container.parentElement !== tabRenderer) {
      tabRenderer.appendChild(container);
    }
    return container;
  }

  let observedTabsBar = null;
  let tabsBarObserver = null;
  let observedLayoutEl = null;
  let layoutPageObserver = null;

  function ensureActiveTrackSynced() {
    if (!activeTrack) return;
    if (!currentAbortController && typeof AbortController === "function") {
      currentAbortController = new AbortController();
    }
    const signal = currentAbortController?.signal || null;
    ensureTrack(activeTrack, currentTrackEpoch, signal);
  }

  function onTabStateChanged() {
    if (!running) return;
    const prev = document?.documentElement?.dataset?.ytmLyricsTabActive === "true";
    const next = syncTabVisibility();
    if (next) {
      ensureActiveTrackSynced();
      if (!prev || !document.getElementById(CONTAINER_ID)) render();
      else updateCurrentLine(true);
    }
    ensureUpdateIntervalRunning();
  }

  function onLyricsHeaderClick() {
    onTabStateChanged();
    setTimeout(onTabStateChanged, 30);
    setTimeout(onTabStateChanged, 180);
  }

  function enableHeaderTab(header) {
    header.removeAttribute("disabled");
    header.removeAttribute("aria-disabled");
    try {
      if ("disabled" in header && header.disabled) header.disabled = false;
    } catch {}
  }

  function setupHeaderObserver() {
    if (observedHeader && observedHeader.isConnected === true && observedTabsBar && observedTabsBar.isConnected === true) {
      enableHeaderTab(observedHeader);
      syncTabVisibility();
      return;
    }
    const header = getLyricsTabHeader();
    if (header) {
      enableHeaderTab(header);

      if (observedHeader !== header) {
        if (headerObserver) {
          headerObserver.disconnect();
        }
        if (observedHeader) {
          observedHeader.removeEventListener("click", onLyricsHeaderClick);
        }
        observedHeader = header;
        header.addEventListener("click", onLyricsHeaderClick);
        headerObserver = new MutationObserver((mutations) => {
          for (const mutation of mutations) {
            if (mutation.attributeName === "disabled") {
              enableHeaderTab(header);
            } else if (mutation.attributeName === "aria-selected" || mutation.attributeName === "class") {
              onTabStateChanged();
            }
          }
        });
        headerObserver.observe(header, { attributes: true, attributeFilter: ["disabled", "aria-selected", "class"] });
      }
    }

    const tabsBar = header?.parentElement || document.getElementById("tabsContent");
    if (tabsBar && observedTabsBar !== tabsBar) {
      if (tabsBarObserver) tabsBarObserver.disconnect();
      if (observedTabsBar) observedTabsBar.removeEventListener("click", onLyricsHeaderClick);
      observedTabsBar = tabsBar;
      tabsBar.addEventListener("click", onLyricsHeaderClick);
      tabsBarObserver = new MutationObserver(onTabStateChanged);
      tabsBarObserver.observe(tabsBar, { subtree: true, attributes: true, attributeFilter: ["aria-selected", "class"] });
    }
    const layoutEl = document.querySelector("#layout, ytmusic-app-layout");
    if (layoutEl && observedLayoutEl !== layoutEl) {
      layoutPageObserver?.disconnect();
      observedLayoutEl = layoutEl;
      layoutPageObserver = new MutationObserver(onTabStateChanged);
      layoutPageObserver.observe(layoutEl, { attributes: true, attributeFilter: ["player-page-open"] });
    }
    syncTabVisibility();
  }

  let isProgrammaticScroll = false;
  let programmaticScrollTimer = null;

  let isInitialTrackScroll = true;

  function scrollToLineIndex(index, behavior = "smooth") {
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    const vlist = container.querySelector(".synced-lyrics-vlist");
    if (!vlist) return;

    const lineCount = currentLineElements.length;
    if (index >= 0 && index < lineCount) {
      let targetTop = 0;
      if (currentLineOffsets && currentLineOffsets.length > index) {
        targetTop = currentLineOffsets[index];
      } else {
        targetTop = currentLineElements[index]?.offsetTop || 0;
      }
      const cHeight = cachedContainerHeight || vlist.clientHeight || 400;
      const maxScroll = Number.isFinite(vlist.scrollHeight) && Number.isFinite(vlist.clientHeight)
        ? Math.max(0, vlist.scrollHeight - vlist.clientHeight) : Infinity;
      const top = Math.min(maxScroll, Math.max(0, targetTop - cHeight * 0.38));
      const focused = typeof document.hasFocus === "function" ? document.hasFocus() : true;
      const actualBehavior = isInitialTrackScroll || !focused ? "instant" : behavior;
      isInitialTrackScroll = false;
      // Both a shared clock event and its originating media seek may arrive.
      // A second explicit center at the same offset should be a no-op.
      if (actualBehavior === "instant" && Math.abs(vlist.scrollTop - top) < 1) return;
      isProgrammaticScroll = true;
      if (programmaticScrollTimer) window.clearTimeout(programmaticScrollTimer);
      if (typeof vlist.scrollTo === "function") {
        vlist.scrollTo({ top, behavior: actualBehavior });
      } else {
        vlist.scrollTop = top;
      }
      programmaticScrollTimer = window.setTimeout(() => {
        isProgrammaticScroll = false;
      }, 400);
    }
  }

  function hasActiveLyricsSelection() {
    try {
      const sel = window.getSelection?.();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) return false;
      const container = document.getElementById(CONTAINER_ID);
      if (!container) return false;
      const anchor = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
      const focus = sel.focusNode?.nodeType === 3 ? sel.focusNode.parentElement : sel.focusNode;
      return Boolean((anchor && container.contains?.(anchor)) || (focus && container.contains?.(focus)));
    } catch {
      return false;
    }
  }

  function scrollToActiveLine() {
    if (isUserScrolling || isPointerSelecting || hasActiveLyricsSelection()) return;
    const current = state()?.[currentProvider]?.data?.lines;
    if (!current?.length) return;

    const currentTimeMs = lyricsPositionMs();
    if (currentTimeMs === null) return;
    const currentIndex = lineAt(renderedTimes, currentTimeMs, lastCurrentIndex);
    scrollToLineIndex(currentIndex);
  }

  function updateSyncButtonVisibility() {
    const container = document.getElementById(CONTAINER_ID);
    const syncBtn = container?.querySelector(".lyrics-sync-btn");
    if (syncBtn) {
      syncBtn.classList.toggle("visible", isUserScrolling);
    }
  }

  function onUserScroll() {
    if (isProgrammaticScroll) return;
    isUserScrolling = true;
    updateSyncButtonVisibility();
    if (userScrollTimeout) window.clearTimeout(userScrollTimeout);
    if (config().lyrics_auto_sync !== false) {
      userScrollTimeout = window.setTimeout(() => {
        isUserScrolling = false;
        updateSyncButtonVisibility();
        scrollToActiveLine();
      }, 3000);
    }
  }

  const VALID_EFFECTS = new Set(["fancy", "scale", "offset", "focus", "cinematic", "studio", "luminescent"]);

  function applyEffect() {
    const raw = config().lyrics_line_effect;
    const effect = VALID_EFFECTS.has(raw) ? raw : "fancy";
    if (document?.documentElement?.dataset) {
      document.documentElement.dataset.lyricsEffect = effect;
    }
  }

  function render() {
    if (!running) return;
    // Loading, plain, error and missing sheets have no timed row to update.
    // Only a completed timed render rearms the ticker.
    stopUpdateInterval();
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    currentLineElements = [];
    renderedTimes = [];
    currentLineOffsets = null;
    cachedContainerHeight = 0;
    const version = ++renderVersion;
    applyEffect();
    const container = ensureContainer();
    if (!container) return;

    if (activeTrack) {
      const entry = CACHE.get(lyricCacheKey(activeTrack));
      if (entry?.selectedProvider && PROVIDERS.includes(entry.selectedProvider)) {
        currentProvider = entry.selectedProvider;
      } else {
        currentProvider = PROVIDERS[0];
      }
    }

    const current = state()?.[currentProvider];

    container.replaceChildren();
    const root = document.createElement("div");
    root.className = "lyrics-renderer";

    const vlist = document.createElement("div");
    vlist.className = "synced-lyrics-vlist";
    vlist.addEventListener("scroll", () => {
      vlist.classList.toggle("is-scrolled", vlist.scrollTop > 10);
    }, { passive: true });
    vlist.addEventListener("mousedown", (e) => {
      if (e.button === 0) isPointerSelecting = true;
    }, { passive: true });
    vlist.addEventListener("wheel", onUserScroll, { passive: true });
    vlist.addEventListener("touchmove", onUserScroll, { passive: true });
    root.appendChild(vlist);
    container.appendChild(root);

    container.onmousemove = null;
    container.onmouseleave = null;

    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = `lyrics-sync-btn${isUserScrolling ? " visible" : ""}`;
    syncBtn.innerHTML = `
      <svg viewBox="0 0 24 24"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0020 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 004 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
      <span>Sync</span>
    `;
    syncBtn.addEventListener("click", () => {
      isUserScrolling = false;
      if (userScrollTimeout) window.clearTimeout(userScrollTimeout);
      syncBtn.classList.remove("visible");
      scrollToActiveLine();
    });
    container.appendChild(syncBtn);

    if (!activeTrack) {
      renderLyricsStatus(vlist, "Текст песни недоступен");
      return;
    }
    if (!current || current.state === "fetching" || current.state === "idle") {
      renderLyricsStatus(vlist, "Загрузка текста…");
      return;
    }
    if (current.state === "error") {
      renderErrorDisplay(vlist, current.error?.message || "Failed to fetch lyrics.", () => retryCurrentProvider(version));
      return;
    }
    if (current.data?.lines?.length) {
      renderSynced(vlist, current.data.lines, version);
      return;
    }
    if (current.data?.lyrics) {
      renderPlain(vlist, current.data.lyrics, version);
      return;
    }
    renderLyricsStatus(vlist, "Текст песни недоступен");
  }

  function pickerButton(glyph, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = glyph;
    button.addEventListener("click", onClick);
    return button;
  }

  function pickerCenter(current, starred) {
    const center = document.createElement("div");
    center.className = "lyrics-picker-content";

    const labelRow = document.createElement("div");
    labelRow.className = "lyrics-picker-content-label";

    const item = document.createElement("div");
    item.className = "lyrics-picker-item";

    const status = document.createElement("span");
    const statusClass = current?.state === "fetching"
      ? "fetching"
      : current?.state === "error"
      ? "error"
      : current?.data?.lines?.length || current?.data?.lyrics
      ? "done"
      : "warning";
    status.className = `lyrics-picker-status ${statusClass}`;
    status.textContent = current?.state === "fetching" ? "…" : current?.state === "error" ? "✕" : current?.data?.lines?.length ? "✓" : current?.data?.lyrics ? "≡" : "!";
    item.appendChild(status);

    const title = document.createElement("span");
    title.textContent = currentProvider;
    item.appendChild(title);

    const star = document.createElement("button");
    star.type = "button";
    star.className = "lyrics-picker-star";
    star.textContent = starred === currentProvider ? "★" : "☆";
    star.addEventListener("click", toggleStar);
    item.appendChild(star);

    labelRow.appendChild(item);
    center.appendChild(labelRow);

    const dots = document.createElement("ul");
    dots.className = "lyrics-picker-content-dots";
    PROVIDERS.forEach((name, index) => {
      const dot = document.createElement("li");
      dot.className = `lyrics-picker-dot${name === currentProvider ? " active" : ""}`;
      dot.addEventListener("click", () => selectProvider(index));
      dots.appendChild(dot);
    });
    center.appendChild(dots);
    return center;
  }

  function renderLyricsStatus(target, message) {
    target.classList?.add("is-status");
    const box = document.createElement("div");
    box.className = "ytm-lyrics-status";
    box.textContent = message;
    box.setAttribute?.("role", "status");
    target.appendChild(box);
  }

  function renderErrorDisplay(target, message, onRetry) {
    const wrap = document.createElement("div");
    wrap.className = "error-container";
    const box = document.createElement("div");
    box.className = "error-box";
    box.textContent = message;
    wrap.appendChild(box);
    if (onRetry) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "retry-btn";
      btn.textContent = "Retry";
      btn.addEventListener("click", onRetry);
      wrap.appendChild(btn);
    }
    target.appendChild(wrap);
  }

  function retryCurrentProvider(version) {
    if (!activeTrack) return;
    const entry = CACHE.get(lyricCacheKey(activeTrack));
    if (!entry) return;
    fetchProvider(currentProvider, activeTrack, entry).then(() => {
      if (version === renderVersion) render();
    });
  }

  function detectTargetLanguage() {
    const ytLang = (() => {
      try {
        return window?.ytcfg?.get?.("HL") || window?.ytcfg?.data_?.HL || "";
      } catch {
        return "";
      }
    })();
    const candidates = [
      ytLang,
      document?.documentElement?.lang,
      Array.isArray(navigator?.languages) ? navigator.languages[0] : "",
      navigator?.language,
    ];
    for (const raw of candidates) {
      const tag = String(raw || "").trim().toLowerCase();
      if (!tag) continue;
      if (tag.startsWith("zh")) {
        return tag.includes("tw") || tag.includes("hant") ? "zh-TW" : "zh-CN";
      }
      const base = tag.split(/[-_]/)[0];
      if (/^[a-z]{2,3}$/.test(base)) return base;
    }
    return "ru";
  }

  function needsTranslation(lineText, targetLang) {
    const s = String(lineText || "").trim();
    if (!s || s === "♪" || s === "♪ Instrumental ♪" || s === "..." || s === "•••") return false;
    if (!/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0600-\u06ff]/.test(s)) {
      return false;
    }
    const hasLatin = /[A-Za-z\u00C0-\u024F]/.test(s);
    const hasCjkOrHangul = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s);
    const hasCyrillic = /[\u0400-\u04FF]/.test(s);
    if (targetLang === "ru") {
      const hasUkChars = /[\u0404\u0406\u0407\u0490\u0454\u0456\u0457\u0491]/.test(s);
      if (hasCyrillic && !hasLatin && !hasCjkOrHangul && !hasUkChars) return false;
    } else if (targetLang === "uk") {
      const hasRuChars = /[\u042B\u044B\u042D\u044D\u0401\u0451\u042A\u044A]/.test(s);
      if (hasCyrillic && !hasLatin && !hasCjkOrHangul && !hasRuChars) return false;
    } else if (targetLang === "en") {
      if (hasLatin && !hasCyrillic && !hasCjkOrHangul && !/[\u00C0-\u024F]/.test(s)) return false;
    }
    return true;
  }

  function appendTranslationNodes(lineElements, texts, translations) {
    let inserted = false;
    for (const [i, tr] of translations) {
      if (!tr) continue;
      const textEl = lineElements[i];
      if (!textEl || textEl.querySelector?.(".lyrics-translation")) continue;
      const origNorm = clean(texts[i]).toLowerCase();
      const trNorm = clean(tr).toLowerCase();
      if (!trNorm || trNorm === origNorm) continue;
      const span = document.createElement("span");
      span.className = "lyrics-translation";
      span.textContent = tr;
      textEl.appendChild(span);
      inserted = true;
    }
    return inserted;
  }

  const translationKey = (lang, line) => JSON.stringify([lang, line]);

  function cacheTranslation(key, value) {
    if (!TRANSLATION_CACHE.has(key) && TRANSLATION_CACHE.size >= TRANSLATION_LINE_LIMIT) {
      TRANSLATION_CACHE.delete(TRANSLATION_CACHE.keys().next().value);
    }
    TRANSLATION_CACHE.set(key, value);
  }

  // A rerender can share pending translations, even if the new line list is
  // reordered/overlapping. Store only successful lines, never transient failures.
  async function resolveTranslationChunk(targetLang, lines) {
    const tasks = new Set();
    const missing = [];
    for (const line of lines) {
      const key = translationKey(targetLang, line);
      if (TRANSLATION_CACHE.has(key)) continue;
      const pending = TRANSLATION_PENDING.get(key);
      if (pending) tasks.add(pending);
      else missing.push(line);
    }
    if (missing.length) {
      const task = Promise.resolve().then(() => runtime.translate(targetLang, missing))
        .then(res => {
          if (!res?.body) return false;
          const parsed = JSON.parse(res.body);
          const list = Array.isArray(parsed?.translations) ? parsed.translations : [];
          for (let i = 0; i < missing.length; i++) {
            const value = typeof list[i] === "string" ? list[i].trim() : "";
            if (value) cacheTranslation(translationKey(targetLang, missing[i]), value);
          }
          return true;
        })
        .catch(() => false)
        .finally(() => {
          for (const line of missing) {
            const key = translationKey(targetLang, line);
            if (TRANSLATION_PENDING.get(key) === task) TRANSLATION_PENDING.delete(key);
          }
        });
      for (const line of missing) TRANSLATION_PENDING.set(translationKey(targetLang, line), task);
      tasks.add(task);
    }
    const results = await Promise.all(tasks);
    return results.every(Boolean);
  }

  async function translateRenderedLines(lineElements, texts, version = renderVersion, epoch = currentTrackEpoch, onDone = null) {
    if (config().lyrics_translation === false || typeof runtime.translate !== "function") return;
    const targetLang = detectTargetLanguage();
    const uniqueToIndices = new Map();
    for (let i = 0; i < texts.length; i++) {
      const normalized = clean(texts[i]);
      if (!needsTranslation(normalized, targetLang)) continue;
      let indices = uniqueToIndices.get(normalized);
      if (!indices) uniqueToIndices.set(normalized, indices = []);
      indices.push(i);
    }
    if (!uniqueToIndices.size) return;
    const isCurrent = () => version === renderVersion && epoch === currentTrackEpoch && config().lyrics_translation !== false;
    const display = (lines) => {
      if (!isCurrent()) return;
      const mapped = new Map();
      for (const line of lines) {
        const value = TRANSLATION_CACHE.get(translationKey(targetLang, line));
        if (!value) continue;
        for (const i of uniqueToIndices.get(line) || []) mapped.set(i, value);
      }
      if (mapped.size && appendTranslationNodes(lineElements, texts, mapped) && typeof onDone === "function") onDone();
    };
    const lines = [...uniqueToIndices.keys()];
    display(lines);
    if (!isCurrent()) return;
    const misses = lines.filter(line => !TRANSLATION_CACHE.has(translationKey(targetLang, line)));
    if (!misses.length) return;
    // Same bridge batch constraints as before.
    const chunks = [];
    let currentChunk = [];
    let currentLen = 0;
    for (const line of misses) {
      const lineCost = line.length + 4;
      if (currentChunk.length >= 16 || (currentChunk.length && currentLen + lineCost > 1400)) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentLen = 0;
      }
      currentChunk.push(line);
      currentLen += lineCost;
    }
    if (currentChunk.length) chunks.push(currentChunk);
    for (const chunk of chunks) {
      if (!isCurrent()) return;
      const ok = await resolveTranslationChunk(targetLang, chunk);
      if (!isCurrent()) return;
      display(chunk);
      if (!ok) return;
    }
  }

  function renderPlain(target, text, version = renderVersion) {
    target?.classList?.add?.("is-plain");
    const isTag = /^\[(?:ti|ar|al|au|by|re|ve|length|offset):/i;
    const timestampPrefix = /^\[\d+:\d+(?:[.,:]\d+)?\]\s*/;
    const lines = String(text || "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !isTag.test(l))
      .map((l) => l.replace(timestampPrefix, "").trim())
      .filter(Boolean);
    const plainTextEls = [];
    lines.forEach((line) => {
      const wrap = document.createElement("div");
      wrap.className = "synced-line";
      const lineText = document.createElement("div");
      lineText.className = "text-lyrics";
      const inner = document.createElement("span");
      const span = document.createElement("span");
      span.textContent = line;
      inner.appendChild(span);
      lineText.appendChild(inner);
      wrap.appendChild(lineText);
      target.appendChild(wrap);
      plainTextEls.push(lineText);
    });
    translateRenderedLines(plainTextEls, lines, version, currentTrackEpoch);
  }

  function renderSynced(target, rawLines, version = renderVersion) {
    target?.classList?.remove?.("is-plain");
    if (target && !target.__ytmClickDelegated && typeof target.addEventListener === "function") {
      target.__ytmClickDelegated = true;
      let downX = 0, downY = 0, hasDown = false, isDragging = false;
      target.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        downX = e.clientX;
        downY = e.clientY;
        hasDown = true;
        isDragging = false;
      }, { passive: true });
      target.addEventListener("mousemove", (e) => {
        if (hasDown && (Math.abs(e.clientX - downX) > 5 || Math.abs(e.clientY - downY) > 5)) {
          isDragging = true;
        }
      }, { passive: true });
      target.addEventListener("click", (e) => {
        const wasDragging = isDragging;
        hasDown = false;
        isDragging = false;
        const sel = window.getSelection()?.toString();
        if (wasDragging || (sel && sel.trim().length > 0)) return;
        const textEl = e.target?.closest?.(".text-lyrics");
        const lineEl = textEl?.closest?.(".synced-line");
        if (!lineEl) return;
        const timeMs = Number(lineEl.dataset?.timeMs);
        if (Number.isFinite(timeMs)) seekToLine(timeMs, lineEl);
      });
    }
    currentLineElements = [];
    renderedTimes = [];
    const lines = insertInstrumentalBreaks(rawLines);
    if (lines.some((line, i) => i && line.timeInMs < lines[i-1].timeInMs)) {
      lines.sort((a,b) => a.timeInMs - b.timeInMs);
    }
    renderedTimes = Float64Array.from(lines, line => line.timeInMs);
    lastCurrentIndex = -1;
    const lineTextElements = [];
    const lineRawTexts = [];
    lines.forEach((line, index) => {
      const lineEl = document.createElement("div");
      currentLineElements.push(lineEl);
      const rawText = clean(line.text);
      const isInstrumental = Boolean(line.isInstrumental || !rawText || rawText === "♪" || rawText === "..." || rawText === "•••");
      lineEl.className = `synced-line${isInstrumental ? " instrumental" : ""}`;
      lineEl.dataset.index = String(index);
      lineEl.dataset.timeMs = String(line.timeInMs ?? 0);


      const text = document.createElement("div");
      text.className = "text-lyrics";
      text.style.setProperty("--lyrics-duration", `${Math.max(line.duration, 1000) / 1000}s`, "important");

      if (config().lyrics_show_timecodes && line.time) {
        const time = document.createElement("span");
        time.className = "timecode";
        time.textContent = `[${line.time}]`;
        text.appendChild(time);
      }

      const wordsWrap = document.createElement("span");
      const lineSpan = document.createElement("span");
      lineSpan.textContent = isInstrumental ? "♪ Instrumental ♪" : (line.text || "♪");
      wordsWrap.appendChild(lineSpan);
      text.appendChild(wordsWrap);

      const isNonLatin = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\ud7b0-\ud7ff\uac00-\ud7af]/.test(line.text);
      if (config().lyrics_romanization && line.text && isNonLatin && !isInstrumental) {
        const romanized = romanizeText(line.text);
        if (romanized) {
          const romaji = document.createElement("span");
          romaji.className = "romaji";
          romaji.textContent = romanized;
          text.appendChild(romaji);
        }
      }

      lineTextElements.push(text);
      lineRawTexts.push(isInstrumental ? "" : (line.text || ""));
      lineEl.appendChild(text);
      target.appendChild(lineEl);
    });

    const measureOffsets = () => {
      if (version !== renderVersion || target.isConnected === false) return;
      cachedContainerHeight = target.clientHeight;
      if (!currentLineElements.length) return;
      const offsets = new Float64Array(currentLineElements.length);
      for (let i = 0; i < currentLineElements.length; i++) {
        offsets[i] = currentLineElements[i].offsetTop;
      }
      currentLineOffsets = offsets;
    };

    // The translation bridge can finish several chunks before the next paint.
    // Measure the final DOM once; don't let a stale sheet scroll its replacement.
    let measureQueued = false;
    let centerAfterMeasure = false;
    const queueMeasure = (center = false) => {
      centerAfterMeasure ||= center;
      if (measureQueued) return;
      measureQueued = true;
      const flush = () => {
        measureQueued = false;
        if (version !== renderVersion || target.isConnected === false) return;
        const recenter = centerAfterMeasure;
        centerAfterMeasure = false;
        measureOffsets();
        if (recenter) scrollToActiveLine();
      };
      if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(flush);
      else flush();
    };
    queueMeasure();

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(() => {
        measureOffsets();
      });
      resizeObserver.observe(target);
    }

    updateCurrentLine(true, true);
    ensureUpdateIntervalRunning();

    translateRenderedLines(lineTextElements, lineRawTexts, version, currentTrackEpoch, () => queueMeasure(true));
  }

  function seekToLine(timeInMs, lineEl) {
    if (lineEl) {
      lineEl.classList.remove("line-seek-pulse");
      void lineEl.offsetWidth;
      lineEl.classList.add("line-seek-pulse");
      setTimeout(() => lineEl?.classList.remove("line-seek-pulse"), 450);
    }
    isUserScrolling = false;
    if (userScrollTimeout) {
      window.clearTimeout(userScrollTimeout);
      userScrollTimeout = null;
    }
    updateSyncButtonVisibility();
    const targetMs = Math.max(0, timeInMs + 10);
    if (typeof window.__ytmRequestSeek === "function") {
      // Share the pending seek target with the tray, player and lyrics. Do not
      // send a second seek while YouTube is still resolving the first.
      try { window.__ytmRequestSeek(targetMs); } catch {}
    } else {
      const player = getPlayer();
      let sent = false;
      if (typeof player?.seekTo === "function") {
        try { player.seekTo(targetMs / 1000, true); sent = true; } catch {}
      }
      const media = runtime.media() || document.querySelector("video, audio");
      if (!sent && media) {
        try { media.currentTime = targetMs / 1000; } catch {}
      }
    }
    updateCurrentLine(true, true);
  }

  function stopUpdateInterval() {
    if (updateInterval) {
      window.clearInterval(updateInterval);
      updateInterval = 0;
    }
  }

  function shouldKeepTicking() {
    if (!running || !currentLineElements.length) return false;
    if (typeof document !== "undefined" && document.hidden) return false;
    if (document?.documentElement?.dataset?.ytmLyricsTabActive === "false") return false;
    const media = boundMedia || runtime.media();
    if (media && (media.paused === true || media.ended === true)) return false;
    return true;
  }

  function ensureUpdateIntervalRunning() {
    if (!running) return;
    if (!shouldKeepTicking()) {
      stopUpdateInterval();
    } else if (!updateInterval) {
      updateInterval = window.setInterval(updateCurrentLine, config().lyrics_precise_timing ? 100 : 250);
    }
  }

  function lyricsPositionMs() {
    try {
      const clock = window.__ytmPlaybackClock?.();
      if (Number.isFinite(clock?.position_ms) && clock.position_ms >= 0) return clock.position_ms;
    } catch {}
    const mediaTime = runtime.media()?.currentTime;
    if (Number.isFinite(mediaTime) && mediaTime >= 0) return mediaTime * 1000;
    try {
      const playerTime = getPlayer()?.getCurrentTime?.();
      if (Number.isFinite(playerTime) && playerTime >= 0) return playerTime * 1000;
    } catch {}
    return null;
  }

  // Paused playback stops the periodic clock, not the active lyric. Explicit
  // events and rerenders must still select the line at the confirmed seek time.
  function updateCurrentLine(force = false, recenter = false) {
    if (typeof document !== "undefined" && document.hidden) {
      stopUpdateInterval();
      return;
    }
    if (document?.documentElement?.dataset?.ytmLyricsTabActive === "false") {
      stopUpdateInterval();
      return;
    }
    const media = runtime.media();
    if (media && (media.paused === true || media.ended === true)) {
      stopUpdateInterval();
      if (!force) return;
    }
    const focused = typeof document?.hasFocus === "function" ? document.hasFocus() : true;
    const nowMs = Date.now();
    if (!force && !focused && updateCurrentLine._lastUnfocusedAt && nowMs - updateCurrentLine._lastUnfocusedAt < 280) {
      return;
    }
    updateCurrentLine._lastUnfocusedAt = nowMs;
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    const current = state()?.[currentProvider]?.data?.lines;
    if (!current?.length || !currentLineElements.length) return;

    const currentTimeMs = lyricsPositionMs();
    if (currentTimeMs === null) return;
    const currentIndex = lineAt(renderedTimes, currentTimeMs, lastCurrentIndex);
    const mayScroll = () => !isUserScrolling && !isPointerSelecting && !hasActiveLyricsSelection();
    if (currentIndex === lastCurrentIndex &&
        (currentIndex < 0 || currentLineElements[currentIndex]?.classList.contains("current"))) {
      // Ordinary ticks, pause, metadata and clock events keep the viewport still.
      // An explicit seek or restoration may need to center the SAME active row.
      if (recenter && currentIndex >= 0 && mayScroll()) scrollToLineIndex(currentIndex, "instant");
      return;
    }

    const prevIndex = lastCurrentIndex;
    lastCurrentIndex = currentIndex;
    const clearNeighbor = (idx) => {
      if (idx >= 0 && currentLineElements[idx]) {
        currentLineElements[idx].classList.remove("current", "near-current");
      }
    };
    if (prevIndex >= 0) {
      clearNeighbor(prevIndex - 1);
      clearNeighbor(prevIndex);
      clearNeighbor(prevIndex + 1);
    } else {
      for (let i = 0; i < currentLineElements.length; i++) {
        if (i !== currentIndex) {
          currentLineElements[i].classList.remove("current", "near-current");
        }
      }
    }
    if (currentIndex >= 0 && currentLineElements[currentIndex]) {
      currentLineElements[currentIndex].classList.remove("near-current");
      currentLineElements[currentIndex].classList.add("current");
      currentLineElements[currentIndex - 1]?.classList.add("near-current");
      currentLineElements[currentIndex + 1]?.classList.add("near-current");
      if (mayScroll()) {
        scrollToLineIndex(currentIndex, force || recenter ? "instant" : "smooth");
      }
    }
  }

  let trackEventListener = null;
  let navigateListener = null;
  let visibilityListener = null;

  const playerVideoDataListener = () => refreshTrack();
  const playerEmptiedListener = () => invalidateActiveTrack();
  const mediaMetadataListener = () => { refreshTrack(); updateCurrentLine(true); };
  const mediaEmptiedListener = () => invalidateActiveTrack();

  function bindPlayerListeners() {
    const player = getPlayer();
    if (player === boundPlayer) return;
    if (boundPlayer) {
      boundPlayer.removeEventListener("videodatachange", playerVideoDataListener);
      boundPlayer.removeEventListener("emptied", playerEmptiedListener);
    }
    boundPlayer = player || null;
    if (boundPlayer) {
      boundPlayer.addEventListener("videodatachange", playerVideoDataListener);
      boundPlayer.addEventListener("emptied", playerEmptiedListener);
    }
  }

  const mediaPlayListener = () => {
    if (!running) return;
    ensureUpdateIntervalRunning();
    updateCurrentLine(true);
  };
  const mediaSeekListener = () => {
    if (!running) return;
    ensureUpdateIntervalRunning();
    updateCurrentLine(true, true);
  };
  const mediaPauseListener = () => {
    stopUpdateInterval();
    updateCurrentLine(true);
  };
  const mediaTimeListener = () => {
    const media = boundMedia || runtime.media();
    if (media && (media.paused || media.seeking)) updateCurrentLine(true);
  };
  let lastClockState = null;
  let lastSeekEpoch = null;
  const clockChangeListener = event => {
    const clock = event?.detail;
    const seekChanged = lastSeekEpoch !== null && clock?.seek_epoch !== lastSeekEpoch;
    const seekStarted = clock?.state === "seeking" && lastClockState !== "seeking";
    const changed = clock?.state !== lastClockState || seekChanged;
    lastClockState = clock?.state;
    lastSeekEpoch = clock?.seek_epoch ?? null;
    updateCurrentLine(changed || clock?.state !== "playing", seekChanged || seekStarted);
  };

  function bindMediaListeners() {
    const media = runtime.media();
    if (media === boundMedia) return;
    if (boundMedia) {
      boundMedia.removeEventListener("loadedmetadata", mediaMetadataListener);
      boundMedia.removeEventListener("durationchange", mediaMetadataListener);
      boundMedia.removeEventListener("emptied", mediaEmptiedListener);
      boundMedia.removeEventListener("play", mediaPlayListener);
      boundMedia.removeEventListener("playing", mediaPlayListener);
      boundMedia.removeEventListener("seeking", mediaSeekListener);
      boundMedia.removeEventListener("seeked", mediaSeekListener);
      boundMedia.removeEventListener("timeupdate", mediaTimeListener);
      boundMedia.removeEventListener("pause", mediaPauseListener);
      boundMedia.removeEventListener("ended", mediaPauseListener);
    }
    boundMedia = media || null;
    if (boundMedia) {
      boundMedia.addEventListener("loadedmetadata", mediaMetadataListener);
      boundMedia.addEventListener("durationchange", mediaMetadataListener);
      boundMedia.addEventListener("emptied", mediaEmptiedListener);
      boundMedia.addEventListener("play", mediaPlayListener);
      boundMedia.addEventListener("playing", mediaPlayListener);
      boundMedia.addEventListener("seeking", mediaSeekListener);
      boundMedia.addEventListener("seeked", mediaSeekListener);
      boundMedia.addEventListener("timeupdate", mediaTimeListener);
      boundMedia.addEventListener("pause", mediaPauseListener);
      boundMedia.addEventListener("ended", mediaPauseListener);
    }
  }

  function invalidateActiveTrack() {
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
    }
    currentTrackEpoch++;
    isUserScrolling = false;
    isInitialTrackScroll = true;
    if (userScrollTimeout) window.clearTimeout(userScrollTimeout);
    activeTrack = null;
    manuallySwitched = false;
    lastCurrentIndex = -1;
    render();
  }

  function refreshTrack(force = false, override = null) {
    const info = trackInfo(override);
    if (!info) {
      if (activeTrack) {
        invalidateActiveTrack();
      }
      return;
    }

    const isDifferent = lyricCacheKey(activeTrack) !== lyricCacheKey(info);

    if (isDifferent || force) {
      if (currentAbortController) {
        currentAbortController.abort();
        currentAbortController = null;
      }
      currentTrackEpoch++;
      const epoch = currentTrackEpoch;
      currentAbortController = typeof AbortController === "function" ? new AbortController() : null;
      const signal = currentAbortController?.signal || null;
      isUserScrolling = false;
      isInitialTrackScroll = true;
      if (userScrollTimeout) window.clearTimeout(userScrollTimeout);
      activeTrack = info;
      manuallySwitched = false;
      lastCurrentIndex = -1;
      const isHidden = typeof document === "object" && document.hidden === true;
      const tabActive = document?.documentElement?.dataset?.ytmLyricsTabActive !== "false";
      if (!isHidden && tabActive) {
        ensureTrack(info, epoch, signal);
        render();
      } else {
        // Invalidate the hidden old sheet as well; reopening may hit the new cache.
        renderVersion++;
        stopUpdateInterval();
        resizeObserver?.disconnect();
        resizeObserver = null;
        currentLineElements = [];
        renderedTimes = [];
        currentLineOffsets = null;
        document.getElementById(CONTAINER_ID)?.remove();
      }
    }
  }

  function handleVisibilityChange() {
    if (!running) return;
    if (document.hidden) {
      stopUpdateInterval();
      return;
    }
    refreshTrack();
    if (getTabHeaders().length > 0 && syncTabVisibility()) {
      ensureActiveTrackSynced();
      if (!document.getElementById(CONTAINER_ID)) render();
    }
    ensureUpdateIntervalRunning();
    updateCurrentLine(true, true);
  }

  function handleTrackChange(event) {
    // The presence bridge can emit this event for play/pause or metadata updates
    // on the SAME track. Let refreshTrack compare identities and durations.
    refreshTrack(false, event?.detail);
    updateCurrentLine(true);
  }

  let previousLyricsConfig = null;
  function lyricsConfigSignature() {
    const c = config();
    return JSON.stringify([c.lyrics_auto_sync, c.lyrics_line_effect, c.lyrics_precise_timing,
      c.lyrics_romanization, c.lyrics_show_timecodes, c.lyrics_translation, c.lyrics_show_inexact]);
  }

  function start() {
    if (running) return;
    running = true;
    previousLyricsConfig = lyricsConfigSignature();
    installStyle();
    setupHeaderObserver();
    refreshTrack();

    bindPlayerListeners();

    trackEventListener = handleTrackChange;
    window.addEventListener("ytm-track-change", trackEventListener);
    window.addEventListener("ytm-clock-change", clockChangeListener);

    pointerEndListener = () => { isPointerSelecting = false; };
    window.addEventListener("mouseup", pointerEndListener, { passive: true });
    window.addEventListener("blur", pointerEndListener, { passive: true });

    bindMediaListeners();

    navigateListener = () => {
      setupHeaderObserver();
      refreshTrack();
      ensureContainer();
    };
    document.addEventListener("yt-navigate-finish", navigateListener);

    trackPollInterval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      bindPlayerListeners();
      bindMediaListeners();
      setupHeaderObserver();
      refreshTrack();
      ensureContainer();
      ensureUpdateIntervalRunning();
    }, 15000);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      visibilityListener = handleVisibilityChange;
      document.addEventListener("visibilitychange", visibilityListener);
    }

    render();
  }

  function stop() {
    running = false;
    previousLyricsConfig = null;
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    currentLineElements = [];
    renderedTimes = [];
    currentLineOffsets = null;
    cachedContainerHeight = 0;
    currentTrackEpoch++;
    activeTrack = null;
    if (headerObserver) headerObserver.disconnect();
    headerObserver = null;
    if (tabsBarObserver) tabsBarObserver.disconnect();
    tabsBarObserver = null;
    if (layoutPageObserver) layoutPageObserver.disconnect();
    layoutPageObserver = null;
    observedLayoutEl = null;
    if (observedHeader) observedHeader.removeEventListener("click", onLyricsHeaderClick);
    observedHeader = null;
    if (observedTabsBar) observedTabsBar.removeEventListener("click", onLyricsHeaderClick);
    observedTabsBar = null;
    if (trackEventListener) {
      window.removeEventListener("ytm-track-change", trackEventListener);
      trackEventListener = null;
    }
    window.removeEventListener("ytm-clock-change", clockChangeListener);
    lastClockState = null;
    lastSeekEpoch = null;
    if (pointerEndListener) {
      window.removeEventListener("mouseup", pointerEndListener);
      window.removeEventListener("blur", pointerEndListener);
      pointerEndListener = null;
    }
    isPointerSelecting = false;
    if (navigateListener) {
      document.removeEventListener("yt-navigate-finish", navigateListener);
      navigateListener = null;
    }
    if (visibilityListener && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", visibilityListener);
      visibilityListener = null;
    }
    if (boundPlayer) {
      boundPlayer.removeEventListener("videodatachange", playerVideoDataListener);
      boundPlayer.removeEventListener("emptied", playerEmptiedListener);
      boundPlayer = null;
    }
    cachedPlayer = null;
    if (boundMedia) {
      boundMedia.removeEventListener("loadedmetadata", mediaMetadataListener);
      boundMedia.removeEventListener("durationchange", mediaMetadataListener);
      boundMedia.removeEventListener("emptied", mediaEmptiedListener);
      boundMedia.removeEventListener("play", mediaPlayListener);
      boundMedia.removeEventListener("playing", mediaPlayListener);
      boundMedia.removeEventListener("seeking", mediaSeekListener);
      boundMedia.removeEventListener("seeked", mediaSeekListener);
      boundMedia.removeEventListener("timeupdate", mediaTimeListener);
      boundMedia.removeEventListener("pause", mediaPauseListener);
      boundMedia.removeEventListener("ended", mediaPauseListener);
      boundMedia = null;
    }
    window.clearInterval(updateInterval);
    window.clearInterval(trackPollInterval);
    updateInterval = 0;
    trackPollInterval = 0;
    const container = document.getElementById(CONTAINER_ID);
    if (container) container.remove();
    clearLyricsHosts();
    if (document?.documentElement?.dataset) {
      document.documentElement.dataset.ytmLyricsTabActive = "false";
    }
    document.getElementById(STYLE_ID)?.remove();
  }

  function update() {
    const signature = lyricsConfigSignature();
    if (signature === previousLyricsConfig) return;
    previousLyricsConfig = signature;
    setupHeaderObserver();
    render();
  }

  runtime.register("synced_lyrics", { start, stop, update, applyEffect, fetchLrcLib, renderPlain });
})();
