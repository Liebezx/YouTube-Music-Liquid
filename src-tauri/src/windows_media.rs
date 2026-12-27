use crate::{
    presence::TrackMetadata, settings, settings::SharedSettings, url_policy::valid_artwork_url,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex, OnceLock,
};
use tauri::{AppHandle, Manager, WebviewWindow};
use windows::{
    core::{Ref, Result as WindowsResult, HSTRING},
    Foundation::{TimeSpan, TypedEventHandler, Uri},
    Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsTimelineProperties,
    },
    Storage::Streams::RandomAccessStreamReference,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::{
            Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
            WinRT::{
                ISystemMediaTransportControlsInterop, RoGetActivationFactory, RoInitialize,
                RO_INIT_SINGLETHREADED,
            },
        },
        UI::{
            Shell::{
                DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_ENABLED,
                THBF_HIDDEN, THBN_CLICKED, THB_FLAGS, THB_ICON, THB_TOOLTIP, THUMBBUTTON,
            },
            WindowsAndMessaging::{CreateIcon, DestroyIcon, HICON, WM_COMMAND},
        },
    },
};

const SUBCLASS_ID: usize = 0x5954_4D54;
const PREVIOUS_BUTTON: u32 = 0x5001;
const PLAY_PAUSE_BUTTON: u32 = 0x5002;
const NEXT_BUTTON: u32 = 0x5003;
const TICKS_PER_SECOND: i64 = 10_000_000;

static APP: OnceLock<AppHandle> = OnceLock::new();
static SETTINGS: OnceLock<SharedSettings> = OnceLock::new();
static BUTTONS_SHOWN: AtomicBool = AtomicBool::new(false);
static SMTC: OnceLock<Mutex<SmtcController>> = OnceLock::new();

#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct SmtcMetadataKey {
    title: String,
    artist: String,
    album: String,
    cover_url: String,
}

impl SmtcMetadataKey {
    fn from_track(track: &TrackMetadata) -> Self {
        Self {
            title: track.title.trim().to_string(),
            artist: track
                .artist
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or_default()
                .to_string(),
            album: track
                .album
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or_default()
                .to_string(),
            cover_url: valid_artwork_url(track.cover_url.as_deref())
                .unwrap_or_default()
                .to_string(),
        }
    }
}

struct SmtcController {
    controls: SystemMediaTransportControls,
    _button_token: i64,
    last_status: Option<MediaPlaybackStatus>,
    last_metadata: Option<SmtcMetadataKey>,
    last_timeline: Option<(u64, u64)>,
}

pub fn install(window: &WebviewWindow, settings: SharedSettings) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let app = window.app_handle().clone();
    let _ = APP.set(app.clone());
    let _ = SETTINGS.set(settings);

    unsafe {
        let _ = SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0);
    }
    install_smtc(hwnd, app);
    update_buttons(hwnd, None);
}

pub fn update(window: &WebviewWindow, track: Option<&TrackMetadata>) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    update_smtc(track);
    update_buttons(hwnd, track);
}

pub fn refresh(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    update_buttons(hwnd, None);
}

fn install_smtc(hwnd: HWND, app: AppHandle) {
    if SMTC.get().is_some() {
        return;
    }

    let Ok(controller) = create_smtc_controller(hwnd, app) else {
        return;
    };
    let _ = SMTC.set(Mutex::new(controller));
}

fn create_smtc_controller(hwnd: HWND, app: AppHandle) -> WindowsResult<SmtcController> {
    unsafe {
        let _ = RoInitialize(RO_INIT_SINGLETHREADED);
        let class_id = HSTRING::from("Windows.Media.SystemMediaTransportControls");
        let interop: ISystemMediaTransportControlsInterop = RoGetActivationFactory(&class_id)?;
        let controls: SystemMediaTransportControls = interop.GetForWindow(hwnd)?;

        controls.SetIsEnabled(true)?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsStopEnabled(true)?;
        controls.SetIsNextEnabled(true)?;
        controls.SetIsPreviousEnabled(true)?;
        controls.SetPlaybackStatus(MediaPlaybackStatus::Closed)?;

        let handler = TypedEventHandler::new(
            move |_sender, args: Ref<'_, SystemMediaTransportControlsButtonPressedEventArgs>| {
                let Some(args) = args.as_ref() else {
                    return Ok(());
                };
                if let Ok(button) = args.Button() {
                    match button {
                        SystemMediaTransportControlsButton::Play => media_action(&app, "play"),
                        SystemMediaTransportControlsButton::Pause => media_action(&app, "pause"),
                        SystemMediaTransportControlsButton::Stop => media_action(&app, "pause"),
                        SystemMediaTransportControlsButton::Next => media_action(&app, "next"),
                        SystemMediaTransportControlsButton::Previous => {
                            media_action(&app, "previous")
                        }
                        _ => {}
                    }
                }
                Ok(())
            },
        );
        let button_token = controls.ButtonPressed(&handler)?;

        Ok(SmtcController {
            controls,
            _button_token: button_token,
            last_status: Some(MediaPlaybackStatus::Closed),
            last_metadata: None,
            last_timeline: None,
        })
    }
}

