//! Builds the Tauri window, injects page probes, and gates navigation/title messages.
#![recursion_limit = "256"]

mod adblock;
mod controls;
mod dialogs;
mod feature_bridge;
mod stall_diagnostic;
mod liquid_update;
mod lyrics;
mod notifications;
mod platform;
mod presence;
mod scrobble;
mod scrobble_auth;
mod settings;
mod spotify;
mod spotify_bridge;
mod transfer;
#[cfg(windows)]
mod tray_popup;
mod url_policy;
mod windows_media;
#[cfg(windows)]
mod work_units;

use adblock::AdBlockController;
use controls::AppState;
use notifications::NotificationController;
use presence::{PresenceController, PresenceMessage};
use scrobble::ScrobbleController;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{Manager, Theme, Url, WebviewUrl, WindowEvent};
use url_policy::{is_allowed_navigation_url, is_youtube_music_url};

const YOUTUBE_MUSIC_URL: &str = "https://music.youtube.com";
const ADDITIONAL_BROWSER_ARGS: &str = "--autoplay-policy=no-user-gesture-required --js-flags=--max-old-space-size=1024 --disk-cache-size=268435456 --media-cache-size=33554432 --gpu-rasterization-msaa-sample-count=0 --enable-features=CalculateNativeWinOcclusion,UseEcoQoSForBackgroundProcess,QuickIntensiveTimerThrottlingAfterLoading --disable-features=BackForwardCache,SpareRendererForSitePerProcess,Translate,OptimizationHints,AutofillServerCommunication,InterestFeedContentSuggestions,LiveCaption,MediaRouter,HardwareMediaKeyHandling,SkiaGraphite,SubresourceFilter,Vulkan,UnsafeWebGPU,msWebOOUI,msPdfOOUI,Prerender2,NavigationPredictor,BackgroundSync,PeriodicBackgroundSync,MetricsReporting,HeavyAdIntervention,PrivacySandboxSettings4,TopicsAPI,BrowsingTopics,AttributionReportingCrossAppWeb,InterestGroupStorage,Fledge,AdInterestGroupAPI,FedCm,SafeBrowsingEnhancedProtection,GlobalMediaControls,PreloadMediaEngagementData,MediaEngagementBypassAutoplayPolicies,AutofillCreditCardUpload,AutofillEnableAccountWalletStorage,ReadingMode,LensOverlay,ShowFeaturedTabs,msEdgeShoppingAssist,msEdgeWorkspaces,msEdgeSidebar,msEdgeMiniMenu,msPdfInlineViewer,msEdgeVisualSearch --disable-domain-reliability --disable-background-networking --disable-speech-api --no-pings --disable-component-update --disable-crash-reporter --disable-sync --disable-breakpad --disable-default-apps --disable-extensions --no-default-browser-check --no-first-run --disable-logging --log-level=3";
pub const DESKTOP_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CYBER_TITLEBAR_SCRIPT: &str = include_str!("cyber_titlebar_probe.js");
const AD_BLOCK_SCRIPT: &str = include_str!("adblock_probe.js");
const FEATURE_PROBE_SCRIPT: &str = include_str!("feature_probe.js");
const UI_THEME_SCRIPT: &str = include_str!("ui_theme_probe.js");
const AUDIO_ENGINE_SCRIPT: &str = include_str!("audio_engine_probe.js");
const SYNCED_LYRICS_SCRIPT: &str = include_str!("synced_lyrics_probe.js");
const OUTPUT_DEVICE_SCRIPT: &str = include_str!("output_device_probe.js");
const EQUALIZER_SCRIPT: &str = include_str!("equalizer_probe.js");
const PRECISE_VOLUME_SCRIPT: &str = include_str!("precise_volume_probe.js");
const EXPONENTIAL_VOLUME_SCRIPT: &str = include_str!("exponential_volume_probe.js");
const PLAYBACK_SPEED_SCRIPT: &str = include_str!("playback_speed_probe.js");
const SKIP_DISLIKED_SCRIPT: &str = include_str!("skip_disliked_probe.js");
const NAVIGATION_SCRIPT: &str = include_str!("navigation_probe.js");
const SPONSORBLOCK_SCRIPT: &str = include_str!("sponsorblock_probe.js");
const BLUR_NAV_BAR_SCRIPT: &str = include_str!("blur_nav_bar_probe.js");
const DISABLE_AUTOPLAY_SCRIPT: &str = include_str!("disable_autoplay_probe.js");
const VIDEO_TOGGLE_SCRIPT: &str = include_str!("video_toggle_probe.js");
const AMBIENT_MODE_SCRIPT: &str = include_str!("ambient_mode_probe.js");
const CROSSFADE_SCRIPT: &str = include_str!("crossfade_probe.js");
const RESUME_PLAYBACK_SCRIPT: &str = include_str!("resume_playback_probe.js");
const REPLACE_DOWNLOAD_MENU_SCRIPT: &str = include_str!("replace_download_menu_probe.js");
const SETTINGS_PROBE_SCRIPT: &str = include_str!("settings_probe.js");
const YTM_TRANSFER_SCRIPT: &str = include_str!("ytm_transfer_probe.js");
const SPOTIFY_TRANSFER_SCRIPT: &str = include_str!("spotify_transfer_probe.js");
const PLAYLIST_MANAGER_DATA_SCRIPT: &str = include_str!("playlist_manager_data.js");
const PLAYLIST_MANAGER_SCRIPT: &str = include_str!("playlist_manager_probe.js");
const SHORTCUT_HELP_SCRIPT: &str = include_str!("shortcut_help_probe.js");
const RELOAD_GUARD: &str = include_str!("reload_guard.js");
const AUTH_RECOVERY_SCRIPT: &str = include_str!("auth_recovery_probe.js");
const NONSTOP_SCRIPT: &str = include_str!("nonstop_probe.js");
const TRACK_PROBE_SCRIPT: &str = include_str!("track_probe.js");

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum NewWindowAction {
    NavigateInMainWebview,
    OpenExternal,
    Deny,
}

