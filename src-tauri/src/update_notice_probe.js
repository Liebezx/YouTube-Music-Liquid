(() => {
  if (location.origin !== "https://music.youtube.com" || window !== window.top ||
      window.__liquidUpdateNoticeInstalled) return;
  const api = window.__ytmFeatures;
  if (!api?.claimUpdateNotice || !api?.getAppStatus) return;
  window.__liquidUpdateNoticeInstalled = true;

  const TOAST_ID = "ytm-liquid-update-notice";
  const STYLE_ID = "ytm-liquid-update-notice-style";
  const TIMEOUT_MS = 12000;
  let info = null, pending = false, lastAttempt = null, granted = null;
  let bootstrapped = false, toast = null, timer = 0, toastVersion = null;

  function canShow() {
    return Boolean(document.body && !document.hidden && !document.fullscreenElement &&
      (typeof document.hasFocus !== "function" || document.hasFocus()) &&
      navigator.onLine !== false &&
      !document.getElementById("ytm-settings-modal")?.classList?.contains("open"));
  }

  function candidate(status = info) {
    if (!status?.notice_candidate || !status.available || status.busy || status.ready ||
        typeof status.latest !== "string" || status.latest.length > 40 ||
        !/^\d+\.\d+\.\d+$/.test(status.latest) ||
        !Number.isSafeInteger(status.checked_at) || status.checked_at <= 0) return null;
    return {version: status.latest, checkedAt: status.checked_at,
      key: status.latest + ":" + status.checked_at};
  }

  function dismiss() {
    if (timer) window.clearTimeout(timer);
    timer = 0;
    toast?.remove();
    toast = null;
    toastVersion = null;
  }

  function installStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${TOAST_ID} {
        position: fixed; top: calc(var(--liebe-tb-height, 34px) + 68px); right: 18px;
        z-index: 2147480000; box-sizing: border-box; width: min(304px, calc(100vw - 36px));
        display: flex; flex-direction: column; gap: 10px;
        padding: 13px 14px 12px; border-radius: 16px;
        color: #f5f5f8; background: #23232df5;
        border: 1px solid #ffffff20; box-shadow: 0 8px 30px #0005;
        font: 13px/1.4 "Segoe UI", Roboto, sans-serif;
        pointer-events: auto;
      }
      #${TOAST_ID} .liquid-notice-title {
        font-size: 11px; font-weight: 600; color: #c7c7d2; letter-spacing: .02em;
        display: flex; align-items: center; gap: 7px;
      }
      #${TOAST_ID} .liquid-notice-title::before {
        content: ""; width: 7px; height: 7px; flex-shrink: 0;
        border-radius: 50%; background: var(--ytmx-accent, #dc4964);
      }
      #${TOAST_ID} .liquid-notice-message { font-size: 15px; font-weight: 600; overflow-wrap:anywhere; }
      #${TOAST_ID} .liquid-notice-actions { display:flex; align-items:center; gap:8px; }
      #${TOAST_ID} button {
        font: inherit; color: inherit; border: 0; border-radius: 999px;
        background: #ffffff14; padding: 6px 12px; cursor: pointer;
      }
      #${TOAST_ID} button:hover { background: #ffffff22; }
      #${TOAST_ID} button:focus-visible { outline:2px solid var(--ytmx-accent,#dc4964); outline-offset:2px; }
      #${TOAST_ID} .liquid-notice-dismiss { margin-inline-start:auto; min-width:30px; padding:5px; }
    `;
    (document.head || document.body).appendChild(style);
  }

  function show(version) {
    if (!canShow() || toast) return false;
    installStyle();
    const el = document.createElement("aside");
    el.id = TOAST_ID;
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "Обновление Liquid");
    const title = document.createElement("div");
    title.className = "liquid-notice-title";
    title.textContent = "LIQUID · ОБНОВЛЕНИЕ";
    const message = document.createElement("div");
    message.className = "liquid-notice-message";
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    message.textContent = "Доступна версия v" + version;
    const actions = document.createElement("div");
    actions.className = "liquid-notice-actions";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "Обновления";
    open.addEventListener("click", () => {
      dismiss();
      const openSettings = window.__ytmOpenUpdateSettings || window.__ytmOpenSettings;
      if (typeof openSettings === "function") openSettings();
    });
    const close = document.createElement("button");
    close.type = "button";
    close.className = "liquid-notice-dismiss";
    close.textContent = "×";
    close.setAttribute("aria-label", "Закрыть уведомление");
    close.addEventListener("click", dismiss);
    actions.append(open, close);
    el.append(title, message, actions);
    // No focus is stolen; playback and every other control remain usable.
    document.body.appendChild(el);
    toast = el;
    toastVersion = version;
    timer = window.setTimeout(dismiss, TIMEOUT_MS);
    return true;
  }

  async function claim(offer) {
    pending = true;
    try {
      const response = await api.claimUpdateNotice(offer.version, offer.checkedAt);
      const result = JSON.parse(response.body || "{}");
      if (result.kind === "show" && result.version === offer.version) {
        lastAttempt = offer.key;
        // If focus was lost while the local bridge returned, hold the granted
        // notice until the player is visible again instead of wasting it.
        granted = {version: offer.version};
      } else if (result.kind === "not_due") {
        lastAttempt = offer.key;
      }
      // Native "retry" means not foreground or a stale candidate. Wait for
      // the next focus/status event, never retry in a tight loop.
    } catch { lastAttempt = offer.key; }
    finally {
      pending = false;
      const current = candidate();
      if (granted) consider(true);
      if (current && current.key !== offer.key) consider();
    }
  }

  function consider(grantOnly = false) {
    if (!canShow()) return;
    const offer = candidate();
    if (granted) {
      if (offer?.version === granted.version && show(granted.version)) {
        lastAttempt = offer.key;
        granted = null;
        return;
      }
      if (!info?.busy && offer?.version !== granted.version) granted = null;
    }
    if (grantOnly || !offer || pending || toast || offer.key === lastAttempt) return;
    void claim(offer);
  }

  function receive(status) {
    if (!status || !Number.isFinite(status.revision) ||
        (info && status.revision <= info.revision)) return;
    info = status;
    if (toastVersion && !info.busy && candidate()?.version !== toastVersion) dismiss();
    consider();
  }

  async function wake() {
    if (!canShow()) return;
    // One local status read per document handles navigation/reload. The real
    // GitHub checks are still entirely owned by the existing native updater.
    if (!info && !bootstrapped) {
      bootstrapped = true;
      try { receive(JSON.parse((await api.getAppStatus()).body).liquid); } catch {}
    }
    consider();
  }

  window.__liquidUpdateNoticeStatus = receive;
  window.__liquidUpdateNoticeReady = wake;
  window.__liquidDismissUpdateNotice = dismiss;
  window.addEventListener("focus", wake, {passive: true});
  window.addEventListener("blur", dismiss, {passive: true});
  window.addEventListener("online", wake, {passive: true});
  window.addEventListener("offline", dismiss, {passive: true});
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) dismiss();
    else void wake();
  }, {passive: true});
  if (!document.body) document.addEventListener("DOMContentLoaded", wake, {once: true});
  else void wake();
})();