fn update_smtc(track: Option<&TrackMetadata>) {
    let Some(lock) = SMTC.get() else {
        return;
    };
    let Ok(mut state) = lock.lock() else {
        return;
    };

    let Some(track) = track else {
        if state.last_status != Some(MediaPlaybackStatus::Closed) {
            let _ = state
                .controls
                .SetPlaybackStatus(MediaPlaybackStatus::Closed);
            state.last_status = Some(MediaPlaybackStatus::Closed);
        }
        if state.last_metadata.is_some() {
            if let Ok(updater) = state.controls.DisplayUpdater() {
                let _ = updater.ClearAll();
                let _ = updater.Update();
            }
            state.last_metadata = None;
        }
        state.last_timeline = None;
        return;
    };

    let status = if track.playing {
        MediaPlaybackStatus::Playing
    } else {
        MediaPlaybackStatus::Paused
    };
    if state.last_status != Some(status) {
        let _ = state.controls.SetPlaybackStatus(status);
        state.last_status = Some(status);
    }

    let metadata = SmtcMetadataKey::from_track(track);
    if state.last_metadata.as_ref() != Some(&metadata)
        && apply_smtc_metadata(&state.controls, &metadata).is_ok()
    {
        state.last_metadata = Some(metadata);
    }

    let timeline_values = normalized_timeline_pair(track.elapsed_seconds, track.duration_seconds);
    if timeline_values != state.last_timeline {
        if let Some((position, duration)) = timeline_values {
            if apply_smtc_timeline(&state.controls, position, duration).is_ok() {
                state.last_timeline = Some((position, duration));
            }
        } else {
            state.last_timeline = None;
        }
    }
}

fn apply_smtc_metadata(
    controls: &SystemMediaTransportControls,
    metadata: &SmtcMetadataKey,
) -> WindowsResult<()> {
    let updater = controls.DisplayUpdater()?;
    let _ = updater.ClearAll();
    updater.SetType(MediaPlaybackType::Music)?;

    let music = updater.MusicProperties()?;
    music.SetTitle(&HSTRING::from(&metadata.title))?;
    if !metadata.artist.is_empty() {
        music.SetArtist(&HSTRING::from(&metadata.artist))?;
    }
    if !metadata.album.is_empty() {
        music.SetAlbumTitle(&HSTRING::from(&metadata.album))?;
    }

    if !metadata.cover_url.is_empty() {
        if let Ok(uri) = Uri::CreateUri(&HSTRING::from(&metadata.cover_url)) {
            if let Ok(thumbnail) = RandomAccessStreamReference::CreateFromUri(&uri) {
                let _ = updater.SetThumbnail(&thumbnail);
            }
        }
    }

    updater.Update()
}

fn apply_smtc_timeline(
    controls: &SystemMediaTransportControls,
    position: u64,
    duration: u64,
) -> WindowsResult<()> {
    let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
    let zero = timeline_timespan(0);
    let end = timeline_timespan(duration);
    timeline.SetStartTime(zero)?;
    timeline.SetMinSeekTime(zero)?;
    timeline.SetEndTime(end)?;
    timeline.SetMaxSeekTime(end)?;
    timeline.SetPosition(timeline_timespan(position))?;
    controls.UpdateTimelineProperties(&timeline)
}

fn normalized_timeline_pair(
    elapsed_seconds: Option<u64>,
    duration_seconds: Option<u64>,
) -> Option<(u64, u64)> {
    let duration = duration_seconds.filter(|value| *value > 0)?;
    let position = elapsed_seconds.unwrap_or(0).min(duration);
    Some((position, duration))
}

fn timeline_timespan(seconds: u64) -> TimeSpan {
    let max_seconds = (i64::MAX / TICKS_PER_SECOND) as u64;
    let clamped = seconds.min(max_seconds) as i64;
    TimeSpan {
        Duration: clamped * TICKS_PER_SECOND,
    }
}

unsafe extern "system" fn subclass_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _subclass_id: usize,
    _ref_data: usize,
) -> LRESULT {
    if message == WM_COMMAND {
        let notification = ((wparam.0 >> 16) & 0xffff) as u32;
        let button_id = (wparam.0 & 0xffff) as u32;
        if notification == THBN_CLICKED {
            if let Some(app) = APP.get() {
                match button_id {
                    PREVIOUS_BUTTON => media_action(app, "previous"),
                    PLAY_PAUSE_BUTTON => media_action(app, "play_pause"),
                    NEXT_BUTTON => media_action(app, "next"),
                    _ => {}
                }
            }
            return LRESULT(0);
        }
    }

    DefSubclassProc(hwnd, message, wparam, lparam)
}

