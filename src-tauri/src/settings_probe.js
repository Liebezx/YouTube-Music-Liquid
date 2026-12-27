(() => {
  if (typeof location === "object" && location.hostname && location.hostname !== "music.youtube.com") {
    return;
  }
  if (window.__ytmSettingsModalInstalled) return;
  window.__ytmSettingsModalInstalled = true;

  const MODAL_ID = "ytm-settings-modal";
  const HEADER_BTN_ID = "ytm-header-settings-btn";

  const TAB_KEY = "ytm_settings_tab";
  const TABS = ["general", "lyrics", "audio", "tweaks", "scrobble", "system"];
  const APP_VERSION = String(window.__ytmFeatureConfig?.app_version || "");

  let isOpen = false;
  let activeTab = readStoredTab();
  let searchQuery = "";

  function readStoredTab() {
    try {
      const stored = localStorage.getItem(TAB_KEY);
      return TABS.includes(stored) ? stored : "general";
    } catch {
      return "general";
    }
  }

  function storeTab(tab) {
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch {}
  }

  let ttPolicy = null;
  try {
    if (window.trustedTypes) {
      if (window.trustedTypes.defaultPolicy) {
        ttPolicy = window.trustedTypes.defaultPolicy;
      } else if (window.trustedTypes.createPolicy) {
        try {
          ttPolicy = window.trustedTypes.createPolicy("default", { createHTML: (s) => s });
        } catch {
          ttPolicy = window.trustedTypes.createPolicy("ytm-settings-policy", { createHTML: (s) => s });
        }
      }
    }
  } catch {}

  function setHTML(el, html) {
    if (!el) return;
    if (ttPolicy) {
      el.innerHTML = ttPolicy.createHTML(html);
    } else {
      try {
        el.innerHTML = html;
      } catch {
        const range = document.createRange();
        const fragment = range.createContextualFragment(html);
        el.textContent = "";
        el.appendChild(fragment);
      }
    }
  }

  const GEAR_ICON_SVG = `
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
      <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
    </svg>
  `;


  const STYLES = `
    /* header settings button */
    #${HEADER_BTN_ID} {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      width: 40px !important;
      height: 40px !important;
      border-radius: 50% !important;
      background: transparent !important;
      border: none !important;
      color: rgba(255, 255, 255, 0.7) !important;
      cursor: pointer !important;
      margin-right: 6px !important;
      margin-left: 2px !important;
      padding: 0 !important;
      outline: none !important;
      transition: background 0.15s ease, color 0.15s ease, transform 0.15s ease !important;
      z-index: 100 !important;
      flex-shrink: 0 !important;
    }
    #${HEADER_BTN_ID}:hover {
      background: rgba(255, 255, 255, 0.1) !important;
      color: #fff !important;
    }
    #${HEADER_BTN_ID}:active {
      background: rgba(255, 255, 255, 0.16) !important;
      transform: scale(0.96) !important;
    }

    /* full overlay backdrop */
    #${MODAL_ID} {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.75);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      z-index: 2147483647;
      display: none;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      padding: 24px;
      font-family: "YouTube Sans", "Roboto", system-ui, sans-serif;
      animation: ytmFadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    #${MODAL_ID}.open {
      display: flex !important;
    }
    @keyframes ytmFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    /* center modal box */
    .ytm-modal-box {
      width: 100%;
      max-width: 1040px;
      height: min(84vh, calc(100vh - var(--liebe-tb-height, 34px) - 24px));
      max-height: 820px;
      margin-top: var(--liebe-tb-height, 34px);
      background: #121212;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      position: relative;
    }

    /* modal header bar */
    .ytm-modal-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 60px;
      padding: 0 24px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.02);
      flex-shrink: 0;
    }
    .ytm-modal-heading {
      font-size: 18px;
      font-weight: 700;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .ytm-modal-heading span {
      font-size: 12px;
      font-weight: 400;
      color: rgba(255, 255, 255, 0.5);
    }
    .ytm-status-line {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
      font-size: 11.5px;
      color: rgba(255, 255, 255, 0.6);
    }
    .ytm-status-line::before {
      content: "";
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #f9ab00;
    }
    .ytm-status-line[data-state=ok]::before { background: #3ddc84; }
    .ytm-status-line[data-state=off]::before { background: rgba(255, 255, 255, 0.35); }
    .ytm-status-line[data-state=error]::before { background: #ff6b6b; }
    .ytm-modal-search {
      flex: 1;
      max-width: 320px;
      margin: 0 16px 0 auto;
      display: flex;
      align-items: center;
      gap: 8px;
      height: 34px;
      padding: 0 12px;
      border-radius: 17px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.1);
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .ytm-modal-search:focus-within {
      border-color: rgba(255, 59, 92, 0.6);
      background: rgba(255, 255, 255, 0.09);
    }
    .ytm-modal-search svg {
      width: 16px;
      height: 16px;
      fill: rgba(255, 255, 255, 0.5);
      flex-shrink: 0;
    }
    .ytm-modal-search input {
      flex: 1;
      min-width: 0;
      background: transparent;
      border: 0;
      outline: none;
      color: #fff;
      font: inherit;
      font-size: 13px;
    }
    .ytm-modal-search input::placeholder {
      color: rgba(255, 255, 255, 0.45);
    }
    .ytm-search-section + .ytm-search-section {
      margin-top: 28px;
    }
    .ytm-search-section h2 {
      margin-bottom: 12px !important;
    }
    .ytm-settings-card[hidden] {
      display: none !important;
    }
    .ytm-search-empty {
      padding: 48px 0;
      text-align: center;
      color: rgba(255, 255, 255, 0.55);
      font-size: 14px;
    }
    .ytm-tab-button:focus-visible,
    .ytm-modal-close:focus-visible,
    .ytm-action-btn:focus-visible {
      outline: 2px solid #ff3b5c;
      outline-offset: 2px;
    }
    @media (max-width: 820px) {
      .ytm-modal-tabs {
        width: 56px;
        padding: 10px 6px;
      }
      .ytm-tab-button {
        font-size: 0;
        justify-content: center;
        padding: 10px;
      }
      .ytm-modal-heading span,
      .ytm-modal-search {
        display: none;
      }
      .ytm-modal-main {
        padding: 16px 18px;
      }
    }
    @media (max-height: 580px) {
      #${MODAL_ID} {
        padding: 10px 14px;
      }
      .ytm-modal-box {
        height: calc(100vh - var(--liebe-tb-height, 34px) - 16px);
      }
      .ytm-modal-topbar {
        height: 48px;
        padding: 0 16px;
      }
      .ytm-modal-main {
        padding: 14px 18px;
      }
    }
    .ytm-modal-close {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: rgba(255, 255, 255, 0.8);
      width: 32px;
      height: 32px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .ytm-modal-close:hover {
      background: rgba(255, 255, 255, 0.15);
      color: #fff;
    }

    /* modal body */
    .ytm-modal-body {
      display: flex;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .ytm-modal-tabs {
      width: 220px;
      flex-shrink: 0;
      border-right: 1px solid rgba(255, 255, 255, 0.08);
      padding: 16px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      background: rgba(0, 0, 0, 0.15);
      overflow-y: auto;
    }
    .ytm-tab-button {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border-radius: 8px;
      background: transparent;
      border: none;
      color: rgba(255, 255, 255, 0.7);
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
      text-align: left;
    }
    .ytm-tab-button:hover {
      background: rgba(255, 255, 255, 0.05);
      color: #fff;
    }
    .ytm-tab-button.active {
      background: rgba(255, 0, 51, 0.14);
      color: #ff3b5c;
      font-weight: 600;
    }
    .ytm-tab-button svg {
      width: 18px;
      height: 18px;
      fill: currentColor;
    }

    .ytm-modal-main {
      flex: 1;
      overflow-y: auto;
      padding: 24px 32px;
    }
    .ytm-modal-main::-webkit-scrollbar {
      width: 8px;
    }
    .ytm-modal-main::-webkit-scrollbar-track {
      background: transparent;
    }
    .ytm-modal-main::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.14);
      border-radius: 4px;
    }

    /* settings card items */
    .ytm-card-group {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 24px;
    }
    .ytm-settings-card {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 10px;
      padding: 14px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      transition: background 0.15s ease;
    }
    .ytm-settings-card:hover {
      background: rgba(255, 255, 255, 0.05);
    }
    .ytm-card-details {
      flex: 1;
    }
    .ytm-card-name {
      font-size: 14px;
      font-weight: 600;
      color: #fff;
      margin: 0 0 3px 0;
    }
    .ytm-card-summary {
      font-size: 12px;
      color: rgba(255, 255, 255, 0.55);
      line-height: 1.4;
      margin: 0;
    }

    /* Keep the update action, status and download meter from reflowing the system list. */
    .ytm-liquid-update-card {
      position: relative;
    }
    .ytm-liquid-update-card .ytm-card-details {
      min-width: 0;
    }
    .ytm-liquid-update-card [data-liquid-versions] {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ytm-liquid-update-card [data-liquid-state] {
      line-height: 1.4;
      height: 2.8em;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    .ytm-liquid-update-card [data-liquid-refresh] {
      box-sizing: border-box;
      flex: 0 0 124px;
      width: 124px;
      height: 28px;
      padding: 0 12px;
      white-space: nowrap;
      scale: none;
    }
    .ytm-liquid-update-card [data-liquid-refresh][aria-disabled="true"] {
      cursor: default;
    }
    .ytm-liquid-update-card [data-liquid-refresh][data-liquid-working] {
      opacity: .75;
    }
    .ytm-liquid-update-card [data-liquid-progress] {
      position: absolute;
      inset-inline-start: 18px;
      bottom: 5px;
      width: min(calc(100% - 36px), 360px);
      height: 4px;
      margin: 0;
      pointer-events: none;
    }
    .ytm-liquid-update-card [data-liquid-progress][hidden] {
      display: none !important;
    }

    /* switch */
    .ytm-toggle {
      position: relative;
      display: inline-block;
      width: 40px;
      height: 22px;
      flex-shrink: 0;
    }
    .ytm-toggle input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .ytm-toggle-track {
      position: absolute;
      cursor: pointer;
      inset: 0;
      background: rgba(255, 255, 255, 0.18);
      border-radius: 22px;
      transition: 0.2s ease;
    }
    .ytm-toggle-track:before {
      position: absolute;
      content: "";
      height: 16px;
      width: 16px;
      left: 3px;
      bottom: 3px;
      background: #fff;
      border-radius: 50%;
      transition: 0.2s ease;
    }
    .ytm-toggle input:checked + .ytm-toggle-track {
      background: #ff0033;
    }
    .ytm-toggle input:checked + .ytm-toggle-track:before {
      transform: translateX(18px);
    }

    /* select & buttons */
    .ytm-dropdown {
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 12px;
      outline: none;
      cursor: pointer;
    }
    .ytm-dropdown option {
      background: #181818;
      color: #fff;
    }

    .ytm-action-btn {
      background: rgba(255, 255, 255, 0.08);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 6px;
      padding: 6px 14px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .ytm-action-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .ytm-action-btn-primary {
      background: #ff0033;
      border-color: #ff0033;
    }
    .ytm-action-btn-primary:hover {
      background: #e6002e;
    }

    /* equalizer rack */
    .ytm-eq-rack {
      background: rgba(0, 0, 0, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 10px;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .ytm-eq-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .ytm-eq-bands {
      display: grid;
      grid-template-columns: repeat(10, 1fr);
      gap: 6px;
      align-items: end;
      padding: 10px 0 6px 0;
    }
    .ytm-eq-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .ytm-eq-val {
      font-size: 11px;
      color: rgba(255, 255, 255, 0.7);
      font-variant-numeric: tabular-nums;
      min-height: 14px;
    }
    .ytm-eq-slider {
      -webkit-appearance: slider-vertical;
      appearance: slider-vertical;
      writing-mode: vertical-lr;
      direction: rtl;
      width: 14px;
      height: 110px;
      accent-color: #ff0033;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.1);
      border-radius: 4px;
    }
    .ytm-eq-freq {
      font-size: 10px;
      color: rgba(255, 255, 255, 0.5);
      text-align: center;
      white-space: nowrap;
    }
  `;

  function injectStyles() {
    if (document.getElementById("ytm-settings-styles")) return;
    const styleEl = document.createElement("style");
    styleEl.id = "ytm-settings-styles";
    styleEl.textContent = STYLES;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function getConfig() {
    return window.__ytmFeatures?.config || window.__ytmFeatureConfig || {};
  }

  function setSetting(key, val) {
    if (window.__ytmFeatures?.setSetting) {
      window.__ytmFeatures.setSetting(key, val);
    } else {
      const cfg = getConfig();
      cfg[key] = val;
      if (window.__ytmFeatures?.configure) window.__ytmFeatures.configure(cfg);
    }
  }

  const ACTION_TOASTS = {
    clear_cache: ["Кэш очищен, перезагрузка…", "success"],
  };

  function triggerAction(action) {
    const pending = window.__ytmFeatures?.triggerAction?.(action);
    if (!pending?.then) return;
    pending.then((response) => {
      if (response?.settings && typeof window.__ytmFeatures?.configure === "function") {
        window.__ytmFeatures.configure(response.settings);
      }
      const zoom = Number(response?.settings?.zoom);
      if (action.startsWith("zoom_") && Number.isFinite(zoom)) {
        document.documentElement?.style?.setProperty?.("--ytm-zoom", String(zoom));
        window.__ytmUi?.toast?.(`Масштаб ${Math.round(zoom * 100)}%`, { key: "zoom", duration: 1400 });
      } else if (ACTION_TOASTS[action]) {
        window.__ytmUi?.toast?.(ACTION_TOASTS[action][0], { kind: ACTION_TOASTS[action][1], key: action });
      }
    }, (error) => {
      window.__ytmUi?.toast?.(String(error?.message || "Ошибка выполнения действия"), { kind: "error", key: action });
    });
  }

  const RESTARTS_REQUIRED = [
    "synced_lyrics",
    "equalizer",
    "custom_output_device",
    "crossfade",
  ];

  function showRestartDialog(isTurnedOn) {
    const existing = document.getElementById("ytm-restart-dialog");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "ytm-restart-dialog";
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.75);
      backdrop-filter: blur(8px);
      z-index: 2147483647;
      display: flex;
      align-items: center;
      justify-content: center;
    `;

    const box = document.createElement("div");
    box.style.cssText = `
      background: #1e1e1e;
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 12px;
      padding: 24px;
      max-width: 400px;
      width: 90%;
      box-shadow: 0 16px 36px rgba(0, 0, 0, 0.6);
      display: flex;
      flex-direction: column;
      gap: 16px;
      text-align: center;
    `;

    const title = document.createElement("div");
    title.style.cssText = "font-size: 16px; font-weight: 600; color: #fff;";
    title.textContent = "Требуется перезапуск";

    const msg = document.createElement("div");
    msg.style.cssText = "font-size: 14px; color: rgba(255, 255, 255, 0.8); line-height: 1.5;";
    msg.textContent = isTurnedOn
      ? "Для применения этой функции после включения нужно перезапустить приложение"
      : "Для применения этой функции после отключения нужно перезапустить приложение";

    const actions = document.createElement("div");
    actions.style.cssText = "display: flex; justify-content: center; gap: 12px; margin-top: 8px;";

    const cancelBtn = document.createElement("button");
    cancelBtn.className = "ytm-action-btn";
    cancelBtn.textContent = "Позже";
    cancelBtn.addEventListener("click", () => overlay.remove());

    const okBtn = document.createElement("button");
    okBtn.className = "ytm-action-btn ytm-action-btn-primary";
    okBtn.style.cssText = "min-width: 80px;";
    okBtn.textContent = "Закрыть";
    okBtn.addEventListener("click", () => {
      triggerAction("force_close");
    });

    actions.append(cancelBtn, okBtn);
    box.append(title, msg, actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
  }

  // Window-only presentation preferences never enter the native feature bridge.
  const headerButtons = {header_cast:"data-ytm-cast", header_transfer:"data-ytm-transfer"};
  const headerVisible = new Set();
  function initHeaderPreferences() {
    for (const [key, attribute] of Object.entries(headerButtons)) {
      try {
        if (localStorage.getItem("ytm_" + key) === "1") {
          if (key === "header_transfer") window.__ytmLoadTransfer?.();
          headerVisible.add(key);
          document.documentElement?.setAttribute?.(attribute, "");
        }
      } catch {}
    }
  }
  if (document.documentElement) initHeaderPreferences();
  else document.addEventListener("DOMContentLoaded", initHeaderPreferences, {once:true});

  function setHeaderVisibility(key, enabled) {
    const attribute = headerButtons[key];
    if (enabled) {
      if (key === "header_transfer") window.__ytmLoadTransfer?.();
      headerVisible.add(key);
      document.documentElement.setAttribute(attribute, "");
    } else {
      headerVisible.delete(key);
      document.documentElement.removeAttribute(attribute);
    }
    try { localStorage.setItem("ytm_" + key, enabled ? "1" : "0"); }
    catch { window.__ytmUi?.toast?.("Изменение сохранится до перезапуска.", {kind:"info"}); }
  }

  function createToggle(key, title, desc, defaultValue = true, requiresRestart = null) {
    const config = getConfig();
    const isChecked = headerButtons[key] ? headerVisible.has(key) : config[key] !== undefined ? Boolean(config[key]) : defaultValue;
    const shouldRestart = requiresRestart !== null ? requiresRestart : RESTARTS_REQUIRED.includes(key);

    const card = document.createElement("div");
    card.className = "ytm-settings-card";
    setHTML(card, `
      <div class="ytm-card-details">
        <div class="ytm-card-name">${title}</div>
        <div class="ytm-card-summary">${desc}</div>
      </div>
      <label class="ytm-toggle">
        <input type="checkbox" aria-label="${title}" data-key="${key}" ${isChecked ? "checked" : ""}>
        <span class="ytm-toggle-track"></span>
      </label>
    `);
    card.querySelector("input")?.addEventListener("change", (e) => {
      const nowChecked = e.target.checked;
      if (headerButtons[key]) return setHeaderVisibility(key, nowChecked);
      setSetting(key, nowChecked);
      if (shouldRestart) {
        showRestartDialog(nowChecked);
      }
    });
    return card;
  }

  function createSelect(key, title, desc, options, defaultValue) {
    const config = getConfig();
    const currentVal = config[key] !== undefined ? String(config[key]) : String(defaultValue);

    const card = document.createElement("div");
    card.className = "ytm-settings-card";

    const info = document.createElement("div");
    info.className = "ytm-card-details";
    setHTML(info, `
      <div class="ytm-card-name">${title}</div>
      <div class="ytm-card-summary">${desc}</div>
    `);

    const select = document.createElement("select");
    select.className = "ytm-dropdown";
    for (const opt of options) {
      const el = document.createElement("option");
      el.value = opt.value;
      el.textContent = opt.label;
      if (String(opt.value) === currentVal) el.selected = true;
      select.appendChild(el);
    }
    select.addEventListener("change", (e) => {
      let val = e.target.value;
      if (key === "crossfade_seconds") {
        val = parseFloat(val) || 4;
      }
      setSetting(key, val);
    });

    card.appendChild(info);
    card.appendChild(select);
    return card;
  }

  function createEqualizerRack() {
    const config = getConfig();
    const frequencies = ["32Hz", "64Hz", "125Hz", "250Hz", "500Hz", "1kHz", "2kHz", "4kHz", "8kHz", "16kHz"];

    let initialGains = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const currentPreset = config.equalizer_preset || "flat";
    if (currentPreset === "custom" && config.equalizer_custom_gains) {
      initialGains = config.equalizer_custom_gains.split(",").map((v) => Number(v.trim()) || 0);
    } else if (window.__ytmFeatures?.equalizer?.presets?.[currentPreset]) {
      initialGains = window.__ytmFeatures.equalizer.presets[currentPreset];
    }
    while (initialGains.length < 10) initialGains.push(0);

    const rack = document.createElement("div");
    rack.className = "ytm-eq-rack";
    rack.id = "ytm-eq-rack";

    const header = document.createElement("div");
    header.className = "ytm-eq-header";

    const titleBox = document.createElement("div");
    setHTML(titleBox, `
      <div style="font-size:13px;font-weight:600;color:#fff;">10-полосный графический эквалайзер</div>
      <div style="font-size:11px;color:rgba(255,255,255,0.5);">Аппаратные фильтры частот с ограничителем перегрузки (anti-clipping).</div>
    `);

    const resetBtn = document.createElement("button");
    resetBtn.className = "ytm-action-btn";
    resetBtn.textContent = "Сбросить в 0";
    resetBtn.style.cssText = "padding:4px 10px;font-size:11px;height:auto;";

    header.appendChild(titleBox);
    header.appendChild(resetBtn);
    rack.appendChild(header);

    const bandsContainer = document.createElement("div");
    bandsContainer.className = "ytm-eq-bands";

    const sliderEls = [];
    const valEls = [];

    function updateRackFromGains(gains) {
      gains.forEach((gain, idx) => {
        if (sliderEls[idx]) sliderEls[idx].value = String(gain);
        if (valEls[idx]) {
          valEls[idx].textContent = gain > 0 ? `+${gain}дБ` : `${gain}дБ`;
        }
      });
    }

    frequencies.forEach((freq, idx) => {
      const col = document.createElement("div");
      col.className = "ytm-eq-col";

      const valLabel = document.createElement("div");
      valLabel.className = "ytm-eq-val";
      const g = initialGains[idx] || 0;
      valLabel.textContent = g > 0 ? `+${g}дБ` : `${g}дБ`;
      valEls.push(valLabel);

      const slider = document.createElement("input");
      slider.type = "range";
      slider.className = "ytm-eq-slider";
      slider.min = "-12";
      slider.max = "12";
      slider.step = "0.5";
      slider.value = String(g);
      sliderEls.push(slider);

      slider.addEventListener("input", (e) => {
        const val = parseFloat(e.target.value) || 0;
        valLabel.textContent = val > 0 ? `+${val}дБ` : `${val}дБ`;

        const currentGains = sliderEls.map((s) => parseFloat(s.value) || 0);
        if (window.__ytmFeatures?.equalizer?.applyGains) {
          window.__ytmFeatures.equalizer.applyGains(currentGains);
        } else if (window.__ytmFeatures?.audioEngine?.setEqualizerGains) {
          window.__ytmFeatures.audioEngine.setEqualizerGains(currentGains);
        }

        const presetSelect = document.getElementById("ytm-eq-preset-select");
        if (presetSelect) presetSelect.value = "custom";

        setSetting("equalizer_preset", "custom");
        setSetting("equalizer_custom_gains", currentGains.join(","));
      });

      const freqLabel = document.createElement("div");
      freqLabel.className = "ytm-eq-freq";
      freqLabel.textContent = freq;

      col.appendChild(valLabel);
      col.appendChild(slider);
      col.appendChild(freqLabel);
      bandsContainer.appendChild(col);
    });

    rack.appendChild(bandsContainer);

    resetBtn.addEventListener("click", () => {
      const flatGains = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      updateRackFromGains(flatGains);
      if (window.__ytmFeatures?.equalizer?.applyGains) {
        window.__ytmFeatures.equalizer.applyGains(flatGains);
      } else if (window.__ytmFeatures?.audioEngine?.setEqualizerGains) {
        window.__ytmFeatures.audioEngine.setEqualizerGains(flatGains);
      }
      const presetSelect = document.getElementById("ytm-eq-preset-select");
      if (presetSelect) presetSelect.value = "flat";
      setSetting("equalizer_preset", "flat");
      setSetting("equalizer_custom_gains", flatGains.join(","));
    });

    return { rack, updateRackFromGains };
  }

  function refreshAppStatus(target) {
    const request = window.__ytmFeatures?.getAppStatus?.();
    if (!request?.then) {
      target.remove();
      return;
    }
    request.then((response) => {
      const status = JSON.parse(response?.body || "{}");
      const text = String(status.discord || "");
      target.textContent = text || "Статус недоступен";
      target.dataset.state = /^(Connected|Подключено)/.test(text) ? "ok" : /^(Disabled|Выключено)/.test(text) ? "off" : /^(Unavailable|Недоступно)/.test(text) ? "error" : "pending";
    }).catch(() => {
      target.textContent = "Статус недоступен";
      target.dataset.state = "error";
    });
  }

  function renderGeneral(container) {
    setHTML(container, `
      <h2 style="font-size:20px;margin:0 0 4px 0;color:#fff;">Общие настройки</h2>
      <p style="font-size:12px;color:rgba(255,255,255,0.6);margin:0 0 20px 0;">Поведение окна, Discord Rich Presence и масштаб интерфейса.</p>
    `);
    const group = document.createElement("div");
    group.className = "ytm-card-group";
    const discordCard = createToggle("discord_rpc", "Discord Rich Presence", "Отображать текущий трек, исполнителя, альбом и обложку в профиле Discord.", true);
    const discordStatus = document.createElement("div");
    discordStatus.className = "ytm-status-line";
    discordStatus.dataset.state = "pending";
    discordStatus.textContent = "Проверка подключения к Discord…";
    discordCard.querySelector(".ytm-card-details")?.appendChild(discordStatus);
    group.appendChild(discordCard);
    refreshAppStatus(discordStatus);
    group.appendChild(createToggle("close_to_tray", "Сворачивать в трей при закрытии", "При нажатии на крестик сворачивать YouTube Music в системный трей вместо выхода.", false));
    group.appendChild(createToggle("resume_playback", "Предлагать продолжить прослушивание", "При запуске показывать трек и момент времени, на котором вы остановились.", true));
    group.appendChild(createToggle("launch_at_startup", "Запускать вместе с Windows", "Автоматически запускать YouTube Music при входе в систему.", false));
    group.appendChild(createToggle("start_minimized", "Запускать свёрнутым в трей", "Сразу убирать окно в трей при автозапуске приложения.", false));

    const zoomCard = document.createElement("div");
    zoomCard.className = "ytm-settings-card";
    setHTML(zoomCard, `
      <div class="ytm-card-details">
        <div class="ytm-card-name">Масштаб интерфейса</div>
        <div class="ytm-card-summary">Увеличение или уменьшение масштаба интерфейса плеера.</div>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="ytm-action-btn" id="ytm-zoom-out">−</button>
        <button class="ytm-action-btn" id="ytm-zoom-reset">Сбросить</button>
        <button class="ytm-action-btn" id="ytm-zoom-in">+</button>
      </div>
    `);
    zoomCard.querySelector("#ytm-zoom-out")?.addEventListener("click", () => triggerAction("zoom_out"));
    zoomCard.querySelector("#ytm-zoom-reset")?.addEventListener("click", () => triggerAction("zoom_reset"));
    zoomCard.querySelector("#ytm-zoom-in")?.addEventListener("click", () => triggerAction("zoom_in"));
    group.appendChild(zoomCard);

    container.appendChild(group);
  }

  function renderLyrics(container) {
    setHTML(container, `
      <h2 style="font-size:20px;margin:0 0 4px 0;color:#fff;">Синхронный текст песни</h2>
      <p style="font-size:12px;color:rgba(255,255,255,0.6);margin:0 0 20px 0;">Караоке-подсветка строк, эффекты анимации и автоматический перевод.</p>
    `);
    const group = document.createElement("div");
    group.className = "ytm-card-group";
    group.appendChild(createToggle("synced_lyrics", "Включить синхронный текст", "Показывать синхронизированный текст во вкладке «Текст».", true));
    group.appendChild(createToggle("lyrics_auto_sync", "Автосинхронизация через 3 сек", "Автоматически возвращать прокрутку к текущей строчке через 3 секунды бездействия.", true));
    group.appendChild(createToggle("lyrics_precise_timing", "Точный тайминг (100 мс)", "Частое обновление позиции для максимально плавного отслеживания строк.", true));
    group.appendChild(createToggle("lyrics_romanization", "Романизация (Romaji)", "Транслитерация латиницей для японских, корейских и китайских песен.", false));
    group.appendChild(createToggle("lyrics_translation", "Автоперевод текста", "Показывать аккуратный перевод под иностранными строками песни.", true));
    group.appendChild(createToggle("lyrics_show_timecodes", "Показывать таймкоды", "Отображать временные метки рядом со строками текста.", false));

    const effects = [
      { value: "cinematic", label: "Кинематограф (глубина и размытие)" },
      { value: "studio", label: "Студия (высокий контраст)" },
      { value: "luminescent", label: "Люминесцентный (мягкое свечение)" },
      { value: "fancy", label: "Эффектный (блики и покачивание)" },
      { value: "scale", label: "Масштаб (акцент на строке)" },
      { value: "offset", label: "Сдвиг (отступ активной строки)" },
      { value: "focus", label: "Фокус (чистая прозрачность)" },
    ];
    group.appendChild(createSelect("lyrics_line_effect", "Эффект анимации строк", "Визуальный стиль активной и соседних строк текста песни.", effects, "fancy"));

    container.appendChild(group);
  }

  function renderAudio(container) {
    setHTML(container, `
      <h2 style="font-size:20px;margin:0 0 4px 0;color:#fff;">Звук и эквалайзер</h2>
      <p style="font-size:12px;color:rgba(255,255,255,0.6);margin:0 0 20px 0;">10-полосный эквалайзер, плавный кроссфейд, настройка громкости и вывода.</p>
    `);
    const group = document.createElement("div");
    group.className = "ytm-card-group";
    group.appendChild(createToggle("equalizer", "Эквалайзер DSP", "Включить 10-полосный графический эквалайзер и лимитер.", false));

    const presets = [
      { value: "flat", label: "Ровный (Flat)" },
      { value: "bass-booster", label: "Усиление басов" },
      { value: "bass-reducer", label: "Уменьшение басов" },
      { value: "treble-booster", label: "Усиление высоких" },
      { value: "treble-reducer", label: "Уменьшение высоких" },
      { value: "vocal-booster", label: "Акцент на вокал" },
      { value: "rock", label: "Рок" },
      { value: "pop", label: "Поп" },
      { value: "electronic", label: "Электроника / Dance" },
      { value: "hip-hop", label: "Хип-хоп" },
      { value: "acoustic", label: "Акустика" },
      { value: "classical", label: "Классика" },
      { value: "deep", label: "R&B / Deep" },
      { value: "custom", label: "Свой профиль" },
    ];
    const presetCard = createSelect("equalizer_preset", "Профиль эквалайзера", "Выберите готовый пресет или настройте полосы вручную ниже.", presets, "bass-booster");
    const selectEl = presetCard.querySelector("select");
    if (selectEl) selectEl.id = "ytm-eq-preset-select";
    group.appendChild(presetCard);

    const { rack, updateRackFromGains } = createEqualizerRack();
    group.appendChild(rack);

    if (selectEl) {
      selectEl.addEventListener("change", (e) => {
        const val = e.target.value;
        if (val !== "custom") {
          const p = window.__ytmFeatures?.equalizer?.presets?.[val];
          if (p) {
            updateRackFromGains(p);
            setSetting("equalizer_custom_gains", p.join(","));
          }
        }
      });
    }

    group.appendChild(createToggle("crossfade", "Плавный кроссфейд", "Плавное затухание и нарастание громкости при смене треков.", false));

    const durations = [
      { value: "1", label: "1 секунда" },
      { value: "2", label: "2 секунды" },
      { value: "3", label: "3 секунды" },
      { value: "4", label: "4 секунды (по умолчанию)" },
      { value: "5", label: "5 секунд" },
      { value: "6", label: "6 секунд" },
      { value: "8", label: "8 секунд" },
      { value: "10", label: "10 секунд" },
      { value: "12", label: "12 секунд" },
    ];
    group.appendChild(createSelect("crossfade_seconds", "Длительность кроссфейда", "Длительность плавного перехода между треками.", durations, "4"));

    const curves = [
      { value: "equal-power", label: "Equal-Power (плавная, рекомендуется)" },
      { value: "logarithmic", label: "Логарифмическая" },
      { value: "linear", label: "Линейная" },
    ];
    group.appendChild(createSelect("crossfade_curve", "Кривая кроссфейда", "Характер изменения громкости во время перехода.", curves, "equal-power"));

    group.appendChild(createToggle("precise_volume", "Точная настройка громкости", "Плавное изменение громкости шагом 1% колёсиком мыши.", false));
    group.appendChild(createToggle("exponential_volume", "Логарифмическая кривая громкости", "Более естественное изменение громкости для человеческого слуха.", false));
    group.appendChild(createToggle("playback_speed", "Управление скоростью воспроизведения", "Добавить слайдер изменения скорости в панель плеера.", false));
    group.appendChild(createToggle("custom_output_device", "Выбор устройства вывода", "Выводить звук YouTube Music на отдельное аудиоустройство.", false));

    container.appendChild(group);
  }


  function renderTweaks(container) {
    setHTML(container, `
      <h2 style="font-size:20px;margin:0 0 4px 0;color:#fff;">Оформление и фичи</h2>
      <p style="font-size:12px;color:rgba(255,255,255,0.6);margin:0 0 20px 0;">Кнопки верхней панели, подсветка плеера и дополнительные функции.</p>
    `);
    const group = document.createElement("div");
    group.className = "ytm-card-group";
    group.appendChild(createToggle("header_cast", "Трансляция", "Показывать кнопку трансляции на другое устройство рядом с профилем.", false));
    const transfer = createToggle("header_transfer", "Перенос из Spotify", "Показывать кнопку Transfer на верхней панели.", false);
    const launch = document.createElement("button");
    launch.type = "button";
    launch.className = "ytm-action-btn";
    launch.textContent = "Перенести плейлисты";
    launch.addEventListener("click", async () => {
      await window.__ytmLoadTransfer?.();
      const button = document.getElementById("ytm-spotify-transfer-btn");
      if (!button) {
        window.__ytmUi?.toast?.("Перенос пока недоступен. Попробуйте ещё раз.", {kind:"info"});
        return;
      }
      closeSettingsScreen();
      button.click();
    });
    transfer.querySelector(".ytm-card-details")?.appendChild(launch);
    launch.style.marginTop = "10px";
    group.appendChild(transfer);
    group.appendChild(createToggle("ad_block", "Встроенная блокировка рекламы", "Блокировать аудио/видео-рекламу, баннеры и трекеры.", true));
    group.appendChild(createToggle("replace_download_menu", "Заменять «Скачать» на копирование трека", "Убрать кнопку «Скачать (Premium)» из меню и заменить её на копирование полного названия.", true));
    group.appendChild(createToggle("sponsorblock", "SponsorBlock", "Автоматически пропускать интро, аутро и немузыкальные вставки в клипах.", false));
    group.appendChild(createToggle("spotify_spoof", "Показывать как Spotify в Discord", "Маскировать активность в Discord под Spotify с обложкой и кнопкой.", false));
    group.appendChild(createToggle("ambient_mode", "Ambient-подсветка", "Мягкое цветное свечение под цвет обложки вокруг плеера.", true));
    group.appendChild(createToggle("blur_nav_bar", "Размытие панелей", "Эффект матового стекла для верхней панели навигации.", true));
    group.appendChild(createToggle("skip_disliked", "Пропускать дизлайкнутые треки", "Автоматически переключать на следующий трек, если стоит дизлайк.", false));
    group.appendChild(createToggle("video_toggle", "Переключатель аудио/видео", "Добавить быструю кнопку переключения режима аудио/видео.", false));
    group.appendChild(createToggle("disable_autoplay", "Отключить автовоспроизведение", "Не запускать автоматически похожие треки после конца очереди.", false));

    container.appendChild(group);
  }

  function renderScrobble(container) {
    setHTML(container, `
      <h2 style="font-size:20px;margin:0 0 4px 0;color:#fff;">Скробблинг музыки</h2>
      <p style="font-size:12px;color:rgba(255,255,255,0.6);margin:0 0 20px 0;">Отправка истории прослушиваний в Last.fm и ListenBrainz.</p>
    `);
    const group = document.createElement("div");
    group.className = "ytm-card-group";
    const config = getConfig();
    const lastfmConnected = Boolean(config.lastfm_connected);
    const listenbrainzConnected = Boolean(config.listenbrainz_connected);
    const connectCard = (id, title, summary, connected, connectAction, disconnectAction) => {
      const card = document.createElement("div");
      card.className = "ytm-settings-card";
      setHTML(card, `<div class="ytm-card-details"><div class="ytm-card-name">${title}</div><div class="ytm-card-summary">${summary}</div></div><button class="ytm-action-btn ${connected ? "" : "ytm-action-btn-primary"}" id="${id}">${connected ? "Отключить" : "Подключить"}</button>`);
      card.querySelector("button")?.addEventListener("click", () => triggerAction(connected ? disconnectAction : connectAction));
      return card;
    };
    group.appendChild(connectCard("ytm-connect-lastfm", "Аккаунт Last.fm", lastfmConnected ? "Подключён. Ключи защищены шифрованием учётной записи Windows." : "Подключите ключ и секрет приложения Last.fm.", lastfmConnected, "connect_lastfm", "disconnect_lastfm"));
    group.appendChild(createToggle("lastfm_scrobbling", "Скробблинг Last.fm", "Автоматически сохранять прослушанные треки в профиль Last.fm.", false));
    group.appendChild(connectCard("ytm-connect-listenbrainz", "Аккаунт ListenBrainz", listenbrainzConnected ? "Подключён. Токен защищён шифрованием учётной записи Windows." : "Подключите пользовательский токен ListenBrainz.", listenbrainzConnected, "connect_listenbrainz", "disconnect_listenbrainz"));
    group.appendChild(createToggle("listenbrainz_scrobbling", "Скробблинг ListenBrainz", "Отправлять прослушивания в открытый архив ListenBrainz.", false));

    container.appendChild(group);
  }

  function renderSystem(container) {
    setHTML(container, `
      <h2 style="font-size:20px;margin:0 0 4px 0;color:#fff;">Система и обслуживание</h2>
      <p style="font-size:12px;color:rgba(255,255,255,0.6);margin:0 0 20px 0;">Версии, обновления, очистка кэша и сброс сессии.</p>
    `);
    const group = document.createElement("div");
    group.className = "ytm-card-group";

    const release = document.createElement("div");
    release.className = "ytm-settings-card ytm-liquid-update-card";
    setHTML(release, `
      <div class="ytm-card-details">
        <div class="ytm-card-name">Автообновление Liquid</div>
        <div class="ytm-card-summary" data-liquid-versions></div>
        <div class="ytm-card-summary" data-liquid-state role="status"></div>
        <progress hidden data-liquid-progress max="100" aria-label="Обновление Liquid"></progress>
      </div>
      <button class="ytm-action-btn" type="button" data-liquid-refresh aria-disabled="false">Проверить</button>
    `);
    const button = release.querySelector("[data-liquid-refresh]");
    const versions = release.querySelector("[data-liquid-versions]");
    const message = release.querySelector("[data-liquid-state]");
    const progress = release.querySelector("[data-liquid-progress]");
    // Share the most recent native state and outstanding action across settings
    // renders/tabs. Re-opening settings must not resurrect an older status or
    // unlock a check whose bridge response is still in flight.
    const store = window.__liquidUpdateUI ||= {
      info: { revision: -1 }, idle: { revision: -1 },
      pending: null, hint: "", showCheck: false, timer: null, paint: null,
    };
    function isChecking() {
      // An in-flight bridge request may be served from the native cache.
      // Only native busy+checking means a real network check is happening.
      return Boolean(store.info.busy && store.info.checking);
    }
    function updateUI() {
      if (isChecking()) {
        if (!store.showCheck && store.timer === null) {
          // Fast checks finish with a timestamp and no intermediate label flash.
          store.timer = setTimeout(() => {
            store.timer = null;
            if (isChecking()) {
              store.showCheck = true;
              store.paint?.();
            }
          }, 180);
        }
      } else {
        if (store.timer !== null) clearTimeout(store.timer);
        store.timer = null;
        store.showCheck = false;
      }
      store.paint?.();
    }
    function acceptVersion(info) {
      if (!info || !Number.isFinite(info.revision) || info.revision <= store.info.revision) return;
      store.info = info;
      if (!info.busy) store.idle = info;
      store.hint = "";
      updateUI();
    }
    function paint() {
      const info = store.info;
      const pending = store.pending;
      const checking = isChecking();
      const fastCheck = checking && !store.showCheck;
      const shown = fastCheck ? store.idle : info;
      const active = !!(pending || info.busy);
      const actionWaiting = pending && info.revision <= pending.before;
      const visualActive = (info.busy || actionWaiting && pending?.kind !== "check" || pending?.kind === "restart") && !fastCheck;
      const loading = !checking && (info.busy || pending?.kind === "download" && actionWaiting);
      const restart = pending?.kind === "restart";
      const progressValue = loading
        ? (Number.isFinite(info.progress) ? info.progress : pending?.kind === "download" && !info.busy ? 0 : null)
        : null;
      if (button.getAttribute("aria-disabled") !== String(active)) {
        button.setAttribute("aria-disabled", String(active));
      }
      if (visualActive) button.setAttribute("data-liquid-working", "");
      else button.removeAttribute("data-liquid-working");
      progress.hidden = !Number.isFinite(progressValue);
      if (!progress.hidden) progress.value = progressValue;
      else progress.removeAttribute("value");

      const latest = info.latest || store.idle.latest;
      const versionLabel = `Установлена v${APP_VERSION} · GitHub ${latest ? "v" + latest : "—"}`;
      if (versions.textContent !== versionLabel) versions.textContent = versionLabel;
      if (versions.title !== versionLabel) versions.title = versionLabel;
      let status = shown.message || "Автоматическая проверка при запуске. Скачивание вручную.";
      // A cached check publishes the last actual outcome and timestamp unchanged.
      // Never replace the result with a countdown/warning or fake a new timestamp.
      if (checking && store.showCheck) status = "Проверка GitHub…";
      else if (restart) status = "Перезапускаем плеер для установки…";
      else if (loading && !info.busy) status = "Подготовка загрузки…";
      if (info.busy && Number.isFinite(info.progress)) status += " · " + info.progress + "%";
      let statusTitle = status;
      if (Number.isFinite(shown.checked_at) && shown.checked_at > 0 && !shown.busy &&
          (!checking || fastCheck) && !restart && !loading && !shown.ready && !Number.isFinite(shown.progress)) {
        const time = new Date(shown.checked_at).toLocaleTimeString("ru-RU", {hour:"2-digit",minute:"2-digit",second:"2-digit"});
        statusTitle += " · Последняя успешная проверка: " + time;
        status += " · " + time;
      }
      const messageText = store.hint || status;
      const messageTitle = store.hint || statusTitle;
      if (message.textContent !== messageText) message.textContent = messageText;
      if (message.title !== messageTitle) message.title = messageTitle;

      const buttonText = restart ? "Установка…" : checking && store.showCheck ? "Проверка…"
        : loading ? (Number.isFinite(progressValue) ? "Загрузка…" : "Проверка…")
        : shown.ready ? "Перезапустить" : shown.available ? "Скачать" : "Проверить";
      if (button.textContent !== buttonText) button.textContent = buttonText;
    }
    store.paint = paint;
    window.__liquidVersion = acceptVersion;
    async function loadVersion() {
      const response = await window.__ytmFeatures.getAppStatus();
      const info = JSON.parse(response.body).liquid;
      if (!info) throw new Error();
      acceptVersion(info);
    }
    async function refreshVersion(manual) {
      if (manual && (store.pending || store.info.busy)) return;
      const before = store.info.revision;
      let action = null;
      if (manual) {
        const info = store.info;
        action = {
          kind: info.ready ? "restart" : info.available && info.latest ? "download" : "check",
          before,
        };
        store.pending = action;
        store.hint = "";
        updateUI();
      }
      try {
        if (action) {
          await window.__ytmFeatures.triggerAction(action.kind === "restart" ? "restart_release"
            : action.kind === "download" ? "download_release:" + store.info.latest : "refresh_release");
          if (action.kind === "restart") return;
        }
        await loadVersion();
      } catch (error) {
        if (store.info.revision <= before || action?.kind === "restart") {
          store.hint = action?.kind === "restart" ? "Не удалось перезапустить плеер."
            : error?.message || "Не удалось получить состояние обновления. Повторите проверку.";
        }
        if (store.pending === action) store.pending = null;
      } finally {
        if (action?.kind !== "restart" && store.pending === action) store.pending = null;
        updateUI();
      }
    }
    paint();
    button.addEventListener("click", () => refreshVersion(true));
    group.appendChild(release);
    refreshVersion(false);

    // clear cache
    const cacheCard = document.createElement("div");
    cacheCard.className = "ytm-settings-card";
    setHTML(cacheCard, `
      <div class="ytm-card-details">
        <div class="ytm-card-name">Очистить кэш и перезагрузить</div>
        <div class="ytm-card-summary">Сбросить локальный кэш WebView, кэш текстов песен и обновить страницу.</div>
      </div>
      <button class="ytm-action-btn" id="ytm-act-cache">Очистить кэш</button>
    `);
    cacheCard.querySelector("#ytm-act-cache")?.addEventListener("click", () => triggerAction("clear_cache"));
    group.appendChild(cacheCard);

    // reset session
    const resetCard = document.createElement("div");
    resetCard.className = "ytm-settings-card";
    setHTML(resetCard, `
      <div class="ytm-card-details">
        <div class="ytm-card-name">Сброс данных сессии</div>
        <div class="ytm-card-summary">Удалить cookie, хранилище сайта и выйти из аккаунта.</div>
      </div>
      <button class="ytm-action-btn" id="ytm-act-reset">Сбросить сессию</button>
    `);
    resetCard.querySelector("#ytm-act-reset")?.addEventListener("click", () => triggerAction("reset_session"));
    group.appendChild(resetCard);

    container.appendChild(group);
  }

  function renderModal() {
    let modal = document.getElementById(MODAL_ID);
    if (!modal) {
      modal = document.createElement("div");
      modal.id = MODAL_ID;
      document.body.appendChild(modal);
    }

    setHTML(modal, `
      <div class="ytm-modal-box">
        <div class="ytm-modal-topbar">
          <div class="ytm-modal-heading">
            Настройки YouTube Music
            <span>${APP_VERSION ? `v${APP_VERSION} ` : ""}Liquid · Liebezx</span>
          </div>
          <label class="ytm-modal-search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
            <input type="search" id="ytm-settings-search" placeholder="Поиск настроек" aria-label="Поиск настроек" autocomplete="off" spellcheck="false">
          </label>
          <button class="ytm-modal-close" id="ytm-modal-close-btn" title="Закрыть настройки">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>
        <div class="ytm-modal-body">
          <div class="ytm-modal-tabs" role="tablist" aria-orientation="vertical">
            <button role="tab" class="ytm-tab-button ${activeTab === "general" ? "active" : ""}" data-tab="general">
              <svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
              Общие
            </button>
            <button role="tab" class="ytm-tab-button ${activeTab === "lyrics" ? "active" : ""}" data-tab="lyrics">
              <svg viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
              Текст песни
            </button>
            <button role="tab" class="ytm-tab-button ${activeTab === "audio" ? "active" : ""}" data-tab="audio">
              <svg viewBox="0 0 24 24"><path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/></svg>
              Звук и эквалайзер
            </button>
            <button role="tab" class="ytm-tab-button ${activeTab === "tweaks" ? "active" : ""}" data-tab="tweaks">
              <svg viewBox="0 0 24 24"><path d="M7 2v11h3v9l7-12h-4l4-8z"/></svg>
              Оформление и фичи
            </button>
            <button role="tab" class="ytm-tab-button ${activeTab === "scrobble" ? "active" : ""}" data-tab="scrobble">
              <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9V8h2v8zm4 0h-2V8h2v8z"/></svg>
              Скробблинг
            </button>
            <button role="tab" class="ytm-tab-button ${activeTab === "system" ? "active" : ""}" data-tab="system">
              <svg viewBox="0 0 24 24"><path d="M11 17h2v-6h-2v6zm1-15C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zM11 9h2V7h-2v2z"/></svg>
              Система
            </button>
          </div>
          <div class="ytm-modal-main" id="ytm-modal-content-area"></div>
        </div>
      </div>
    `);

    modal.querySelector("#ytm-modal-close-btn")?.addEventListener("click", closeSettingsScreen);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeSettingsScreen();
    });

    const tabButtons = Array.from(modal.querySelectorAll(".ytm-tab-button"));
    const selectTab = (btn, focus = false) => {
      activeTab = btn.dataset.tab;
      storeTab(activeTab);
      tabButtons.forEach((b) => {
        const selected = b === btn;
        b.classList.toggle("active", selected);
        b.setAttribute("aria-selected", String(selected));
        b.tabIndex = selected ? 0 : -1;
      });
      if (focus) btn.focus();
      const search = modal.querySelector("#ytm-settings-search");
      if (search && searchQuery) {
        search.value = "";
        searchQuery = "";
      }
      renderActiveContent(false);
    };
    tabButtons.forEach((btn) => {
      btn.setAttribute("aria-selected", String(btn.dataset.tab === activeTab));
      btn.tabIndex = btn.dataset.tab === activeTab ? 0 : -1;
      btn.addEventListener("click", () => selectTab(btn));
      btn.addEventListener("keydown", (e) => {
        const index = tabButtons.indexOf(btn);
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (step) {
          e.preventDefault();
          selectTab(tabButtons[(index + step + tabButtons.length) % tabButtons.length], true);
        } else if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          selectTab(tabButtons[e.key === "Home" ? 0 : tabButtons.length - 1], true);
        }
      });
    });

    const search = modal.querySelector("#ytm-settings-search");
    search?.addEventListener("input", () => {
      searchQuery = search.value.trim().toLowerCase();
      renderActiveContent(false);
    });
    search?.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && search.value) {
        e.preventDefault();
        e.stopPropagation();
        search.value = "";
        searchQuery = "";
        renderActiveContent(false);
      }
    });

    renderActiveContent(false);
  }

  const TAB_RENDERERS = {
    general: (area) => renderGeneral(area),
    lyrics: (area) => renderLyrics(area),
    audio: (area) => renderAudio(area),
    tweaks: (area) => renderTweaks(area),
    scrobble: (area) => renderScrobble(area),
    system: (area) => renderSystem(area),
  };

  function renderSearchResults(area) {
    let matches = 0;
    for (const tab of TABS) {
      const section = document.createElement("section");
      section.className = "ytm-search-section";
      TAB_RENDERERS[tab](section);
      const cards = Array.from(section.querySelectorAll(".ytm-settings-card"));
      let visible = 0;
      for (const card of cards) {
        const hit = (card.textContent || "").toLowerCase().includes(searchQuery);
        card.hidden = !hit;
        if (hit) visible++;
      }
      if (!visible) continue;
      matches += visible;
      for (const child of Array.from(section.children)) {
        if (child.tagName === "P") child.remove();
      }
      area.appendChild(section);
    }
    if (!matches) {
      const empty = document.createElement("div");
      empty.className = "ytm-search-empty";
      empty.textContent = `По запросу «${searchQuery}» ничего не найдено.`;
      area.appendChild(empty);
    }
  }

  function renderActiveContent(preserveScroll = true) {
    const area = document.getElementById("ytm-modal-content-area");
    if (!area) return;
    const scrollTop = preserveScroll ? area.scrollTop : 0;
    const focusedKey = preserveScroll ? document.activeElement?.dataset?.key : null;
    area.textContent = "";

    if (searchQuery) renderSearchResults(area);
    else (TAB_RENDERERS[activeTab] || TAB_RENDERERS.general)(area);

    area.scrollTop = scrollTop;
    if (focusedKey && typeof CSS === "object" && CSS.escape) {
      area.querySelector?.(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus?.();
    }
  }

  function openSettingsScreen() {
    window.__liquidDismissUpdateNotice?.();
    isOpen = true;
    searchQuery = "";
    renderModal();
    const modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.add("open");
    setTimeout(() => modal?.querySelector?.(".ytm-tab-button.active")?.focus?.(), 0);
  }

  window.__ytmOpenSettings = openSettingsScreen;
  // Explicit navigation from the update micro-notice, never a download action.
  window.__ytmOpenUpdateSettings = () => {
    activeTab = "system";
    storeTab(activeTab);
    openSettingsScreen();
  };

  function closeSettingsScreen() {
    isOpen = false;
    const modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.remove("open");
    window.__liquidUpdateNoticeReady?.();
  }

  function toggleSettingsScreen() {
    if (isOpen) closeSettingsScreen();
    else openSettingsScreen();
  }

  function installHeaderElements() {
    injectStyles();
    const existing = document.getElementById(HEADER_BTN_ID);
    if (existing?.isConnected) return;

    // Insert or acquire dedicated gear button in header
    const rightContent = document.querySelector("ytmusic-nav-bar #right-content, #nav-bar #right-content");
    if (rightContent) {
      let gearBtn = document.getElementById(HEADER_BTN_ID);
      if (!gearBtn) {
        gearBtn = document.createElement("button");
        gearBtn.id = HEADER_BTN_ID;
        gearBtn.setAttribute("title", "Настройки YouTube Music");
        gearBtn.setAttribute("aria-label", "Настройки YouTube Music");
        setHTML(gearBtn, GEAR_ICON_SVG);
        gearBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleSettingsScreen();
        });
        rightContent.insertBefore(gearBtn, rightContent.firstChild);
      }
    }
  }

  // document click listener for header button
  document.addEventListener("click", (e) => {
    const target = e.target;
    if (!target) return;

    const headerBtn = target.closest?.(`#${HEADER_BTN_ID}`);
    if (headerBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleSettingsScreen();
    }
  }, true);

  // keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen && !document.getElementById("ytm-restart-dialog")) {
      closeSettingsScreen();
    }
    if (isOpen && (e.ctrlKey || e.metaKey) && !e.shiftKey && String(e.key).toLowerCase() === "f") {
      const search = document.getElementById("ytm-settings-search");
      if (search) {
        e.preventDefault();
        search.focus();
        search.select?.();
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ",") {
      e.preventDefault();
      toggleSettingsScreen();
    }
  });

  // sync ui when settings change
  window.addEventListener("ytm-settings-changed", () => {
    if (isOpen) {
      renderActiveContent();
    }
  });

  // throttled header install (narrows observer from documentElement to ytmusic-nav-bar, disconnects once mounted)
  let installScheduled = false;
  let observingNavOnly = false;
  let headerInstallInterval = null;
  let headerInstallStopTimer = null;
  const stopHeaderTimers = () => {
    if (headerInstallInterval) {
      clearInterval(headerInstallInterval);
      headerInstallInterval = null;
    }
    if (headerInstallStopTimer) {
      clearTimeout(headerInstallStopTimer);
      headerInstallStopTimer = null;
    }
  };
  const isHeaderMounted = () => {
    const btn = document.getElementById(HEADER_BTN_ID);
    return Boolean(btn && btn.isConnected !== false);
  };
  const observer = new MutationObserver(() => {
    if (!observingNavOnly) {
      const navEl = document.querySelector("ytmusic-nav-bar");
      if (navEl) {
        observingNavOnly = true;
        observer.disconnect();
        observer.observe(navEl, { childList: true, subtree: true });
      }
    }
    if (isHeaderMounted()) {
      observer.disconnect();
      stopHeaderTimers();
      return;
    }
    if (installScheduled) return;
    installScheduled = true;
    setTimeout(() => {
      installScheduled = false;
      installHeaderElements();
      if (isHeaderMounted()) {
        observer.disconnect();
        stopHeaderTimers();
      }
    }, 300);
  });

  const tryInstallHeader = () => {
    installHeaderElements();
    if (isHeaderMounted()) {
      observer.disconnect();
      stopHeaderTimers();
    }
  };

  const install = () => {
    if (!document.documentElement) {
      setTimeout(install, 50);
      return;
    }
    installHeaderElements();
    document.addEventListener("yt-navigate-finish", tryInstallHeader, true);
    if (isHeaderMounted()) {
      observer.disconnect();
      stopHeaderTimers();
      return;
    }

    const nav = document.querySelector("ytmusic-nav-bar");
    observingNavOnly = Boolean(nav);
    observer.observe(nav || document.documentElement, { childList: true, subtree: true });

    stopHeaderTimers();
    headerInstallInterval = setInterval(tryInstallHeader, 500);
    headerInstallStopTimer = setTimeout(() => {
      stopHeaderTimers();
    }, 10_000);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", install, { once: true });
  } else {
    install();
  }
})();
