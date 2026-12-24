(() => {
  if (window.__liquidReload || window !== window.top || location.origin !== "https://music.youtube.com") return;

  // Only remember text fields the user actually touched. No storage or polling.
  const initial = new WeakMap();
  const edits = new Set();
  let prompt;
  function field(event) {
    const el = event.composedPath()[0];
    if (!(el instanceof HTMLElement)) return;
    const input = el.closest('textarea,input,[contenteditable="true"],[contenteditable="plaintext-only"]');
    if (!input || input.closest('ytmusic-search-box,[role=search],[role=searchbox],#ytm-settings-search,[data-role=destination-filter]')) return;
    if (input.tagName === 'INPUT' && !['text','url','email','tel'].includes(input.type)) return;
    return input;
  }
  const value = el => el.isContentEditable ? el.innerText : el.value;
  function remember(event) {
    const el = field(event);
    if (el && !initial.has(el)) initial.set(el, value(el));
  }
  document.addEventListener('focusin', remember, true);
  document.addEventListener('beforeinput', remember, true);
  document.addEventListener('input', event => {
    const el = field(event);
    if (!el) return;
    if (!initial.has(el)) initial.set(el, el.defaultValue ?? '');
    for (const other of edits) if (!other.isConnected) edits.delete(other);
    if (initial.get(el) === value(el)) edits.delete(el);
    else edits.add(el);
  }, true);

  function hasDraft() {
    for (const el of edits) {
      if (!el.isConnected || initial.get(el) === value(el)) {
        edits.delete(el);
        continue;
      }
      // A collapsed comment editor can still hold a live draft.
      if (el.closest('dialog:not([open]),[role=dialog][aria-hidden=true]')) continue;
      return true;
    }
    return false;
  }

  // A click represents both pointer and keyboard activation. Never approve
  // a redirect on pointerdown: a user can still cancel that gesture.
  window.addEventListener('click', event => {
    if (!event.isTrusted || event.button !== 0) return;
    const path = event.composedPath();
    const matches = selector => path.some(el => el.matches?.(selector));
    const comment = matches('ytmusic-comment-simplebox-renderer,ytd-comment-simplebox-renderer,ytmusic-commentbox-renderer,ytmusic-commentbox,#simplebox-placeholder,#placeholder-area,#commentbox-placeholder');
    if (comment) {
      if (window.ytcfg?.get?.('LOGGED_IN') !== false) return;
    } else if (!matches('.sign-in-link,ytmusic-sign-in-button-renderer,a[href*="/signin"],a[href*="accounts.google.com/ServiceLogin"]')) {
      return;
    }
    const message = comment
      ? 'Чтобы оставить комментарий, войдите в YouTube Music.'
      : 'Страница входа Google откроется в этом окне.';
    if (!window.confirm(message)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  // Keep a confirmation for drafts on navigation.
  let approvedUntil = 0;
  window.addEventListener('beforeunload', event => {
    if (!hasDraft() || (approvedUntil && performance.now() < approvedUntil)) {
      approvedUntil = 0;
      event.stopImmediatePropagation();
    } else {
      event.preventDefault();
      event.returnValue = true;
    }
  }, true);
  function reload() {
    approvedUntil = performance.now() + 1200;
    window.location.reload();
  }

  window.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
    if (event.key !== 'F5' && !(event.ctrlKey && (event.code === 'KeyR' || event.key.toLowerCase() === 'r'))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) window.__liquidReload();
  }, true);

  window.__liquidReload = () => {
    if (prompt?.open) return;
    if (!hasDraft()) return reload();

    prompt = {open:true};
    try {
      if (window.confirm('Несохранённый текст может пропасть.')) reload();
    } finally {
      prompt = undefined;
    }
  };
})();