fn media_action(app: &AppHandle, action: &'static str) {
    let script = match action {
        "previous" => {
            "(() => { const button = document.querySelector('ytmusic-player-bar #previous-button, ytmusic-player-bar #previous-song-button, ytmusic-player-bar .previous-button, ytmusic-player-bar [aria-label^=\"Previous\"], [slot=\"player-bar\"] #previous-button, [slot=\"player-bar\"] .previous-button, [slot=\"player-bar\"] [aria-label^=\"Previous\"], ytmusic-miniplayer [aria-label^=\"Previous\"]'); if (button) button.click(); else { const media = document.querySelector('video, audio'); if (media) media.currentTime = 0; } })();"
        }
        "play" => {
            "(() => { const media = document.querySelector('video, audio'); if (media) { if (media.paused) void media.play(); } else { const button = document.querySelector('ytmusic-player-bar #play-pause-button, ytmusic-player-bar .play-pause-button, [slot=\"player-bar\"] #play-pause-button, [slot=\"player-bar\"] .play-pause-button, ytmusic-miniplayer [aria-label^=\"Play\"]'); if (button) button.click(); } })();"
        }
        "pause" => {
            "(() => { const media = document.querySelector('video, audio'); if (media) { if (!media.paused) media.pause(); } else { const button = document.querySelector('ytmusic-player-bar #play-pause-button, ytmusic-player-bar .play-pause-button, [slot=\"player-bar\"] #play-pause-button, [slot=\"player-bar\"] .play-pause-button, ytmusic-miniplayer [aria-label^=\"Pause\"]'); if (button) button.click(); } })();"
        }
        "play_pause" => {
            "(() => { const media = document.querySelector('video, audio'); if (media) media.paused ? media.play() : media.pause(); else document.querySelector('ytmusic-player-bar #play-pause-button, ytmusic-player-bar .play-pause-button, [slot=\"player-bar\"] #play-pause-button, [slot=\"player-bar\"] .play-pause-button, ytmusic-miniplayer [aria-label^=\"Play\"], ytmusic-miniplayer [aria-label^=\"Pause\"]')?.click(); })();"
        }
        "next" => {
            "(() => { const button = document.querySelector('ytmusic-player-bar #next-button, ytmusic-player-bar #next-song-button, ytmusic-player-bar .next-button, ytmusic-player-bar [aria-label^=\"Next\"], [slot=\"player-bar\"] #next-button, [slot=\"player-bar\"] .next-button, [slot=\"player-bar\"] [aria-label^=\"Next\"], ytmusic-miniplayer [aria-label^=\"Next\"]'); if (button) button.click(); else { const media = document.querySelector('video, audio'); if (media && Number.isFinite(media.duration)) media.currentTime = media.duration; } })();"
        }
        _ => return,
    };

    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = app_handle.get_webview_window("main") {
            let _ = window.eval(script);
        }
    });
}

fn update_buttons(hwnd: HWND, track: Option<&TrackMetadata>) {
    let enabled = SETTINGS
        .get()
        .map(settings::snapshot)
        .is_some_and(|value| value.windows_media_controls);
    if !enabled && !BUTTONS_SHOWN.swap(false, Ordering::Relaxed) {
        return;
    }
    let playing = track.is_some_and(|value| value.playing);

    let Ok(taskbar) = taskbar() else {
        return;
    };
    let Ok(previous_icon) = media_icon(IconKind::Previous) else {
        return;
    };
    let Ok(play_pause_icon) = media_icon(if playing {
        IconKind::Pause
    } else {
        IconKind::Play
    }) else {
        return;
    };
    let Ok(next_icon) = media_icon(IconKind::Next) else {
        return;
    };

    let buttons = [
        button(PREVIOUS_BUTTON, previous_icon, "Previous", enabled),
        button(
            PLAY_PAUSE_BUTTON,
            play_pause_icon,
            if playing { "Pause" } else { "Play" },
            enabled,
        ),
        button(NEXT_BUTTON, next_icon, "Next", enabled),
    ];

    unsafe {
        if taskbar.ThumbBarUpdateButtons(hwnd, &buttons).is_err() {
            let _ = taskbar.ThumbBarAddButtons(hwnd, &buttons);
        }
        if enabled {
            BUTTONS_SHOWN.store(true, Ordering::Relaxed);
        }
        for icon in [previous_icon, play_pause_icon, next_icon] {
            let _ = DestroyIcon(icon);
        }
    }
}

fn taskbar() -> WindowsResult<ITaskbarList3> {
    unsafe {
        let taskbar: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
        taskbar.HrInit()?;
        Ok(taskbar)
    }
}