// Hidden diagnostics hook: run with YT_MUSIC_ADBLOCK_SELF_TEST=1 and the window
// title should briefly become ADBLOCK_SELF_TEST:PASS when native blocking works.
const AD_BLOCK_SELF_TEST_SCRIPT: &str = r#"
(() => {
  if (!window.__ytMusicTauriAdBlockSelfTest) {
    window.__ytMusicTauriAdBlockSelfTest = true;
    fetch("https://googleads.g.doubleclick.net/pagead/id", { cache: "no-store" })
      .then((response) => {
        document.title = response.status === 204
          ? "ADBLOCK_SELF_TEST:PASS"
          : `ADBLOCK_SELF_TEST:FAIL:${response.status}`;
      })
      .catch((error) => {
        document.title = `ADBLOCK_SELF_TEST:FAIL:${error && error.name ? error.name : "ERROR"}`;
      });
  }
})();
"#;

// Keep the Windows package identity for the taskbar, Task Manager and Start.
pub fn is_packaged() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::ERROR_INSUFFICIENT_BUFFER,
            Storage::Packaging::Appx::GetCurrentPackageFullName,
        };
        let mut length = 0;
        unsafe {
            GetCurrentPackageFullName(&mut length, std::ptr::null_mut())
                == ERROR_INSUFFICIENT_BUFFER
        }
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    platform::allow_foreground_any();
    let settings = settings::load();
    let stored_scrobble = scrobble_auth::load();
    if let Ok(mut value) = settings.lock() {
        value.lastfm_session_key = stored_scrobble.lastfm_session_key.clone();
        value.listenbrainz_token = stored_scrobble.listenbrainz_token.clone();
    }
    let startup_enabled = platform::startup_enabled();
    if settings::snapshot(&settings).launch_at_startup != startup_enabled {
        settings::update(&settings, |value| value.launch_at_startup = startup_enabled);
    }
    let initial = settings::snapshot(&settings);
    let presence = PresenceController::new(initial.discord_rpc, initial.spotify_spoof);
    let scrobbler = ScrobbleController::new(settings.clone());
    let notifications = NotificationController::new(settings.clone());
    let adblock = AdBlockController::new(initial.ad_block);
    let presence_for_navigation = presence.clone();
    let presence_for_window = presence.clone();
    let scrobbler_for_navigation = scrobbler.clone();
    let scrobbler_for_window = scrobbler.clone();
    let scrobbler_for_events = scrobbler.clone();
    let notifications_for_navigation = notifications.clone();
    let notifications_for_window = notifications.clone();
    let notifications_for_events = notifications.clone();
    let adblock_for_webview = adblock.clone();
    let spotify = spotify::SpotifyController::new();
    let transfer = transfer::TransferController::new();
    let state = AppState {
        settings,
        presence,
        adblock,
        spotify,
        transfer,
        quitting: Arc::new(AtomicBool::new(false)),
    };
    let state_for_window_events = state.clone();
    let state_for_features = state.clone();
    let state_for_spotify = state.clone();
    let was_minimized_events = Arc::new(AtomicBool::new(false));
    let start_minimized = std::env::args().any(|argument| argument == "--minimized");

    let mut builder = tauri::Builder::default().plugin(tauri_plugin_notification::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                controls::show_main_window(app);
            }));
    }

    let state_flags = tauri_plugin_window_state::StateFlags::all()
        & !tauri_plugin_window_state::StateFlags::DECORATIONS
        & !tauri_plugin_window_state::StateFlags::VISIBLE;

    builder
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["spotify_login", "spotify-session"])
                .with_state_flags(state_flags)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![dialogs::liquid_reply])
        .on_window_event(move |window, event| match event {
            WindowEvent::Destroyed if window.label().starts_with("liquid-dialog-") => dialogs::finish(window.app_handle(),window.label(),"cancel",""),
            WindowEvent::CloseRequested { api, .. }
                if window.label() == "main"
                    && settings::snapshot(&state_for_window_events.settings).close_to_tray
                    && !state_for_window_events.quitting.load(Ordering::Relaxed) =>
            {
                api.prevent_close();
                let _ = window.hide();
                set_main_webview_visible(window.app_handle(), false);
            }
            WindowEvent::Resized(_) if window.label() == "main" => {
                let minimized = window.is_minimized().unwrap_or(false);
                let prev = was_minimized_events.swap(minimized, Ordering::Relaxed);
                if minimized != prev {
                    set_main_webview_visible(
                        window.app_handle(),
                        !minimized && window.is_visible().unwrap_or(true),
                    );
                }
            }
            WindowEvent::Focused(true) if window.label() == "main" => {
                // Losing keyboard focus doesn't mean a visible player is idle.
                set_main_webview_visible(window.app_handle(), true);
            }
            WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
                if window.label() == "main" =>
            {
                state_for_window_events.presence.clear();
                scrobbler_for_events.clear();
                notifications_for_events.clear();
            }
            _ => {}
        })
        .setup(move |app| {
            let music_url = YOUTUBE_MUSIC_URL
                .parse()
                .expect("static YouTube Music URL must be valid");
            let blank_url = "about:blank"
                .parse()
                .expect("static about:blank URL must be valid");
            let app_for_new_window = app.handle().clone();
            let app_for_navigation = app.handle().clone();
            let app_for_landing = app.handle().clone();

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(blank_url))
                .title("YouTube Music")
                .decorations(false)
                .shadow(true)
                .transparent(false)
                .theme(Some(Theme::Dark))
                .background_color(tauri::window::Color(18, 18, 18, 255))
                .inner_size(1280.0, 840.0)
                .min_inner_size(900.0, 620.0)
                .center()
                .devtools(cfg!(debug_assertions))
                .additional_browser_args(ADDITIONAL_BROWSER_ARGS)
                .zoom_hotkeys_enabled(false)
                .user_agent(DESKTOP_USER_AGENT)
                .initialization_script(initialization_script(&initial))
                .on_navigation(move |url| {
                    if dialogs::intercept_login(&app_for_navigation,url) { return false; }
                    if url_policy::is_youtube_landing_url(url) {
                        if let Some(window) = app_for_landing.get_webview_window("main") {
                            if let Ok(target) = Url::parse(YOUTUBE_MUSIC_URL) {
                                let _ = window.navigate(target);
                            }
                        }
                        return false;
                    }
                    if url_policy::is_auth_recovery_url(url) {
                        static LAST_RECOVERY: std::sync::atomic::AtomicU64 =
                            std::sync::atomic::AtomicU64::new(0);
                        let now = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_secs();
                        if now.saturating_sub(
                            LAST_RECOVERY.swap(now, std::sync::atomic::Ordering::Relaxed),
                        ) >= 3
                        {
                            if let Some(window) = app_for_navigation.get_webview_window("main") {
                                if let Ok(target) = Url::parse(YOUTUBE_MUSIC_URL) {
                                    let _ = window.navigate(target);
                                }
                            }
                        }
                        return false;
                    }

                    let allowed = is_allowed_navigation_url(url);

                    if !is_youtube_music_url(url) && !url_policy::is_auth_intermediate_url(url) {
                        presence_for_navigation.clear();
                        scrobbler_for_navigation.clear();
                        notifications_for_navigation.clear();
                    }
                    if !allowed && url.scheme() == "https" {
                        platform::open_url(url.as_str());
                    }

                    allowed
                })
                .on_new_window(move |url, _features| {
                    match new_window_action(&url) {
                        NewWindowAction::NavigateInMainWebview => {
                            if let Some(window) = app_for_new_window.get_webview_window("main") {
                                let _ = window.navigate(url);
                            }
                        }
                        NewWindowAction::OpenExternal => {
                            platform::open_url(url.as_str());
                        }
                        NewWindowAction::Deny => {}
                    }

                    NewWindowResponse::Deny
                })
                .on_document_title_changed(move |window, title| {
                    if let Some(cmd) = title.strip_prefix("YTMCMD:") {
                        match cmd {
                            "minimize" => {
                                let _ = window.minimize();
                            }
                            "maximize" => {
                                if window.is_maximized().unwrap_or(false) {
                                    let _ = window.unmaximize();
                                } else {
                                    let _ = window.maximize();
                                }
                            }
                            "close" => {
                                let _ = window.close();
                            }
                            "drag" => {
                                let _ = window.start_dragging();
                            }
                            _ => {}
                        }
                        return;
                    }

                    if feature_bridge::is_feature_title_message(&title) {
                        if window.url().ok().as_ref().is_some_and(is_youtube_music_url) {
                            feature_bridge::handle_title(&window, &title, &state_for_features);
                        }
                        return;
                    }

                    if spotify_bridge::is_spotify_title_message(&title) {
                        if window.url().ok().as_ref().is_some_and(is_youtube_music_url) {
                            spotify_bridge::handle_title(&window, &title, &state_for_spotify);
                        }
                        return;
                    }

                    // track_probe.js sends JSON through document.title so the remote
                    // YouTube page never gets direct access to Tauri commands.
                    if presence::is_presence_title_message(&title) {
                        if let Some(message) = presence::parse_presence_title(&title) {
                            if should_accept_presence_message(window.url().ok().as_ref(), &message)
                            {
                                match message {
                                    PresenceMessage::Track(track) => {
                                        let window_title = track.window_title();
                                        let _ = window.set_title(&window_title);
                                        controls::update_now_playing(
                                            window.app_handle(),
                                            Some(&track),
                                        );
                                        notifications_for_window
                                            .update(window.app_handle(), &track);
                                        windows_media::update(&window, Some(&track));
                                        scrobbler_for_window.update(track.clone());
                                        presence_for_window.update(track);
                                    }
                                    PresenceMessage::Clock(update) => {
                                        controls::update_media_clock(window.app_handle(), update);
                                        if let Some(track) = controls::current_track(window.app_handle()) {
                                            let _ = window.set_title(&track.window_title());
                                        }
                                    }
                                    PresenceMessage::Clear => {
                                        let _ = window.set_title("YouTube Music");
                                        controls::update_now_playing(window.app_handle(), None);
                                        controls::update_theme_palette(window.app_handle(), None);
                                        notifications_for_window.clear();
                                        windows_media::update(&window, None);
                                        scrobbler_for_window.clear();
                                        presence_for_window.clear();
                                    }
                                }
                            }
                        }
                        return;
                    }

                    if !title.trim().is_empty() {
                        let _ = window.set_title(&title);
                    }
                })
                .build()?;
            // Start the network request as soon as WebView2 is ready. Register
            // the request filter first, including for the initial navigation.
            let _ = window.set_zoom(initial.zoom.clamp(0.5, 2.0));
            let dialog_app=app.handle().clone();
            #[cfg(windows)]
            let work_unit_title = app.config().product_name.clone()
                .unwrap_or_else(|| "YouTube Music".to_string());
            #[cfg(windows)]
            let work_unit_udf = app.path().app_local_data_dir().ok();
            let _ = window.with_webview(move |webview| {
                dialogs::install(dialog_app,&webview);
                platform::configure_webview_performance(&webview);
                #[cfg(windows)]
                work_units::install(&webview, &work_unit_title, work_unit_udf.as_deref());
                adblock_for_webview.install(webview);
            });
            let _ = window.with_webview(platform::install_process_recovery);
            window.navigate(music_url)?;
            if !is_packaged() {
                if let Err(error) = platform::set_window_app_identity(&window) {
                    eprintln!("failed to set Windows window identity: {error}");
                }
            }
            #[cfg(windows)]
            {
                use windows::Win32::UI::WindowsAndMessaging::{
                    GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
                    SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_THICKFRAME,
                };
                if let Ok(hwnd) = window.hwnd() {
                    unsafe {
                        let style = GetWindowLongW(hwnd, GWL_STYLE);
                        let _ = SetWindowLongW(hwnd, GWL_STYLE, style | WS_THICKFRAME.0 as i32);
                        let _ = SetWindowPos(
                            hwnd,
                            None,
                            0,
                            0,
                            0,
                            0,
                            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
                        );
                    }
                }
            }
            let windows_settings = state.settings.clone();
            controls::install(app, state)?;
            windows_media::install(&window, windows_settings);
            if start_minimized {
                let _ = window.hide();
                set_main_webview_visible(app.handle(), false);
            } else {
                set_main_webview_visible(app.handle(), true);
                let _ = window.show();
                let _ = window.unminimize();
                platform::force_show_window(&window);
                let _ = window.set_focus();
            }
            // Shortcut COM and registry I/O don't belong on the first paint path.
            if !is_packaged() {
                std::thread::spawn(|| {
                    let _ = platform::register_app_identity();
                });
            }

            liquid_update::start(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running YouTube Music")
        .run(|_, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                liquid_update::on_exit();
            }
        });
}

