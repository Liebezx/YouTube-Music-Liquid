(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  if (window.__liebeTitlebarInstalled) return;
  window.__liebeTitlebarInstalled = true;

  const TITLEBAR_HEIGHT = 34;

  function syncZoomCssVar(explicitZoom) {
    const raw = explicitZoom ?? window.__ytmFeatures?.config?.zoom ?? window.__ytmFeatureConfig?.zoom ?? 1;
    const parsed = Number(raw);
    const clamped = Number.isFinite(parsed) && parsed > 0 ? Math.min(2.0, Math.max(0.5, parsed)) : 1;
    document.documentElement?.style?.setProperty?.("--ytm-zoom", String(clamped));
  }
  syncZoomCssVar();
  window.addEventListener("ytm-settings-changed", (ev) => syncZoomCssVar(ev?.detail?.zoom));

  const css = `
    :root {
      --ytm-zoom: 1;
      --liebe-tb-height: calc(${TITLEBAR_HEIGHT}px / var(--ytm-zoom, 1));
      --theme-bg-dark: #09090b;
      --theme-tint: #0f0f12;
      --theme-tint-2: #0b0b0d;
      --theme-border: rgba(255, 255, 255, 0.08);
      --theme-glow-1: rgba(255, 255, 255, 0.05);
      --theme-glow-2: rgba(200, 200, 210, 0.03);
      --theme-glow-3: rgba(255, 255, 255, 0.02);
      --theme-ambient-dark: #08080a;
      --glow-color: rgba(255, 255, 255, 0.58);
      --theme-lyrics-tint: #ffffff;
      --theme-lyrics-glow-core: rgba(255, 255, 255, 0.72);
      --theme-lyrics-glow-outer: rgba(210, 215, 225, 0.40);
      --theme-lyrics-glow-ambient: rgba(170, 178, 195, 0.22);
      --theme-lyrics-backlight: rgba(255, 255, 255, 0.08);
    }

    /* === Root Scroll: Keep native scrolling & layout intact, only hide root scrollbar visual so it never overlaps titlebar === */
    html,
    body {
      scrollbar-width: none !important;
      -ms-overflow-style: none !important;
    }

    html::-webkit-scrollbar,
    body::-webkit-scrollbar {
      display: none !important;
      width: 0px !important;
      height: 0px !important;
      background: transparent !important;
    }

    /* === Sleek Modern Scrollbars for Playlists, Queue, and Main Browsing === */
    ytmusic-playlist-shelf-renderer,
    #contents.ytmusic-playlist-shelf-renderer,
    ytmusic-section-list-renderer,
    #main-panel {
      scrollbar-width: thin !important;
      scrollbar-color: rgba(255, 255, 255, 0.35) transparent !important;
    }

    ytmusic-player-page #tab-renderer,
    ytmusic-player-page ytmusic-tab-renderer.scroller,
    #side-panel #tab-renderer {
      scrollbar-width: auto !important;
      scrollbar-color: auto !important;
      padding-right: 10px !important;
      box-sizing: border-box !important;
    }

    ::-webkit-scrollbar {
      width: 6px !important;
      height: 6px !important;
      background: transparent !important;
    }

    ::-webkit-scrollbar-button {
      display: none !important;
      width: 0px !important;
      height: 0px !important;
    }

    ::-webkit-scrollbar-track {
      background: transparent !important;
    }

    ::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.22) !important;
      border-radius: 999px !important;
      border: 1px solid transparent !important;
      background-clip: padding-box !important;
    }

    ::-webkit-scrollbar-thumb:hover {
      background: rgba(255, 255, 255, 0.45) !important;
    }

    ytmusic-player-page #tab-renderer::-webkit-scrollbar,
    ytmusic-player-page ytmusic-tab-renderer.scroller::-webkit-scrollbar,
    #side-panel #tab-renderer::-webkit-scrollbar {
      width: 6px !important;
      height: 6px !important;
      background: transparent !important;
    }

    ytmusic-player-page #tab-renderer::-webkit-scrollbar-thumb,
    ytmusic-player-page ytmusic-tab-renderer.scroller::-webkit-scrollbar-thumb,
    #side-panel #tab-renderer::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.16) !important;
      border-radius: 999px !important;
      border: 1px solid transparent !important;
      background-clip: padding-box !important;
    }

    ytmusic-player-page #tab-renderer:hover::-webkit-scrollbar-thumb,
    ytmusic-player-page ytmusic-tab-renderer.scroller:hover::-webkit-scrollbar-thumb,
    #side-panel #tab-renderer:hover::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.36) !important;
    }

    /* === Hide vertical scrollbars ONLY where unwanted (Sidebar, outer Player Page, Chips) === */
    #guide-wrapper,
    #guide #guide-wrapper,
    tp-yt-app-drawer#guide,
    #mini-guide,
    ytmusic-mini-guide-renderer,
    ytmusic-player-page,
    #player-page,
    ytmusic-chip-cloud-renderer #chips {
      scrollbar-width: none !important;
      -ms-overflow-style: none !important;
    }

    #guide-wrapper::-webkit-scrollbar,
    #guide #guide-wrapper::-webkit-scrollbar,
    tp-yt-app-drawer#guide::-webkit-scrollbar,
    #mini-guide::-webkit-scrollbar,
    ytmusic-mini-guide-renderer::-webkit-scrollbar,
    ytmusic-player-page::-webkit-scrollbar,
    #player-page::-webkit-scrollbar,
    ytmusic-chip-cloud-renderer #chips::-webkit-scrollbar {
      display: none !important;
      width: 0px !important;
      height: 0px !important;
      background: transparent !important;
    }

    /* === Custom Crafted Modern Glass Titlebar (scales inverse to WebView zoom so window chrome stays crisp) === */
    #liebe-titlebar {
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      height: var(--liebe-tb-height) !important;
      z-index: 2147483647 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      user-select: none !important;
      box-sizing: border-box !important;
      contain: layout style !important;
      padding: 0 calc(8px / var(--ytm-zoom, 1)) 0 calc(14px / var(--ytm-zoom, 1)) !important;
      background: linear-gradient(90deg, var(--theme-bg-dark, #09090b) 0%, var(--theme-tint, #0f0f12) 45%, var(--theme-tint-2, #0b0b0d) 100%) !important;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
      opacity: 1 !important;
      box-shadow: 0 2px 14px rgba(0, 0, 0, 0.45) !important;
    }

    .titlebar-drag {
      display: flex !important;
      align-items: center !important;
      gap: calc(10px / var(--ytm-zoom, 1)) !important;
      flex: 1 !important;
      min-width: 0 !important;
      height: 100% !important;
      cursor: default !important;
      overflow: hidden !important;
      -webkit-app-region: drag !important;
    }

    .titlebar-logo-wrap {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex-shrink: 0 !important;
      pointer-events: none !important;
    }

    .titlebar-logo {
      width: calc(17px / var(--ytm-zoom, 1)) !important;
      height: calc(17px / var(--ytm-zoom, 1)) !important;
      pointer-events: none !important;
    }

    .titlebar-title {
      font-size: calc(12.5px / var(--ytm-zoom, 1)) !important;
      font-weight: 600 !important;
      color: #e2e8f0 !important;
      letter-spacing: 0.2px !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      max-width: 100% !important;
      font-family: "YouTube Sans", "Roboto", system-ui, -apple-system, sans-serif !important;
      pointer-events: none !important;
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.7) !important;
    }

    /* === Custom Smoothed Glass Floating Buttons === */
    .titlebar-controls {
      display: flex !important;
      align-items: center !important;
      gap: calc(6px / var(--ytm-zoom, 1)) !important;
      height: 100% !important;
      pointer-events: auto !important;
      flex-shrink: 0 !important;
      -webkit-app-region: no-drag !important;
      padding-right: calc(6px / var(--ytm-zoom, 1)) !important;
    }

    .titlebar-btn {
      background: rgba(255, 255, 255, 0.05) !important;
      border: 1px solid rgba(255, 255, 255, 0.09) !important;
      outline: none !important;
      color: #cbd5e1 !important;
      width: calc(36px / var(--ytm-zoom, 1)) !important;
      height: calc(26px / var(--ytm-zoom, 1)) !important;
      border-radius: calc(7px / var(--ytm-zoom, 1)) !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      cursor: pointer !important;
      pointer-events: auto !important;
      padding: 0 !important;
      margin: 0 !important;
      transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.2, 1), background-color 0.16s ease, border-color 0.16s ease !important;
      -webkit-app-region: no-drag !important;
      box-sizing: border-box !important;
    }

    .titlebar-btn .tb-svg {
      display: block !important;
      width: calc(14px / var(--ytm-zoom, 1)) !important;
      height: calc(14px / var(--ytm-zoom, 1)) !important;
      pointer-events: none !important;
      shape-rendering: geometricPrecision !important;
      vector-effect: non-scaling-stroke !important;
      transition: transform 0.16s ease !important;
    }

    .titlebar-btn:hover {
      background: rgba(255, 255, 255, 0.12) !important;
      border-color: rgba(255, 255, 255, 0.22) !important;
      color: #ffffff !important;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35), 0 0 12px rgba(255, 255, 255, 0.08) !important;
      transform: translateY(-1px) !important;
    }

    .titlebar-btn:active {
      transform: scale(0.93) !important;
      background: rgba(255, 255, 255, 0.18) !important;
    }

    .titlebar-btn.titlebar-close:hover {
      background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%) !important;
      border-color: rgba(255, 120, 120, 0.5) !important;
      color: #ffffff !important;
      box-shadow: 0 2px 14px rgba(239, 68, 68, 0.5) !important;
      transform: translateY(-1px) !important;
    }

    .titlebar-btn.titlebar-close:active {
      transform: scale(0.93) !important;
      background: #b91c1c !important;
    }

    @keyframes smoothSpin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }

    .tb-reload-icon.spinning {
      animation: smoothSpin 0.5s cubic-bezier(0.25, 1, 0.5, 1) !important;
    }

    /* Seamless dynamic connection with nav-bar below */
    ytmusic-nav-bar,
    #nav-bar-background,
    #layout #nav-bar-background {
      top: var(--liebe-tb-height) !important;
      background: linear-gradient(90deg, var(--theme-bg-dark, #09090b) 0%, var(--theme-tint, #0f0f12) 45%, var(--theme-tint-2, #0b0b0d) 100%) !important;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
      opacity: 1 !important;
      z-index: 2000 !important;
    }

    /* Fix sidebar & mini-guide offset below navbar and eliminate empty gap */
    tp-yt-app-drawer#guide,
    #guide,
    #mini-guide,
    ytmusic-mini-guide-renderer,
    #mini-guide-background {
      top: calc(var(--ytmusic-nav-bar-height, 64px) + var(--liebe-tb-height)) !important;
      height: calc(100vh - var(--ytmusic-nav-bar-height, 64px) - var(--liebe-tb-height) - var(--ytmusic-player-bar-height, 72px)) !important;
    }

    #guide-wrapper,
    #guide #guide-wrapper,
    tp-yt-app-drawer#guide #contentContainer,
    #guide #contentContainer,
    ytmusic-guide-renderer,
    #guide ytmusic-guide-renderer {
      padding-top: 0px !important;
      margin-top: 0px !important;
    }

    /* Pull only the very first section slightly up; do not touch #items to keep + Новый and playlists separated */
    #guide ytmusic-guide-section-renderer:first-of-type {
      margin-top: -26px !important;
      padding-top: 0px !important;
    }

    /* Sidebar styling: Single unified ambient wash without inner overlapping gradients/seams */
    tp-yt-app-drawer#guide,
    #guide,
    #guide-wrapper,
    #guide #guide-wrapper,
    #mini-guide,
    #mini-guide-background,
    ytmusic-mini-guide-renderer {
      background: linear-gradient(180deg, var(--theme-tint, #0f0f12) 0%, var(--theme-tint-2, #0b0b0d) 38%, var(--theme-ambient-dark, #08080a) 75%, rgba(6, 6, 8, 0.98) 100%) !important;
      background-color: var(--theme-ambient-dark, #08080a) !important;
    }

    #guide-wrapper,
    #guide #guide-wrapper {
      border-right: none !important;
    }

    tp-yt-app-drawer#guide #contentContainer,
    #guide #contentContainer,
    ytmusic-guide-renderer,
    #guide ytmusic-guide-renderer,
    ytmusic-guide-renderer #guide-spacer {
      background: transparent !important;
      background-color: transparent !important;
    }

    #guide-wrapper {
      scrollbar-width: none !important;
    }
    #guide-wrapper::-webkit-scrollbar {
      display: none !important;
      width: 0px !important;
    }

    /* Video player: Clean, properly contained sleek video card without bleed-through */
    ytmusic-player[video-mode_] #song-image,
    ytmusic-player[video-mode] #song-image,
    [video-mode] #song-image,
    .video-mode #song-image,
    ytmusic-player[video-mode_] .html5-blur-image,
    ytmusic-player[video-mode] .html5-blur-image {
      display: none !important;
      opacity: 0 !important;
      visibility: hidden !important;
    }

    #song-video,
    .html5-video-player {
      background: #060608 !important;
      border-radius: 12px !important;
      overflow: hidden !important;
      box-shadow: 0 10px 36px rgba(0, 0, 0, 0.6) !important;
    }

    .html5-video-player .ytp-gradient-top,
    .html5-video-player .ytp-chrome-top {
      background: transparent !important;
      background-image: linear-gradient(180deg, rgba(0, 0, 0, 0.65) 0%, transparent 100%) !important;
    }

    .html5-video-player .ytp-gradient-bottom,
    .html5-video-player .ytp-chrome-bottom {
      background: transparent !important;
      background-image: linear-gradient(0deg, rgba(0, 0, 0, 0.65) 0%, transparent 100%) !important;
    }

    ytmusic-player-page #main-panel,
    ytmusic-player,
    #player.ytmusic-player-page,
    #player {
      background: transparent !important;
      background-color: transparent !important;
    }

    #layout,
    ytmusic-app-layout {
      padding-top: var(--liebe-tb-height) !important;
    }

    /* === Dynamic Shimmering Ambient Glow Background for Player Page === */
    #layout[player-page-open] ytmusic-player-page,
    ytmusic-app-layout[player-page-open] ytmusic-player-page,
    #layout[player-page-open] #player-page,
    ytmusic-app-layout[player-page-open] #player-page {
      top: calc(var(--ytmusic-nav-bar-height, 64px) + var(--liebe-tb-height)) !important;
      height: calc(100vh - var(--ytmusic-nav-bar-height, 64px) - var(--liebe-tb-height) - var(--ytmusic-player-bar-height, 72px)) !important;
      max-height: calc(100vh - var(--ytmusic-nav-bar-height, 64px) - var(--liebe-tb-height) - var(--ytmusic-player-bar-height, 72px)) !important;
      box-sizing: border-box !important;
    }

    /* === Block click/dblclick navigation on cover art when player-page is open ===
         Prevents double-clicking the album art from triggering YTM's internal
         album-page navigation (which causes an ugly transition/exit from the
         fullscreen player view). The image stays visible — just not clickable. */
    #layout[player-page-open] #song-image,
    ytmusic-app-layout[player-page-open] #song-image,
    #layout[player-page-open] ytmusic-player-page #main-panel yt-img-shadow,
    ytmusic-app-layout[player-page-open] ytmusic-player-page #main-panel yt-img-shadow {
      pointer-events: none !important;
    }

    ytmusic-player-page,
    #player-page {
      contain: layout paint !important;
      background:
        radial-gradient(ellipse 70% 65% at 35% 42%, var(--theme-glow-1) 0%, transparent 75%),
        radial-gradient(ellipse 55% 55% at 80% 68%, var(--theme-glow-2) 0%, transparent 70%),
        radial-gradient(ellipse 75% 55% at 50% 10%, var(--theme-glow-3) 0%, transparent 75%),
        linear-gradient(150deg, var(--theme-ambient-dark) 0%, #09090b 50%, #050506 100%) !important;
    }

    /* === Preserved Natural Layout: Balanced Right Gutter, Clean Side Panel & Smooth Queue Filter Chips === */
    ytmusic-app,
    ytmusic-app-layout,
    #layout {
      --ytmusic-scrollbar-width: 6px !important;
    }

    ytmusic-app-layout > [slot="nav-bar"],
    ytmusic-app-layout > [slot="player-bar"] {
      width: 100% !important;
    }

    ytmusic-player-page,
    #player-page {
      --ytmusic-player-page-horizontal-padding: clamp(18px, 2.2vw, 36px) !important;
      --ytmusic-player-page-vertical-padding: clamp(14px, 2vh, 24px) !important;
      --ytmusic-player-page-content-gap: clamp(22px, 2.8vw, 44px) !important;

    }

    /* Let the actual content width (after the guide and padding) decide
       whether the queue fits beside the artwork. No resize listeners. */
    :is(#layout, ytmusic-app-layout)[player-page-open] ytmusic-player-page:not([player-fullscreened], [is-mweb-modernization-enabled], :fullscreen) {
      overflow: hidden !important;
    }

    [player-page-open] ytmusic-player-page:not([player-fullscreened], [is-mweb-modernization-enabled], :fullscreen) > .content {
      container: liquid-player / inline-size !important;
      --panel-gap: clamp(12px, 2.8vw, 44px);
      --compact-art: min(84cqw, clamp(108px, 32vh, 270px));
      display: flex !important;
      flex-flow: row wrap !important;
      align-content: flex-start !important;
      align-items: stretch !important;
      justify-content: center !important;
      box-sizing: border-box !important;
      height: 100% !important;
      min-height: 0 !important;
      min-width: 0 !important;
      gap: var(--panel-gap) !important;
      padding: clamp(8px, 2vh, 24px) clamp(10px, 1.3vw, 20px) 0 clamp(12px, 2.6vw, 44px) !important;
      overflow-x: hidden !important;
      overflow-y: auto !important;
    }

    @container liquid-player (width >= 0px) {
      #main-panel, #side-panel {
        box-sizing: border-box !important;
        min-width: 0 !important;
        min-height: 0 !important;
        height: 100% !important;
        max-height: 100% !important;
        margin: 0 !important;
      }
      #main-panel {
        flex: 1 1 0px !important;
        width: auto !important;
        max-width: 100% !important;
      }
      #side-panel {
        flex: 0 0 auto !important;
        width: clamp(350px, 41%, 620px) !important;
        max-width: 100% !important;
        align-self: stretch !important;
      }
      #side-panel #tab-renderer {
        min-height: 0 !important;
        min-width: 0 !important;
        max-width: 100% !important;
        overflow-y: auto !important;
      }
      .video-toggle-force-hide #side-panel {
        width: 100% !important;
      }
    }
    @container liquid-player (width < 640px) {
      #main-panel ytmusic-player:not([video-mode]):not([video-mode_]):not(.video-mode) {
        max-height: 100% !important;
        max-width: 100% !important;
        margin-inline: auto !important;
      }
      #main-panel {
        flex: 0 0 100% !important;
        height: var(--compact-art) !important;
      }
      #side-panel {
        width: 100% !important;
        height: max(260px, calc(100% - var(--compact-art) - var(--panel-gap))) !important;
        max-height: none !important;
      }
      .video-toggle-force-hide #side-panel { height: 100% !important; }
    }

    ytmusic-player-page #side-panel,
    #side-panel.side-panel.ytmusic-player-page {
      z-index: 1 !important;
      position: relative !important;
      background: transparent !important;
    }

    ytmusic-player-page ytmusic-queue-header-renderer {
      margin: 12px 0 8px 0 !important;
    }

    ytmusic-player-page ytmusic-chip-cloud-renderer#steering-chips,
    #steering-chips.ytmusic-player-queue {
      padding: 2px 0 10px 0 !important;
      margin: 0 !important;
      position: relative !important;
      width: 100% !important;
      box-sizing: border-box !important;
    }

    ytmusic-player-page ytmusic-chip-cloud-renderer#steering-chips #chips,
    #steering-chips.ytmusic-player-queue #chips {
      display: flex !important;
      align-items: center !important;
      flex-wrap: nowrap !important;
      gap: 8px !important;
      padding: 2px 2px !important;
      margin: 0 !important;
      overflow-x: auto !important;
      overflow-y: hidden !important;
      scroll-behavior: auto !important;
      scroll-padding-inline: 2px !important;
      box-sizing: border-box !important;
      min-width: 0 !important;
      scroll-snap-type: x proximity !important;
    }

    /* Reserve both gutters for the entire overflow state, including either end.
       Neither arrow can cover text or move the selected filter on hover. */
    #steering-chips #chips[data-ytm-chip-fade] {
      width: calc(100% - 72px) !important;
      max-width: calc(100% - 72px) !important;
      flex: 0 0 auto !important;
      margin-inline: 36px !important;
    }
    #steering-chips #chips[data-ytm-chip-fade="right"] {
      mask-image: linear-gradient(90deg, #000 calc(100% - 12px), transparent) !important;
    }
    #steering-chips #chips[data-ytm-chip-fade="left"] {
      mask-image: linear-gradient(90deg, transparent, #000 12px) !important;
    }
    #steering-chips #chips[data-ytm-chip-fade="both"] {
      mask-image: linear-gradient(90deg, transparent, #000 12px, #000 calc(100% - 12px), transparent) !important;
    }

    ytmusic-player-page ytmusic-chip-cloud-renderer#steering-chips ytmusic-chip-cloud-chip-renderer {
      margin: 0 !important;
      flex-shrink: 0 !important;
      scroll-snap-align: start !important;
    }

    ytmusic-chip-cloud-renderer#steering-chips .ytm-chips-nav {
      position: absolute !important;
      top: calc(50% - 4px) !important;
      transform: translateY(-50%) !important;
      width: 29px !important;
      height: 29px !important;
      border-radius: 50% !important;
      border: 0 !important;
      background: var(--lg-sheen), #ffffff0d !important;
      box-shadow: var(--lg-edge) !important;
      color: #e4ebf6 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding: 0 !important;
      cursor: pointer !important;
      z-index: 3 !important;
      opacity: .82 !important;
      transition: opacity .13s ease, background-color .13s ease !important;
    }
    ytmusic-chip-cloud-renderer#steering-chips .ytm-chips-nav[hidden] {
      display: none !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    ytmusic-chip-cloud-renderer#steering-chips:hover .ytm-chips-nav:not([hidden]),
    ytmusic-chip-cloud-renderer#steering-chips .ytm-chips-nav:focus-visible:not([hidden]) {
      opacity: 1 !important;
      pointer-events: auto !important;
    }
    #steering-chips .ytm-chips-prev { left: 1px !important; }
    #steering-chips .ytm-chips-next { right: 1px !important; }
    #steering-chips .ytm-chips-nav:hover {
      background-color: var(--lg-wash) !important;
      color: var(--ytmx-accent-strong) !important;
    }
    #steering-chips .ytm-chips-nav:focus-visible {
      outline: 2px solid var(--ytmx-accent) !important;
      outline-offset: -2px !important;
    }

    #tabsContent tp-yt-paper-tab,
    #tabsContent tp-yt-paper-tab:focus,
    #tabsContent tp-yt-paper-tab:focus-visible,
    #tabsContent tp-yt-paper-tab[focused] {
      background: transparent !important;
      background-color: transparent !important;
      outline: none !important;
      box-shadow: none !important;
      --paper-tab-ink: transparent !important;
    }

    #tabsContent tp-yt-paper-tab tp-yt-paper-ripple,
    #tabsContent tp-yt-paper-tab tp-yt-paper-ripple #background,
    #tabsContent tp-yt-paper-tab tp-yt-paper-ripple #waves {
      display: none !important;
      opacity: 0 !important;
    }

    /* === Solid Opaque Bottom Player Bar (Supports classic ytmusic-player-bar & Wiz ytmusic-miniplayer) === */
    /* Keep the background slab strictly behind [slot="player-bar"] so it never occludes controls in A/B layouts */
    #player-bar-background,
    #layout #player-bar-background {
      background: var(--theme-ambient-dark, #08080a) !important;
      background-color: var(--theme-ambient-dark, #08080a) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border-top: 1px solid rgba(255, 255, 255, 0.06) !important;
      z-index: 990 !important;
      pointer-events: none !important;
    }

    ytmusic-app-layout > [slot="player-bar"],
    #layout > [slot="player-bar"],
    ytmusic-player-bar,
    ytmusic-miniplayer {
      background: var(--theme-ambient-dark, #08080a) !important;
      background-color: var(--theme-ambient-dark, #08080a) !important;
      opacity: 1 !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      border-top: 1px solid rgba(255, 255, 255, 0.06) !important;
      z-index: 1000 !important;
    }

    /* === Hide & disable the rightmost fullscreen button ([ ]) inside ytmusic-player ===
         Confirmed in YTM Light DOM (Polymer ShadyDOM): ytmusic-player > #song-media-window > .top-row-buttons
         holds .player-minimize-button (left, kept) and yt-icon-button.fullscreen-button (right, hidden). */
    #player #song-media-window .top-row-buttons yt-icon-button.fullscreen-button,
    ytmusic-player #song-media-window .top-row-buttons .fullscreen-button,
    #song-media-window .fullscreen-button,
    .top-row-buttons .fullscreen-button,
    ytmusic-player .fullscreen-button,
    ytmusic-player .ytp-fullscreen-button,
    #movie_player .ytp-fullscreen-button {
      display: none !important;
      visibility: hidden !important;
      pointer-events: none !important;
      width: 0 !important;
      height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: hidden !important;
    }

    /* === 3-Dots Context Menu & Dropdowns: Ultra-Clean, Compact, Viewport-Safe Alignment === */
    ytmusic-popup-container {
      z-index: 100000 !important;
    }

    tp-yt-iron-dropdown {
      z-index: 100000 !important;
      max-width: min(360px, calc(100vw - 16px)) !important;
      max-height: calc(100vh - var(--liebe-tb-height) - 18px) !important;
      width: auto !important;
      box-sizing: border-box !important;
    }

    ytmusic-menu-popup-renderer {
      --paper-item-min-height: 30px !important;
      min-width: min(270px, calc(100vw - 20px)) !important;
      max-width: min(330px, calc(100vw - 20px)) !important;
      width: max-content !important;
      max-height: inherit !important;
      border-radius: 11px !important;
      border: 1px solid rgba(255, 255, 255, 0.13) !important;
      background: #1d1d20 !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(0, 0, 0, 0.35) !important;
      padding: 5px 0 !important;
      box-sizing: border-box !important;
      overflow-x: hidden !important;
      overflow-y: auto !important;
      scrollbar-width: thin !important;
      scrollbar-color: rgba(255, 255, 255, 0.28) transparent !important;
    }

    ytmusic-menu-popup-renderer::-webkit-scrollbar {
      width: 5px !important;
      background: transparent !important;
    }

    ytmusic-menu-popup-renderer::-webkit-scrollbar-track {
      background: transparent !important;
      margin: 6px 0 !important;
    }

    ytmusic-menu-popup-renderer::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.28) !important;
      border-radius: 999px !important;
    }

    ytmusic-menu-popup-renderer::-webkit-scrollbar-thumb:hover {
      background: rgba(255, 255, 255, 0.5) !important;
    }

    tp-yt-paper-listbox.ytmusic-menu-popup-renderer,
    #items.ytmusic-menu-popup-renderer {
      padding: 0 !important;
      margin: 0 !important;
      background: transparent !important;
      border: none !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      width: 100% !important;
      min-width: 100% !important;
      --paper-listbox-background-color: transparent !important;
    }

    ytmusic-menu-popup-renderer #items > *:not([hidden]):not([data-ytm-hidden-download="1"]):not(#ytm-tauri-playback-speed),
    tp-yt-paper-listbox.ytmusic-menu-popup-renderer > *:not([hidden]):not([data-ytm-hidden-download="1"]):not(#ytm-tauri-playback-speed),
    ytmusic-menu-service-item-renderer:not([hidden]):not([data-ytm-hidden-download="1"]),
    ytmusic-menu-navigation-item-renderer:not([hidden]):not([data-ytm-hidden-download="1"]),
    ytmusic-toggle-menu-service-item-renderer:not([hidden]):not([data-ytm-hidden-download="1"]),
    ytmusic-menu-service-item-download-renderer:not([hidden]):not([data-ytm-hidden-download="1"]) {
      min-height: 30px !important;
      height: 30px !important;
      max-height: 30px !important;
      display: flex !important;
      align-items: center !important;
      box-sizing: border-box !important;
      padding: 0 12px !important;
      margin: 1px 5px !important;
      border-radius: 6px !important;
      width: calc(100% - 10px) !important;
      cursor: pointer !important;
      transition: background-color 0.08s ease !important;
    }

    ytmusic-menu-popup-renderer tp-yt-paper-ripple {
      display: none !important;
    }

    ytmusic-menu-popup-renderer #items > *:not(#ytm-tauri-playback-speed):hover,
    tp-yt-paper-listbox.ytmusic-menu-popup-renderer > *:not(#ytm-tauri-playback-speed):hover {
      background: rgba(255, 255, 255, 0.1) !important;
    }

    ytmusic-menu-popup-renderer a.yt-simple-endpoint:not([hidden]),
    ytmusic-menu-popup-renderer tp-yt-paper-item:not([hidden]) {
      min-height: 30px !important;
      height: 30px !important;
      max-height: 30px !important;
      padding: 0 !important;
      margin: 0 !important;
      display: flex !important;
      align-items: center !important;
      width: 100% !important;
      box-sizing: border-box !important;
      background: transparent !important;
      cursor: pointer !important;
    }

    ytmusic-menu-popup-renderer yt-icon.icon {
      width: 17px !important;
      height: 17px !important;
      min-width: 17px !important;
      margin: 0 12px 0 0 !important;
      padding: 0 !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex-shrink: 0 !important;
      color: rgba(255, 255, 255, 0.78) !important;
    }

    ytmusic-menu-popup-renderer yt-formatted-string {
      font-size: 13px !important;
      line-height: 19px !important;
      font-weight: 400 !important;
      color: #f1f1f1 !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      flex: 1 1 auto !important;
      margin: 0 !important;
      padding: 0 !important;
    }

    ytmusic-menu-popup-renderer [hidden] {
      display: none !important;
    }

    ytmusic-popup-container,
    tp-yt-iron-dropdown {
      scrollbar-width: none !important;
      -ms-overflow-style: none !important;
    }

    ytmusic-popup-container::-webkit-scrollbar,
    tp-yt-iron-dropdown::-webkit-scrollbar {
      display: none !important;
      width: 0px !important;
      height: 0px !important;
    }

    /* === Allow Selecting Text in Song Lyrics === */
    .synced-lyrics-wrapper,
    .synced-lyrics-wrapper *,
    .text-lyrics,
    .text-lyrics *,
    .lyrics-line,
    .lyrics-line *,
    .synced-lyrics-vlist,
    .synced-lyrics-vlist *,
    ytmusic-description-shelf-renderer,
    ytmusic-description-shelf-renderer *,
    ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'],
    ytmusic-tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] *,
    #tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'],
    #tab-renderer[page-type='MUSIC_PAGE_TYPE_TRACK_LYRICS'] *,
    .description.ytmusic-description-shelf-renderer,
    .description.ytmusic-description-shelf-renderer * {
      -webkit-user-select: text !important;
      -moz-user-select: text !important;
      -ms-user-select: text !important;
      user-select: text !important;
      cursor: default !important;
    }


    ytmusic-player-bar #right-controls,
    [slot="player-bar"] #right-controls {
      margin-right: 0px !important;
      padding-right: 8px !important;
    }

    ytmusic-nav-bar {
      gap: 8px !important;
      box-sizing: border-box !important;
    }

    ytmusic-nav-bar #left-content,
    ytmusic-nav-bar .left-content {
      flex-shrink: 0 !important;
    }

    ytmusic-nav-bar .center-content,
    ytmusic-nav-bar #center-content {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      width: auto !important;
      position: relative !important;
      left: auto !important;
      transform: none !important;
      display: flex !important;
      align-items: center !important;
      justify-content: flex-start !important;
      padding-left: clamp(12px, 1.8vw, 24px) !important;
      padding-right: 12px !important;
      overflow: visible !important;
      box-sizing: border-box !important;
      z-index: 3 !important;
    }

    ytmusic-nav-bar #right-content,
    ytmusic-nav-bar .right-content {
      flex-shrink: 0 !important;
      min-width: 0 !important;
      width: auto !important;
      display: flex !important;
      align-items: center !important;
      justify-content: flex-end !important;
      gap: 4px !important;
      padding-right: clamp(10px, 1.5vw, 20px) !important;
      position: relative !important;
      z-index: 5 !important;
      box-sizing: border-box !important;
    }

    ytmusic-nav-bar #right-content #ytm-header-settings-btn {
      width: 36px !important;
      height: 36px !important;
      margin: 0 2px !important;
    }

    ytmusic-nav-bar #right-content #ytm-resume-header-btn {
      max-width: clamp(120px, 18vw, 210px) !important;
      margin-right: 2px !important;
    }

    ytmusic-nav-bar #right-content .ytm-spot-btn {
      padding: 5px 12px !important;
      font-size: 12.5px !important;
      margin-right: 2px !important;
      white-space: nowrap !important;
    }

    /* === Search Box: Bounded Flex Sizing So Open Search / Zoom Never Overlaps Header Controls === */
    ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view]),
    ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view])[opened],
    ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view])[opened_],
    ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view])[has-query],
    ytmusic-search-box:not([is-mobile-view]) {
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
      outline: none !important;
      border-radius: 8px !important;
      position: relative !important;
      left: auto !important;
      right: auto !important;
      top: auto !important;
      transform: none !important;
      min-width: 140px !important;
      max-width: min(520px, 100%) !important;
      width: 100% !important;
      flex: 1 1 auto !important;
      box-sizing: border-box !important;
      margin: 0 !important;
      z-index: 4 !important;
    }

    ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view]) #suggestion-list,
    ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view]) ytmusic-search-suggestions-section {
      max-width: calc(100% + 2px) !important;
      box-sizing: border-box !important;
    }

    ytmusic-search-box[is-mobile-view]:not([opened]):not([opened_]) {
      min-width: 0 !important;
      max-width: none !important;
      width: auto !important;
      flex: 0 0 auto !important;
    }

    @media (max-width: 1120px) {
      ytmusic-nav-bar .center-content,
      ytmusic-nav-bar #center-content {
        padding-left: 10px !important;
        padding-right: 8px !important;
      }
      ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view]),
      ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view])[opened],
      ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view])[opened_],
      ytmusic-nav-bar ytmusic-search-box:not([is-mobile-view])[has-query] {
        max-width: min(440px, 100%) !important;
      }
      ytmusic-nav-bar #right-content #ytm-resume-header-btn {
        max-width: 150px !important;
      }
    }

    @media (max-width: 960px) {
      ytmusic-nav-bar #right-content .ytm-spot-btn {
        padding: 4px 10px !important;
        font-size: 12px !important;
        margin-right: 2px !important;
      }
      ytmusic-nav-bar #right-content #ytm-header-settings-btn {
        width: 32px !important;
        height: 32px !important;
        margin: 0 1px !important;
      }
      ytmusic-nav-bar #right-content #ytm-resume-header-btn {
        max-width: 118px !important;
        padding: 0 5px 0 8px !important;
      }
    }

    /* High quality rendering for top-right user avatar & icons */
    ytmusic-settings-button img,
    ytmusic-settings-button yt-img-shadow img {
      image-rendering: -webkit-optimize-contrast !important;
      border-radius: 50% !important;
    }
  `;

  function installTitlebar() {
    if (document.getElementById("liebe-titlebar")) return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", installTitlebar, { once: true });
      return;
    }

    // 1. Injected CSS
    let style = document.getElementById("liebe-titlebar-style");
    if (!style) {
      style = document.createElement("style");
      style.id = "liebe-titlebar-style";
      style.textContent = css;
      (document.head || document.documentElement || document.body).appendChild(style);
    }

    // 2. High-quality Custom Smoothed Vector Titlebar
    const header = document.createElement("header");
    header.id = "liebe-titlebar";
    header.setAttribute("data-tauri-drag-region", "true");
    header.innerHTML = `
      <div class="titlebar-drag" data-tauri-drag-region="true">
        <div class="titlebar-logo-wrap">
          <svg viewBox="0 0 24 24" class="titlebar-logo">
            <circle cx="12" cy="12" r="10" fill="#ff0000"/>
            <polygon points="10,8 16,12 10,16" fill="#ffffff"/>
          </svg>
        </div>
        <span id="liebe-titlebar-title" class="titlebar-title">YouTube Music</span>
      </div>
      <div class="titlebar-controls" onmousedown="event.stopPropagation()">
        <button type="button" class="titlebar-btn" id="liebe-btn-reload" title="Перезагрузить" aria-label="Reload">
          <svg viewBox="0 0 14 14" width="14" height="14" class="tb-svg tb-reload-icon" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision">
            <path d="M11.8 7 A4.8 4.8 0 1 1 10.3 3.6"/>
            <polyline points="10.5 1.5 10.5 3.8 8.2 3.8"/>
          </svg>
        </button>
        <button type="button" class="titlebar-btn" id="liebe-btn-min" title="Свернуть" aria-label="Minimize">
          <svg viewBox="0 0 14 14" width="14" height="14" class="tb-svg" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" shape-rendering="geometricPrecision">
            <line x1="3" y1="7" x2="11" y2="7"/>
          </svg>
        </button>
        <button type="button" class="titlebar-btn" id="liebe-btn-max" title="Развернуть" aria-label="Maximize">
          <svg viewBox="0 0 14 14" width="14" height="14" class="tb-svg" id="liebe-max-icon" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision">
            <rect x="2.5" y="2.5" width="9" height="9" rx="2"/>
          </svg>
        </button>
        <button type="button" class="titlebar-btn titlebar-close" id="liebe-btn-close" title="Закрыть" aria-label="Close">
          <svg viewBox="0 0 14 14" width="14" height="14" class="tb-svg" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision">
            <line x1="3.2" y1="3.2" x2="10.8" y2="10.8"/>
            <line x1="10.8" y1="3.2" x2="3.2" y2="10.8"/>
          </svg>
        </button>
      </div>
    `;
    document.body.insertBefore(header, document.body.firstChild);

    const sendCmd = (cmd) => {
      const prev = document.title;
      document.title = "YTMCMD:" + cmd;
      setTimeout(() => {
        if (document.title === "YTMCMD:" + cmd) {
          document.title = prev;
        }
      }, 80);
    };

    const dragEl = header.querySelector(".titlebar-drag");
    if (dragEl) {
      dragEl.addEventListener("mousedown", (e) => {
        if (e.button === 0 && !e.target.closest("button, input, a, .titlebar-btn")) {
          sendCmd("drag");
        }
      });
      dragEl.addEventListener("dblclick", (e) => {
        if (!e.target.closest("button, input, a, .titlebar-btn")) {
          // Don't maximize/restore while the YTM player-page fullscreen view is open —
          // the cover art sits flush against the titlebar bottom edge and dblclicks there
          // propagate up to the drag region, causing an ugly window restore.
          const playerPageOpen = document.querySelector(
            "#layout[player-page-open], ytmusic-app-layout[player-page-open]"
          );
          if (!playerPageOpen) {
            sendCmd("maximize");
          }
        }
      });
    }

    // Swallow dblclick on the album cover / video in player-page-open mode so it
    // never reaches the titlebar drag region or triggers YTM's internal navigation/fullscreen.
    document.addEventListener(
      "dblclick",
      (e) => {
        const isPlayerOpen = document.querySelector(
          "#layout[player-page-open], ytmusic-app-layout[player-page-open]"
        );
        if (!isPlayerOpen) return;
        const coverTarget = e.target?.closest?.(
          "#song-image, #movie_player, #song-media-window, ytmusic-player-page #main-panel, " +
          "ytmusic-player-page ytmusic-player, #player.ytmusic-player-page"
        );
        if (coverTarget) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      },
      { capture: true }
    );

    // Block clicks and unmodified 'F' shortcut from entering YTM's fullscreen player mode.
    const FULLSCREEN_BTN_SELECTOR =
      "#song-media-window .fullscreen-button, ytmusic-player .fullscreen-button, #movie_player .ytp-fullscreen-button";
    const blockFullscreenTrigger = (e) => {
      const target = e?.target?.nodeType === 3 ? e.target.parentElement : e?.target;
      if (target?.closest?.(FULLSCREEN_BTN_SELECTOR)) {
        e.stopImmediatePropagation?.();
        e.stopPropagation?.();
        e.preventDefault?.();
      }
    };
    document.addEventListener("pointerdown", blockFullscreenTrigger, true);
    document.addEventListener("mousedown", blockFullscreenTrigger, true);
    document.addEventListener("click", blockFullscreenTrigger, true);
    document.addEventListener(
      "keydown",
      (e) => {
        if (!e || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        if (e.code !== "KeyF" && String(e.key || "").toLowerCase() !== "f") return;
        const target = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
        const tag = target?.tagName?.toUpperCase?.();
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target?.isContentEditable ||
          target?.closest?.("ytmusic-search-box, #ytm-settings-modal, #ytm-pm-dialog")
        ) {
          return;
        }
        e.stopImmediatePropagation?.();
        e.stopPropagation?.();
        e.preventDefault?.();
      },
      true
    );

    const btnReload = header.querySelector("#liebe-btn-reload");
    if (btnReload) {
      btnReload.addEventListener("click", (e) => {
        e.stopPropagation();
        const icon = btnReload.querySelector(".tb-reload-icon");
        if (icon) icon.classList.add("spinning");
        setTimeout(() => {
          window.location.reload();
        }, 220);
      });
    }

    const btnMin = header.querySelector("#liebe-btn-min");
    if (btnMin) btnMin.addEventListener("click", (e) => { e.stopPropagation(); sendCmd("minimize"); });

    const btnMax = header.querySelector("#liebe-btn-max");
    if (btnMax) btnMax.addEventListener("click", (e) => { e.stopPropagation(); sendCmd("maximize"); });

    const btnClose = header.querySelector("#liebe-btn-close");
    if (btnClose) btnClose.addEventListener("click", (e) => { e.stopPropagation(); sendCmd("close"); });

    const updateMaxIcon = () => {
      const isMax = window.innerWidth >= (screen.availWidth - 10) && window.innerHeight >= (screen.availHeight - 10);
      const icon = header.querySelector("#liebe-max-icon");
      if (!icon) return;
      if (isMax) {
        icon.innerHTML = `<path d="M4.5 3 V2 C4.5 1.4 5 1 5.6 1 H11.4 C12 1 12.5 1.4 12.5 2 V7.8 C12.5 8.4 12 9 11.4 9 H10.5"/><rect x="1.5" y="4.5" width="8" height="8" rx="1.8"/>`;
        header.querySelector("#liebe-btn-max")?.setAttribute("title", "Восстановить");
      } else {
        icon.innerHTML = `<rect x="2.5" y="2.5" width="9" height="9" rx="2"/>`;
        header.querySelector("#liebe-btn-max")?.setAttribute("title", "Развернуть");
      }
    };
    window.addEventListener("resize", updateMaxIcon);
    updateMaxIcon();
  }

  // === Dynamic Theme Color Extraction (CORS-safe with Blob fallback) ===
  let lastCoverSrc = "";
  const MAX_COLOR_CACHE = 8;
  const colorCache = new Map();
  function toTinyCoverUrl(src) {
    if (!src || typeof src !== "string") return src;
    try {
      if (/googleusercontent\.com|ggpht\.com/i.test(src)) {
        return src.replace(/=[ws]\d+(?:-h\d+)?[^/?#]*/i, "=w64-h64-l80-rj");
      }
      if (/i\.ytimg\.com\/vi\//i.test(src)) {
        return src.replace(/\/(?:maxresdefault|sddefault|hqdefault)\.(jpg|webp)/i, "/mqdefault.$1");
      }
    } catch {}
    return src;
  }
  function rememberColor(url, colors) {
    if (colorCache.size >= MAX_COLOR_CACHE) {
      const oldest = colorCache.keys().next().value;
      if (oldest) colorCache.delete(oldest);
    }
    colorCache.set(url, colors);
  }

  function processImageData(data) {
    const buckets = new Map();
    let totalR = 0, totalG = 0, totalB = 0, totalCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a < 128) continue;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum < 0.04 || lum > 0.96) continue;

      totalR += r; totalG += g; totalB += b; totalCount++;

      const qr = Math.floor(r / 24);
      const qg = Math.floor(g / 24);
      const qb = Math.floor(b / 24);
      const key = (qr << 10) | (qg << 5) | qb;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { r: 0, g: 0, b: 0, count: 0 };
        buckets.set(key, entry);
      }
      entry.r += r;
      entry.g += g;
      entry.b += b;
      entry.count++;
    }

    const chromatic = [];
    for (const entry of buckets.values()) {
      const r = Math.round(entry.r / entry.count);
      const g = Math.round(entry.g / entry.count);
      const b = Math.round(entry.b / entry.count);
      const maxV = Math.max(r, g, b);
      const minV = Math.min(r, g, b);
      const sat = maxV > 0 ? (maxV - minV) / maxV : 0;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (sat >= 0.15 && entry.count >= 3 && lum > 0.07 && lum < 0.93) {
        const lumBoost = 1.15 - Math.abs(lum - 0.48) * 0.7;
        const score = entry.count * (0.4 + sat * 3.2) * Math.max(0.3, lumBoost);
        chromatic.push({ r, g, b, sat, lum, count: entry.count, score });
      }
    }

    chromatic.sort((a, b) => b.score - a.score);

    if (chromatic.length === 0) {
      const avg = totalCount > 0 ? Math.round((totalR + totalG + totalB) / (3 * totalCount)) : 120;
      const base = Math.max(105, Math.min(165, avg));
      return {
        primary: { r: base, g: base + 2, b: base + 8 },
        secondary: { r: Math.max(85, base - 20), g: Math.max(88, base - 16), b: Math.max(95, base - 10) },
        isMono: true,
      };
    }

    const p = chromatic[0];
    let s = null;
    for (let i = 1; i < chromatic.length; i++) {
      const c = chromatic[i];
      const dist = Math.hypot(c.r - p.r, c.g - p.g, c.b - p.b);
      if (dist > 70 && c.score > p.score * 0.12) {
        s = c;
        break;
      }
    }
    if (!s) {
      s = {
        r: Math.max(20, Math.round(p.r * 0.72)),
        g: Math.max(20, Math.round(p.g * 0.72)),
        b: Math.max(20, Math.round(p.b * 0.72)),
      };
    }

    return {
      primary: { r: p.r, g: p.g, b: p.b },
      secondary: { r: s.r, g: s.g, b: s.b },
      isMono: false,
    };
  }

  function liftColor(rgb, minPeak, maxPeak) {
    const peak = Math.max(rgb.r, rgb.g, rgb.b, 1);
    let scale = 1;
    if (peak < minPeak) scale = minPeak / peak;
    else if (peak > maxPeak) scale = maxPeak / peak;
    return {
      r: Math.min(255, Math.round(rgb.r * scale)),
      g: Math.min(255, Math.round(rgb.g * scale)),
      b: Math.min(255, Math.round(rgb.b * scale)),
    };
  }

  function ensureGlowRgb(rgb, targetLum, whiteMixCap = 0.6) {
    const lifted = liftColor(rgb, 210, 255);
    const lum = (0.299 * lifted.r + 0.587 * lifted.g + 0.114 * lifted.b) / 255;
    let w = 0;
    if (lum < targetLum && lum < 0.99) {
      w = Math.min(whiteMixCap, (targetLum - lum) / (1 - lum));
    }
    return {
      r: Math.min(255, Math.round(lifted.r + (255 - lifted.r) * w)),
      g: Math.min(255, Math.round(lifted.g + (255 - lifted.g) * w)),
      b: Math.min(255, Math.round(lifted.b + (255 - lifted.b) * w)),
    };
  }

  let latestThemePayload = undefined;
  let lastSentThemeKey = "";

  function clampThemeByte(v) {
    const n = Math.round(Number(v) || 0);
    return Math.max(0, Math.min(255, n));
  }

  function normalizeThemeRgb(rgb) {
    if (!rgb || typeof rgb !== "object") return null;
    return {
      r: clampThemeByte(rgb.r),
      g: clampThemeByte(rgb.g),
      b: clampThemeByte(rgb.b),
    };
  }

  function normalizeThemePayload(palette) {
    if (!palette || !palette.primary) return null;
    const primary = normalizeThemeRgb(palette.primary);
    if (!primary) return null;
    const secondary = normalizeThemeRgb(palette.secondary) || primary;
    return {
      primary,
      secondary,
      isMono: Boolean(palette.isMono),
    };
  }

  function syncNativeTheme(palette) {
    if (palette !== undefined) {
      latestThemePayload = normalizeThemePayload(palette);
    }
    if (latestThemePayload === undefined) return;
    const setTheme = window.__ytmFeatures?.setTheme;
    if (typeof setTheme !== "function") return;
    const key = JSON.stringify(latestThemePayload);
    if (key === lastSentThemeKey) return;
    lastSentThemeKey = key;
    Promise.resolve(setTheme(latestThemePayload)).catch(() => {
      if (JSON.stringify(latestThemePayload) === key) {
        lastSentThemeKey = "";
      }
    });
  }

  let lastAppliedPaletteKey = "__unset__";

  function paletteCssKey(palette) {
    if (!palette || !palette.primary) return "null";
    const s = palette.secondary || palette.primary;
    return `${palette.isMono ? 1 : 0}:${palette.primary.r},${palette.primary.g},${palette.primary.b},${s.r},${s.g},${s.b}`;
  }

  function applyColors(palette) {
    syncNativeTheme(palette);
    const nextKey = paletteCssKey(palette);
    if (nextKey === lastAppliedPaletteKey) return;
    lastAppliedPaletteKey = nextKey;
    // Reuse the cover sample. Keep the control color light enough for a dark glyph.
    const accent = palette && !palette.isMono
      ? ensureGlowRgb(palette.primary, 0.70, 0.72)
      : { r: 199, g: 211, b: 227 };
    document.documentElement.style.setProperty("--track-accent", "rgb(" + [accent.r, accent.g, accent.b].join(", ") + ")");
    const root = document.documentElement;
    if (!palette) {
      root.style.setProperty("--theme-bg-dark", "#09090b");
      root.style.setProperty("--theme-tint", "#0f0f12");
      root.style.setProperty("--theme-tint-2", "#0b0b0d");
      root.style.setProperty("--theme-border", "rgba(255, 255, 255, 0.08)");
      root.style.setProperty("--theme-glow-1", "rgba(255, 255, 255, 0.05)");
      root.style.setProperty("--theme-glow-2", "rgba(200, 200, 210, 0.03)");
      root.style.setProperty("--theme-glow-3", "rgba(255, 255, 255, 0.02)");
      root.style.setProperty("--theme-ambient-dark", "#08080a");
      root.style.setProperty("--glow-color", "rgba(255, 255, 255, 0.50)");
      root.style.setProperty("--theme-lyrics-tint", "#ffffff");
      root.style.setProperty("--theme-lyrics-glow-core", "rgba(255, 255, 255, 0.42)");
      root.style.setProperty("--theme-lyrics-glow-outer", "rgba(210, 215, 225, 0.30)");
      root.style.setProperty("--theme-lyrics-glow-ambient", "rgba(170, 178, 195, 0.18)");
      root.style.setProperty("--theme-lyrics-backlight", "rgba(255, 255, 255, 0.0)");
      return;
    }

    if (palette.isMono) {
      const m = palette.primary;
      const bgDark = `rgb(${Math.round(m.r * 0.14)}, ${Math.round(m.g * 0.14)}, ${Math.round(m.b * 0.15)})`;
      const colorTint = `rgb(${Math.round(m.r * 0.24)}, ${Math.round(m.g * 0.24)}, ${Math.round(m.b * 0.26)})`;
      const colorTint2 = `rgb(${Math.round(m.r * 0.17)}, ${Math.round(m.g * 0.17)}, ${Math.round(m.b * 0.19)})`;
      const ambientDark = `rgb(${Math.round(m.r * 0.12)}, ${Math.round(m.g * 0.12)}, ${Math.round(m.b * 0.13)})`;

      root.style.setProperty("--theme-bg-dark", bgDark);
      root.style.setProperty("--theme-tint", colorTint);
      root.style.setProperty("--theme-tint-2", colorTint2);
      root.style.setProperty("--theme-border", `rgba(${m.r}, ${m.g}, ${m.b}, 0.26)`);
      root.style.setProperty("--theme-glow-1", `rgba(${m.r + 45}, ${m.g + 45}, ${m.b + 48}, 0.30)`);
      root.style.setProperty("--theme-glow-2", `rgba(${m.r + 20}, ${m.g + 22}, ${m.b + 26}, 0.22)`);
      root.style.setProperty("--theme-glow-3", `rgba(${m.r + 35}, ${m.g + 35}, ${m.b + 40}, 0.16)`);
      root.style.setProperty("--theme-ambient-dark", ambientDark);
      root.style.setProperty("--glow-color", "rgba(235, 240, 248, 0.56)");
      root.style.setProperty("--theme-lyrics-tint", "#ffffff");
      root.style.setProperty("--theme-lyrics-glow-core", "rgba(255, 255, 255, 0.46)");
      root.style.setProperty("--theme-lyrics-glow-outer", "rgba(215, 224, 238, 0.38)");
      root.style.setProperty("--theme-lyrics-glow-ambient", "rgba(180, 192, 212, 0.22)");
      root.style.setProperty("--theme-lyrics-backlight", "rgba(225, 232, 245, 0.0)");
      return;
    }

    const p = liftColor(palette.primary, 130, 235);
    const s = liftColor(palette.secondary || palette.primary, 115, 220);

    const bgDark = `rgb(${Math.max(12, Math.round(p.r * 0.14))}, ${Math.max(12, Math.round(p.g * 0.14))}, ${Math.max(12, Math.round(p.b * 0.14))})`;
    const colorTint = `rgb(${Math.max(20, Math.round(p.r * 0.28))}, ${Math.max(18, Math.round(p.g * 0.28))}, ${Math.max(20, Math.round(p.b * 0.28))})`;
    const colorTint2 = `rgb(${Math.max(15, Math.round(s.r * 0.22))}, ${Math.max(14, Math.round(s.g * 0.22))}, ${Math.max(16, Math.round(s.b * 0.22))})`;
    const ambientDark = `rgb(${Math.max(10, Math.round((p.r * 0.5 + s.r * 0.5) * 0.14))}, ${Math.max(10, Math.round((p.g * 0.5 + s.g * 0.5) * 0.14))}, ${Math.max(12, Math.round((p.b * 0.5 + s.b * 0.5) * 0.14))})`;

    const border = `rgba(${p.r}, ${p.g}, ${p.b}, 0.36)`;
    const glow1 = `rgba(${p.r}, ${p.g}, ${p.b}, 0.52)`;
    const glow2 = `rgba(${s.r}, ${s.g}, ${s.b}, 0.42)`;
    const glow3 = `rgba(${Math.round((p.r + s.r) / 2)}, ${Math.round((p.g + s.g) / 2)}, ${Math.round((p.b + s.b) / 2)}, 0.26)`;

    const coreRgb = ensureGlowRgb(p, 0.62, 0.42);
    const outerRgb = ensureGlowRgb(p, 0.36, 0.16);
    const ambRgb = ensureGlowRgb(s, 0.34, 0.14);
    const textTint = {
      r: Math.min(255, Math.round(255 * 0.92 + coreRgb.r * 0.08)),
      g: Math.min(255, Math.round(255 * 0.92 + coreRgb.g * 0.08)),
      b: Math.min(255, Math.round(255 * 0.92 + coreRgb.b * 0.08)),
    };

    root.style.setProperty("--theme-bg-dark", bgDark);
    root.style.setProperty("--theme-tint", colorTint);
    root.style.setProperty("--theme-tint-2", colorTint2);
    root.style.setProperty("--theme-border", border);
    root.style.setProperty("--theme-glow-1", glow1);
    root.style.setProperty("--theme-glow-2", glow2);
    root.style.setProperty("--theme-glow-3", glow3);
    root.style.setProperty("--theme-ambient-dark", ambientDark);
    root.style.setProperty("--glow-color", `rgba(${coreRgb.r}, ${coreRgb.g}, ${coreRgb.b}, 0.60)`);
    root.style.setProperty("--theme-lyrics-tint", `rgb(${textTint.r}, ${textTint.g}, ${textTint.b})`);
    root.style.setProperty("--theme-lyrics-glow-core", `rgba(${coreRgb.r}, ${coreRgb.g}, ${coreRgb.b}, 0.52)`);
    root.style.setProperty("--theme-lyrics-glow-outer", `rgba(${outerRgb.r}, ${outerRgb.g}, ${outerRgb.b}, 0.58)`);
    root.style.setProperty("--theme-lyrics-glow-ambient", `rgba(${ambRgb.r}, ${ambRgb.g}, ${ambRgb.b}, 0.34)`);
    root.style.setProperty("--theme-lyrics-backlight", `rgba(${outerRgb.r}, ${outerRgb.g}, ${outerRgb.b}, 0.0)`);
  }

  let colorCanvas = null;
  let colorCtx = null;
  function sampleImageData32(image) {
    if (!colorCanvas) {
      colorCanvas = document.createElement("canvas");
      colorCanvas.width = 32;
      colorCanvas.height = 32;
      colorCtx = colorCanvas.getContext("2d", { willReadFrequently: true });
    }
    if (!colorCtx) return null;
    colorCtx.clearRect(0, 0, 32, 32);
    colorCtx.drawImage(image, 0, 0, 32, 32);
    return colorCtx.getImageData(0, 0, 32, 32).data;
  }

  function extractAndApplyColor(url) {
    if (!url) {
      applyColors(null);
      return;
    }
    const sampleUrl = toTinyCoverUrl(url);
    const cacheKey = sampleUrl || url;
    if (colorCache.has(cacheKey)) {
      if (url === lastCoverSrc) applyColors(colorCache.get(cacheKey));
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    let done = false;
    const clearHandlers = () => {
      img.onload = null;
      img.onerror = null;
    };
    img.onload = () => {
      if (done) return;
      done = true;
      try {
        const data = sampleImageData32(img);
        clearHandlers();
        if (!data) throw new Error("no ctx");
        const colors = processImageData(data);
        rememberColor(cacheKey, colors);
        if (url === lastCoverSrc) applyColors(colors);
      } catch {
        clearHandlers();
        fetchColorFromBlob(url, sampleUrl, cacheKey);
      }
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      clearHandlers();
      fetchColorFromBlob(url, sampleUrl, cacheKey);
    };
    img.src = sampleUrl;
  }

  function fetchColorFromBlob(sourceUrl, sampleUrl = sourceUrl, cacheKey = sampleUrl) {
    fetch(sampleUrl, { mode: "cors" })
      .then((r) => r.blob())
      .then((blob) => {
        const blobUrl = URL.createObjectURL(blob);
        const bImg = new Image();
        const cleanup = () => {
          URL.revokeObjectURL(blobUrl);
          bImg.onload = null;
          bImg.onerror = null;
        };
        bImg.onload = () => {
          try {
            const data = sampleImageData32(bImg);
            cleanup();
            if (!data) throw new Error("no ctx");
            const colors = processImageData(data);
            rememberColor(cacheKey, colors);
            if (sourceUrl === lastCoverSrc) applyColors(colors);
          } catch {
            cleanup();
            if (sourceUrl === lastCoverSrc) applyColors(null);
          }
        };
        bImg.onerror = () => {
          cleanup();
          if (sourceUrl === lastCoverSrc) applyColors(null);
        };
        bImg.src = blobUrl;
      })
      .catch(() => {
        if (sourceUrl === lastCoverSrc) applyColors(null);
      });
  }

  function resolveCoverUrl(explicitCoverUrl) {
    const isHidden = typeof document !== "undefined" && Boolean(document.hidden);
    if (!isHidden) {
      const songImg = document.querySelector("#song-image yt-img-shadow > img[src], #song-image img[src]");
      if (songImg && songImg.src && !songImg.src.startsWith("data:")) {
        return songImg.src;
      }
      const barImg = document.querySelector("ytmusic-player-bar .image.ytmusic-player-bar img[src], ytmusic-player-bar img[src], [slot='player-bar'] img[src], ytmusic-miniplayer img[src]");
      if (barImg && barImg.src && !barImg.src.startsWith("data:")) {
        return barImg.src;
      }
    } else if (typeof explicitCoverUrl === "string" && explicitCoverUrl && !explicitCoverUrl.startsWith("data:")) {
      return explicitCoverUrl;
    }

    const art = navigator.mediaSession?.metadata?.artwork;
    if (Array.isArray(art) && art.length > 0) {
      const mediaSrc = art[art.length - 1]?.src || art[0]?.src || "";
      if (mediaSrc && !mediaSrc.startsWith("data:")) return mediaSrc;
    }

    if (typeof explicitCoverUrl === "string" && explicitCoverUrl && !explicitCoverUrl.startsWith("data:")) {
      return explicitCoverUrl;
    }
    return "";
  }

  function syncTrackTheme(explicitCoverUrl) {
    syncNativeTheme();
    const coverUrl = resolveCoverUrl(explicitCoverUrl);
    if (coverUrl && coverUrl !== lastCoverSrc) {
      lastCoverSrc = coverUrl;
      extractAndApplyColor(coverUrl);
    } else if (!coverUrl && lastCoverSrc) {
      lastCoverSrc = "";
      applyColors(null);
    }
  }

  let cachedTitleEl = null;

  function syncState(skipTheme = false) {
    installTitlebar();
    if (typeof document !== "undefined" && document.hidden) return;

    // 1. Sync Title for Titlebar and Windows Taskbar
    let trackTitle = "";
    if (navigator.mediaSession && navigator.mediaSession.metadata) {
      const meta = navigator.mediaSession.metadata;
      if (meta.title) {
        trackTitle = meta.artist ? `${meta.title} • ${meta.artist}` : meta.title;
      }
    }
    if (!trackTitle && document.title && !document.title.startsWith("YTM") && document.title !== "YouTube Music") {
      trackTitle = document.title;
    }
    const nextHeaderTitle = trackTitle ? `${trackTitle} — YouTube Music` : "YouTube Music";
    if (!cachedTitleEl || cachedTitleEl.isConnected === false) {
      cachedTitleEl = document.getElementById("liebe-titlebar-title");
    }
    const titleEl = cachedTitleEl;
    if (titleEl && titleEl.textContent !== nextHeaderTitle) {
      titleEl.textContent = nextHeaderTitle;
    }
    const desiredWindowTitle = `${trackTitle} - YouTube Music`;
    if (
      trackTitle &&
      !document.title.startsWith("YTM") &&
      document.title !== desiredWindowTitle
    ) {
      document.title = desiredWindowTitle;
    }

    // 2. Sync Color (prefer currently rendered cover images, fall back to mediaSession)
    if (!skipTheme) {
      syncTrackTheme();
    }
  }

  // === Menu Three-Dots Toggle Fix: clicking the same ⋮ button closes instead of re-opening ===
  let activeMenuTrigger = null;
  let suppressedMenuTrigger = null;
  let suppressedMenuUntil = 0;

  function findMenuTrigger(event) {
    const path = typeof event?.composedPath === "function" ? event.composedPath() : null;
    const nodes = path && path.length ? path : [event?.target];
    for (const node of nodes) {
      if (!node || typeof node.tagName !== "string") continue;
      const tag = node.tagName.toLowerCase();
      if (tag === "ytmusic-menu-renderer") return node;
      if ((tag === "yt-icon-button" || tag === "button" || tag === "tp-yt-paper-icon-button") && node.closest?.("ytmusic-menu-renderer")) {
        return node.closest("ytmusic-menu-renderer");
      }
      if (
        node.classList?.contains?.("dropdown-trigger") ||
        node.getAttribute?.("aria-haspopup") === "true" ||
        node.getAttribute?.("aria-haspopup") === "menu"
      ) {
        return node;
      }
    }
    return null;
  }

  function findOpenMenuDropdown() {
    const dropdowns = document.querySelectorAll?.("ytmusic-popup-container tp-yt-iron-dropdown");
    if (!dropdowns || !dropdowns.length) return null;
    for (const dropdown of dropdowns) {
      if (!dropdown.querySelector?.("ytmusic-menu-popup-renderer")) continue;
      const isOpened =
        dropdown.opened === true ||
        dropdown.hasAttribute?.("opened");
      if (!isOpened) continue;
      if (dropdown.getAttribute?.("aria-hidden") === "true") continue;
      if (dropdown.style?.display === "none") continue;
      return dropdown;
    }
    return null;
  }

  function triggersMatch(left, right) {
    if (!left || !right) return false;
    if (left === right) return true;
    if (left.contains?.(right) || right.contains?.(left)) return true;
    const leftMenu = left.closest?.("ytmusic-menu-renderer");
    const rightMenu = right.closest?.("ytmusic-menu-renderer");
    return Boolean(leftMenu && rightMenu && leftMenu === rightMenu);
  }

  function isSameOpenTrigger(trigger, dropdown) {
    if (!trigger || !dropdown) return false;
    const posTarget = dropdown.positionTarget;
    if (posTarget) {
      return triggersMatch(trigger, posTarget);
    }
    return triggersMatch(trigger, activeMenuTrigger);
  }

  function closeMenuDropdown(dropdown) {
    if (!dropdown) return;
    if (typeof dropdown.close === "function") {
      dropdown.close();
    } else if ("opened" in dropdown) {
      dropdown.opened = false;
    }
    dropdown.removeAttribute?.("opened");
    activeMenuTrigger = null;
  }

  function swallowEvent(event) {
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    event.stopPropagation?.();
  }

  function installMenuToggleFix() {
    if (window.__ytmMenuToggleInstalled) return;
    window.__ytmMenuToggleInstalled = true;

    const onPointerDownCapture = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      const trigger = findMenuTrigger(event);
      if (!trigger) {
        if (!event.target?.closest?.("ytmusic-menu-popup-renderer")) {
          activeMenuTrigger = null;
        }
        return;
      }

      if (
        event.type === "mousedown" &&
        suppressedMenuTrigger &&
        Date.now() <= suppressedMenuUntil &&
        triggersMatch(trigger, suppressedMenuTrigger)
      ) {
        swallowEvent(event);
        return;
      }

      const openDropdown = findOpenMenuDropdown();
      if (openDropdown && isSameOpenTrigger(trigger, openDropdown)) {
        suppressedMenuTrigger = trigger;
        suppressedMenuUntil = Date.now() + 800;
        closeMenuDropdown(openDropdown);
        swallowEvent(event);
        return;
      }

      suppressedMenuTrigger = null;
      suppressedMenuUntil = 0;
      if (!openDropdown) {
        activeMenuTrigger = trigger;
      }
    };

    const onReleaseOrClickCapture = (event) => {
      const trigger = findMenuTrigger(event);
      if (!trigger) return;

      if (
        suppressedMenuTrigger &&
        Date.now() <= suppressedMenuUntil &&
        triggersMatch(trigger, suppressedMenuTrigger)
      ) {
        swallowEvent(event);
        if (event.type === "click") {
          suppressedMenuTrigger = null;
          suppressedMenuUntil = 0;
        }
        return;
      }

      if (event.type === "click") {
        const openDropdown = findOpenMenuDropdown();
        if (openDropdown && isSameOpenTrigger(trigger, openDropdown)) {
          closeMenuDropdown(openDropdown);
          swallowEvent(event);
          return;
        }
        activeMenuTrigger = trigger;
      }
    };

    window.addEventListener("pointerdown", onPointerDownCapture, true);
    window.addEventListener("mousedown", onPointerDownCapture, true);
    window.addEventListener("pointerup", onReleaseOrClickCapture, true);
    window.addEventListener("mouseup", onReleaseOrClickCapture, true);
    window.addEventListener("click", onReleaseOrClickCapture, true);
  }
  installMenuToggleFix();

  // === Menu Viewport Clamp: keep 3-dots popup below titlebar & fully inside viewport ===
  let isClampingMenu = false;
  let menuClampRaf = 0;
  let menuClampTimer = 0;

  function clampMenuDropdownViewport(dropdown) {
    if (!dropdown || isClampingMenu) return false;
    const isOpened = dropdown.opened === true || dropdown.hasAttribute?.("opened");
    if (!isOpened) return false;
    if (dropdown.getAttribute?.("aria-hidden") === "true") return false;
    if (dropdown.style?.display === "none") return false;

    const menu = dropdown.querySelector?.("ytmusic-menu-popup-renderer");
    if (!menu) return false;

    const vwWidth = Number(window.innerWidth) || 0;
    const vwHeight = Number(window.innerHeight) || 0;
    if (vwWidth <= 0 || vwHeight <= 0) return false;

    const tb = document.getElementById?.("liebe-titlebar");
    const tbRect = tb?.getBoundingClientRect?.();
    const rawZoom = Number(window.__ytmFeatures?.config?.zoom ?? 1);
    const zoom = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
    const fallbackTbBottom = TITLEBAR_HEIGHT / zoom;
    const tbBottom = tbRect && Number.isFinite(tbRect.bottom) && tbRect.height > 0
      ? tbRect.bottom
      : fallbackTbBottom;

    const minTop = Math.ceil(tbBottom + 8);
    const maxBottom = Math.floor(vwHeight - 10);
    const maxAvailHeight = Math.max(140, maxBottom - minTop);
    const sideMargin = 8;

    isClampingMenu = true;
    try {
      const prevTransition = dropdown.style.transition || "";
      dropdown.style.transition = "none";

      // Lift Polymer's tight bottom-edge cap temporarily so we can measure true menu height
      menu.style.maxHeight = `${maxAvailHeight}px`;
      menu.style.overflowY = "auto";
      dropdown.style.maxHeight = `${maxAvailHeight}px`;

      const ddRect = dropdown.getBoundingClientRect?.();
      const menuRect = menu.getBoundingClientRect?.();
      if (!ddRect || !menuRect) {
        dropdown.style.transition = prevTransition;
        return false;
      }

      const contentHeight = Number(menu.scrollHeight) > 0 ? Number(menu.scrollHeight) + 2 : 0;
      const naturalHeight = Math.min(
        maxAvailHeight,
        Math.max(Math.ceil(menuRect.height || 0), Math.ceil(contentHeight))
      );
      const naturalWidth = Math.ceil(Math.max(ddRect.width || 0, menuRect.width || 0));

      let nextTop = Number.isFinite(ddRect.top) ? ddRect.top : minTop;
      if (naturalHeight > 0 && nextTop + naturalHeight > maxBottom) {
        nextTop = maxBottom - naturalHeight;
      }
      if (nextTop < minTop) {
        nextTop = minTop;
      }
      nextTop = Math.round(nextTop);

      let nextLeft = Number.isFinite(ddRect.left) ? ddRect.left : sideMargin;
      if (naturalWidth > 0 && nextLeft + naturalWidth > vwWidth - sideMargin) {
        nextLeft = vwWidth - sideMargin - naturalWidth;
      }
      if (nextLeft < sideMargin) {
        nextLeft = sideMargin;
      }
      nextLeft = Math.round(nextLeft);

      if (!Number.isFinite(ddRect.top) || Math.abs(nextTop - ddRect.top) >= 1) {
        dropdown.style.top = `${nextTop}px`;
        if (dropdown.style.bottom && dropdown.style.bottom !== "auto") {
          dropdown.style.bottom = "auto";
        }
      }
      if (!Number.isFinite(ddRect.left) || Math.abs(nextLeft - ddRect.left) >= 1) {
        dropdown.style.left = `${nextLeft}px`;
        if (dropdown.style.right && dropdown.style.right !== "auto") {
          dropdown.style.right = "auto";
        }
      }

      const finalMaxHeight = Math.max(140, maxBottom - nextTop);
      menu.style.maxHeight = `${finalMaxHeight}px`;
      dropdown.style.maxHeight = `${finalMaxHeight}px`;
      dropdown.style.transition = prevTransition;
      return true;
    } finally {
      isClampingMenu = false;
    }
  }

  function clampAllOpenMenus() {
    const dropdowns = document.querySelectorAll?.("ytmusic-popup-container tp-yt-iron-dropdown");
    if (!dropdowns || !dropdowns.length) return;
    for (const dropdown of dropdowns) {
      clampMenuDropdownViewport(dropdown);
    }
  }

  function scheduleMenuViewportClamp(withFollowup = false) {
    if (menuClampRaf || typeof requestAnimationFrame !== "function") {
      if (typeof requestAnimationFrame !== "function") clampAllOpenMenus();
    } else {
      menuClampRaf = requestAnimationFrame(() => {
        menuClampRaf = 0;
        clampAllOpenMenus();
      });
    }
    if (withFollowup) {
      if (menuClampTimer && typeof clearTimeout === "function") clearTimeout(menuClampTimer);
      if (typeof setTimeout === "function") {
        menuClampTimer = setTimeout(() => {
          menuClampTimer = 0;
          clampAllOpenMenus();
        }, 45);
      }
    }
  }

  function installMenuViewportClamp() {
    window.__ytmClampMenuDropdown = clampMenuDropdownViewport;
    if (window.__ytmMenuViewportClampInstalled) return;
    window.__ytmMenuViewportClampInstalled = true;

    let attachedPopup = null;
    let popupObserver = null;
    let bootObserver = null;

    const attachToPopup = (popup) => {
      if (!popup || attachedPopup === popup || typeof MutationObserver !== "function") return;
      attachedPopup = popup;
      popupObserver?.disconnect?.();
      popupObserver = new MutationObserver((mutations) => {
        if (isClampingMenu) return;
        let relevant = false;
        let openedNow = false;
        for (const m of mutations) {
          const t = m.target;
          if (!t?.closest?.("tp-yt-iron-dropdown") && t?.tagName !== "YTMUSIC-POPUP-CONTAINER") continue;
          relevant = true;
          if (m.type === "attributes" && m.attributeName === "opened") openedNow = true;
          if (m.type === "childList") openedNow = true;
        }
        if (relevant) scheduleMenuViewportClamp(openedNow);
      });
      popupObserver.observe(popup, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["opened", "style"],
      });
    };

    const ensurePopupObserver = () => {
      const popup = document.querySelector?.("ytmusic-popup-container");
      if (popup) {
        attachToPopup(popup);
        bootObserver?.disconnect?.();
        bootObserver = null;
        return true;
      }
      return false;
    };

    let bootTarget = null;
    let bootSubtree = false;

    const observePopupBoot = () => {
      if (ensurePopupObserver() || typeof MutationObserver !== "function") return;
      const appRoot = document.querySelector?.("ytmusic-app");
      const nextTarget = appRoot || document.body || document.documentElement;
      const nextSubtree = !appRoot;
      if (!nextTarget || (bootTarget === nextTarget && bootSubtree === nextSubtree)) return;
      bootTarget = nextTarget;
      bootSubtree = nextSubtree;
      if (!bootObserver) {
        bootObserver = new MutationObserver(() => {
          if (!ensurePopupObserver()) observePopupBoot();
        });
      } else {
        bootObserver.disconnect?.();
      }
      bootObserver.observe(nextTarget, { childList: true, subtree: nextSubtree });
    };

    observePopupBoot();

    window.addEventListener("resize", () => scheduleMenuViewportClamp(false));
    document.addEventListener("yt-navigate-finish", ensurePopupObserver, true);
    document.addEventListener("DOMContentLoaded", () => {
      if (!ensurePopupObserver()) observePopupBoot();
      scheduleMenuViewportClamp(false);
    }, { once: true });
  }
  installMenuViewportClamp();

  // === Queue Steering Chips: soft overflow edge fade + chevron scroll arrows + wheel scroll ===
  let isSyncingChips = false;
  let chipsSyncRaf = 0;

  function setChipButtonHidden(btn, hidden) {
    if (!btn) return;
    const nextHidden = Boolean(hidden);
    if (Boolean(btn.hidden) === nextHidden && btn.hasAttribute?.("hidden") === nextHidden) {
      return;
    }
    btn.hidden = nextHidden;
    if (nextHidden) btn.setAttribute?.("hidden", "");
    else btn.removeAttribute?.("hidden");
  }

  function scrollFilterPage(container, direction) {
    // YouTube can replace the strip without replacing the surrounding controls.
    const chips = container.querySelector("#chips");
    if (!chips) return;
    const width = Number(chips.clientWidth) || 260;
    const current = Number(chips.scrollLeft) || 0;
    const end = Math.max(0, chips.scrollWidth - width);
    const page = Math.max(150, Math.round(width * .7));
    let target = current + direction * page;
    // Align to a whole chip. Read geometry only on click, never during scrolling.
    const strip = chips.getBoundingClientRect?.();
    if (strip) {
      let distance = Infinity;
      const goal = target;
      for (const child of chips.children || []) {
        const rect = child.getBoundingClientRect?.();
        if (!rect?.width) continue;
        const offset = current + rect.left - strip.left - 2;
        if (direction * (offset - current) < 3 || Math.abs(offset - goal) >= distance) continue;
        target = offset;
        distance = Math.abs(target - goal);
      }
    }
    const left = Math.max(0, Math.min(end, target));
    if (typeof chips.scrollTo === "function") {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      chips.scrollTo({ left, behavior: reduced ? "instant" : "smooth" });
    } else {
      chips.scrollLeft = left;
      syncSteeringChips(container);
    }
  }

  function makeChipNavButton(direction, container) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ytm-chips-nav ${direction < 0 ? "ytm-chips-prev" : "ytm-chips-next"}`;
    btn.setAttribute("aria-label", direction < 0 ? "Предыдущие фильтры" : "Следующие фильтры");
    btn.innerHTML = direction < 0
      ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>'
      : '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
    btn.addEventListener("mousedown", (event) => event.preventDefault?.());
    btn.addEventListener("click", (event) => {
      event.preventDefault?.();
      event.stopPropagation?.();
      if (event.detail !== 0) btn.blur?.();
      scrollFilterPage(container, direction);
    });
    setChipButtonHidden(btn, true);
    return btn;
  }

  function syncSteeringChips(targetContainer) {
    if (isSyncingChips) return false;
    const container =
      targetContainer ||
      document.querySelector?.("ytmusic-player-page ytmusic-chip-cloud-renderer#steering-chips") ||
      document.querySelector?.("ytmusic-chip-cloud-renderer#steering-chips");
    if (!container) return false;
    const chips = container.querySelector?.("#chips");
    if (!chips) return false;

    isSyncingChips = true;
    try {
      let prevBtn = container.querySelector?.(".ytm-chips-prev");
      let nextBtn = container.querySelector?.(".ytm-chips-next");
      if (!prevBtn && typeof container.appendChild === "function") {
        prevBtn = makeChipNavButton(-1, container);
        container.appendChild(prevBtn);
      }
      if (!nextBtn && typeof container.appendChild === "function") {
        nextBtn = makeChipNavButton(1, container);
        container.appendChild(nextBtn);
      }

      if (!chips.__ytmChipsBound && typeof chips.addEventListener === "function") {
        chips.__ytmChipsBound = true;
        chips.addEventListener("scroll", () => scheduleSteeringChipsSync(), { passive: true });
        chips.addEventListener("wheel", (e) => {
          const maxScroll = Math.max(0, (Number(chips.scrollWidth) || 0) - (Number(chips.clientWidth) || 0));
          if (maxScroll <= 4) return;
          const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
          if (!delta) return;
          const cur = Number(chips.scrollLeft) || 0;
          if ((delta > 0 && cur < maxScroll - 1) || (delta < 0 && cur > 1)) {
            e.preventDefault?.();
            chips.scrollLeft = Math.max(0, Math.min(maxScroll, cur + delta));
            scheduleSteeringChipsSync();
          }
        }, { passive: false });
      }

      const maxScroll = Math.max(0, (Number(chips.scrollWidth) || 0) - (Number(chips.clientWidth) || 0));
      const curLeft = Math.max(0, Number(chips.scrollLeft) || 0);
      // Compare to the full available row so the gutters release after a resize.
      const fullWidth = container.clientWidth || chips.clientWidth;
      const overflow = chips.scrollWidth > fullWidth + 1;
      const canLeft = overflow && curLeft > 1;
      const canRight = overflow && curLeft < maxScroll - 1;
      const nextFade = canLeft && canRight ? "both" : canLeft ? "left" : canRight ? "right" : null;
      const prevFade = chips.getAttribute?.("data-ytm-chip-fade") ?? null;

      if (prevFade !== nextFade) {
        if (nextFade) chips.setAttribute?.("data-ytm-chip-fade", nextFade);
        else chips.removeAttribute?.("data-ytm-chip-fade");
      }

      setChipButtonHidden(prevBtn, !canLeft);
      setChipButtonHidden(nextBtn, !canRight);
      return true;
    } finally {
      isSyncingChips = false;
    }
  }

  function scheduleSteeringChipsSync() {
    if (typeof document !== "undefined" && document.hidden) return;
    if (chipsSyncRaf || typeof requestAnimationFrame !== "function") {
      if (typeof requestAnimationFrame !== "function") syncSteeringChips();
      return;
    }
    chipsSyncRaf = requestAnimationFrame(() => {
      chipsSyncRaf = 0;
      syncSteeringChips();
    });
  }

  function installSteeringChipsEnhancer() {
    window.__ytmSyncSteeringChips = syncSteeringChips;
    if (window.__ytmSteeringChipsInstalled) return;
    window.__ytmSteeringChipsInstalled = true;

    let observedSidePanel = null;
    let observedSteeringContainer = null;
    let observedChipsStrip = null;
    let sideObserver = null;
    let chipsResizeObserver = null;
    let bootObserver = null;

    const attachSteeringChips = (container) => {
      if (!container) return false;
      const chips = container.querySelector?.("#chips");
      if (
        observedSteeringContainer === container &&
        observedChipsStrip === (chips || null) &&
        observedChipsStrip?.isConnected !== false
      ) {
        return true;
      }
      observedSteeringContainer = container;
      observedChipsStrip = chips || null;
      sideObserver?.disconnect?.();
      if (typeof MutationObserver === "function") {
        sideObserver = new MutationObserver(() => {
          if (!isSyncingChips) scheduleSteeringChipsSync();
        });
        sideObserver.observe(chips || container, { childList: true, subtree: false });
      }
      chipsResizeObserver?.disconnect?.();
      if (chips && typeof ResizeObserver === "function") {
        chipsResizeObserver = new ResizeObserver(() => {
          if (!isSyncingChips) scheduleSteeringChipsSync();
        });
        chipsResizeObserver.observe(chips);
      }
      scheduleSteeringChipsSync();
      return true;
    };

    const attachSidePanel = (sidePanel) => {
      if (!sidePanel) return;
      const steering =
        sidePanel.querySelector?.("ytmusic-chip-cloud-renderer#steering-chips") ||
        document.querySelector?.("ytmusic-player-page ytmusic-chip-cloud-renderer#steering-chips");
      if (steering && attachSteeringChips(steering)) {
        observedSidePanel = sidePanel;
        return;
      }
      if (observedSidePanel === sidePanel || typeof MutationObserver !== "function") return;
      observedSidePanel = sidePanel;
      sideObserver?.disconnect?.();
      sideObserver = new MutationObserver(() => {
        const nextSteering =
          sidePanel.querySelector?.("ytmusic-chip-cloud-renderer#steering-chips") ||
          document.querySelector?.("ytmusic-player-page ytmusic-chip-cloud-renderer#steering-chips");
        if (nextSteering) {
          attachSteeringChips(nextSteering);
        } else if (!isSyncingChips) {
          scheduleSteeringChipsSync();
        }
      });
      // Only watch direct structural mutations until #steering-chips mounts; never observe lyrics/queue ticks
      sideObserver.observe(sidePanel, { childList: true, subtree: false });
      scheduleSteeringChipsSync();
    };

    const ensureSidePanelObserver = () => {
      const sidePanel =
        document.querySelector?.("ytmusic-player-page #side-panel") ||
        document.querySelector?.("#side-panel.side-panel.ytmusic-player-page");
      if (sidePanel) {
        attachSidePanel(sidePanel);
        bootObserver?.disconnect?.();
        bootObserver = null;
        return true;
      }
      return false;
    };

    let bootTarget = null;
    let bootSubtree = false;

    const observeSidePanelBoot = () => {
      if (ensureSidePanelObserver() || typeof MutationObserver !== "function") return;
      const playerPage = document.querySelector?.("ytmusic-player-page");
      const appRoot = playerPage ? null : document.querySelector?.("ytmusic-app");
      const nextTarget = playerPage || appRoot || document.body || document.documentElement;
      const nextSubtree = Boolean(playerPage) || !appRoot;
      if (!nextTarget || (bootTarget === nextTarget && bootSubtree === nextSubtree)) return;
      bootTarget = nextTarget;
      bootSubtree = nextSubtree;
      if (!bootObserver) {
        bootObserver = new MutationObserver(() => {
          if (!ensureSidePanelObserver()) observeSidePanelBoot();
        });
      } else {
        bootObserver.disconnect?.();
      }
      bootObserver.observe(nextTarget, { childList: true, subtree: nextSubtree });
    };

    observeSidePanelBoot();

    window.addEventListener("resize", scheduleSteeringChipsSync);
    window.addEventListener("ytm-track-change", () => {
      if (!observedChipsStrip?.isConnected && !ensureSidePanelObserver()) observeSidePanelBoot();
      if (typeof setTimeout === "function") setTimeout(scheduleSteeringChipsSync, 140);
      scheduleSteeringChipsSync();
    });
    document.addEventListener("yt-navigate-finish", () => {
      if (!observedChipsStrip?.isConnected && !ensureSidePanelObserver()) observeSidePanelBoot();
      scheduleSteeringChipsSync();
    }, true);
    document.addEventListener("DOMContentLoaded", () => {
      if (!ensureSidePanelObserver()) observeSidePanelBoot();
      scheduleSteeringChipsSync();
    }, { once: true });
  }
  installSteeringChipsEnhancer();

  let syncTimer = 0;
  const startSyncTimer = () => {
    if (syncTimer) return;
    if (typeof document !== "undefined" && document.hidden) return;
    syncTimer = setInterval(syncState, 20_000);
  };
  const stopSyncTimer = () => {
    if (syncTimer && typeof clearInterval === "function") {
      clearInterval(syncTimer);
    }
    syncTimer = 0;
  };
  startSyncTimer();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopSyncTimer();
    } else {
      syncState();
      startSyncTimer();
    }
  });
  window.addEventListener("ytm-track-change", (ev) => {
    syncTrackTheme(ev?.detail?.cover_url);
    syncState(true);
  });
  window.addEventListener("load", syncState);
  document.addEventListener("DOMContentLoaded", syncState);
  if (document.readyState !== "loading") syncState();
})();
