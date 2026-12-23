// Keep both tools out of the initial home-page work. Only request bundles when needed.
(() => {
  if (window.__ytmLoadTransfer) return;
  let transfer;
  window.__ytmLoadTransfer = () => {
    if (!transfer) {
      transfer = window.__ytmFeatures.triggerAction("load_transfer")
        .catch(() => false)
        .then(() => {
          if (!window.__ytmSpotify) transfer = null;
          return Boolean(window.__ytmSpotify);
        });
    }
    return transfer;
  };

  let loading = false;
  async function onPlaylist() {
    if (loading || location.pathname !== "/playlist" || !document.body) return;
    loading = true;
    try {
      await window.__ytmFeatures.triggerAction("load_playlist");
    } catch {
      return;
    } finally {
      loading = false;
    }
    if (!window.__ytmPlaylistManager) return;
    document.removeEventListener("yt-navigate-finish", onPlaylist, { capture: true });
    window.removeEventListener("popstate", onPlaylist);
    window.navigation?.removeEventListener("currententrychange", onPlaylist);
    document.removeEventListener("DOMContentLoaded", onPlaylist);
  }

  document.addEventListener("yt-navigate-finish", onPlaylist, { capture: true });
  window.addEventListener("popstate", onPlaylist);
  window.navigation?.addEventListener("currententrychange", onPlaylist);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onPlaylist, { once: true });
  } else {
    onPlaylist();
  }
})();