fn initialization_script(settings: &settings::Settings) -> String {
    let ad_block = format!(
        "window.__ytMusicTauriAdBlockEnabled = {};",
        settings.ad_block
    );
    let features = format!(
        "window.__ytmFeatureConfig = {};",
        page_feature_config(settings)
    );
    let theme = UI_THEME_SCRIPT.replace("/* LIQUID_CSS */", include_str!("liquid.css"));
    let optional_tools = include_str!("optional_tools.js");
    let update_notice = include_str!("update_notice_probe.js");
    let self_test = if std::env::var_os("YT_MUSIC_ADBLOCK_SELF_TEST").is_some() {
        AD_BLOCK_SELF_TEST_SCRIPT
    } else {
        ""
    };

    // The bootstrap document and sign-in pages only need auth recovery.
    format!(
        r#"{AUTH_RECOVERY_SCRIPT}
if (location.origin === "https://music.youtube.com" && window === window.top) {{
{RELOAD_GUARD}
{NONSTOP_SCRIPT}
{ad_block}
{features}
{AD_BLOCK_SCRIPT}
{CYBER_TITLEBAR_SCRIPT}
{FEATURE_PROBE_SCRIPT}
{theme}
{AUDIO_ENGINE_SCRIPT}
{SYNCED_LYRICS_SCRIPT}
{OUTPUT_DEVICE_SCRIPT}
{EQUALIZER_SCRIPT}
{PRECISE_VOLUME_SCRIPT}
{EXPONENTIAL_VOLUME_SCRIPT}
{PLAYBACK_SPEED_SCRIPT}
{SKIP_DISLIKED_SCRIPT}
{NAVIGATION_SCRIPT}
{SPONSORBLOCK_SCRIPT}
{BLUR_NAV_BAR_SCRIPT}
{DISABLE_AUTOPLAY_SCRIPT}
{VIDEO_TOGGLE_SCRIPT}
{AMBIENT_MODE_SCRIPT}
{CROSSFADE_SCRIPT}
{RESUME_PLAYBACK_SCRIPT}
{REPLACE_DOWNLOAD_MENU_SCRIPT}
{optional_tools}
{SETTINGS_PROBE_SCRIPT}
{update_notice}
{SHORTCUT_HELP_SCRIPT}
{self_test}
{TRACK_PROBE_SCRIPT}
}}"#
    )
}