fn button(id: u32, icon: HICON, tooltip: &str, enabled: bool) -> THUMBBUTTON {
    let mut button = THUMBBUTTON {
        dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
        iId: id,
        hIcon: icon,
        dwFlags: if enabled { THBF_ENABLED } else { THBF_HIDDEN },
        ..Default::default()
    };
    write_tooltip(&mut button.szTip, tooltip);
    button
}

fn write_tooltip(target: &mut [u16; 260], value: &str) {
    for (slot, value) in target.iter_mut().zip(value.encode_utf16().take(259)) {
        *slot = value;
    }
}

#[derive(Clone, Copy)]
enum IconKind {
    Previous,
    Play,
    Pause,
    Next,
}

fn media_icon(kind: IconKind) -> WindowsResult<HICON> {
    let and_mask = [0xff; 32];
    let mut xor_mask = [0u8; 32];

    for y in 0..16 {
        for x in 0..16 {
            if icon_pixel(kind, x, y) {
                set_bit(&mut xor_mask, x, y);
            }
        }
    }

    unsafe { CreateIcon(None, 16, 16, 1, 1, and_mask.as_ptr(), xor_mask.as_ptr()) }
}

fn set_bit(mask: &mut [u8; 32], x: usize, y: usize) {
    let row = y * 2;
    mask[row + x / 8] |= 0x80 >> (x % 8);
}

fn icon_pixel(kind: IconKind, x: usize, y: usize) -> bool {
    match kind {
        IconKind::Play => {
            let distance = y.abs_diff(7).min(y.abs_diff(8));
            distance <= 6 && (5..=11).contains(&x) && x - 5 <= 6 - distance
        }
        IconKind::Pause => (4..=6).contains(&x) || (9..=11).contains(&x),
        IconKind::Previous => {
            x == 3 || triangle_pixel(4, 9, x, y, true) || triangle_pixel(8, 13, x, y, true)
        }
        IconKind::Next => {
            x == 12 || triangle_pixel(2, 7, x, y, false) || triangle_pixel(6, 11, x, y, false)
        }
    }
}

fn triangle_pixel(start: usize, end: usize, x: usize, y: usize, reverse: bool) -> bool {
    if x < start || x > end || !(3..=12).contains(&y) {
        return false;
    }
    let height = y.abs_diff(7).min(y.abs_diff(8));
    let width = end - start;
    if reverse {
        end - x >= height.min(width)
    } else {
        x - start >= height.min(width)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tooltip_is_null_terminated() {
        let mut buffer = [0u16; 260];
        write_tooltip(&mut buffer, "Play");
        assert_eq!(&buffer[..5], &[80, 108, 97, 121, 0]);
    }

    #[test]
    fn smtc_metadata_key_trims_fields_and_filters_untrusted_artwork() {
        let track = TrackMetadata {
            title: "  Song Title  ".to_string(),
            artist: Some("  Artist  ".to_string()),
            album: Some("   ".to_string()),
            playing: true,
            url: None,
            cover_url: Some("https://example.com/untrusted.jpg".to_string()),
            elapsed_seconds: Some(15),
            clock: None,
            duration_seconds: Some(180),
        };

        let key = SmtcMetadataKey::from_track(&track);
        assert_eq!(key.title, "Song Title");
        assert_eq!(key.artist, "Artist");
        assert_eq!(key.album, "");
        assert_eq!(key.cover_url, "");

        let trusted_track = TrackMetadata {
            cover_url: Some("https://lh3.googleusercontent.com/cover=w120-h120-l90-rj".to_string()),
            ..track
        };
        let trusted_key = SmtcMetadataKey::from_track(&trusted_track);
        assert_eq!(
            trusted_key.cover_url,
            "https://lh3.googleusercontent.com/cover=w120-h120-l90-rj"
        );
    }

    #[test]
    fn smtc_timeline_clamps_position_and_converts_ticks() {
        assert_eq!(normalized_timeline_pair(Some(10), None), None);
        assert_eq!(normalized_timeline_pair(Some(10), Some(0)), None);
        assert_eq!(normalized_timeline_pair(None, Some(120)), Some((0, 120)));
        assert_eq!(
            normalized_timeline_pair(Some(250), Some(180)),
            Some((180, 180))
        );
        assert_eq!(timeline_timespan(12).Duration, 120_000_000);
    }

    #[test]
    fn generated_icons_have_pixels() {
        for kind in [
            IconKind::Previous,
            IconKind::Play,
            IconKind::Pause,
            IconKind::Next,
        ] {
            let pixels = (0..16)
                .flat_map(|y| (0..16).map(move |x| icon_pixel(kind, x, y)))
                .filter(|value| *value)
                .count();
            assert!(pixels > 8);
        }
    }
}