pub fn page_feature_config(settings: &settings::Settings) -> String {
    serde_json::json!({
        "discord_rpc": settings.discord_rpc,
        "ad_block": settings.ad_block,
        "close_to_tray": settings.close_to_tray,
        "launch_at_startup": settings.launch_at_startup,
        "start_minimized": settings.start_minimized,
        "zoom": settings.zoom,
        "synced_lyrics": settings.synced_lyrics,
        "lyrics_precise_timing": settings.lyrics_precise_timing,
        "lyrics_show_inexact": settings.lyrics_show_inexact,
        "lyrics_show_timecodes": settings.lyrics_show_timecodes,
        "lyrics_romanization": settings.lyrics_romanization,
        "lyrics_translation": settings.lyrics_translation,
        "lyrics_auto_sync": settings.lyrics_auto_sync,
        "lyrics_line_effect": settings.lyrics_line_effect,
        "lastfm_scrobbling": settings.lastfm_scrobbling,
        "lastfm_connected": settings.lastfm_session_key.is_some(),
        "listenbrainz_scrobbling": settings.listenbrainz_scrobbling,
        "listenbrainz_connected": settings.listenbrainz_token.is_some(),
        "notifications": settings.notifications,
        "windows_media_controls": settings.windows_media_controls,
        "custom_output_device": settings.custom_output_device,
        "output_device": settings.output_device,
        "equalizer": settings.equalizer,
        "equalizer_preset": settings.equalizer_preset,
        "equalizer_custom_gains": settings.equalizer_custom_gains,
        "precise_volume": settings.precise_volume,
        "exponential_volume": settings.exponential_volume,
        "volume_step": settings.volume_step,
        "navigation_controls": settings.navigation_controls,
        "playback_speed": settings.playback_speed,
        "playback_rate": settings.playback_rate,
        "skip_disliked": settings.skip_disliked,
        "sponsorblock": settings.sponsorblock,
        "blur_nav_bar": settings.blur_nav_bar,
        "disable_autoplay": settings.disable_autoplay,
        "video_toggle": settings.video_toggle,
        "ambient_mode": settings.ambient_mode,
        "crossfade": settings.crossfade,
        "crossfade_seconds": settings.crossfade_seconds,
        "crossfade_curve": settings.crossfade_curve,
        "resume_playback": settings.resume_playback,
        "replace_download_menu": settings.replace_download_menu,
        "spotify_spoof": settings.spotify_spoof,
        "app_version": env!("CARGO_PKG_VERSION"),
    })
    .to_string()
}

fn set_main_webview_visible(app: &tauri::AppHandle, visible: bool) {
    if visible {
        platform::request_efficiency(app, platform::EfficiencyLevel::Normal);
    } else {
        set_background_policy(
            app,
            controls::current_track(app).is_some_and(|track| track.playing),
        );
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.with_webview(move |wv| platform::set_webview_visible(&wv, visible));
    }
}

fn set_background_policy(app: &tauri::AppHandle, playing: bool) {
    let level = if playing {
        platform::EfficiencyLevel::BackgroundPlaying
    } else {
        platform::EfficiencyLevel::BackgroundIdle
    };
    platform::request_efficiency(app, level);
}

fn should_accept_presence_message(current_url: Option<&Url>, message: &PresenceMessage) -> bool {
    match message {
        PresenceMessage::Track(_) | PresenceMessage::Clock(_) => current_url.is_some_and(is_youtube_music_url),
        PresenceMessage::Clear => current_url.is_some_and(is_allowed_navigation_url),
    }
}

fn new_window_action(url: &Url) -> NewWindowAction {
    if url.scheme() == "https" && is_allowed_navigation_url(url) {
        NewWindowAction::NavigateInMainWebview
    } else if url.as_str() == "about:blank" {
        NewWindowAction::Deny
    } else {
        NewWindowAction::OpenExternal
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_url(value: &str) -> Url {
        Url::parse(value).expect("test URL must parse")
    }

    #[test]
    fn accepts_track_titles_only_from_youtube_music() {
        let title = r#"YTMRPC:{"title":"Song","artist":null,"album":null,"playing":true,"url":null,"cover_url":null,"elapsed_seconds":null,"duration_seconds":null}"#;
        let message = presence::parse_presence_title(title).expect("presence message");
        let music_url = parse_url("https://music.youtube.com/watch?v=x");
        let account_url = parse_url("https://accounts.google.com/signin");

        assert!(should_accept_presence_message(Some(&music_url), &message));
        assert!(!should_accept_presence_message(
            Some(&account_url),
            &message
        ));
        assert!(!should_accept_presence_message(None, &message));
    }

    #[test]
    fn accepts_clear_titles_from_allowed_pages() {
        let message =
            presence::parse_presence_title(r#"YTMRPC:{"type":"clear"}"#).expect("clear message");
        let music_url = parse_url("https://music.youtube.com/watch?v=x");
        let account_url = parse_url("https://accounts.google.com/signin");
        let external_url = parse_url("https://example.com/");

        assert!(should_accept_presence_message(Some(&music_url), &message));
        assert!(should_accept_presence_message(Some(&account_url), &message));
        assert!(!should_accept_presence_message(
            Some(&external_url),
            &message
        ));
        assert!(!should_accept_presence_message(None, &message));
    }

    #[test]
    fn ignores_non_track_titles_for_track_bridge() {
        assert!(presence::parse_presence_title("YouTube Music").is_none());
    }

    #[test]
    fn routes_allowed_new_windows_back_into_main_webview() {
        let music_url = parse_url("https://music.youtube.com/");
        let account_url = parse_url("https://accounts.google.com/signin");
        let external_url = parse_url("https://example.com/");
        let blank_url = parse_url("about:blank");

        assert_eq!(
            new_window_action(&music_url),
            NewWindowAction::NavigateInMainWebview
        );
        assert_eq!(
            new_window_action(&account_url),
            NewWindowAction::NavigateInMainWebview
        );
        assert_eq!(
            new_window_action(&external_url),
            NewWindowAction::OpenExternal
        );
        assert_eq!(new_window_action(&blank_url), NewWindowAction::Deny);
    }

    #[test]
    fn home_does_not_ship_optional_tools() {
        let script = initialization_script(&settings::Settings::default());
        for tool in [
            YTM_TRANSFER_SCRIPT,
            SPOTIFY_TRANSFER_SCRIPT,
            PLAYLIST_MANAGER_DATA_SCRIPT,
            PLAYLIST_MANAGER_SCRIPT,
        ] {
            assert!(!script.contains(tool));
        }
        assert!(script.contains(TRACK_PROBE_SCRIPT));
        assert!(!script.contains("__ytmStallDiagnosticInstalled"));
        assert!(script.contains("__ytmLoadTransfer"));
    }

    #[test]
    fn page_config_excludes_native_secrets() {
        let settings = settings::Settings {
            lastfm_session_key: Some("lastfm-secret".to_string()),
            listenbrainz_token: Some("listenbrainz-secret".to_string()),
            ..Default::default()
        };
        let config = page_feature_config(&settings);

        assert!(!config.contains("lastfm-secret"));
        assert!(!config.contains("listenbrainz-secret"));
    }

    #[test]
    fn browser_args_constrain_heap_and_preserve_background_throttling() {
        assert!(ADDITIONAL_BROWSER_ARGS.contains("--js-flags=--max-old-space-size=1024"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("CalculateNativeWinOcclusion"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("UseEcoQoSForBackgroundProcess"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("QuickIntensiveTimerThrottlingAfterLoading"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("--disable-logging"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("--no-first-run"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("Prerender2"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("BackgroundSync"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("MetricsReporting"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("--disable-sync"));
        assert!(ADDITIONAL_BROWSER_ARGS.contains("--disable-breakpad"));
        assert!(!ADDITIONAL_BROWSER_ARGS.contains("disable-background-timer-throttling"));
        assert!(!ADDITIONAL_BROWSER_ARGS.contains("disable-backgrounding-occluded-windows"));
    }
}
