#[path = "optics.rs"]
mod optics;
use crate::{
    controls::{
        self, AppState, AD_BLOCK_ID, AD_BLOCK_STATUS_ID, AMBIENT_MODE_ID, BLUR_NAV_BAR_ID,
        CLEAR_CACHE_ID, CLOSE_TO_TRAY_ID, CROSSFADE_ID, CUSTOM_OUTPUT_DEVICE_ID,
        CYCLE_LYRICS_EFFECT_ID, DEVTOOLS_ID, DISABLE_AUTOPLAY_ID, DISCORD_RPC_ID,
        DISCORD_STATUS_ID, EQUALIZER_ID, EXPONENTIAL_VOLUME_ID, LASTFM_SCROBBLING_ID,
        LISTENBRAINZ_SCROBBLING_ID, LYRICS_AUTO_SYNC_ID, LYRICS_PRECISE_TIMING_ID,
        LYRICS_ROMANIZATION_ID, LYRICS_TIMECODES_ID, LYRICS_TRANSLATION_ID, NAVIGATION_CONTROLS_ID,
        NEXT_ID, NOTIFICATIONS_ID, OPEN_SETTINGS_ID, PLAYBACK_SPEED_ID, PLAY_PAUSE_ID,
        PRECISE_VOLUME_ID, PREVIOUS_ID, RELOAD_ID, REPLACE_DOWNLOAD_MENU_ID, RESET_SESSION_ID,
        RESUME_PLAYBACK_ID, SKIP_DISLIKED_ID, SPONSORBLOCK_ID, SPOTIFY_SPOOF_ID, STARTUP_ID,
        START_MINIMIZED_ID, SYNCED_LYRICS_ID, TRAY_QUIT_ID, TRAY_SHOW_ID, VIDEO_TOGGLE_ID,
        WINDOWS_MEDIA_CONTROLS_ID, ZOOM_IN_ID, ZOOM_OUT_ID, ZOOM_RESET_ID,
    },
    settings,
};
use std::{
    ffi::c_void,
    sync::{
        atomic::{AtomicIsize, Ordering},
        Once,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
#[cfg(test)]
use windows::Win32::Graphics::Direct2D::{
    D2D1_RENDER_TARGET_PROPERTIES, D2D1_RENDER_TARGET_TYPE_DEFAULT, D2D1_RENDER_TARGET_USAGE_NONE,
};
use windows::{
    core::{s, w, Interface, HSTRING, PCWSTR},
    Win32::{
        Foundation::{HINSTANCE, HMODULE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::{
            Direct2D::{
                Common::{
                    D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_FIGURE_BEGIN_FILLED,
                    D2D1_FIGURE_BEGIN_HOLLOW, D2D1_FIGURE_END_CLOSED, D2D1_FIGURE_END_OPEN,
                    D2D1_GRADIENT_STOP, D2D1_PIXEL_FORMAT, D2D_RECT_F, D2D_SIZE_F,
                },
                D2D1CreateFactory, ID2D1Bitmap, ID2D1Bitmap1, ID2D1DCRenderTarget,
                ID2D1DeviceContext, ID2D1Factory, ID2D1Factory1, ID2D1GradientStopCollection,
                ID2D1LinearGradientBrush, ID2D1RenderTarget, ID2D1SolidColorBrush,
                ID2D1StrokeStyle, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE, D2D1_ARC_SEGMENT,
                D2D1_ARC_SIZE_LARGE, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
                D2D1_BITMAP_OPTIONS_CANNOT_DRAW, D2D1_BITMAP_OPTIONS_TARGET,
                D2D1_BITMAP_PROPERTIES, D2D1_BITMAP_PROPERTIES1, D2D1_CAP_STYLE_ROUND,
                D2D1_DASH_STYLE_SOLID, D2D1_DEVICE_CONTEXT_OPTIONS_NONE,
                D2D1_DRAW_TEXT_OPTIONS_CLIP, D2D1_ELLIPSE, D2D1_EXTEND_MODE_CLAMP,
                D2D1_FACTORY_TYPE_MULTI_THREADED, D2D1_GAMMA_2_2,
                D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES, D2D1_LINE_JOIN_ROUND, D2D1_ROUNDED_RECT,
                D2D1_STROKE_STYLE_PROPERTIES, D2D1_SWEEP_DIRECTION_CLOCKWISE,
                D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE,
            },
            Direct3D::D3D_DRIVER_TYPE_HARDWARE,
            Direct3D11::{D3D11CreateDevice, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION},
            DirectComposition::{
                DCompositionCreateDevice, IDCompositionDevice, IDCompositionTarget,
                IDCompositionVisual,
            },
            DirectWrite::{
                DWriteCreateFactory, IDWriteFactory, IDWriteTextFormat, DWRITE_FACTORY_TYPE_SHARED,
                DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_WEIGHT,
                DWRITE_FONT_WEIGHT_REGULAR, DWRITE_FONT_WEIGHT_SEMI_BOLD,
                DWRITE_MEASURING_MODE_NATURAL, DWRITE_PARAGRAPH_ALIGNMENT_CENTER,
                DWRITE_TEXT_ALIGNMENT, DWRITE_TEXT_ALIGNMENT_CENTER, DWRITE_TEXT_ALIGNMENT_LEADING,
                DWRITE_TEXT_ALIGNMENT_TRAILING, DWRITE_TRIMMING,
                DWRITE_TRIMMING_GRANULARITY_CHARACTER, DWRITE_WORD_WRAPPING_NO_WRAP,
            },
            Dwm::{
                DwmExtendFrameIntoClientArea, DwmSetWindowAttribute, DWMSBT_TRANSIENTWINDOW,
                DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_USE_IMMERSIVE_DARK_MODE,
                DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
            },
            Dxgi::{
                Common::{
                    DXGI_ALPHA_MODE_PREMULTIPLIED, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC,
                },
                IDXGIDevice, IDXGIFactory2, IDXGISurface, IDXGISwapChain1, DXGI_PRESENT,
                DXGI_SWAP_CHAIN_DESC1, DXGI_SWAP_CHAIN_FLAG, DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL,
                DXGI_USAGE_RENDER_TARGET_OUTPUT,
            },
            Gdi::{
                BeginPaint, EndPaint, GetMonitorInfoW, InvalidateRect, MonitorFromPoint,
                MONITORINFO, MONITOR_DEFAULTTONEAREST, PAINTSTRUCT,
            },
        },
        Media::{timeBeginPeriod, timeEndPeriod},
        System::LibraryLoader::{GetModuleHandleW, GetProcAddress},
        UI::{
            Controls::MARGINS,
            HiDpi::{GetDpiForSystem, GetDpiForWindow},
            Input::KeyboardAndMouse::{
                ReleaseCapture, SetCapture, TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT, VK_ESCAPE,
            },
            WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, GetCursorPos, GetWindowLongPtrW, KillTimer,
                LoadCursorW, RegisterClassW, SetCursor, SetForegroundWindow, SetTimer,
                SetWindowLongPtrW, SetWindowPos, ShowWindow, CS_HREDRAW, CS_VREDRAW, GWLP_USERDATA,
                HWND_TOPMOST, IDC_ARROW, IDC_HAND, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE,
                WM_ACTIVATE, WM_CAPTURECHANGED, WM_ERASEBKGND, WM_KEYDOWN, WM_LBUTTONDOWN,
                WM_LBUTTONUP, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_NCCREATE, WM_NCDESTROY, WM_PAINT,
                WM_TIMER, WNDCLASSW, WS_EX_NOREDIRECTIONBITMAP, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
                WS_POPUP,
            },
        },
    },
};

const POPUP_W: f32 = 372.0;
const POPUP_H: f32 = 544.0;
const SHADOW_PAD: f32 = 0.0;
const CARD_RADIUS: f32 = 23.0;
const WM_MOUSELEAVE: u32 = 0x02A3;
const PROGRESS_TIMER_ID: usize = 1;
const PROGRESS_TIMER_MS: u32 = 120;
#[path = "tray_lyrics.rs"]
mod tray_lyrics;
const ANIM_TIMER_ID: usize = 2;
const ANIM_TIMER_MS: u32 = 8;

static CLASS_INIT: Once = Once::new();
static POPUP_HWND: AtomicIsize = AtomicIsize::new(0);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PopupTab {
    Main,
    General,
    Features,
    System,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HitAction {
    SelectTab(PopupTab),
    Command(&'static str),
    SeekBar,
}

#[derive(Clone, Copy, Debug)]
#[allow(non_snake_case)]
struct RectF {
    X: f32,
    Y: f32,
    Width: f32,
    Height: f32,
}

#[derive(Clone, Debug)]
struct HitRegion {
    rect: RectF,
    action: HitAction,
}

struct DcompGpuSurface {
    _dcomp: IDCompositionDevice,
    _target: IDCompositionTarget,
    _visual: IDCompositionVisual,
    swap_chain: IDXGISwapChain1,
    dc: ID2D1DeviceContext,
    px_w: i32,
    px_h: i32,
}

impl DcompGpuSurface {
    unsafe fn create(hwnd: HWND, d2d: &ID2D1Factory, px_w: i32, px_h: i32) -> Option<Self> {
        let mut d3d_dev = None;
        let flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            flags,
            None,
            D3D11_SDK_VERSION,
            Some(&mut d3d_dev),
            None,
            None,
        )
        .ok()?;
        let d3d_dev = d3d_dev?;
        let dxgi_dev: IDXGIDevice = d3d_dev.cast().ok()?;
        let d2d1: ID2D1Factory1 = d2d.cast().ok()?;
        let d2d_dev = d2d1.CreateDevice(&dxgi_dev).ok()?;
        let dc = d2d_dev
            .CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE)
            .ok()?;

        let adapter = dxgi_dev.GetAdapter().ok()?;
        let dxgi_factory: IDXGIFactory2 = adapter.GetParent().ok()?;
        let sc_desc = DXGI_SWAP_CHAIN_DESC1 {
            Width: px_w.max(1) as u32,
            Height: px_h.max(1) as u32,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            Stereo: false.into(),
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
            BufferCount: 2,
            Scaling: Default::default(),
            SwapEffect: DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL,
            AlphaMode: DXGI_ALPHA_MODE_PREMULTIPLIED,
            Flags: 0,
        };
        let swap_chain = dxgi_factory
            .CreateSwapChainForComposition(&dxgi_dev, &sc_desc, None)
            .ok()?;

        let dcomp: IDCompositionDevice = DCompositionCreateDevice(&dxgi_dev).ok()?;
        let target = dcomp.CreateTargetForHwnd(hwnd, true).ok()?;
        let visual = dcomp.CreateVisual().ok()?;
        visual.SetContent(&swap_chain).ok()?;
        target.SetRoot(&visual).ok()?;
        dcomp.Commit().ok()?;

        let mut surf = Self {
            _dcomp: dcomp,
            _target: target,
            _visual: visual,
            swap_chain,
            dc,
            px_w: 0,
            px_h: 0,
        };
        surf.ensure_size(px_w, px_h)?;
        Some(surf)
    }

    unsafe fn ensure_size(&mut self, px_w: i32, px_h: i32) -> Option<()> {
        let w = px_w.max(1);
        let h = px_h.max(1);
        if self.px_w != w || self.px_h != h {
            self.dc.SetTarget(None);
            if self.px_w != 0 && self.px_h != 0 {
                self.swap_chain
                    .ResizeBuffers(
                        2,
                        w as u32,
                        h as u32,
                        DXGI_FORMAT_B8G8R8A8_UNORM,
                        DXGI_SWAP_CHAIN_FLAG(0),
                    )
                    .ok()?;
            }
            let back_buf: IDXGISurface = self.swap_chain.GetBuffer(0).ok()?;
            let props = D2D1_BITMAP_PROPERTIES1 {
                pixelFormat: D2D1_PIXEL_FORMAT {
                    format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
                },
                dpiX: 96.0,
                dpiY: 96.0,
                bitmapOptions: D2D1_BITMAP_OPTIONS_TARGET | D2D1_BITMAP_OPTIONS_CANNOT_DRAW,
                colorContext: std::mem::ManuallyDrop::new(None),
            };
            let bmp: ID2D1Bitmap1 = self
                .dc
                .CreateBitmapFromDxgiSurface(&back_buf, Some(&props))
                .ok()?;
            self.dc.SetTarget(&bmp);
            self.px_w = w;
            self.px_h = h;
        }
        Some(())
    }
}

#[derive(Clone, Default)]
struct LyricMotion {
    key: String,
    from: f32,
    target: f32,
    started: Option<Instant>,
}
const LYRIC_SCROLL_SECONDS: f32 = 0.42;
impl LyricMotion {
    fn position(&self, now: Instant) -> f32 {
        let Some(start) = self.started else { return self.target; };
        let t = (now.saturating_duration_since(start).as_secs_f32() / LYRIC_SCROLL_SECONDS).clamp(0., 1.);
        // Smoothstep: no jump in speed at either end.
        let p = t * t * (3. - 2. * t);
        self.from + (self.target - self.from) * p
    }
    fn running(&self, now: Instant) -> bool {
        self.started.is_some_and(|start| now.saturating_duration_since(start).as_secs_f32() < LYRIC_SCROLL_SECONDS)
    }
    fn update(&mut self, key: String, target: f32, now: Instant, animate: bool) -> f32 {
        if self.key != key || !animate || (self.target - target).abs() > 2. {
            self.key = key;
            self.from = target;
            self.target = target;
            self.started = None;
        } else if self.target != target {
            self.from = self.position(now);
            self.target = target;
            self.started = Some(now);
        }
        self.position(now)
    }
}


struct PopupData {
    app: AppHandle,
    state: AppState,
    active_tab: PopupTab,
    tab_anim_pos: f32,
    open_anim: f32,
    last_anim_tick: Option<Instant>,
    anim_timer_active: bool,
    gpu: Option<DcompGpuSurface>,
    scene: Option<optics::Field>,
    backdrop_tint: Option<u32>,
    scroll_y: f32,
    max_scroll: f32,
    lyric_motion: LyricMotion,
    hovered: Option<HitAction>,
    pressed: Option<HitAction>,
    scrub_ratio: Option<f32>,
    hits: Vec<HitRegion>,
    shown_at: Option<Instant>,
    hidden_at: Option<Instant>,
    tracking_leave: bool,
}

impl PopupTab {
    fn index(self) -> f32 {
        match self {
            PopupTab::Main => 0.0,
            PopupTab::General => 1.0,
            PopupTab::Features => 2.0,
            PopupTab::System => 3.0,
        }
    }
}

fn argb(a: u8, r: u8, g: u8, b: u8) -> u32 {
    ((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32)
}

fn argb_rgb(a: u8, rgb: (u8, u8, u8)) -> u32 {
    argb(a, rgb.0, rgb.1, rgb.2)
}

fn with_alpha(color: u32, alpha: u8) -> u32 {
    ((alpha as u32) << 24) | (color & 0x00FF_FFFF)
}

fn mix_u8(a: u8, b: u8, t: f32) -> u8 {
    let t = t.clamp(0.0, 1.0);
    (a as f32 + (b as f32 - a as f32) * t)
        .round()
        .clamp(0.0, 255.0) as u8
}

fn mix_rgb(a: (u8, u8, u8), b: (u8, u8, u8), t: f32) -> (u8, u8, u8) {
    (
        mix_u8(a.0, b.0, t),
        mix_u8(a.1, b.1, t),
        mix_u8(a.2, b.2, t),
    )
}

fn scale_rgb(rgb: (u8, u8, u8), factor: f32) -> (u8, u8, u8) {
    let clamp = |v: f32| v.round().clamp(0.0, 255.0) as u8;
    (
        clamp(rgb.0 as f32 * factor),
        clamp(rgb.1 as f32 * factor),
        clamp(rgb.2 as f32 * factor),
    )
}

fn lift_peak(rgb: (u8, u8, u8), min_peak: f32, max_peak: f32) -> (u8, u8, u8) {
    let peak = (rgb.0.max(rgb.1).max(rgb.2)).max(1) as f32;
    let scale = if peak < min_peak {
        min_peak / peak
    } else if peak > max_peak {
        max_peak / peak
    } else {
        1.0
    };
    scale_rgb(rgb, scale)
}

fn srgb_linear(channel: u8) -> f32 {
    let s = channel as f32 / 255.0;
    if s <= 0.04045 {
        s / 12.92
    } else {
        ((s + 0.055) / 1.055).powf(2.4)
    }
}

fn rgb_luminance(rgb: (u8, u8, u8)) -> f32 {
    0.2126 * srgb_linear(rgb.0) + 0.7152 * srgb_linear(rgb.1) + 0.0722 * srgb_linear(rgb.2)
}

fn contrast_ink(bg: (u8, u8, u8)) -> u32 {
    if rgb_luminance(bg) > 0.44 {
        argb(255, 16, 18, 24)
    } else {
        argb(255, 255, 255, 255)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct TrayPalette {
    clear_bg: u32,
    card_bg_top: u32,
    card_bg_bot: u32,
    glow_1: u32,
    glow_2: u32,
    card_border: u32,
    now_card_bg: u32,
    now_card_border: u32,
    surface: u32,
    surface_hover: u32,
    surface_pressed: u32,
    pill_bg: u32,
    pill_hover: u32,
    pill_pressed: u32,
    tab_bar_bg: u32,
    tab_active_bg: u32,
    tab_active_border: u32,
    tab_hover_bg: u32,
    tab_indicator: u32,
    border: u32,
    border_hover: u32,
    accent: u32,
    accent_hover: u32,
    accent_pressed: u32,
    on_accent: u32,
    note_top: u32,
    note_bot: u32,
    note_fg: u32,
    note_border: u32,
    toggle_on: u32,
    toggle_knob_on: u32,
    toggle_off: u32,
    toggle_off_border: u32,
    text_primary: u32,
    text_secondary: u32,
    text_muted: u32,
    divider: u32,
    scrollbar: u32,
}

impl TrayPalette {
    fn from_track_theme(theme: Option<controls::TrackThemePalette>) -> Self {
        let Some(t) = theme else {
            return Self::neutral_default();
        };

        if t.is_mono {
            let m = lift_peak((t.primary.r, t.primary.g, t.primary.b), 120.0, 178.0);
            let bg_top = mix_rgb((22, 24, 30), m, 0.14);
            let bg_bot = mix_rgb((14, 16, 22), m, 0.08);
            let border_rgb = (232, 238, 250);
            let accent_rgb = (212, 220, 234);
            let dark_ink = argb(255, 18, 20, 26);
            return Self {
                clear_bg: 0,
                card_bg_top: argb_rgb(38, bg_top),
                card_bg_bot: argb_rgb(56, bg_bot),
                glow_1: argb(32, 232, 238, 250),
                glow_2: argb(22, 185, 194, 212),
                card_border: argb_rgb(156, border_rgb),
                now_card_bg: argb(42, 38, 42, 52),
                now_card_border: argb_rgb(112, border_rgb),
                surface: argb(0, 32, 35, 44),
                surface_hover: argb(62, 46, 50, 62),
                surface_pressed: argb(92, 58, 62, 76),
                pill_bg: argb(52, 44, 48, 58),
                pill_hover: argb(84, 56, 60, 72),
                pill_pressed: argb(114, 68, 72, 86),
                tab_bar_bg: argb(42, 32, 35, 44),
                tab_active_bg: argb(88, 76, 82, 98),
                tab_active_border: argb_rgb(126, border_rgb),
                tab_hover_bg: argb(64, 42, 46, 56),
                tab_indicator: argb(255, 232, 238, 250),
                border: argb_rgb(68, border_rgb),
                border_hover: argb_rgb(118, border_rgb),
                accent: argb_rgb(255, accent_rgb),
                accent_hover: argb(255, 228, 234, 246),
                accent_pressed: argb(255, 176, 184, 198),
                on_accent: dark_ink,
                note_top: argb(255, 218, 224, 236),
                note_bot: argb(255, 126, 132, 148),
                note_fg: dark_ink,
                note_border: argb(86, 255, 255, 255),
                toggle_on: argb(255, 206, 214, 228),
                toggle_knob_on: dark_ink,
                toggle_off: argb(64, 255, 255, 255),
                toggle_off_border: argb(52, 255, 255, 255),
                text_primary: argb(255, 248, 250, 254),
                text_secondary: argb(255, 198, 202, 214),
                text_muted: argb(232, 168, 172, 186),
                divider: argb(42, 255, 255, 255),
                scrollbar: argb(130, 224, 230, 242),
            };
        }

        let p = lift_peak((t.primary.r, t.primary.g, t.primary.b), 130.0, 235.0);
        let s = lift_peak((t.secondary.r, t.secondary.g, t.secondary.b), 115.0, 220.0);
        let p_vivid = lift_peak((t.primary.r, t.primary.g, t.primary.b), 185.0, 242.0);
        let p_hover = mix_rgb(p_vivid, (255, 255, 255), 0.16);
        let p_pressed = mix_rgb(p_vivid, (0, 0, 0), 0.18);
        let note_bot_rgb = mix_rgb(scale_rgb(p, 0.52), scale_rgb(s, 0.68), 0.5);
        let note_mid_rgb = mix_rgb(p_vivid, note_bot_rgb, 0.35);

        let bg_top = mix_rgb((16, 17, 22), p, 0.06);
        let bg_bot = mix_rgb((10, 11, 16), s, 0.05);
        let border_tint = mix_rgb((255, 255, 255), p, 0.25);
        let on_acc = contrast_ink(p_vivid);

        Self {
            clear_bg: 0,
            card_bg_top: argb_rgb(30, bg_top),
            card_bg_bot: argb_rgb(42, bg_bot),
            glow_1: argb(64, p.0, p.1, p.2),
            glow_2: argb(46, s.0, s.1, s.2),
            card_border: argb_rgb(84, border_tint),
            now_card_bg: argb_rgb(56, mix_rgb((30, 32, 42), p, 0.10)),
            now_card_border: argb_rgb(58, border_tint),
            surface: argb(0, 255, 255, 255),
            surface_hover: argb(14, 255, 255, 255),
            surface_pressed: argb(26, 255, 255, 255),
            pill_bg: argb_rgb(46, mix_rgb((42, 44, 54), p, 0.10)),
            pill_hover: argb_rgb(76, mix_rgb((56, 58, 70), p, 0.14)),
            pill_pressed: argb_rgb(106, mix_rgb((70, 72, 86), p, 0.18)),
            tab_bar_bg: argb_rgb(38, mix_rgb((26, 28, 36), p, 0.08)),
            tab_active_bg: argb_rgb(112, mix_rgb((78, 82, 96), p, 0.38)),
            tab_active_border: argb_rgb(92, border_tint),
            tab_hover_bg: argb(32, 255, 255, 255),
            tab_indicator: argb_rgb(255, mix_rgb(p_vivid, (255, 255, 255), 0.12)),
            border: argb_rgb(70, border_tint),
            border_hover: argb_rgb(122, border_tint),
            accent: argb_rgb(255, p_vivid),
            accent_hover: argb_rgb(255, p_hover),
            accent_pressed: argb_rgb(255, p_pressed),
            on_accent: on_acc,
            note_top: argb_rgb(255, p_vivid),
            note_bot: argb_rgb(255, note_bot_rgb),
            note_fg: contrast_ink(note_mid_rgb),
            note_border: argb(84, 255, 255, 255),
            toggle_on: argb_rgb(255, p_vivid),
            toggle_knob_on: on_acc,
            toggle_off: argb(64, 255, 255, 255),
            toggle_off_border: argb(52, 255, 255, 255),
            text_primary: argb(255, 248, 249, 253),
            text_secondary: argb_rgb(255, mix_rgb((196, 198, 212), p, 0.14)),
            text_muted: argb_rgb(232, mix_rgb((166, 168, 184), p, 0.18)),
            divider: argb_rgb(44, border_tint),
            scrollbar: argb_rgb(130, p_vivid),
        }
    }

    fn neutral_default() -> Self {
        Self {
            clear_bg: 0,
            card_bg_top: argb(36, 26, 28, 36),
            card_bg_bot: argb(54, 18, 20, 27),
            glow_1: argb(24, 180, 196, 255),
            glow_2: argb(16, 255, 88, 128),
            card_border: argb(150, 255, 255, 255),
            now_card_bg: argb(42, 38, 40, 52),
            now_card_border: argb(108, 255, 255, 255),
            surface: argb(0, 32, 34, 44),
            surface_hover: argb(62, 44, 46, 58),
            surface_pressed: argb(92, 56, 58, 72),
            pill_bg: argb(52, 42, 44, 56),
            pill_hover: argb(84, 56, 58, 72),
            pill_pressed: argb(114, 68, 70, 86),
            tab_bar_bg: argb(42, 34, 36, 46),
            tab_active_bg: argb(88, 72, 76, 94),
            tab_active_border: argb(122, 255, 255, 255),
            tab_hover_bg: argb(64, 44, 46, 58),
            tab_indicator: argb(255, 255, 58, 96),
            border: argb(66, 255, 255, 255),
            border_hover: argb(114, 255, 255, 255),
            accent: argb(255, 245, 36, 76),
            accent_hover: argb(255, 255, 64, 98),
            accent_pressed: argb(255, 204, 22, 58),
            on_accent: argb(255, 255, 255, 255),
            note_top: argb(255, 255, 48, 92),
            note_bot: argb(255, 196, 14, 52),
            note_fg: argb(255, 255, 255, 255),
            note_border: argb(80, 255, 255, 255),
            toggle_on: argb(255, 255, 40, 80),
            toggle_knob_on: argb(255, 255, 255, 255),
            toggle_off: argb(64, 255, 255, 255),
            toggle_off_border: argb(52, 255, 255, 255),
            text_primary: argb(255, 248, 249, 253),
            text_secondary: argb(255, 196, 198, 212),
            text_muted: argb(228, 166, 168, 184),
            divider: argb(40, 255, 255, 255),
            scrollbar: argb(126, 255, 255, 255),
        }
    }
}

pub fn install(app: AppHandle, state: AppState) {
    let app_for_thread = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = ensure_window(&app_for_thread, &state);
    });
}

pub fn toggle(app: &AppHandle) {
    let app_handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(state) = app_handle
            .try_state::<AppState>()
            .map(|s| s.inner().clone())
        else {
            return;
        };
        let Some(hwnd) = ensure_window(&app_handle, &state) else {
            return;
        };
        unsafe {
            let Some(data) = window_data_mut(hwnd) else {
                return;
            };
            if windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool() {
                hide_hwnd(hwnd, data);
                return;
            }
            // Right-clicking the tray icon may trigger WA_INACTIVE milliseconds before WM_RBUTTONUP.
            if data
                .hidden_at
                .is_some_and(|at| at.elapsed() < Duration::from_millis(260))
            {
                data.hidden_at = None;
                return;
            }
            show_hwnd(hwnd, data);
        }
    });
}

pub fn hide(app: &AppHandle) {
    let raw = POPUP_HWND.load(Ordering::Acquire);
    if raw == 0 {
        return;
    }
    let app_handle = app.clone();
    let _ = app_handle.run_on_main_thread(move || {
        let hwnd = HWND(raw as *mut c_void);
        unsafe {
            if let Some(data) = window_data_mut(hwnd) {
                hide_hwnd(hwnd, data);
            }
        }
    });
}

pub fn refresh(app: &AppHandle) {
    let raw = POPUP_HWND.load(Ordering::Acquire);
    if raw == 0 {
        return;
    }
    let app_handle = app.clone();
    let _ = app_handle.run_on_main_thread(move || {
        let hwnd = HWND(raw as *mut c_void);
        unsafe {
            if windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool() {
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
        }
    });
}

fn ensure_window(app: &AppHandle, state: &AppState) -> Option<HWND> {
    let existing = POPUP_HWND.load(Ordering::Acquire);
    if existing != 0 {
        return Some(HWND(existing as *mut c_void));
    }

    let class_name = HSTRING::from("YtmTrayPopupClass");
    let hinstance = unsafe {
        GetModuleHandleW(None)
            .map(|m| HINSTANCE(m.0))
            .unwrap_or_default()
    };

    CLASS_INIT.call_once(|| unsafe {
        let wc = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wnd_proc),
            hInstance: hinstance,
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            lpszClassName: PCWSTR(class_name.as_ptr()),
            ..Default::default()
        };
        RegisterClassW(&wc);
    });

    let data = Box::new(PopupData {
        app: app.clone(),
        state: state.clone(),
        active_tab: PopupTab::Main,
        tab_anim_pos: 0.0,
        open_anim: 1.0,
        last_anim_tick: None,
        anim_timer_active: false,
        gpu: None,
        scene: None,
        backdrop_tint: None,
        scroll_y: 0.0,
        max_scroll: 0.0,
        lyric_motion: LyricMotion::default(),
        hovered: None,
        pressed: None,
        scrub_ratio: None,
        hits: Vec::with_capacity(40),
        shown_at: None,
        hidden_at: None,
        tracking_leave: false,
    });
    let raw_data = Box::into_raw(data);

    let title = HSTRING::from("YouTube Music Tray Panel");
    let created = unsafe {
        CreateWindowExW(
            WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
            PCWSTR(class_name.as_ptr()),
            PCWSTR(title.as_ptr()),
            WS_POPUP,
            0,
            0,
            10,
            10,
            None,
            None,
            Some(hinstance),
            Some(raw_data.cast()),
        )
    };

    match created {
        Ok(hwnd) => {
            unsafe {
                enable_frosted_glass(hwnd);
            }
            POPUP_HWND.store(hwnd.0 as isize, Ordering::Release);
            Some(hwnd)
        }
        Err(_) => {
            unsafe {
                drop(Box::from_raw(raw_data));
            }
            None
        }
    }
}

unsafe fn clip_popup(hwnd: HWND, width: i32, height: i32, scale: f32, lens: bool) -> bool {
    use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn};
    // Keep the antialiased edge inside the binary window mask.
    // The alpha plate owns the visible edge. GDI only removes fully clear pixels.
    // Keep the tighter region when Windows supplies the acrylic background.
    let inset = if lens { CARD_RADIUS * scale * 0.5 } else { 1.5 };
    let diameter = ((CARD_RADIUS * scale - inset).max(1.) * 2.).round() as i32;
    let mask = CreateRoundRectRgn(0, 0, width + 1, height + 1, diameter, diameter);
    if mask.is_invalid() {
        return false;
    }
    if SetWindowRgn(hwnd, Some(mask), false) == 0 {
        let _ = DeleteObject(mask.into());
        return false;
    }
    // On success the system owns the mask.
    true
}

unsafe fn enable_frosted_glass(hwnd: HWND) {
    use windows::Win32::Graphics::Dwm::{DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE};
    let border = DWMWA_COLOR_NONE;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_BORDER_COLOR,
        (&raw const border).cast(),
        std::mem::size_of::<u32>() as u32,
    );
    let dark: u32 = 1;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_USE_IMMERSIVE_DARK_MODE,
        (&raw const dark).cast(),
        std::mem::size_of::<u32>() as u32,
    );
    let corners: u32 = DWMWCP_DONOTROUND.0 as u32;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_WINDOW_CORNER_PREFERENCE,
        (&raw const corners).cast(),
        std::mem::size_of::<u32>() as u32,
    );
}

unsafe fn update_glass_backdrop(hwnd: HWND, tint: u32) {
    #[repr(C)]
    struct AccentPolicy {
        state: u32,
        flags: u32,
        color: u32,
        animation: u32,
    }
    #[repr(C)]
    struct CompositionData {
        attribute: u32,
        value: *mut c_void,
        size: usize,
    }
    type SetComposition = unsafe extern "system" fn(HWND, *mut CompositionData) -> i32;
    if let Ok(user32) = GetModuleHandleW(w!("user32.dll")) {
        if let Some(address) = GetProcAddress(user32, s!("SetWindowCompositionAttribute")) {
            let set: SetComposition = std::mem::transmute(address);
            // Let the compositor blur the backdrop with the current track's tint.
            let none: u32 = 1;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_SYSTEMBACKDROP_TYPE,
                (&raw const none).cast(),
                std::mem::size_of::<u32>() as u32,
            );
            let mut policy = AccentPolicy {
                state: if tint == 0 { 0 } else { 4 },
                flags: 0,
                color: tint,
                animation: 0,
            };
            let mut data = CompositionData {
                attribute: 19,
                value: (&raw mut policy).cast(),
                size: std::mem::size_of::<AccentPolicy>(),
            };
            if set(hwnd, &mut data) != 0 {
                return;
            }
        }
    }
    // The composited texture already includes the backdrop. Never draw
    // fallback acrylic outside its antialiased edges.
    if tint == 0 {
        return;
    }
    // Use the documented system backdrop when the accent API is unavailable.
    let margins = MARGINS {
        cxLeftWidth: -1,
        cxRightWidth: -1,
        cyTopHeight: -1,
        cyBottomHeight: -1,
    };
    let _ = DwmExtendFrameIntoClientArea(hwnd, &margins);
    let backdrop = DWMSBT_TRANSIENTWINDOW.0 as u32;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_SYSTEMBACKDROP_TYPE,
        (&raw const backdrop).cast(),
        std::mem::size_of::<u32>() as u32,
    );
}
fn glass_backdrop_tint(theme: Option<controls::TrackThemePalette>) -> u32 {
    let rgb = match theme {
        Some(t) if !t.is_mono => {
            mix_rgb((19, 22, 31), (t.primary.r, t.primary.g, t.primary.b), 0.30)
        }
        _ => (28, 34, 46),
    };
    // Window composition expects ABGR.
    (0x70u32 << 24) | ((rgb.2 as u32) << 16) | ((rgb.1 as u32) << 8) | rgb.0 as u32
}

unsafe fn window_data_mut<'a>(hwnd: HWND) -> Option<&'a mut PopupData> {
    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut PopupData;
    ptr.as_mut()
}

fn dpi_scale(hwnd: HWND) -> f32 {
    let dpi = unsafe {
        let win_dpi = GetDpiForWindow(hwnd);
        if win_dpi > 0 {
            win_dpi
        } else {
            GetDpiForSystem()
        }
    };
    if dpi == 0 {
        1.0
    } else {
        (dpi as f32 / 96.0).clamp(1.0, 3.0)
    }
}

unsafe fn start_anim_timer(hwnd: HWND, data: &mut PopupData) {
    data.last_anim_tick = Some(Instant::now());
    if !data.anim_timer_active {
        let _ = timeBeginPeriod(1);
        data.anim_timer_active = true;
    }
    let _ = SetTimer(Some(hwnd), ANIM_TIMER_ID, ANIM_TIMER_MS, None);
}

unsafe fn stop_anim_timer(hwnd: HWND, data: &mut PopupData) {
    let _ = KillTimer(Some(hwnd), ANIM_TIMER_ID);
    data.last_anim_tick = None;
    if data.anim_timer_active {
        let _ = timeEndPeriod(1);
        data.anim_timer_active = false;
    }
}

unsafe fn show_hwnd(hwnd: HWND, data: &mut PopupData) {
    let scale = dpi_scale(hwnd);
    let mut cursor = POINT::default();
    let _ = GetCursorPos(&mut cursor);

    let monitor = MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST);
    let mut mi = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let work = if GetMonitorInfoW(monitor, &mut mi).as_bool() {
        mi.rcWork
    } else {
        RECT {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1040,
        }
    };

    let full_w = ((POPUP_W + SHADOW_PAD * 2.0) * scale).round() as i32;
    let max_h = (work.bottom - work.top - 16).max(320);
    let full_h = (((POPUP_H + SHADOW_PAD * 2.0) * scale).round() as i32).min(max_h);

    let (x, y) = compute_popup_origin(
        cursor,
        (full_w, full_h),
        work,
        (SHADOW_PAD * scale).round() as i32,
    );

    data.hovered = None;
    data.pressed = None;
    data.scrub_ratio = None;
    data.hidden_at = None;
    BRUSH_CACHE.with(|b| b.borrow_mut().glass = None);
    data.scene = if settings::snapshot(&data.state.settings).tray_optics_style == 0
        && !windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool()
    {
        optics::Field::read(x, y, full_w, full_h)
    } else {
        None
    };
    data.active_tab = PopupTab::Main;
    data.scroll_y = 0.;
    data.lyric_motion = LyricMotion::default();
    data.shown_at = Some(Instant::now());
    data.open_anim = 1.0;
    data.tab_anim_pos = data.active_tab.index();
    data.last_anim_tick = Some(Instant::now());
    controls::set_tray_clock_active(&data.app, true);

    let _ = clip_popup(hwnd, full_w, full_h, scale, data.scene.is_some());
    let _ = SetWindowPos(
        hwnd,
        Some(HWND_TOPMOST),
        x,
        y,
        full_w,
        full_h,
        SWP_NOACTIVATE | SWP_SHOWWINDOW,
    );
    render_hwnd(hwnd, data);
    let _ = SetTimer(Some(hwnd), PROGRESS_TIMER_ID, PROGRESS_TIMER_MS, None);
    let _ = SetForegroundWindow(hwnd);
}

unsafe fn hide_hwnd(hwnd: HWND, data: &mut PopupData) {
    controls::set_tray_clock_active(&data.app, false);
    let _ = KillTimer(Some(hwnd), PROGRESS_TIMER_ID);
    stop_anim_timer(hwnd, data);
    data.scene = None;
    BRUSH_CACHE.with(|b| b.borrow_mut().glass = None);
    if data.scrub_ratio.take().is_some() {
        let _ = ReleaseCapture();
    }
    if windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool() {
        let _ = ShowWindow(hwnd, SW_HIDE);
        data.hovered = None;
        data.pressed = None;
        data.tracking_leave = false;
        data.hidden_at = Some(Instant::now());
    }
}

fn compute_popup_origin(
    cursor: POINT,
    win_size: (i32, i32),
    work: RECT,
    shadow_pad: i32,
) -> (i32, i32) {
    let (win_w, win_h) = win_size;
    let margin = 10 - shadow_pad;
    let min_x = work.left + margin;
    let max_x = (work.right - win_w - margin).max(min_x);
    let desired_x = cursor.x - win_w / 2;
    let x = desired_x.clamp(min_x, max_x);

    let min_y = work.top + margin;
    let max_y = (work.bottom - win_h - margin).max(min_y);
    let desired_y = if cursor.y >= work.bottom - 8 {
        work.bottom - win_h - margin
    } else if cursor.y - win_h - 12 >= min_y {
        cursor.y - win_h + shadow_pad - 12
    } else {
        (cursor.y - shadow_pad + 12).min(max_y)
    };
    let y = desired_y.clamp(min_y, max_y);
    (x, y)
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if msg == WM_NCCREATE {
        let cs = &*(lparam.0 as *const windows::Win32::UI::WindowsAndMessaging::CREATESTRUCTW);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, cs.lpCreateParams as isize);
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }

    if msg == WM_NCDESTROY {
        let _ = KillTimer(Some(hwnd), PROGRESS_TIMER_ID);
        let _ = KillTimer(Some(hwnd), ANIM_TIMER_ID);
        let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut PopupData;
        if !ptr.is_null() {
            let mut boxed = Box::from_raw(ptr);
            if boxed.anim_timer_active {
                let _ = timeEndPeriod(1);
                boxed.anim_timer_active = false;
            }
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            drop(boxed);
        }
        POPUP_HWND.store(0, Ordering::Release);
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }

    let Some(data) = window_data_mut(hwnd) else {
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    };

    match msg {
        WM_ERASEBKGND => LRESULT(1),
        WM_PAINT => {
            let mut ps = PAINTSTRUCT::default();
            let _hdc = BeginPaint(hwnd, &mut ps);
            if windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool() {
                paint_gpu(hwnd, data);
            }
            let _ = EndPaint(hwnd, &ps);
            LRESULT(0)
        }
        WM_ACTIVATE => {
            if (wparam.0 & 0xFFFF) == 0 {
                let just_opened = data
                    .shown_at
                    .is_some_and(|at| at.elapsed() < Duration::from_millis(140));
                if !just_opened {
                    hide_hwnd(hwnd, data);
                }
            }
            LRESULT(0)
        }
        WM_TIMER => {
            if wparam.0 == ANIM_TIMER_ID {
                let now = Instant::now();
                let dt = data.last_anim_tick.map_or(0.016, |prev| {
                    now.duration_since(prev).as_secs_f32().clamp(0.004, 0.05)
                });
                data.last_anim_tick = Some(now);

                let target_tab = data.active_tab.index();
                let tab_diff = target_tab - data.tab_anim_pos;
                let step = 1.0 - (-25.0 * dt).exp();
                let mut animating = data.lyric_motion.running(now) && data.active_tab == PopupTab::Main;

                if tab_diff.abs() > 0.003 {
                    data.tab_anim_pos += tab_diff * step;
                    animating = true;
                } else {
                    data.tab_anim_pos = target_tab;
                }

                if data.open_anim < 0.997 {
                    data.open_anim = (data.open_anim + (1.0 - data.open_anim) * step).min(1.0);
                    animating = true;
                } else {
                    data.open_anim = 1.0;
                }

                if !animating {
                    stop_anim_timer(hwnd, data);
                }
                if windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool() {
                    let _ = InvalidateRect(Some(hwnd), None, false);
                }
                return LRESULT(0);
            }
            if wparam.0 == PROGRESS_TIMER_ID
                && data.scrub_ratio.is_none()
                && windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(hwnd).as_bool()
                && controls::current_track(&data.app)
                    .is_some_and(|t| t.clock_advancing() && t.position_ms().is_some())
            {
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_CAPTURECHANGED => {
            data.scrub_ratio = None;
            data.pressed = None;
            LRESULT(0)
        }
        WM_KEYDOWN => {
            if wparam.0 == VK_ESCAPE.0 as usize {
                hide_hwnd(hwnd, data);
                return LRESULT(0);
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
        // Let WM_PAINT coalesce rapid hover/seek changes instead of waiting
        // for a swap-chain present inside each pointer message.
        WM_MOUSEMOVE => {
            if !data.tracking_leave {
                let mut tme = TRACKMOUSEEVENT {
                    cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                if TrackMouseEvent(&mut tme).is_ok() {
                    data.tracking_leave = true;
                }
            }
            let scale = dpi_scale(hwnd);
            let lx = ((lparam.0 & 0xFFFF) as i16) as f32 / scale - SHADOW_PAD;
            let ly = (((lparam.0 >> 16) & 0xFFFF) as i16) as f32 / scale - SHADOW_PAD;
            if data.scrub_ratio.is_some() {
                if let Some(region) = data.hits.iter().find(|r| r.action == HitAction::SeekBar) {
                    let ratio = compute_seek_ratio(lx, region.rect.X, region.rect.Width);
                    if let Ok(cursor) = LoadCursorW(None, IDC_HAND) {
                        SetCursor(Some(cursor));
                    }
                    if data.scrub_ratio != Some(ratio) {
                        data.scrub_ratio = Some(ratio);
                        let _ = InvalidateRect(Some(hwnd), None, false);
                    }
                }
                return LRESULT(0);
            }
            let next_hover = hit_test(&data.hits, lx, ly).and_then(|idx| data.hits.get(idx).map(|r| r.action));
            let cursor_id = if next_hover.is_some() {
                IDC_HAND
            } else {
                IDC_ARROW
            };
            if let Ok(cursor) = LoadCursorW(None, cursor_id) {
                SetCursor(Some(cursor));
            }
            if next_hover != data.hovered {
                data.hovered = next_hover;
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_MOUSELEAVE => {
            data.tracking_leave = false;
            if data.scrub_ratio.is_none() && (data.hovered.is_some() || data.pressed.is_some()) {
                data.hovered = None;
                data.pressed = None;
                let _ = InvalidateRect(Some(hwnd), None, false);
            }
            LRESULT(0)
        }
        WM_LBUTTONDOWN => {
            let scale = dpi_scale(hwnd);
            let lx = ((lparam.0 & 0xFFFF) as i16) as f32 / scale - SHADOW_PAD;
            let ly = (((lparam.0 >> 16) & 0xFFFF) as i16) as f32 / scale - SHADOW_PAD;
            let hit = hit_test(&data.hits, lx, ly);
            if let Some(idx) = hit {
                if let Some(region) = data.hits.get(idx) {
                    if region.action == HitAction::SeekBar {
                        data.pressed = Some(region.action);
                        data.scrub_ratio =
                            Some(compute_seek_ratio(lx, region.rect.X, region.rect.Width));
                        let _ = SetCapture(hwnd);
                        render_hwnd(hwnd, data);
                        return LRESULT(0);
                    }
                }
            }
            data.pressed = hit.and_then(|idx| data.hits.get(idx).map(|r| r.action));
            if data.pressed.is_some() {
                render_hwnd(hwnd, data);
            }
            LRESULT(0)
        }
        WM_LBUTTONUP => {
            let scale = dpi_scale(hwnd);
            let lx = ((lparam.0 & 0xFFFF) as i16) as f32 / scale - SHADOW_PAD;
            let ly = (((lparam.0 >> 16) & 0xFFFF) as i16) as f32 / scale - SHADOW_PAD;
            if let Some(saved_ratio) = data.scrub_ratio.take() {
                let _ = ReleaseCapture();
                data.pressed = None;
                let ratio = data
                    .hits
                    .iter()
                    .find(|r| r.action == HitAction::SeekBar)
                    .map(|r| compute_seek_ratio(lx, r.rect.X, r.rect.Width))
                    .unwrap_or(saved_ratio);
                if let Some(duration) = controls::current_track(&data.app)
                    .and_then(|t| t.duration_ms())
                {
                    let target_ms =
                        ((f64::from(ratio.clamp(0.0, 1.0)) * duration as f64).round() as u64).min(duration);
                    controls::seek_track(&data.app, target_ms);
                }
                render_hwnd(hwnd, data);
                return LRESULT(0);
            }
            let hit_up = hit_test(&data.hits, lx, ly).and_then(|idx| data.hits.get(idx).map(|r| r.action));
            let pressed = data.pressed.take();
            if let (Some(action), Some(pressed_action)) = (hit_up, pressed) {
                if action == pressed_action {
                    execute_action(hwnd, data, action);
                    return LRESULT(0);
                }
            }
            render_hwnd(hwnd, data);
            LRESULT(0)
        }
        WM_MOUSEWHEEL => {
            if matches!(data.active_tab, PopupTab::Features | PopupTab::Main)
                && data.max_scroll > 0.0
            {
                let delta = ((wparam.0 >> 16) as i16) as f32 / 120.0;
                let next = clamp_scroll(data.scroll_y - delta * 42.0, data.max_scroll);
                if (next - data.scroll_y).abs() > 0.1 {
                    data.scroll_y = next;
                    let mut pt = POINT::default();
                    if GetCursorPos(&mut pt).is_ok() {
                        let mut rect = RECT::default();
                        let _ =
                            windows::Win32::UI::WindowsAndMessaging::GetWindowRect(hwnd, &mut rect);
                        let scale = dpi_scale(hwnd);
                        let lx = (pt.x - rect.left) as f32 / scale - SHADOW_PAD;
                        let ly = (pt.y - rect.top) as f32 / scale - SHADOW_PAD;
                        render_hwnd(hwnd, data);
                        data.hovered = hit_test(&data.hits, lx, ly).and_then(|idx| data.hits.get(idx).map(|r| r.action));
                    }
                    render_hwnd(hwnd, data);
                }
            }
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn hit_test(hits: &[HitRegion], lx: f32, ly: f32) -> Option<usize> {
    hits.iter().rposition(|region| {
        lx >= region.rect.X
            && lx <= region.rect.X + region.rect.Width
            && ly >= region.rect.Y
            && ly <= region.rect.Y + region.rect.Height
    })
}

fn clamp_scroll(value: f32, max_scroll: f32) -> f32 {
    if max_scroll <= 0.0 {
        0.0
    } else {
        value.clamp(0.0, max_scroll)
    }
}

fn glass_style_name(style: u8) -> &'static str {
    match style % 3 {
        0 => "Линза · фон при открытии",
        1 => "Матовый · живой фон",
        _ => "Минимализм",
    }
}
const GLASS_STYLE_ID: &str = "tray_optics_style";
const TRAY_TRANSLATE: &str = "tray_translate";

unsafe fn execute_action(hwnd: HWND, data: &mut PopupData, action: HitAction) {
    match action {
        HitAction::SelectTab(tab) => {
            if data.active_tab != tab {
                data.active_tab = tab;
                let _ = SetTimer(
                    Some(hwnd),
                    PROGRESS_TIMER_ID,
                    if tab == PopupTab::Main {
                        PROGRESS_TIMER_MS
                    } else {
                        1000
                    },
                    None,
                );
                data.scroll_y = 0.0;
                data.lyric_motion = LyricMotion::default();
                data.hovered = None;
                data.pressed = None;
                start_anim_timer(hwnd, data);
            }
            render_hwnd(hwnd, data);
        }
        HitAction::Command(cmd) => {
            if cmd == TRAY_TRANSLATE {
                settings::update(&data.state.settings, |s| {
                    s.tray_translation = !s.tray_translation;
                });
                render_hwnd(hwnd, data);
                return;
            }
            if cmd == GLASS_STYLE_ID {
                settings::update(&data.state.settings, |s| {
                    s.tray_optics_style = (s.tray_optics_style + 1) % 3
                });
                data.backdrop_tint = None;
                render_hwnd(hwnd, data);
                return;
            }
            let closes_popup = matches!(
                cmd,
                TRAY_SHOW_ID
                    | OPEN_SETTINGS_ID
                    | TRAY_QUIT_ID
                    | DISCORD_STATUS_ID
                    | AD_BLOCK_STATUS_ID
                    | RESET_SESSION_ID
                    | DEVTOOLS_ID
            );
            let app = data.app.clone();
            let state = data.state.clone();
            if closes_popup {
                hide_hwnd(hwnd, data);
            }
            controls::handle_tray_action(&app, cmd, &state);
            if !closes_popup {
                render_hwnd(hwnd, data);
            }
        }
        HitAction::SeekBar => {}
    }
}

pub fn lyrics_effect_label(effect: &str) -> &'static str {
    match effect {
        "cinematic" => "Кинематограф",
        "studio" => "Студия",
        "luminescent" => "Люминесцент",
        "fancy" => "Эффектный",
        "scale" => "Масштаб",
        "offset" => "Сдвиг",
        "focus" => "Фокус",
        _ => "Эффектный",
    }
}

// === Direct2D + DirectWrite crisp renderer ===

struct D2dResources {
    d2d: ID2D1Factory,
    dw: IDWriteFactory,
    round_stroke: ID2D1StrokeStyle,
    fonts_scale_bits: u32,
    fonts: Option<FontBank>,
    rt_ui: Option<ID2D1DCRenderTarget>,
}

thread_local! {
    static D2D_TLS: std::cell::RefCell<Option<D2dResources>> = const { std::cell::RefCell::new(None) };
}

fn with_d2d_resources<R>(
    scale: f32,
    f: impl FnOnce(&ID2D1Factory, &ID2D1StrokeStyle, &FontBank, &mut Option<ID2D1DCRenderTarget>) -> R,
) -> Option<R> {
    D2D_TLS.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            let d2d: ID2D1Factory =
                unsafe { D2D1CreateFactory(D2D1_FACTORY_TYPE_MULTI_THREADED, None) }.ok()?;
            let dw: IDWriteFactory =
                unsafe { DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED) }.ok()?;
            let stroke_props = D2D1_STROKE_STYLE_PROPERTIES {
                startCap: D2D1_CAP_STYLE_ROUND,
                endCap: D2D1_CAP_STYLE_ROUND,
                dashCap: D2D1_CAP_STYLE_ROUND,
                lineJoin: D2D1_LINE_JOIN_ROUND,
                miterLimit: 10.0,
                dashStyle: D2D1_DASH_STYLE_SOLID,
                dashOffset: 0.0,
            };
            let round_stroke = unsafe { d2d.CreateStrokeStyle(&stroke_props, None) }.ok()?;
            *slot = Some(D2dResources {
                d2d,
                dw,
                round_stroke,
                fonts_scale_bits: 0,
                fonts: None,
                rt_ui: None,
            });
        }
        let res = slot.as_mut()?;
        let bits = scale.to_bits();
        if res.fonts.is_none() || res.fonts_scale_bits != bits {
            res.fonts = Some(unsafe { build_font_bank(&res.dw, scale) }.ok()?);
            res.fonts_scale_bits = bits;
        }
        let bank = res.fonts.as_ref()?;
        Some(f(&res.d2d, &res.round_stroke, bank, &mut res.rt_ui))
    })
}

#[allow(non_upper_case_globals)]
type StringAlignment = DWRITE_TEXT_ALIGNMENT;
#[allow(non_upper_case_globals)]
const StringAlignmentNear: DWRITE_TEXT_ALIGNMENT = DWRITE_TEXT_ALIGNMENT_LEADING;
#[allow(non_upper_case_globals)]
const StringAlignmentCenter: DWRITE_TEXT_ALIGNMENT = DWRITE_TEXT_ALIGNMENT_CENTER;
#[allow(non_upper_case_globals)]
const StringAlignmentFar: DWRITE_TEXT_ALIGNMENT = DWRITE_TEXT_ALIGNMENT_TRAILING;

struct D2dFont {
    near: IDWriteTextFormat,
    center: IDWriteTextFormat,
    far: IDWriteTextFormat,
}

impl D2dFont {
    fn for_align(&self, align: StringAlignment) -> &IDWriteTextFormat {
        if align == StringAlignmentCenter {
            &self.center
        } else if align == StringAlignmentFar {
            &self.far
        } else {
            &self.near
        }
    }
}


const LYRIC_LAYOUT_CACHE_CAP: usize = 96;
const LYRIC_LAYOUT_VARIANTS: usize = 2;
// Huge provider lines still render normally; don't retain them in our caches.
const LYRIC_CACHE_TEXT_MAX_BYTES: usize = 4096;
type LyricLayoutKey = (u32, u32, usize);

#[derive(Default)]
struct LyricLayoutCache {
    measured: std::collections::HashMap<String, ((u32, usize), f32)>,
    layouts: std::collections::HashMap<String, Vec<(LyricLayoutKey,
        windows::Win32::Graphics::DirectWrite::IDWriteTextLayout)>>,
}

fn lyric_text_cacheable(text: &str) -> bool {
    text.len() <= LYRIC_CACHE_TEXT_MAX_BYTES
}

struct FontBank {
    dw: IDWriteFactory,
    lyric_cache: std::cell::RefCell<LyricLayoutCache>,
    lyric: D2dFont,
    title: D2dFont,
    sub: D2dFont,
    small_bold: D2dFont,
    label: D2dFont,
    section: D2dFont,
    tab_active: D2dFont,
}

#[derive(Clone, Copy)]
struct FontRef<'a>(&'a D2dFont);

struct FontSet<'a> {
    title: FontRef<'a>,
    sub: FontRef<'a>,
    small_bold: FontRef<'a>,
    label: FontRef<'a>,
    section: FontRef<'a>,
    tab_active: FontRef<'a>,
}

impl<'a> FontSet<'a> {
    fn from_bank(bank: &'a FontBank) -> Self {
        Self {
            title: FontRef(&bank.title),
            sub: FontRef(&bank.sub),
            small_bold: FontRef(&bank.small_bold),
            label: FontRef(&bank.label),
            section: FontRef(&bank.section),
            tab_active: FontRef(&bank.tab_active),
        }
    }
}

unsafe fn create_dwrite_font(
    dw: &IDWriteFactory,
    size_px: f32,
    weight: DWRITE_FONT_WEIGHT,
) -> windows::core::Result<D2dFont> {
    let family = HSTRING::from("Segoe UI");
    let locale = HSTRING::from("ru-RU");
    let make = |align: DWRITE_TEXT_ALIGNMENT| -> windows::core::Result<IDWriteTextFormat> {
        let fmt = dw.CreateTextFormat(
            &family,
            None,
            weight,
            DWRITE_FONT_STYLE_NORMAL,
            DWRITE_FONT_STRETCH_NORMAL,
            size_px,
            &locale,
        )?;
        fmt.SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP)?;
        fmt.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER)?;
        fmt.SetTextAlignment(align)?;
        let sign = dw.CreateEllipsisTrimmingSign(&fmt)?;
        let trimming = DWRITE_TRIMMING {
            granularity: DWRITE_TRIMMING_GRANULARITY_CHARACTER,
            delimiter: 0,
            delimiterCount: 0,
        };
        fmt.SetTrimming(&trimming, &sign)?;
        Ok(fmt)
    };
    Ok(D2dFont {
        near: make(DWRITE_TEXT_ALIGNMENT_LEADING)?,
        center: make(DWRITE_TEXT_ALIGNMENT_CENTER)?,
        far: make(DWRITE_TEXT_ALIGNMENT_TRAILING)?,
    })
}

unsafe fn build_font_bank(dw: &IDWriteFactory, scale: f32) -> windows::core::Result<FontBank> {
    Ok(FontBank {
        dw: dw.clone(),
        lyric_cache: Default::default(),
        lyric: create_dwrite_font(dw, (23.0 * scale).round(), DWRITE_FONT_WEIGHT_SEMI_BOLD)?,
        title: create_dwrite_font(
            dw,
            (15.5 * scale).round().max(11.0),
            DWRITE_FONT_WEIGHT_SEMI_BOLD,
        )?,
        sub: create_dwrite_font(
            dw,
            (11.5 * scale).round().max(10.0),
            DWRITE_FONT_WEIGHT_REGULAR,
        )?,
        small_bold: create_dwrite_font(
            dw,
            (10.5 * scale).round().max(9.0),
            DWRITE_FONT_WEIGHT_SEMI_BOLD,
        )?,
        label: create_dwrite_font(
            dw,
            (12.5 * scale).round().max(10.5),
            DWRITE_FONT_WEIGHT_REGULAR,
        )?,
        section: create_dwrite_font(
            dw,
            (10.8 * scale).round().max(9.5),
            DWRITE_FONT_WEIGHT_SEMI_BOLD,
        )?,
        tab_active: create_dwrite_font(
            dw,
            (12.5 * scale).round().max(10.5),
            DWRITE_FONT_WEIGHT_SEMI_BOLD,
        )?,
    })
}

struct D2dCanvas<'a> {
    d2d: &'a ID2D1Factory,
    rt: &'a ID2D1RenderTarget,
    stroke_style: &'a ID2D1StrokeStyle,
}

#[derive(Clone, Copy)]
struct CanvasHolder<'a>(&'a D2dCanvas<'a>);

fn color_from_argb(color: u32) -> D2D1_COLOR_F {
    D2D1_COLOR_F {
        r: ((color >> 16) & 0xFF) as f32 / 255.0,
        g: ((color >> 8) & 0xFF) as f32 / 255.0,
        b: (color & 0xFF) as f32 / 255.0,
        a: ((color >> 24) & 0xFF) as f32 / 255.0,
    }
}

fn d2d_pt(x: f32, y: f32) -> windows_numerics::Vector2 {
    windows_numerics::Vector2 { X: x, Y: y }
}

// Brushes belong to their render target. Keep that target alive while cached.
#[derive(Default)]
struct BrushCache {
    target: Option<ID2D1RenderTarget>,
    solids: std::collections::HashMap<u32, ID2D1SolidColorBrush>,
    stops: std::collections::HashMap<(u32, u32), ID2D1GradientStopCollection>,
    lyric_scrim: Option<(u32, ID2D1GradientStopCollection)>,
    lenses: std::collections::HashMap<(usize, usize, usize), ID2D1Bitmap>,
    glass: Option<((i32, i32, u32, u32), ID2D1Bitmap)>,
}
thread_local! {
    static BRUSH_CACHE: std::cell::RefCell<BrushCache> = Default::default();
}
impl BrushCache {
    fn select_target(&mut self, rt: &ID2D1RenderTarget) {
        if self.target.as_ref().map(|t| t.as_raw()) != Some(rt.as_raw()) {
            *self = Self {
                target: Some(rt.clone()),
                ..Default::default()
            };
        }
    }
}
// Render a light response along the rounded surface once, then reuse it on the GPU.
// The compositor remains responsible for the background blur.
unsafe fn draw_glass_light(
    g: &D2dCanvas<'_>,
    w: i32,
    h: i32,
    radius: f32,
    tint: u32,
    opacity: f32,
) {
    if w <= 0 || h <= 0 || w > 4096 || h > 4096 {
        return;
    }
    let key = (w, h, radius.to_bits(), tint);
    let bitmap = BRUSH_CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        cache.select_target(g.rt);
        if let Some((old, bmp)) = &cache.glass {
            if *old == key {
                return Some(bmp.clone());
            }
        }
        let mut pixels = vec![0u8; w as usize * h as usize * 4];
        let wf = w as f32;
        let hf = h as f32;
        let r = radius.min(wf.min(hf) * 0.5).max(1.0);
        let tr = ((tint >> 16) & 255) as f32;
        let tg = ((tint >> 8) & 255) as f32;
        let tb = (tint & 255) as f32;
        for y in 0..h {
            for x in 0..w {
                let px = x as f32 + 0.5;
                let py = y as f32 + 0.5;
                let qx = (px - wf * 0.5).abs() - (wf * 0.5 - r);
                let qy = (py - hf * 0.5).abs() - (hf * 0.5 - r);
                let distance = qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - r;
                if distance > 0.5 {
                    continue;
                }
                let d = (-distance).max(0.0);
                // Two broad reflected light sources sweep around the curved rim.
                let u = px / wf;
                let v = py / hf;
                let light_a = (-((u - 0.17).powi(2) / 0.11 + (v - 0.03).powi(2) / 0.09)).exp();
                let light_b = (-((u - 0.86).powi(2) / 0.08 + (v - 0.96).powi(2) / 0.07)).exp();
                let rim = (-d * d / 1.8).exp() * (0.035 + 0.48 * light_a + 0.30 * light_b);
                let inner = (-((d - 4.0).powi(2)) / 14.0).exp() * (0.10 * light_a + 0.07 * light_b);
                let coverage = (0.5 - distance).clamp(0.0, 1.0);
                let wash = 0.035 * light_a + 0.025 * light_b;
                let alpha = ((rim + inner + wash) * coverage * 255.0).clamp(0.0, 180.0);
                let mix = if rim + inner > 0.0 {
                    inner / (rim + inner)
                } else {
                    0.0
                };
                let color =
                    |c: f32| ((255.0 * (1.0 - mix) + c * mix) * alpha / 255.0).round() as u8;
                let i = (y as usize * w as usize + x as usize) * 4;
                pixels[i] = color(tb);
                pixels[i + 1] = color(tg);
                pixels[i + 2] = color(tr);
                pixels[i + 3] = alpha.round() as u8;
            }
        }
        let props = D2D1_BITMAP_PROPERTIES {
            pixelFormat: D2D1_PIXEL_FORMAT {
                format: DXGI_FORMAT_B8G8R8A8_UNORM,
                alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
            },
            dpiX: 96.0,
            dpiY: 96.0,
        };
        let bmp =
            g.rt.CreateBitmap(
                windows::Win32::Graphics::Direct2D::Common::D2D_SIZE_U {
                    width: w as u32,
                    height: h as u32,
                },
                Some(pixels.as_ptr().cast()),
                w as u32 * 4,
                &props,
            )
            .ok()?;
        cache.glass = Some((key, bmp.clone()));
        Some(bmp)
    });
    if let Some(bitmap) = bitmap {
        let dest = D2D_RECT_F {
            left: 0.0,
            top: 0.0,
            right: w as f32,
            bottom: h as f32,
        };
        g.rt.DrawBitmap(
            &bitmap,
            Some(&dest),
            opacity,
            D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
            None,
        );
    }
}

unsafe fn make_solid_brush(g: &D2dCanvas<'_>, color: u32) -> Option<ID2D1SolidColorBrush> {
    BRUSH_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        cache.select_target(g.rt);
        if let Some(brush) = cache.solids.get(&color) {
            return Some(brush.clone());
        }
        let brush =
            g.rt.CreateSolidColorBrush(&color_from_argb(color), None)
                .ok()?;
        if cache.solids.len() >= 256 {
            cache.solids.clear();
        }
        cache.solids.insert(color, brush.clone());
        Some(brush)
    })
}

unsafe fn make_two_stop_collection(
    g: &D2dCanvas<'_>,
    c1: u32,
    c2: u32,
) -> Option<ID2D1GradientStopCollection> {
    BRUSH_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        cache.select_target(g.rt);
        if let Some(stops) = cache.stops.get(&(c1, c2)) {
            return Some(stops.clone());
        }
        let stops = [
            D2D1_GRADIENT_STOP {
                position: 0.0,
                color: color_from_argb(c1),
            },
            D2D1_GRADIENT_STOP {
                position: 1.0,
                color: color_from_argb(c2),
            },
        ];
        let collection =
            g.rt.CreateGradientStopCollection(&stops, D2D1_GAMMA_2_2, D2D1_EXTEND_MODE_CLAMP)
                .ok()?;
        if cache.stops.len() >= 128 {
            cache.stops.clear();
        }
        cache.stops.insert((c1, c2), collection.clone());
        Some(collection)
    })
}

unsafe fn make_linear_brush(
    g: &D2dCanvas<'_>,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    c1: u32,
    c2: u32,
) -> Option<ID2D1LinearGradientBrush> {
    let collection = make_two_stop_collection(g, c1, c2)?;
    let props = D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES {
        startPoint: d2d_pt(x1, y1),
        endPoint: d2d_pt(x2, y2),
    };
    g.rt.CreateLinearGradientBrush(&props, None, &collection)
        .ok()
}

// A soft, full-width vertical scrim blends into the surrounding glass.
// Its cached stops are tied to this render target, just like the other glass brushes.
unsafe fn draw_lyric_scrim(g: &D2dCanvas<'_>, c: &DrawCtx, card_w: f32, top: f32, bottom: f32, accent: u32) {
    let tint = ((accent >> 16) as u8, (accent >> 8) as u8, accent as u8);
    let base = argb_rgb(0, mix_rgb((10, 12, 16), tint, 0.06));
    let collection = BRUSH_CACHE.with(|slot| {
        let mut cache = slot.borrow_mut();
        cache.select_target(g.rt);
        if let Some((key, stops)) = &cache.lyric_scrim {
            if *key == base { return Some(stops.clone()); }
        }
        let stops = [
            (0.00, 0u8), (0.12, 96), (0.20, 178),
            (0.30, 210), (0.78, 218), (0.90, 205), (0.96, 140), (1.0, 0),
        ].map(|(position, alpha)| D2D1_GRADIENT_STOP {
            position, color: color_from_argb(with_alpha(base, alpha)),
        });
        let stops = g.rt.CreateGradientStopCollection(&stops, D2D1_GAMMA_2_2, D2D1_EXTEND_MODE_CLAMP).ok()?;
        cache.lyric_scrim = Some((base, stops.clone()));
        Some(stops)
    });
    let Some(collection) = collection else { return; };
    let rect = c.r(1., top, card_w - 2., (bottom - top).max(0.));
    let props = D2D1_LINEAR_GRADIENT_BRUSH_PROPERTIES {
        startPoint: d2d_pt(rect.X, rect.Y),
        endPoint: d2d_pt(rect.X, rect.Y + rect.Height),
    };
    if let Ok(brush) = g.rt.CreateLinearGradientBrush(&props, None, &collection) {
        g.rt.FillRectangle(&D2D_RECT_F {
            left: rect.X, top: rect.Y, right: rect.X + rect.Width, bottom: rect.Y + rect.Height,
        }, &brush);
    }
}


unsafe fn fill_round_rect(g: &D2dCanvas<'_>, x: f32, y: f32, w: f32, h: f32, r: f32, color: u32) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let rx = x.round();
    let ry = y.round();
    let rw = w.round().max(1.0);
    let rh = h.round().max(1.0);
    let radius = r.clamp(0.0, (rw.min(rh) * 0.5).max(0.0));
    let rr = D2D1_ROUNDED_RECT {
        rect: D2D_RECT_F {
            left: rx,
            top: ry,
            right: rx + rw,
            bottom: ry + rh,
        },
        radiusX: radius,
        radiusY: radius,
    };
    g.rt.FillRoundedRectangle(&rr, &brush);
}

#[allow(clippy::too_many_arguments)]
unsafe fn stroke_round_rect(
    g: &D2dCanvas<'_>,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    r: f32,
    color: u32,
    width: f32,
) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let half = width * 0.5;
    let rx = x.round() + half;
    let ry = y.round() + half;
    let rw = (w.round() - width).max(1.0);
    let rh = (h.round() - width).max(1.0);
    let radius = (r - half).clamp(0.0, (rw.min(rh) * 0.5).max(0.0));
    let rr = D2D1_ROUNDED_RECT {
        rect: D2D_RECT_F {
            left: rx,
            top: ry,
            right: rx + rw,
            bottom: ry + rh,
        },
        radiusX: radius,
        radiusY: radius,
    };
    g.rt.DrawRoundedRectangle(&rr, &brush, width, None);
}

#[allow(clippy::too_many_arguments)]
#[allow(clippy::too_many_arguments)]
unsafe fn fill_glass_pill(
    g: &D2dCanvas<'_>,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    r: f32,
    bg_color: u32,
    border_top: u32,
    border_bot: u32,
    sheen_alpha: u8,
) {
    if bg_color >> 24 == 255 {
        let rgb = (
            ((bg_color >> 16) & 255) as u8,
            ((bg_color >> 8) & 255) as u8,
            (bg_color & 255) as u8,
        );
        let light = mix_rgb(rgb, (255, 255, 255), 0.19);
        let shade = mix_rgb(rgb, (20, 24, 36), 0.12);
        let rect = D2D1_ROUNDED_RECT {
            rect: D2D_RECT_F {
                left: x,
                top: y,
                right: x + w,
                bottom: y + h,
            },
            radiusX: r.min(w.min(h) * 0.5),
            radiusY: r.min(w.min(h) * 0.5),
        };
        if let Some(fill) = make_linear_brush(
            g,
            x,
            y,
            x + w * 0.25,
            y + h,
            argb_rgb(233, light),
            argb_rgb(208, shade),
        ) {
            g.rt.FillRoundedRectangle(&rect, &fill);
        } else {
            fill_round_rect(g, x, y, w, h, r, bg_color);
        }
    } else {
        fill_round_rect(g, x, y, w, h, r, bg_color);
    }
    // A gentle reflection across the surface follows the rounded outline.
    let sheen = if sheen_alpha == 0 {
        16
    } else {
        sheen_alpha.min(32)
    };
    if let Some(reflection) = make_linear_brush(
        g,
        x + w * 0.18,
        y,
        x + w * 0.72,
        y + h,
        argb(sheen, 255, 255, 255),
        argb(5, 0, 0, 0),
    ) {
        let radius = r.clamp(0.0, w.min(h) * 0.5);
        let rect = D2D1_ROUNDED_RECT {
            rect: D2D_RECT_F {
                left: x,
                top: y,
                right: x + w,
                bottom: y + h,
            },
            radiusX: radius,
            radiusY: radius,
        };
        g.rt.FillRoundedRectangle(&rect, &reflection);
    }
    let _ = (border_top, border_bot);
    optics::polish(g, x, y, w, h, r);
}

// Measure before drawing. Long lines wrap within the row rather than clipping
// underneath the next lyric. A small multi-sample soft edge keeps the current
// line crisp and makes distant rows subtly out of focus on any render target.
unsafe fn measured_lyric_height(bank: &FontBank, text: &str, width: f32, scale: f32, minimum: f32) -> f32 {
    measured_text_height(bank, text, &bank.lyric, width, scale, minimum, 104.)
}

unsafe fn measured_text_height(bank: &FontBank, text: &str, font: &D2dFont, width: f32, scale: f32, minimum: f32, maximum: f32) -> f32 {
    use windows::Win32::Graphics::DirectWrite::{DWRITE_TEXT_METRICS, DWRITE_WORD_WRAPPING_WRAP};
    let fmt = font.for_align(StringAlignmentNear);
    let layout_key = ((width * scale).to_bits(), fmt.as_raw() as usize);
    if let Some((key, natural)) = bank.lyric_cache.borrow().measured.get(text).copied() {
        if key == layout_key { return natural.clamp(minimum, maximum); }
    }
    let utf16: Vec<u16> = text.encode_utf16().collect();
    let Ok(layout) = bank.dw.CreateTextLayout(&utf16, fmt, width * scale, 240. * scale) else {
        return minimum;
    };
    let _ = layout.SetWordWrapping(DWRITE_WORD_WRAPPING_WRAP);
    let mut metrics = DWRITE_TEXT_METRICS::default();
    if layout.GetMetrics(&mut metrics).is_err() { return minimum; }
    let natural = metrics.height / scale + 8.;
    if lyric_text_cacheable(text) && natural.is_finite() {
        let mut cache = bank.lyric_cache.borrow_mut();
        if !cache.measured.contains_key(text) && cache.measured.len() >= LYRIC_LAYOUT_CACHE_CAP {
            if let Some(stale) = cache.measured.keys().next().cloned() {
                cache.measured.remove(&stale);
            }
        }
        cache.measured.insert(text.to_owned(), (layout_key, natural));
    }
    natural.clamp(minimum, maximum)
}

unsafe fn lyric_text_layout(
    bank: &FontBank, text: &str, font: &D2dFont, width: f32, height: f32, scale: f32,
) -> Option<windows::Win32::Graphics::DirectWrite::IDWriteTextLayout> {
    use windows::Win32::Graphics::DirectWrite::{
        DWRITE_TEXT_METRICS, DWRITE_TEXT_RANGE, DWRITE_WORD_WRAPPING_WRAP,
    };
    if text.is_empty() || width <= 0. || height <= 0. { return None; }
    let fmt = font.for_align(StringAlignmentNear);
    let key = (width.to_bits(), height.to_bits(), fmt.as_raw() as usize);
    if let Some(hit) = bank.lyric_cache.borrow().layouts.get(text)
        .and_then(|entries| entries.iter().find(|(cached, _)| *cached == key))
        .map(|(_, layout)| layout.clone()) {
        return Some(hit);
    }
    // Exactly the same layout/wrap/shrink logic as R7, paid only on cache miss.
    let utf16: Vec<u16> = text.encode_utf16().collect();
    let layout = bank.dw.CreateTextLayout(&utf16, fmt, width, height * 8.).ok()?;
    let _ = layout.SetWordWrapping(DWRITE_WORD_WRAPPING_WRAP);
    let mut metrics = DWRITE_TEXT_METRICS::default();
    let mut size = fmt.GetFontSize();
    let minimum = if size > 13. * scale { 12. * scale } else { 9.5 * scale };
    while layout.GetMetrics(&mut metrics).is_ok() && metrics.height > height && size > minimum {
        size = (size - scale).max(minimum);
        let _ = layout.SetFontSize(size, DWRITE_TEXT_RANGE { startPosition: 0, length: utf16.len() as u32 });
    }
    let _ = layout.SetMaxHeight(height);
    if lyric_text_cacheable(text) {
        let mut cache = bank.lyric_cache.borrow_mut();
        if !cache.layouts.contains_key(text) && cache.layouts.len() >= LYRIC_LAYOUT_CACHE_CAP {
            if let Some(stale) = cache.layouts.keys().next().cloned() {
                cache.layouts.remove(&stale);
            }
        }
        let entries = cache.layouts.entry(text.to_owned()).or_default();
        if entries.len() >= LYRIC_LAYOUT_VARIANTS {
            entries.remove(0);
        }
        entries.push((key, layout.clone()));
    }
    Some(layout)
}

unsafe fn draw_lyric_row(
    g: &D2dCanvas<'_>, bank: &FontBank, text: &str, font: &D2dFont,
    rect: RectF, color: u32, softness: f32, scale: f32,
) {
    let Some(layout) = lyric_text_layout(bank, text, font, rect.Width, rect.Height, scale) else { return; };
    let alpha = (color >> 24) as u8;
    if softness > 0.2 {
        let spread = softness * scale;
        let soft = with_alpha(color, (alpha as f32 * 0.16) as u8);
        if let Some(brush) = make_solid_brush(g, soft) {
            for (dx, dy) in [(-spread, 0.), (spread, 0.), (0., -spread), (0., spread)] {
                g.rt.DrawTextLayout(d2d_pt(rect.X + dx, rect.Y + dy), &layout, &brush, D2D1_DRAW_TEXT_OPTIONS_CLIP);
            }
        }
    }
    let sharp = with_alpha(color, (alpha as f32 * (1. - softness.min(1.2) * 0.30)) as u8);
    if let Some(brush) = make_solid_brush(g, sharp) {
        g.rt.DrawTextLayout(d2d_pt(rect.X, rect.Y), &layout, &brush, D2D1_DRAW_TEXT_OPTIONS_CLIP);
    }
}


unsafe fn draw_text(
    g: &D2dCanvas<'_>,
    text: &str,
    font: &D2dFont,
    rect: RectF,
    color: u32,
    align: StringAlignment,
) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let utf16: Vec<u16> = text.encode_utf16().collect();
    let layout = D2D_RECT_F {
        left: rect.X.round(),
        top: rect.Y.round(),
        right: (rect.X + rect.Width).round(),
        bottom: (rect.Y + rect.Height).round(),
    };
    g.rt.DrawText(
        &utf16,
        font.for_align(align),
        &layout,
        &brush,
        D2D1_DRAW_TEXT_OPTIONS_CLIP,
        DWRITE_MEASURING_MODE_NATURAL,
    );
}

struct DrawCtx {
    scale: f32,
    ox: f32,
    oy: f32,
    clip_y: Option<(f32, f32)>,
    hits: Vec<HitRegion>,
    hovered: Option<HitAction>,
    pressed: Option<HitAction>,
}

impl DrawCtx {
    fn r(&self, x: f32, y: f32, w: f32, h: f32) -> RectF {
        RectF {
            X: ((x + self.ox) * self.scale).round(),
            Y: ((y + self.oy) * self.scale).round(),
            Width: (w * self.scale).round(),
            Height: (h * self.scale).round(),
        }
    }

    fn px(&self, v: f32) -> f32 {
        v * self.scale
    }

    fn push_hit(&mut self, x: f32, y: f32, w: f32, h: f32, action: HitAction) -> (bool, bool) {
        let (hy0, hy1) = match self.clip_y {
            Some((min_y, max_y)) => (y.max(min_y), (y + h).min(max_y)),
            None => (y, y + h),
        };
        if hy1 <= hy0 {
            return (false, false);
        }
        self.hits.push(HitRegion {
            rect: RectF {
                X: x,
                Y: hy0,
                Width: w,
                Height: hy1 - hy0,
            },
            action,
        });
        (self.hovered == Some(action), self.pressed == Some(action))
    }
}

unsafe fn fill_polygon(
    g: &D2dCanvas<'_>,
    pts: &[windows_numerics::Vector2],
    brush: &ID2D1SolidColorBrush,
) {
    if pts.len() < 3 {
        return;
    }
    let Ok(path) = g.d2d.CreatePathGeometry() else {
        return;
    };
    let Ok(sink) = path.Open() else {
        return;
    };
    sink.BeginFigure(pts[0], D2D1_FIGURE_BEGIN_FILLED);
    for &p in &pts[1..] {
        sink.AddLine(p);
    }
    sink.EndFigure(D2D1_FIGURE_END_CLOSED);
    let _ = sink.Close();
    g.rt.FillGeometry(&path, brush, None);
}

unsafe fn draw_music_note_icon(
    g: &D2dCanvas<'_>,
    c: &DrawCtx,
    palette: &TrayPalette,
    x: f32,
    y: f32,
    size: f32,
) {
    let x0 = ((x + c.ox) * c.scale).round();
    let y0 = ((y + c.oy) * c.scale).round();
    let sz = (size * c.scale).round();
    let rad = (11.5 * c.scale).round();
    let rr = D2D1_ROUNDED_RECT {
        rect: D2D_RECT_F {
            left: x0,
            top: y0,
            right: x0 + sz,
            bottom: y0 + sz,
        },
        radiusX: rad,
        radiusY: rad,
    };
    if let Some(grad) = make_linear_brush(
        g,
        x0,
        y0,
        x0 + sz,
        y0 + sz,
        palette.note_top,
        palette.note_bot,
    ) {
        g.rt.FillRoundedRectangle(&rr, &grad);
    }
    stroke_round_rect(
        g,
        x0,
        y0,
        sz,
        sz,
        rad,
        palette.note_border,
        (1.0 * c.scale).max(1.0),
    );

    let Some(note_brush) = make_solid_brush(g, palette.note_fg) else {
        return;
    };
    let s = sz / 46.0;
    let pt = |dx: f32, dy: f32| d2d_pt(x0 + dx * s, y0 + dy * s);

    // Note heads
    g.rt.FillEllipse(
        &D2D1_ELLIPSE {
            point: pt(15.2, 31.2),
            radiusX: 4.1 * s,
            radiusY: 3.1 * s,
        },
        &note_brush,
    );
    g.rt.FillEllipse(
        &D2D1_ELLIPSE {
            point: pt(30.4, 28.4),
            radiusX: 4.1 * s,
            radiusY: 3.1 * s,
        },
        &note_brush,
    );
    // Crisp vector stems + top slanted beam
    let sw = (2.3 * s).max(1.5);
    g.rt.DrawLine(
        pt(18.1, 30.8),
        pt(18.1, 14.0),
        &note_brush,
        sw,
        Some(g.stroke_style),
    );
    g.rt.DrawLine(
        pt(33.3, 28.0),
        pt(33.3, 11.2),
        &note_brush,
        sw,
        Some(g.stroke_style),
    );
    let beam = [
        pt(16.95, 13.0),
        pt(34.45, 10.1),
        pt(34.45, 14.2),
        pt(16.95, 17.1),
    ];
    fill_polygon(g, &beam, &note_brush);
}

unsafe fn draw_transport_glyph(
    g: &D2dCanvas<'_>,
    c: &DrawCtx,
    cx: f32,
    cy: f32,
    kind: &str,
    color: u32,
) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let x = ((cx + c.ox) * c.scale).round();
    let y = ((cy + c.oy) * c.scale).round();
    let s = c.scale;
    match kind {
        "prev" => {
            let bar = D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F {
                    left: x - 5.5 * s,
                    top: y - 5.0 * s,
                    right: x - 3.3 * s,
                    bottom: y + 5.0 * s,
                },
                radiusX: 0.9 * s,
                radiusY: 0.9 * s,
            };
            g.rt.FillRoundedRectangle(&bar, &brush);
            let pts = [
                d2d_pt(x + 5.2 * s, y - 5.0 * s),
                d2d_pt(x - 2.3 * s, y),
                d2d_pt(x + 5.2 * s, y + 5.0 * s),
            ];
            fill_polygon(g, &pts, &brush);
        }
        "next" => {
            let bar = D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F {
                    left: x + 3.3 * s,
                    top: y - 5.0 * s,
                    right: x + 5.5 * s,
                    bottom: y + 5.0 * s,
                },
                radiusX: 0.9 * s,
                radiusY: 0.9 * s,
            };
            g.rt.FillRoundedRectangle(&bar, &brush);
            let pts = [
                d2d_pt(x - 5.2 * s, y - 5.0 * s),
                d2d_pt(x + 2.3 * s, y),
                d2d_pt(x - 5.2 * s, y + 5.0 * s),
            ];
            fill_polygon(g, &pts, &brush);
        }
        "pause" => {
            let b1 = D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F {
                    left: x - 4.4 * s,
                    top: y - 5.2 * s,
                    right: x - 1.4 * s,
                    bottom: y + 5.2 * s,
                },
                radiusX: 1.0 * s,
                radiusY: 1.0 * s,
            };
            let b2 = D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F {
                    left: x + 1.4 * s,
                    top: y - 5.2 * s,
                    right: x + 4.4 * s,
                    bottom: y + 5.2 * s,
                },
                radiusX: 1.0 * s,
                radiusY: 1.0 * s,
            };
            g.rt.FillRoundedRectangle(&b1, &brush);
            g.rt.FillRoundedRectangle(&b2, &brush);
        }
        _ => {
            let pts = [
                d2d_pt(x - 3.8 * s, y - 5.6 * s),
                d2d_pt(x + 5.8 * s, y),
                d2d_pt(x - 3.8 * s, y + 5.6 * s),
            ];
            fill_polygon(g, &pts, &brush);
        }
    }
}

unsafe fn draw_chevron_right(g: &D2dCanvas<'_>, c: &DrawCtx, cx: f32, cy: f32, color: u32) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let x = ((cx + c.ox) * c.scale).round();
    let y = ((cy + c.oy) * c.scale).round();
    let s = c.scale;
    if let Ok(path) = g.d2d.CreatePathGeometry() {
        if let Ok(sink) = path.Open() {
            sink.BeginFigure(d2d_pt(x - 2.2 * s, y - 4.2 * s), D2D1_FIGURE_BEGIN_HOLLOW);
            sink.AddLine(d2d_pt(x + 2.2 * s, y));
            sink.AddLine(d2d_pt(x - 2.2 * s, y + 4.2 * s));
            sink.EndFigure(D2D1_FIGURE_END_OPEN);
            let _ = sink.Close();
            g.rt.DrawGeometry(&path, &brush, (1.6 * s).max(1.3), Some(g.stroke_style));
        }
    }
}

unsafe fn draw_gear_icon(g: &D2dCanvas<'_>, c: &DrawCtx, cx: f32, cy: f32, color: u32) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let x = ((cx + c.ox) * c.scale).round();
    let y = ((cy + c.oy) * c.scale).round();
    let s = c.scale;
    let sw = (1.5 * s).max(1.2);
    // Inner ring
    g.rt.DrawEllipse(
        &D2D1_ELLIPSE {
            point: d2d_pt(x, y),
            radiusX: 3.9 * s,
            radiusY: 3.9 * s,
        },
        &brush,
        sw,
        None,
    );
    // Center dot
    g.rt.FillEllipse(
        &D2D1_ELLIPSE {
            point: d2d_pt(x, y),
            radiusX: 1.45 * s,
            radiusY: 1.45 * s,
        },
        &brush,
    );
    // 8 radial gear teeth
    for i in 0..8 {
        let ang = (i as f32) * std::f32::consts::FRAC_PI_4;
        let (sin_a, cos_a) = ang.sin_cos();
        g.rt.DrawLine(
            d2d_pt(x + cos_a * 4.3 * s, y + sin_a * 4.3 * s),
            d2d_pt(x + cos_a * 6.0 * s, y + sin_a * 6.0 * s),
            &brush,
            (1.7 * s).max(1.4),
            Some(g.stroke_style),
        );
    }
}

unsafe fn draw_reload_icon(g: &D2dCanvas<'_>, c: &DrawCtx, cx: f32, cy: f32, color: u32) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let x = ((cx + c.ox) * c.scale).round();
    let y = ((cy + c.oy) * c.scale).round();
    let s = c.scale;
    let r = 4.6 * s;
    if let Ok(path) = g.d2d.CreatePathGeometry() {
        if let Ok(sink) = path.Open() {
            // Start near top-right (-35 deg) and sweep clockwise 290 deg to top (-70 deg)
            let start = d2d_pt(x + r * 0.82, y - r * 0.57);
            let end = d2d_pt(x + r * 0.45, y - r * 0.89);
            sink.BeginFigure(start, D2D1_FIGURE_BEGIN_HOLLOW);
            sink.AddArc(&D2D1_ARC_SEGMENT {
                point: end,
                size: D2D_SIZE_F {
                    width: r,
                    height: r,
                },
                rotationAngle: 0.0,
                sweepDirection: D2D1_SWEEP_DIRECTION_CLOCKWISE,
                arcSize: D2D1_ARC_SIZE_LARGE,
            });
            sink.EndFigure(D2D1_FIGURE_END_OPEN);
            let _ = sink.Close();
            g.rt.DrawGeometry(&path, &brush, (1.5 * s).max(1.2), Some(g.stroke_style));
        }
    }
    // Crisp arrow tip at start/top-right
    let tip = [
        d2d_pt(x + 4.9 * s, y - 5.2 * s),
        d2d_pt(x + 4.9 * s, y - 1.5 * s),
        d2d_pt(x + 1.3 * s, y - 2.3 * s),
    ];
    fill_polygon(g, &tip, &brush);
}

unsafe fn draw_plus_minus(
    g: &D2dCanvas<'_>,
    c: &DrawCtx,
    cx: f32,
    cy: f32,
    plus: bool,
    color: u32,
) {
    let Some(brush) = make_solid_brush(g, color) else {
        return;
    };
    let x = ((cx + c.ox) * c.scale).round();
    let y = ((cy + c.oy) * c.scale).round();
    let arm = (4.0 * c.scale).round();
    let sw = (1.6 * c.scale).max(1.3);
    g.rt.DrawLine(
        d2d_pt(x - arm, y),
        d2d_pt(x + arm, y),
        &brush,
        sw,
        Some(g.stroke_style),
    );
    if plus {
        g.rt.DrawLine(
            d2d_pt(x, y - arm),
            d2d_pt(x, y + arm),
            &brush,
            sw,
            Some(g.stroke_style),
        );
    }
}

unsafe fn draw_toggle(
    g: &D2dCanvas<'_>,
    c: &DrawCtx,
    palette: &TrayPalette,
    x: f32,
    y: f32,
    checked: bool,
    enabled: bool,
) {
    let w = 36.0;
    let h = 20.0;
    let alpha_scale = if enabled { 255 } else { 115 };
    let track_color = if checked {
        with_alpha(palette.toggle_on, alpha_scale)
    } else if enabled {
        palette.toggle_off
    } else {
        with_alpha(palette.toggle_off, 26)
    };
    let rx = ((x + c.ox) * c.scale).round();
    let ry = ((y + c.oy) * c.scale).round();
    let rw = (w * c.scale).round();
    let rh = (h * c.scale).round();
    fill_round_rect(g, rx, ry, rw, rh, rh * 0.5, track_color);
    if !checked && enabled {
        stroke_round_rect(
            g,
            rx,
            ry,
            rw,
            rh,
            rh * 0.5,
            palette.toggle_off_border,
            (1.0 * c.scale).max(1.0),
        );
    }
    let knob_r = (8.0 * c.scale).round();
    let knob_cx = if checked {
        rx + rw - (10.0 * c.scale).round()
    } else {
        rx + (10.0 * c.scale).round()
    };
    let knob_cy = ry + rh * 0.5;
    let knob_color = if checked {
        with_alpha(palette.toggle_knob_on, alpha_scale)
    } else {
        argb(alpha_scale, 255, 255, 255)
    };
    if let Some(knob) = make_solid_brush(g, knob_color) {
        g.rt.FillEllipse(
            &D2D1_ELLIPSE {
                point: d2d_pt(knob_cx, knob_cy),
                radiusX: knob_r,
                radiusY: knob_r,
            },
            &knob,
        );
    }
}

#[allow(clippy::too_many_arguments)]
unsafe fn draw_toggle_row(
    g: &D2dCanvas<'_>,
    c: &mut DrawCtx,
    fonts: &FontSet<'_>,
    palette: &TrayPalette,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    label: &str,
    badge: Option<(&str, u32)>,
    checked: bool,
    enabled: bool,
    cmd: &'static str,
) {
    let (hovered, pressed) = if enabled {
        c.push_hit(x, y, w, h, HitAction::Command(cmd))
    } else {
        (false, false)
    };
    let bg = if pressed {
        palette.surface_pressed
    } else if hovered {
        palette.surface_hover
    } else {
        palette.surface
    };
    if (bg >> 24) > 0 {
        fill_round_rect(
            g,
            (x + c.ox) * c.scale,
            (y + c.oy) * c.scale,
            c.px(w),
            c.px(h),
            c.px(12.0),
            bg,
        );
    }
    let text_color = if enabled {
        palette.text_primary
    } else {
        argb(212, 180, 185, 196)
    };
    let label_w = if badge.is_some() { w - 122.0 } else { w - 58.0 };
    draw_text(
        g,
        label,
        fonts.label.0,
        c.r(x + 12.0, y, label_w, h),
        text_color,
        StringAlignmentNear,
    );
    if let Some((b_text, b_color)) = badge {
        draw_text(
            g,
            b_text,
            fonts.sub.0,
            c.r(x + w - 112.0, y, 60.0, h),
            b_color,
            StringAlignmentFar,
        );
    }
    draw_toggle(
        g,
        c,
        palette,
        x + w - 46.0,
        y + (h - 20.0) / 2.0,
        checked,
        enabled,
    );
}

#[allow(clippy::too_many_arguments)]
unsafe fn draw_action_row(
    g: &D2dCanvas<'_>,
    c: &mut DrawCtx,
    fonts: &FontSet<'_>,
    palette: &TrayPalette,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    title: &str,
    sub: Option<&str>,
    danger: bool,
    cmd: &'static str,
) {
    let (hovered, pressed) = c.push_hit(x, y, w, h, HitAction::Command(cmd));
    let bg = if pressed {
        if danger {
            argb(175, 110, 32, 46)
        } else {
            palette.surface_pressed
        }
    } else if hovered {
        if danger {
            argb(145, 88, 28, 40)
        } else {
            palette.surface_hover
        }
    } else if danger {
        argb(95, 66, 24, 34)
    } else {
        palette.surface
    };
    if (bg >> 24) > 0 {
        fill_round_rect(
            g,
            (x + c.ox) * c.scale,
            (y + c.oy) * c.scale,
            c.px(w),
            c.px(h),
            c.px(12.0),
            bg,
        );
    }
    let fg = if danger {
        argb(255, 255, 152, 162)
    } else {
        palette.text_primary
    };
    if let Some(sub_text) = sub {
        draw_text(
            g,
            title,
            fonts.label.0,
            c.r(x + 12.0, y + (h - 34.0) / 2.0, w - 38.0, 18.0),
            fg,
            StringAlignmentNear,
        );
        draw_text(
            g,
            sub_text,
            fonts.sub.0,
            c.r(x + 12.0, y + (h - 34.0) / 2.0 + 18.0, w - 38.0, 16.0),
            palette.text_secondary,
            StringAlignmentNear,
        );
    } else {
        draw_text(
            g,
            title,
            fonts.label.0,
            c.r(x + 12.0, y, w - 34.0, h),
            fg,
            StringAlignmentNear,
        );
    }
    let chev_color = if danger {
        argb(255, 255, 148, 158)
    } else {
        palette.text_secondary
    };
    draw_chevron_right(g, c, x + w - 16.0, y + h * 0.5, chev_color);
}

fn format_duration(seconds: u64) -> String {
    if seconds >= 3600 {
        format!(
            "{}:{:02}:{:02}",
            seconds / 3600,
            (seconds % 3600) / 60,
            seconds % 60
        )
    } else {
        format!("{}:{:02}", seconds / 60, seconds % 60)
    }
}

fn compute_seek_ratio(lx: f32, bar_x: f32, bar_w: f32) -> f32 {
    if bar_w <= 0.0 {
        return 0.0;
    }
    ((lx - bar_x) / bar_w).clamp(0.0, 1.0)
}

// The native popup receives real WebView positions every 350ms when open.
// Extrapolate only during confirmed playback, and cap stale extrapolation.
fn compute_position_ms(
    track: Option<&crate::presence::TrackMetadata>,
    updated_at: Option<Instant>,
    now: Instant,
    playback_rate: f64,
    scrub_ratio: Option<f32>,
) -> Option<u64> {
    let track = track?;
    let duration = track.duration_ms();
    if let (Some(ratio), Some(duration)) = (scrub_ratio, duration) {
        return Some((f64::from(ratio.clamp(0., 1.)) * duration as f64).round() as u64);
    }
    let base = track.position_ms()?;
    let elapsed = if track.clock_advancing() {
        let delta = updated_at.map(|at| now.saturating_duration_since(at).as_secs_f64()).unwrap_or(0.).min(0.75);
        let rate = if playback_rate.is_finite() { playback_rate.clamp(0.25, 3.) } else { 1. };
        base.saturating_add((delta * rate * 1000.).round() as u64)
    } else { base };
    Some(duration.map_or(elapsed, |d| elapsed.min(d)))
}

fn compute_live_timing(
    track: Option<&crate::presence::TrackMetadata>,
    updated_at: Option<Instant>,
    now: Instant,
    playback_rate: f64,
    scrub_ratio: Option<f32>,
) -> Option<(u64, u64, f32)> {
    let duration = track?.duration_ms()?;
    let pos = compute_position_ms(track, updated_at, now, playback_rate, scrub_ratio)?;
    Some((pos / 1000, duration.saturating_add(999) / 1000,
        (pos as f64 / duration as f64).clamp(0., 1.) as f32))
}

#[allow(clippy::too_many_arguments)]
unsafe fn draw_progress_bar(
    g: &D2dCanvas<'_>,
    c: &mut DrawCtx,
    fonts: &FontSet<'_>,
    palette: &TrayPalette,
    pad: f32,
    inner_w: f32,
    y: f32,
    timing: Option<(u64, u64, f32)>,
    scrubbing: bool,
) {
    let h = 20.0;
    let time_w = if timing.is_some_and(|(_, dur, _)| dur >= 3600) {
        46.0
    } else {
        38.0
    };
    let bar_x = pad + time_w + 6.0;
    let bar_w = (inner_w - (time_w + 6.0) * 2.0).max(80.0);

    let (left_text, right_text, ratio_opt, is_interactive) = match timing {
        Some((pos, dur, ratio)) => (
            format_duration(pos),
            format_duration(dur),
            Some(ratio),
            true,
        ),
        None => ("--:--".to_string(), "--:--".to_string(), None, false),
    };

    let (hovered, pressed) = if is_interactive {
        c.push_hit(bar_x, y, bar_w, h, HitAction::SeekBar)
    } else {
        (false, false)
    };
    let active = hovered || pressed || scrubbing;

    let time_color = if is_interactive {
        palette.text_secondary
    } else {
        palette.text_muted
    };
    draw_text(
        g,
        &left_text,
        fonts.small_bold.0,
        c.r(pad, y, time_w, h),
        time_color,
        StringAlignmentNear,
    );
    draw_text(
        g,
        &right_text,
        fonts.small_bold.0,
        c.r(pad + inner_w - time_w, y, time_w, h),
        time_color,
        StringAlignmentFar,
    );

    let rail_h = if active { 6.0 } else { 4.2 };
    let rail_y = y + (h - rail_h) * 0.5;
    let rail_bg = argb(if active { 75 } else { 46 }, 255, 255, 255);
    fill_round_rect(
        g,
        (bar_x + c.ox) * c.scale,
        (rail_y + c.oy) * c.scale,
        c.px(bar_w),
        c.px(rail_h),
        c.px(rail_h * 0.5),
        rail_bg,
    );
    if let Some(ratio) = ratio_opt {
        let clamped = ratio.clamp(0.0, 1.0);
        let fill_w = if clamped > 0.002 {
            (bar_w * clamped).max(rail_h)
        } else {
            0.0
        };
        if fill_w > 0.0 {
            let fx = ((bar_x + c.ox) * c.scale).round();
            let fy = ((rail_y + c.oy) * c.scale).round();
            let fw = c.px(fill_w).round().max(1.0);
            let fh = c.px(rail_h).round().max(1.0);
            let rr = D2D1_ROUNDED_RECT {
                rect: D2D_RECT_F {
                    left: fx,
                    top: fy,
                    right: fx + fw,
                    bottom: fy + fh,
                },
                radiusX: fh * 0.5,
                radiusY: fh * 0.5,
            };
            if let Some(grad) = make_linear_brush(
                g,
                fx,
                fy,
                fx + fw,
                fy,
                palette.accent,
                palette.tab_indicator,
            ) {
                g.rt.FillRoundedRectangle(&rr, &grad);
            }
        }

        let knob_r = (if active { 5.4 } else { 3.6 } * c.scale).round().max(2.5);
        let knob_cx = ((bar_x + bar_w * clamped + c.ox) * c.scale).round();
        let knob_cy = ((y + h * 0.5 + c.oy) * c.scale).round();
        if let Some(ring_brush) = make_solid_brush(g, palette.clear_bg) {
            g.rt.FillEllipse(
                &D2D1_ELLIPSE {
                    point: d2d_pt(knob_cx, knob_cy),
                    radiusX: knob_r + (1.4 * c.scale).round(),
                    radiusY: knob_r + (1.4 * c.scale).round(),
                },
                &ring_brush,
            );
        }
        if let Some(knob_brush) = make_solid_brush(g, palette.tab_indicator) {
            g.rt.FillEllipse(
                &D2D1_ELLIPSE {
                    point: d2d_pt(knob_cx, knob_cy),
                    radiusX: knob_r,
                    radiusY: knob_r,
                },
                &knob_brush,
            );
        }
    }
}

struct RenderFrame<'a> {
    sheet: Option<std::sync::Arc<tray_lyrics::Sheet>>,
    active_tab: PopupTab,
    tab_anim_pos: f32,
    open_anim: f32,
    scroll_y: f32,
    max_scroll: f32,
    lyric_motion: LyricMotion,
    hovered: Option<HitAction>,
    pressed: Option<HitAction>,
    scrub_ratio: Option<f32>,
    hits: Vec<HitRegion>,
    snap: settings::Settings,
    track: Option<crate::presence::TrackMetadata>,
    track_updated_at: Option<Instant>,
    theme: Option<controls::TrackThemePalette>,
    win_visible: bool,
    blocked: u64,
    scene: Option<&'a optics::Field>,
    discord_status: &'a str,
}

#[cfg(test)]
unsafe fn render_frame_to_dc(
    mem_dc: windows::Win32::Graphics::Gdi::HDC,
    _bits: *mut u32,
    px_w: i32,
    px_h: i32,
    scale: f32,
    frame: &mut RenderFrame<'_>,
) {
    let _ = with_d2d_resources(scale, |d2d, stroke_style, bank, rt_ui_slot| {
        let rc_full = RECT {
            left: 0,
            top: 0,
            right: px_w,
            bottom: px_h,
        };
        if rt_ui_slot.is_none() {
            let props_glass = D2D1_RENDER_TARGET_PROPERTIES {
                r#type: D2D1_RENDER_TARGET_TYPE_DEFAULT,
                pixelFormat: D2D1_PIXEL_FORMAT {
                    format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
                },
                dpiX: 96.0,
                dpiY: 96.0,
                usage: D2D1_RENDER_TARGET_USAGE_NONE,
                minLevel: Default::default(),
            };
            let Ok(rt_created): windows::core::Result<ID2D1DCRenderTarget> =
                d2d.CreateDCRenderTarget(&props_glass)
            else {
                return;
            };
            *rt_ui_slot = Some(rt_created);
        }
        let Some(rt_ui) = rt_ui_slot.as_ref() else {
            return;
        };
        let _ = rt_ui.BindDC(mem_dc, &rc_full);
        let rt: &ID2D1RenderTarget = rt_ui;
        render_frame_to_rt(d2d, stroke_style, bank, rt, px_w, px_h, scale, frame);
    });
}

unsafe fn render_frame_to_rt(
    d2d: &ID2D1Factory,
    stroke_style: &ID2D1StrokeStyle,
    bank: &FontBank,
    rt: &ID2D1RenderTarget,
    px_w: i32,
    px_h: i32,
    scale: f32,
    frame: &mut RenderFrame<'_>,
) {
    let card_w = (px_w as f32 / scale - SHADOW_PAD * 2.0).max(260.0);
    let card_h = (px_h as f32 / scale - SHADOW_PAD * 2.0).max(280.0);
    let fonts = FontSet::from_bank(bank);
    let card_px_x = (SHADOW_PAD * scale).round();
    let card_px_y = (SHADOW_PAD * scale).round();
    let card_px_w = (card_w * scale).round();
    let card_px_h = (card_h * scale).round();
    let card_rad_px = (CARD_RADIUS * scale).round();

    let mut palette = TrayPalette::from_track_theme(frame.theme);
    palette.pill_bg = argb(17, 255, 255, 255);
    palette.pill_hover = argb(33, 255, 255, 255);
    palette.pill_pressed = argb(12, 255, 255, 255);
    palette.surface_hover = argb(14, 255, 255, 255);
    palette.surface_pressed = argb(25, 255, 255, 255);
    palette.text_secondary = argb(245, 220, 225, 235);
    palette.text_muted = argb(245, 184, 190, 201);
    palette.toggle_off = argb(46, 255, 255, 255);
    palette.toggle_knob_on = argb(255, 255, 255, 255);
    palette.toggle_on = with_alpha(palette.accent, 220);
    if rgb_luminance((
        ((palette.accent >> 16) & 255) as u8,
        ((palette.accent >> 8) & 255) as u8,
        (palette.accent & 255) as u8,
    )) > 0.22
    {
        palette.on_accent = argb(255, 10, 16, 23);
    }
    if frame.snap.tray_optics_style == 0 && frame.scene.is_none() {
        palette.card_bg_top = with_alpha(palette.card_bg_top, 58);
        palette.card_bg_bot = with_alpha(palette.card_bg_bot, 78);
    }

    match frame.snap.tray_optics_style % 3 {
        1 => {
            palette.card_bg_top = with_alpha(palette.card_bg_top, 110);
            palette.card_bg_bot = with_alpha(palette.card_bg_bot, 135);
            palette.glow_1 = with_alpha(palette.glow_1, 26);
            palette.glow_2 = with_alpha(palette.glow_2, 18);
        }
        2 => {
            palette.card_bg_top = with_alpha(palette.card_bg_top, 24);
            palette.card_bg_bot = with_alpha(palette.card_bg_bot, 34);
            palette.glow_1 = with_alpha(palette.glow_1, 15);
            palette.glow_2 = with_alpha(palette.glow_2, 10);
        }
        _ => {}
    }
    rt.SetAntialiasMode(D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
    rt.SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
    rt.BeginDraw();
    let transparent = D2D1_COLOR_F {
        r: 0.0,
        g: 0.0,
        b: 0.0,
        a: 0.0,
    };
    rt.Clear(Some(&transparent));

    let canvas = D2dCanvas {
        d2d,
        rt,
        stroke_style,
    };
    let g_guard = CanvasHolder(&canvas);
    let slide_y = 0.0;
    let _ = frame.open_anim;
    frame.hits.clear();
    let mut c = DrawCtx {
        scale,
        ox: SHADOW_PAD,
        oy: SHADOW_PAD + slide_y,
        clip_y: None,
        hits: std::mem::take(&mut frame.hits),
        hovered: frame.hovered,
        pressed: frame.pressed,
    };

    let card_rr = D2D1_ROUNDED_RECT {
        rect: D2D_RECT_F {
            left: card_px_x,
            top: card_px_y,
            right: card_px_x + card_px_w,
            bottom: card_px_y + card_px_h,
        },
        radiusX: card_rad_px,
        radiusY: card_rad_px,
    };

    let lens = frame.snap.tray_optics_style == 0
        && frame
            .scene
            .is_some_and(|field| optics::plate(g_guard.0, field, card_px_w, card_px_h, &palette));
    if !lens {
        // Translucent frosted dark-glass base clipped cleanly to rounded corners
        if let Some(bg_grad) = make_linear_brush(
            g_guard.0,
            card_px_x,
            card_px_y,
            card_px_x,
            card_px_y + card_px_h,
            palette.card_bg_top,
            palette.card_bg_bot,
        ) {
            rt.FillRoundedRectangle(&card_rr, &bg_grad);
        }
        // Broad diagonal tint avoids visible concentric bands in low-alpha radial fills.
        if let Some(tint) = make_linear_brush(
            g_guard.0,
            card_px_x,
            card_px_y,
            card_px_x + card_px_w,
            card_px_y + card_px_h,
            palette.glow_1,
            palette.glow_2,
        ) {
            rt.FillRoundedRectangle(&card_rr, &tint);
        }
        draw_glass_light(
            g_guard.0,
            card_px_w as i32,
            card_px_h as i32,
            card_rad_px,
            palette.tab_indicator,
            match frame.snap.tray_optics_style % 3 {
                1 => 0.45,
                2 => 0.16,
                _ => 1.0,
            },
        );
    }
    let pad = 14.0;
    let inner_w = card_w - pad * 2.0;
    // Fixed-height geometry across all tabs: metadata, segmented navigation,
    // content, timeline, transport, then the unchanged footer.
    let tab_y = 100.0;
    let content_top = tab_y + 42.0;
    let footer_top = card_h - 50.0;
    let transport_y = footer_top - 44.0;
    let progress_y = transport_y - 28.0;
    let content_h = (progress_y - content_top - 6.0).max(80.0);
    let snap = &frame.snap;
    let track = &frame.track;
    let win_visible = frame.win_visible;
    let blocked = frame.blocked;
    let discord_status = frame.discord_status;

    // === Section 1: Now Playing Card ===
    fill_glass_pill(
        g_guard.0,
        (pad + c.ox) * scale,
        (14.0 + c.oy) * scale,
        c.px(inner_w),
        c.px(76.0),
        c.px(19.0),
        argb(15, 255, 255, 255),
        argb(72, 255, 255, 255),
        argb(24, 255, 255, 255),
        0,
    );
    draw_music_note_icon(g_guard.0, &c, &palette, pad + 11.0, 29.0, 46.0);

    use crate::presence::MediaClockState;
    let (state_text, state_dot) = match track.as_ref() {
        Some(t) if t.clock.is_some_and(|c| c.state == MediaClockState::Seeking && t.playing) =>
            ("ПЕРЕМОТКА", argb(255, 250, 178, 24)),
        Some(t) if t.clock.is_some_and(|c| c.state == MediaClockState::Buffering && t.playing) =>
            ("ЗАГРУЗКА", argb(255, 250, 178, 24)),
        Some(t) if t.clock_advancing() => ("ИГРАЕТ", argb(255, 68, 224, 138)),
        Some(t) if t.playing => ("СИНХР.", argb(255, 148, 148, 164)),
        Some(_) => ("ПАУЗА", argb(255, 250, 178, 24)),
        None => ("ОЖИДАНИЕ", argb(255, 148, 148, 164)),
    };
    if let Some(dot_brush) = make_solid_brush(g_guard.0, state_dot) {
        rt.FillEllipse(
            &D2D1_ELLIPSE {
                point: d2d_pt(
                    ((pad + 71.0 + c.ox) * scale).round(),
                    ((28.0 + c.oy) * scale).round(),
                ),
                radiusX: (3.2 * scale).round().max(2.5),
                radiusY: (3.2 * scale).round().max(2.5),
            },
            &dot_brush,
        );
    }
    draw_text(
        g_guard.0,
        state_text,
        fonts.small_bold.0,
        c.r(pad + 78.0, 20.0, 110.0, 16.0),
        state_dot,
        StringAlignmentNear,
    );

    let title_str = track
        .as_ref()
        .map(|t| t.title.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Ничего не играет");
    let artist_str = track
        .as_ref()
        .and_then(|t| t.artist.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(if track.is_some() {
            "YouTube Music"
        } else {
            "Включите трек в окне плеера"
        });

    draw_text(
        g_guard.0,
        title_str,
        fonts.title.0,
        c.r(pad + 68.0, 41.0, inner_w - 74.0, 22.0),
        palette.text_primary,
        StringAlignmentNear,
    );
    draw_text(
        g_guard.0,
        artist_str,
        fonts.sub.0,
        c.r(pad + 68.0, 63.0, inner_w - 74.0, 18.0),
        palette.text_secondary,
        StringAlignmentNear,
    );

    // Shared playback clock, used both by lyrics and the lower timeline.
    let playback_rate = if snap.playback_speed {
        snap.playback_rate
    } else {
        1.0
    };
    let frame_now = Instant::now();
    let live_position_ms = compute_position_ms(
        track.as_ref(), frame.track_updated_at, frame_now, playback_rate, frame.scrub_ratio,
    );
    let live_timing = compute_live_timing(
        track.as_ref(), frame.track_updated_at, frame_now, playback_rate, frame.scrub_ratio,
    );
    // === Segmented navigation immediately beneath metadata ===
    let tab_h = 32.0;
    let tab_w = (inner_w - 6.0) / 4.0;
    let travel = (frame.tab_anim_pos - frame.active_tab.index())
        .abs()
        .min(1.);
    let stretch = 7. * (travel * std::f32::consts::PI).sin();
    let active_tx = pad + 3.0 + tab_w * frame.tab_anim_pos.clamp(0.0, 3.0) - stretch * 0.5;
    fill_glass_pill(
        g_guard.0,
        (active_tx + c.ox) * scale,
        (tab_y + 3.0 + c.oy) * scale,
        c.px(tab_w + stretch),
        c.px(tab_h - 6.0),
        c.px(13.0),
        with_alpha(palette.tab_indicator, 44),
        argb(96, 255, 255, 255),
        argb(32, 255, 255, 255),
        0,
    );
    for (i, (tab, title)) in [
        (PopupTab::Main, "Плеер"),
        (PopupTab::General, "Общие"),
        (PopupTab::Features, "Функции"),
        (PopupTab::System, "Система"),
    ]
    .into_iter()
    .enumerate()
    {
        let tx = pad + 3.0 + tab_w * i as f32;
        let active = frame.active_tab == tab;
        let (t_hov, _) = c.push_hit(
            tx,
            tab_y + 3.0,
            tab_w,
            tab_h - 6.0,
            HitAction::SelectTab(tab),
        );
        draw_text(
            g_guard.0,
            title,
            if active {
                fonts.tab_active.0
            } else {
                fonts.label.0
            },
            c.r(tx, tab_y + 3.0, tab_w, tab_h - 6.0),
            if active || t_hov {
                palette.text_primary
            } else {
                palette.text_secondary
            },
            StringAlignmentCenter,
        );
    }

    // === Section 4: Scrollable / Tab Content ===
    if frame.active_tab == PopupTab::Main && track.is_some()
        && frame.sheet.as_ref().is_some_and(|sheet| !sheet.lines.is_empty()) {
        draw_lyric_scrim(g_guard.0, &c, card_w, content_top, progress_y + 5., palette.accent);
    }
    let clip_rect = D2D_RECT_F {
        left: ((pad + c.ox) * scale).round(),
        top: ((content_top + c.oy) * scale).round(),
        right: ((pad + inner_w + c.ox) * scale).round(),
        bottom: ((content_top + content_h + c.oy) * scale).round(),
    };
    rt.PushAxisAlignedClip(&clip_rect, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
    c.clip_y = Some((content_top, content_top + content_h));

    let mut cy = content_top;
    struct DataCompat {
        max_scroll: f32,
        scroll_y: f32,
    }
    let mut data = DataCompat {
        max_scroll: frame.max_scroll,
        scroll_y: frame.scroll_y,
    };
    match frame.active_tab {
        PopupTab::Main => {
            let g = g_guard.0;
            let sheet = frame.sheet.as_deref().filter(|_| track.is_some());
            data.max_scroll = sheet
                .filter(|s| !s.timed)
                .map_or(0., |s| s.lines.len().saturating_sub(1) as f32 * 42.);
            data.scroll_y = clamp_scroll(data.scroll_y, data.max_scroll);
            let ms = live_position_ms.unwrap_or(0).min(i64::MAX as u64) as i64;
            let idx = sheet.and_then(|s| s.current(ms, data.scroll_y));
            let left = pad + 10.;
            let width = inner_w - 20.;

            if let Some(s) = sheet.filter(|s| !s.lines.is_empty()) {
                // The full viewport is for lyrics; optional translations travel
                // with their original rows, consuming space only when available.
                let top = cy + 4.;
                let display_bottom = cy + content_h - 4.;
                let target = idx.map_or(-1., |i| i as f32);
                let key = track.as_ref().map_or_else(String::new, |t|
                    format!("{}|{}|{}|{}", t.title, t.artist.as_deref().unwrap_or(""),
                        t.url.as_deref().unwrap_or(""), s.timed));
                let position = frame.lyric_motion.update(key, target, frame_now,
                    frame.scrub_ratio.is_none() && track.as_ref().is_some_and(|t| t.clock_advancing()));
                let step = ((display_bottom - top) / 5.05).clamp(44., 49.);
                let center = (top + display_bottom) / 2.;
                let first = ((position.floor() as isize - 5).max(0)) as usize;
                let last = ((position.ceil() as isize + 5).max(0) as usize).min(s.lines.len() - 1);
                let translation_for = |i: usize| -> Option<&str> {
                    if !snap.tray_translation || tray_lyrics::instrumental_text(&s.lines[i].1) {
                        return None;
                    }
                    s.translation.get(i).and_then(|t| t.as_deref())
                        .map(str::trim).filter(|t| !t.is_empty() && *t != s.lines[i].1.trim())
                };
                let mut centers = Vec::with_capacity(last - first + 1);
                let mut offset = 0.;
                for i in first..=last {
                    let translation = translation_for(i);
                    let original_h = measured_lyric_height(bank, &s.lines[i].1, width, scale,
                        if translation.is_some() { 36. } else { step });
                    let translated_h = translation.map_or(0., |text|
                        measured_text_height(bank, text, fonts.label.0, width, scale, 22., 80.));
                    let h = original_h + translated_h;
                    centers.push((offset + h * 0.5, h, original_h, translated_h));
                    offset += h;
                }
                let anchor = if position < 0. {
                    centers[0].0 + position * step
                } else {
                    let whole = (position.floor() as usize).saturating_sub(first).min(centers.len() - 1);
                    let next = (whole + 1).min(centers.len() - 1);
                    centers[whole].0 + (centers[next].0 - centers[whole].0) * position.fract()
                };
                let clip = c.r(left - 2., top, width + 4., display_bottom - top);
                rt.PushAxisAlignedClip(&D2D_RECT_F {
                    left: clip.X, top: clip.Y, right: clip.X + clip.Width, bottom: clip.Y + clip.Height,
                }, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
                for (j, &(row_center, height, original_h, translated_h)) in centers.iter().enumerate() {
                    let i = first + j;
                    let distance = (i as f32 - position).abs();
                    let y = center + row_center - anchor - height * 0.5;
                    let text_top = y + 3.;
                    let text_bottom = y + height - 3.;
                    // Fade before the complete text rectangle reaches the viewport boundary;
                    // never submit a partially clipped lyric (including a wrapped line).
                    let edge_fade = ((text_top - top) / 14.).clamp(0., 1.)
                        * ((display_bottom - text_bottom) / 14.).clamp(0., 1.);
                    if edge_fade <= 0. { continue; }
                    let emphasis = (1. - distance).clamp(0., 1.);
                    let neighbor = (150. - (distance - 1.).max(0.) * 65.).max(40.);
                    let edge = (3.5 - distance).clamp(0., 1.);
                    let alpha = ((255. * emphasis + neighbor * (1. - emphasis))
                        * edge * edge_fade).round() as u8;
                    if alpha == 0 { continue; }
                    draw_lyric_row(
                        g, bank, &s.lines[i].1, &bank.lyric,
                        c.r(left, text_top, width, original_h - 6.),
                        argb(alpha, 255, 255, 255), 0., scale,
                    );
                    if let Some(translation) = translation_for(i) {
                        draw_lyric_row(g, bank, translation, fonts.label.0,
                            c.r(left, y + original_h + 1., width, translated_h - 4.),
                            argb((alpha as f32 * 0.82).round() as u8, 255, 255, 255), 0., scale);
                    }

                }
                if idx.is_none() {
                    draw_text(g, "•  •  •", &bank.lyric, c.r(left, center - step / 2., width, step), palette.text_primary, StringAlignmentNear);
                }
                rt.PopAxisAlignedClip();

            } else {
                // No lyric data: let the original glass breathe, rather than drawing
                // an empty tinted lyric panel.
                frame.lyric_motion = LyricMotion::default();
                let mid = cy + content_h * 0.5;
                let icon_size = 66.0;
                let mut quiet = palette;
                quiet.note_top = argb(28, 255, 255, 255);
                quiet.note_bot = argb(14, 255, 255, 255);
                quiet.note_border = argb(34, 255, 255, 255);
                quiet.note_fg = with_alpha(palette.text_secondary, 185);
                draw_music_note_icon(g, &c, &quiet,
                    card_w * 0.5 - icon_size * 0.5, mid - 52.0, icon_size);
                let hint = if track.is_none() {
                    "Здесь будет текст песни"
                } else if sheet.is_some_and(|s| s.loading) || sheet.is_none() {
                    "Ищем текст песни…"
                } else {
                    "Текст песни недоступен"
                };
                draw_text(g, hint, fonts.label.0, c.r(left, mid + 20., width, 26.),
                    with_alpha(palette.text_secondary, 215), StringAlignmentCenter);
            }

        }
        PopupTab::General => {
            data.max_scroll = 0.0;
            data.scroll_y = 0.0;
            let row_h = 36.0;
            let row_gap = 6.0;
            let rpc_badge = if !snap.discord_rpc {
                ("Выкл", palette.text_muted)
            } else if discord_status.starts_with("Подключено") {
                ("Онлайн", argb(255, 68, 224, 138))
            } else {
                ("Поиск", argb(255, 250, 178, 24))
            };
            draw_toggle_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                row_h,
                "Discord Rich Presence",
                Some(rpc_badge),
                snap.discord_rpc,
                true,
                DISCORD_RPC_ID,
            );
            cy += row_h + row_gap;

            let ad_text = if snap.ad_block {
                format!("Забл.: {blocked}")
            } else {
                "Выкл".to_string()
            };
            let ad_color = if snap.ad_block {
                palette.text_secondary
            } else {
                palette.text_muted
            };
            draw_toggle_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                row_h,
                "Блокировка рекламы (AdBlock)",
                Some((&ad_text, ad_color)),
                snap.ad_block,
                true,
                AD_BLOCK_ID,
            );
            cy += row_h + row_gap;

            draw_toggle_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                row_h,
                "Сворачивать в трей при закрытии",
                None,
                snap.close_to_tray,
                true,
                CLOSE_TO_TRAY_ID,
            );
            cy += row_h + row_gap;

            draw_toggle_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                row_h,
                "Запускать вместе с Windows",
                None,
                snap.launch_at_startup,
                true,
                STARTUP_ID,
            );
            cy += row_h + row_gap;

            draw_toggle_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                row_h,
                "Запускать свёрнутым в трей",
                None,
                snap.start_minimized,
                snap.launch_at_startup,
                START_MINIMIZED_ID,
            );
            cy += row_h + row_gap + 2.0;

            // Individual controls sit directly on the glass surface.
            draw_text(
                g_guard.0,
                "Масштаб",
                fonts.label.0,
                c.r(pad + 12.0, cy, 70.0, 40.0),
                palette.text_primary,
                StringAlignmentNear,
            );
            let z_pct = format!("{}%", (snap.zoom * 100.0).round() as i32);
            let mut bx = pad + 82.0;
            let reload_w = inner_w - 82.0 - 122.0 - 8.0;
            for (bw, label, cmd) in [
                (28.0, "", ZOOM_OUT_ID),
                (52.0, z_pct.as_str(), ZOOM_RESET_ID),
                (28.0, "", ZOOM_IN_ID),
                (reload_w, "Обновить", RELOAD_ID),
            ] {
                let (bh, bp) = c.push_hit(bx, cy + 6.0, bw, 28.0, HitAction::Command(cmd));
                fill_round_rect(
                    g_guard.0,
                    (bx + c.ox) * scale,
                    (cy + 6.0 + c.oy) * scale,
                    c.px(bw),
                    c.px(28.0),
                    c.px(14.0),
                    if bp {
                        palette.pill_pressed
                    } else if bh {
                        palette.pill_hover
                    } else {
                        palette.pill_bg
                    },
                );
                if cmd == ZOOM_OUT_ID {
                    draw_plus_minus(
                        g_guard.0,
                        &c,
                        bx + bw * 0.5,
                        cy + 20.0,
                        false,
                        palette.text_primary,
                    );
                } else if cmd == ZOOM_IN_ID {
                    draw_plus_minus(
                        g_guard.0,
                        &c,
                        bx + bw * 0.5,
                        cy + 20.0,
                        true,
                        palette.text_primary,
                    );
                } else if cmd == RELOAD_ID {
                    draw_reload_icon(g_guard.0, &c, bx + 17.0, cy + 20.0, palette.text_primary);
                    draw_text(
                        g_guard.0,
                        label,
                        fonts.sub.0,
                        c.r(bx + 22.0, cy + 6.0, bw - 26.0, 28.0),
                        palette.text_primary,
                        StringAlignmentCenter,
                    );
                } else {
                    draw_text(
                        g_guard.0,
                        label,
                        fonts.sub.0,
                        c.r(bx, cy + 6.0, bw, 28.0),
                        palette.text_primary,
                        StringAlignmentCenter,
                    );
                }
                bx += bw + 5.0;
            }
        }
        PopupTab::Features => {
            let list_w = inner_w - 8.0;
            let scroll = clamp_scroll(data.scroll_y, data.max_scroll);
            data.scroll_y = scroll;
            cy = content_top - scroll;

            let add_section = |title: &str, c_ref: &DrawCtx, cy_ref: &mut f32| {
                if *cy_ref + 22.0 >= content_top && *cy_ref <= content_top + content_h {
                    draw_text(
                        g_guard.0,
                        title,
                        fonts.section.0,
                        c_ref.r(pad + 4.0, *cy_ref, list_w, 20.0),
                        palette.text_muted,
                        StringAlignmentNear,
                    );
                }
                *cy_ref += 22.0;
            };

            let row_h = 33.0;
            let row_gap = 3.0;

            add_section("ТЕКСТ ПЕСНИ", &c, &mut cy);
            for (label, checked, cmd) in [
                (
                    "Синхронный текст песни",
                    snap.synced_lyrics,
                    SYNCED_LYRICS_ID,
                ),
                (
                    "Автоперевод текста",
                    snap.lyrics_translation,
                    LYRICS_TRANSLATION_ID,
                ),
                (
                    "Перевод текста в трее",
                    snap.tray_translation,
                    TRAY_TRANSLATE,
                ),
                (
                    "Романизация (Romaji)",
                    snap.lyrics_romanization,
                    LYRICS_ROMANIZATION_ID,
                ),
                (
                    "Таймкоды строк",
                    snap.lyrics_show_timecodes,
                    LYRICS_TIMECODES_ID,
                ),
                (
                    "Точный тайминг (100 мс)",
                    snap.lyrics_precise_timing,
                    LYRICS_PRECISE_TIMING_ID,
                ),
                (
                    "Автосинхронизация (3 сек)",
                    snap.lyrics_auto_sync,
                    LYRICS_AUTO_SYNC_ID,
                ),
            ] {
                if cy + row_h >= content_top && cy <= content_top + content_h {
                    draw_toggle_row(
                        g_guard.0, &mut c, &fonts, &palette, pad, cy, list_w, row_h, label, None,
                        checked, true, cmd,
                    );
                }
                cy += row_h + row_gap;
            }

            // Lyrics effect cycle row
            if cy + row_h >= content_top && cy <= content_top + content_h {
                let eff_title = format!(
                    "Эффект строк: {}",
                    lyrics_effect_label(&snap.lyrics_line_effect)
                );
                draw_action_row(
                    g_guard.0,
                    &mut c,
                    &fonts,
                    &palette,
                    pad,
                    cy,
                    list_w,
                    row_h,
                    &eff_title,
                    None,
                    false,
                    CYCLE_LYRICS_EFFECT_ID,
                );
            }
            cy += row_h + row_gap + 4.0;

            add_section("ЗВУК И ВОСПРОИЗВЕДЕНИЕ", &c, &mut cy);
            for (label, checked, cmd) in [
                ("10-полосный эквалайзер", snap.equalizer, EQUALIZER_ID),
                ("Плавный кроссфейд", snap.crossfade, CROSSFADE_ID),
                (
                    "Продолжать с места остановки",
                    snap.resume_playback,
                    RESUME_PLAYBACK_ID,
                ),
                (
                    "Заменить «Скачать» на копирование",
                    snap.replace_download_menu,
                    REPLACE_DOWNLOAD_MENU_ID,
                ),
                (
                    "SponsorBlock (пропуск вставок)",
                    snap.sponsorblock,
                    SPONSORBLOCK_ID,
                ),
                ("Режим «Только аудио»", snap.video_toggle, VIDEO_TOGGLE_ID),
                (
                    "Точная громкость (шаг 1%)",
                    snap.precise_volume,
                    PRECISE_VOLUME_ID,
                ),
                (
                    "Экспоненциальная громкость",
                    snap.exponential_volume,
                    EXPONENTIAL_VOLUME_ID,
                ),
                (
                    "Слайдер скорости трека",
                    snap.playback_speed,
                    PLAYBACK_SPEED_ID,
                ),
                ("Пропускать дизлайки", snap.skip_disliked, SKIP_DISLIKED_ID),
                (
                    "Отключить автовоспроизведение",
                    snap.disable_autoplay,
                    DISABLE_AUTOPLAY_ID,
                ),
                (
                    "Своё устройство вывода",
                    snap.custom_output_device,
                    CUSTOM_OUTPUT_DEVICE_ID,
                ),
            ] {
                if cy + row_h >= content_top && cy <= content_top + content_h {
                    draw_toggle_row(
                        g_guard.0, &mut c, &fonts, &palette, pad, cy, list_w, row_h, label, None,
                        checked, true, cmd,
                    );
                }
                cy += row_h + row_gap;
            }

            cy += 4.0;
            add_section("ВНЕШНИЙ ВИД И ИНТЕГРАЦИИ", &c, &mut cy);
            for (label, checked, cmd) in [
                (
                    "Ambient-подсветка плеера",
                    snap.ambient_mode,
                    AMBIENT_MODE_ID,
                ),
                ("Размытие панелей", snap.blur_nav_bar, BLUR_NAV_BAR_ID),
                (
                    "Кнопки Назад / Вперёд в окне",
                    snap.navigation_controls,
                    NAVIGATION_CONTROLS_ID,
                ),
                (
                    "Уведомления о смене трека",
                    snap.notifications,
                    NOTIFICATIONS_ID,
                ),
                (
                    "Кнопки в панели задач Windows",
                    snap.windows_media_controls,
                    WINDOWS_MEDIA_CONTROLS_ID,
                ),
                (
                    "Last.fm скроблинг",
                    snap.lastfm_scrobbling,
                    LASTFM_SCROBBLING_ID,
                ),
                (
                    "ListenBrainz скроблинг",
                    snap.listenbrainz_scrobbling,
                    LISTENBRAINZ_SCROBBLING_ID,
                ),
                (
                    "Показывать как Spotify в Discord",
                    snap.spotify_spoof,
                    SPOTIFY_SPOOF_ID,
                ),
            ] {
                if cy + row_h >= content_top && cy <= content_top + content_h {
                    draw_toggle_row(
                        g_guard.0, &mut c, &fonts, &palette, pad, cy, list_w, row_h, label, None,
                        checked, true, cmd,
                    );
                }
                cy += row_h + row_gap;
            }

            let total_h = (cy + scroll) - content_top;
            data.max_scroll = (total_h - content_h).max(0.0);
            data.scroll_y = clamp_scroll(scroll, data.max_scroll);

            if data.max_scroll > 1.0 {
                let sb_h = (content_h * (content_h / total_h)).clamp(28.0, content_h - 8.0);
                let sb_y = content_top + (content_h - sb_h) * (data.scroll_y / data.max_scroll);
                fill_round_rect(
                    g_guard.0,
                    (pad + inner_w - 4.0 + c.ox) * scale,
                    (sb_y + c.oy) * scale,
                    c.px(4.0),
                    c.px(sb_h),
                    c.px(2.0),
                    palette.scrollbar,
                );
            }
        }
        PopupTab::System => {
            data.max_scroll = 0.0;
            data.scroll_y = 0.0;

            draw_action_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                46.0,
                "Оформление меню",
                Some(if snap.tray_optics_style == 0 && frame.scene.is_none() {
                    "Линза · откройте меню заново"
                } else {
                    glass_style_name(snap.tray_optics_style)
                }),
                false,
                GLASS_STYLE_ID,
            );
            cy += 50.0;

            draw_action_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                46.0,
                "Статус Discord RPC",
                Some(discord_status),
                false,
                DISCORD_STATUS_ID,
            );
            cy += 50.0;

            let ad_sub = format!(
                "{} · Заблокировано запросов: {}",
                if snap.ad_block {
                    "Включена"
                } else {
                    "Выключена"
                },
                blocked
            );
            draw_action_row(
                g_guard.0,
                &mut c,
                &fonts,
                &palette,
                pad,
                cy,
                inner_w,
                46.0,
                "Блокировка рекламы",
                Some(&ad_sub),
                false,
                AD_BLOCK_STATUS_ID,
            );
            cy += 50.0;

            for (title, danger, cmd) in [
                ("Очистить кэш и перезагрузить", false, CLEAR_CACHE_ID),
                ("Инструменты разработчика (F12)", false, DEVTOOLS_ID),
                (
                    "Сбросить сессию (выйти из аккаунта)",
                    true,
                    RESET_SESSION_ID,
                ),
            ] {
                draw_action_row(
                    g_guard.0, &mut c, &fonts, &palette, pad, cy, inner_w, 36.0, title, None,
                    danger, cmd,
                );
                cy += 41.0;
            }
        }
    }
    c.clip_y = None;
    rt.PopAxisAlignedClip();
    frame.max_scroll = data.max_scroll;
    frame.scroll_y = data.scroll_y;

    // === Timeline and transport: below the content, outside its clip ===
    draw_progress_bar(
        g_guard.0,
        &mut c,
        &fonts,
        &palette,
        pad,
        inner_w,
        progress_y,
        live_timing,
        frame.scrub_ratio.is_some(),
    );

    // Shared transport buttons directly underneath the timeline.
    let ty = transport_y;
    let th = 38.0;
    let gap = 8.0;
    let w_side = ((inner_w - gap * 2.0) * 0.30).round();
    let w_mid = inner_w - gap * 2.0 - w_side * 2.0;

    let (p_hov, p_prs) = c.push_hit(pad, ty, w_side, th, HitAction::Command(PREVIOUS_ID));
    fill_glass_pill(
        g_guard.0,
        (pad + c.ox) * scale,
        (ty + c.oy) * scale,
        c.px(w_side),
        c.px(th),
        c.px(19.0),
        if p_prs {
            palette.pill_pressed
        } else if p_hov {
            palette.pill_hover
        } else {
            palette.pill_bg
        },
        argb(if p_hov { 195 } else { 140 }, 255, 255, 255),
        if p_hov {
            palette.border_hover
        } else {
            palette.border
        },
        34,
    );
    draw_transport_glyph(
        g_guard.0,
        &c,
        pad + 20.0,
        ty + th / 2.0,
        "prev",
        palette.text_primary,
    );
    draw_text(
        g_guard.0,
        "Назад",
        fonts.label.0,
        c.r(pad + 30.0, ty, w_side - 36.0, th),
        palette.text_primary,
        StringAlignmentCenter,
    );

    let mid_x = pad + w_side + gap;
    let (m_hov, m_prs) = c.push_hit(mid_x, ty, w_mid, th, HitAction::Command(PLAY_PAUSE_ID));
    fill_glass_pill(
        g_guard.0,
        (mid_x + c.ox) * scale,
        (ty + c.oy) * scale,
        c.px(w_mid),
        c.px(th),
        c.px(19.0),
        if m_prs {
            palette.accent_pressed
        } else if m_hov {
            palette.accent_hover
        } else {
            palette.accent
        },
        argb(185, 255, 255, 255),
        argb(72, 255, 255, 255),
        44,
    );
    let is_playing = track.as_ref().is_some_and(|t| t.playing);
    draw_transport_glyph(
        g_guard.0,
        &c,
        mid_x + 28.0,
        ty + th / 2.0,
        if is_playing { "pause" } else { "play" },
        palette.on_accent,
    );
    draw_text(
        g_guard.0,
        if is_playing {
            "Пауза"
        } else {
            "Играть"
        },
        fonts.title.0,
        c.r(mid_x + 34.0, ty, w_mid - 42.0, th),
        palette.on_accent,
        StringAlignmentCenter,
    );

    let next_x = mid_x + w_mid + gap;
    let (n_hov, n_prs) = c.push_hit(next_x, ty, w_side, th, HitAction::Command(NEXT_ID));
    fill_glass_pill(
        g_guard.0,
        (next_x + c.ox) * scale,
        (ty + c.oy) * scale,
        c.px(w_side),
        c.px(th),
        c.px(19.0),
        if n_prs {
            palette.pill_pressed
        } else if n_hov {
            palette.pill_hover
        } else {
            palette.pill_bg
        },
        argb(if n_hov { 195 } else { 140 }, 255, 255, 255),
        if n_hov {
            palette.border_hover
        } else {
            palette.border
        },
        34,
    );
    draw_text(
        g_guard.0,
        "Далее",
        fonts.label.0,
        c.r(next_x + 6.0, ty, w_side - 36.0, th),
        palette.text_primary,
        StringAlignmentCenter,
    );
    draw_transport_glyph(
        g_guard.0,
        &c,
        next_x + w_side - 20.0,
        ty + th / 2.0,
        "next",
        palette.text_primary,
    );

    // === Section 5: Footer ===
    let fy = footer_top + 4.0;
    if let Some(div_brush) = make_solid_brush(g_guard.0, with_alpha(palette.divider, 30)) {
        // A single physical pixel centered between the two control rows.
        let fy_line = ((((ty + th + fy) * 0.5 + c.oy) * scale).floor()) + 0.5;
        rt.DrawLine(
            d2d_pt(((pad + 5.0 + c.ox) * scale).round(), fy_line),
            d2d_pt(((pad + inner_w - 5.0 + c.ox) * scale).round(), fy_line),
            &div_brush,
            1.0,
            None,
        );
    }

    let fh = 34.0;
    let footer_gap = 8.0;
    let side_w = ((inner_w - footer_gap * 2.0) * 0.255).round();
    let open_w = side_w;
    let quit_w = side_w;
    let set_w = inner_w - open_w - quit_w - footer_gap * 2.0;
    let open_x = pad;
    let set_x = open_x + open_w + footer_gap;

    // Open/show action moved to the shared footer, beside settings and exit.
    let (vis_hov, vis_prs) = c.push_hit(
        open_x,
        fy,
        open_w,
        fh,
        HitAction::Command(TRAY_SHOW_ID),
    );
    fill_glass_pill(
        g_guard.0,
        (open_x + c.ox) * scale,
        (fy + c.oy) * scale,
        c.px(open_w),
        c.px(fh),
        c.px(17.0),
        if vis_prs {
            palette.pill_pressed
        } else if vis_hov {
            palette.pill_hover
        } else {
            palette.pill_bg
        },
        argb(if vis_hov { 190 } else { 135 }, 255, 255, 255),
        if vis_hov {
            palette.border_hover
        } else {
            palette.border
        },
        32,
    );
    draw_text(
        g_guard.0,
        if win_visible {
            "Открыть"
        } else {
            "Показать"
        },
        fonts.label.0,
        c.r(open_x, fy, open_w, fh),
        palette.text_primary,
        StringAlignmentCenter,
    );

    let (s_hov, s_prs) = c.push_hit(set_x, fy, set_w, fh, HitAction::Command(OPEN_SETTINGS_ID));
    fill_glass_pill(
        g_guard.0,
        (set_x + c.ox) * scale,
        (fy + c.oy) * scale,
        c.px(set_w),
        c.px(fh),
        c.px(17.0),
        if s_prs {
            palette.pill_pressed
        } else if s_hov {
            palette.pill_hover
        } else {
            palette.pill_bg
        },
        argb(if s_hov { 190 } else { 135 }, 255, 255, 255),
        if s_hov {
            palette.border_hover
        } else {
            palette.border
        },
        32,
    );
    draw_gear_icon(
        g_guard.0,
        &c,
        set_x + 20.0,
        fy + fh * 0.5,
        palette.text_primary,
    );
    draw_text(
        g_guard.0,
        "Все настройки",
        fonts.label.0,
        c.r(set_x + 31.0, fy, set_w - 37.0, fh),
        palette.text_primary,
        StringAlignmentCenter,
    );

    let qx = set_x + set_w + footer_gap;
    let (q_hov, q_prs) = c.push_hit(qx, fy, quit_w, fh, HitAction::Command(TRAY_QUIT_ID));
    fill_glass_pill(
        g_guard.0,
        (qx + c.ox) * scale,
        (fy + c.oy) * scale,
        c.px(quit_w),
        c.px(fh),
        c.px(17.0),
        if q_prs {
            argb(175, 110, 32, 46)
        } else if q_hov {
            argb(145, 88, 28, 40)
        } else {
            argb(110, 66, 24, 34)
        },
        argb(if q_hov { 190 } else { 135 }, 255, 170, 185),
        argb(if q_hov { 115 } else { 75 }, 255, 92, 110),
        30,
    );
    draw_text(
        g_guard.0,
        "Выход",
        fonts.label.0,
        c.r(qx, fy, quit_w, fh),
        argb(255, 255, 162, 172),
        StringAlignmentCenter,
    );

    let _ = rt.EndDraw(None, None);

    frame.hits = c.hits;
}

unsafe fn paint_gpu(hwnd: HWND, data: &mut PopupData) {
    let scale = dpi_scale(hwnd);
    let mut win_rect = RECT::default();
    let _ = windows::Win32::UI::WindowsAndMessaging::GetClientRect(hwnd, &mut win_rect);
    let px_w = (win_rect.right - win_rect.left).max((POPUP_W * scale).round() as i32);
    let px_h = (win_rect.bottom - win_rect.top).max(320);

    let snap = settings::snapshot(&data.state.settings);
    let track_snap = controls::current_track_snapshot(&data.app);
    let (track, track_updated_at) = match track_snap {
        Some((t, at)) => (Some(t), Some(at)),
        None => (None, None),
    };
    let theme = controls::current_theme_palette(&data.app);
    let tint = (glass_backdrop_tint(theme) & 0x00ff_ffff)
        | (match snap.tray_optics_style % 3 {
            1 => 0x90u32,
            2 => 0x40u32,
            _ => 0x70u32,
        } << 24);
    let tint = if data.scene.is_some() && snap.tray_optics_style == 0 {
        0
    } else {
        tint
    };
    if data.backdrop_tint != Some(tint) {
        data.backdrop_tint = Some(tint);
        update_glass_backdrop(hwnd, tint);
    }
    let win_visible = controls::is_window_visible(&data.app);
    let blocked = data.state.adblock.blocked_requests();
    let discord_status = data.state.presence.status();

    let mut frame = RenderFrame {
        sheet: if data.active_tab == PopupTab::Main {
            tray_lyrics::snapshot(&data.app, track.as_ref(), snap.tray_translation)
        } else {
            None
        },
        active_tab: data.active_tab,
        tab_anim_pos: data.tab_anim_pos,
        open_anim: data.open_anim,
        scroll_y: data.scroll_y,
        max_scroll: data.max_scroll,
        lyric_motion: data.lyric_motion.clone(),
        hovered: data.hovered,
        pressed: data.pressed,
        scrub_ratio: data.scrub_ratio,
        hits: std::mem::take(&mut data.hits),
        snap,
        track,
        track_updated_at,
        theme,
        win_visible,
        blocked,
        scene: data.scene.as_ref(),
        discord_status: &discord_status,
    };

    let _ = with_d2d_resources(scale, |d2d, stroke_style, bank, _| {
        if data.gpu.is_none() {
            data.gpu = DcompGpuSurface::create(hwnd, d2d, px_w, px_h);
        }
        let Some(gpu) = data.gpu.as_mut() else {
            return;
        };
        if gpu.ensure_size(px_w, px_h).is_none() {
            return;
        }
        let rt: &ID2D1RenderTarget = &gpu.dc;
        render_frame_to_rt(d2d, stroke_style, bank, rt, px_w, px_h, scale, &mut frame);
        let _ = gpu.swap_chain.Present(1, DXGI_PRESENT(0));
    });

    data.scroll_y = frame.scroll_y;
    data.max_scroll = frame.max_scroll;
    data.hits = frame.hits;
    data.lyric_motion = frame.lyric_motion;
    if data.active_tab == PopupTab::Main && data.lyric_motion.running(Instant::now()) && !data.anim_timer_active {
        start_anim_timer(hwnd, data);
    }
}

unsafe fn render_hwnd(hwnd: HWND, data: &mut PopupData) {
    paint_gpu(hwnd, data);
}

#[cfg(test)]
mod render_tests {
    use super::*;
    use std::ptr;
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
        SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };

    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xFFFF_FFFFu32;
        for &b in data {
            crc ^= b as u32;
            for _ in 0..8 {
                let mask = (crc & 1).wrapping_neg();
                crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            }
        }
        !crc
    }

    fn adler32(data: &[u8]) -> u32 {
        let mut a = 1u32;
        let mut b = 0u32;
        for &byte in data {
            a = (a + byte as u32) % 65521;
            b = (b + a) % 65521;
        }
        (b << 16) | a
    }

    fn push_png_chunk(out: &mut Vec<u8>, tag: &[u8; 4], body: &[u8]) {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(tag);
        out.extend_from_slice(body);
        let mut crc_in = Vec::with_capacity(4 + body.len());
        crc_in.extend_from_slice(tag);
        crc_in.extend_from_slice(body);
        out.extend_from_slice(&crc32(&crc_in).to_be_bytes());
    }

    fn write_bgra_png(path: &std::path::Path, w: i32, h: i32, bgra: &[u32]) {
        let wu = w as usize;
        let hu = h as usize;
        let mut raw = Vec::with_capacity(hu * (1 + wu * 4));
        for y in 0..hu {
            raw.push(0);
            for x in 0..wu {
                let px = bgra[y * wu + x];
                let a = ((px >> 24) & 0xFF) as u8;
                let mut r = ((px >> 16) & 0xFF) as u8;
                let mut g = ((px >> 8) & 0xFF) as u8;
                let mut b = (px & 0xFF) as u8;
                if a > 0 && a < 255 {
                    let af = a as u16;
                    r = ((r as u16 * 255) / af).min(255) as u8;
                    g = ((g as u16 * 255) / af).min(255) as u8;
                    b = ((b as u16 * 255) / af).min(255) as u8;
                }
                raw.extend_from_slice(&[r, g, b, a]);
            }
        }
        let mut zlib = Vec::with_capacity(raw.len() + 64);
        zlib.extend_from_slice(&[0x78, 0x01]);
        let chunks: Vec<&[u8]> = raw.chunks(65535).collect();
        for (i, chunk) in chunks.iter().enumerate() {
            zlib.push(if i + 1 == chunks.len() { 1 } else { 0 });
            let len = chunk.len() as u16;
            zlib.extend_from_slice(&len.to_le_bytes());
            zlib.extend_from_slice(&(!len).to_le_bytes());
            zlib.extend_from_slice(chunk);
        }
        zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

        let mut png = Vec::with_capacity(zlib.len() + 64);
        png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        let mut ihdr = Vec::with_capacity(13);
        ihdr.extend_from_slice(&(w as u32).to_be_bytes());
        ihdr.extend_from_slice(&(h as u32).to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
        push_png_chunk(&mut png, b"IHDR", &ihdr);
        push_png_chunk(&mut png, b"IDAT", &zlib);
        push_png_chunk(&mut png, b"IEND", &[]);
        let _ = std::fs::write(path, png);
    }

    fn render_offscreen(tab: PopupTab, scale: f32, playing: bool) -> (i32, i32, Vec<u32>, usize) {
        render_offscreen_with_theme(tab, scale, playing, None)
    }

    fn render_offscreen_with_theme(
        tab: PopupTab,
        scale: f32,
        playing: bool,
        theme: Option<controls::TrackThemePalette>,
    ) -> (i32, i32, Vec<u32>, usize) {
        sample(tab, scale, playing, theme, false, true)
    }
    fn sample(
        tab: PopupTab,
        scale: f32,
        playing: bool,
        theme: Option<controls::TrackThemePalette>,
        fixture: bool,
        include_lyrics: bool,
    ) -> (i32, i32, Vec<u32>, usize) {
        unsafe {
            let px_w = ((POPUP_W + SHADOW_PAD * 2.0) * scale).round() as i32;
            let px_h = ((POPUP_H + SHADOW_PAD * 2.0) * scale).round() as i32;
            let screen_dc = GetDC(None);
            let mem_dc = CreateCompatibleDC(Some(screen_dc));
            let mut bits: *mut c_void = ptr::null_mut();
            let bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: px_w,
                    biHeight: -px_h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let dib = CreateDIBSection(Some(screen_dc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0)
                .unwrap();
            let old_obj = SelectObject(mem_dc, dib.into());

            let track = if playing {
                Some(crate::presence::TrackMetadata {
                    title: if std::env::var_os("YTM_TEST_LONG_METADATA").is_some() {
                        "Очень длинное название тестовой композиции — окно ночного города и бесконечные огни".into()
                    } else { "Ночной город".into() },
                    artist: Some(if std::env::var_os("YTM_TEST_LONG_METADATA").is_some() {
                        "Тестовый исполнитель с необычайно длинным названием для проверки обрезки".into()
                    } else { "Тестовая запись".into() }),
                    album: None,
                    url: None,
                    cover_url: None,
                    playing: true,
                    elapsed_seconds: Some(65),
                    clock: Some(crate::presence::MediaClock {
                        position_ms: Some(std::env::var("YTM_TEST_CLOCK_POSITION_MS").ok()
                            .and_then(|value| value.parse::<u64>().ok()).unwrap_or(65_000)),
                        duration_ms: Some(245_000),
                        state: match std::env::var("YTM_TEST_CLOCK_STATE").ok().as_deref() {
                            Some("buffering") => crate::presence::MediaClockState::Buffering,
                            Some("seeking") => crate::presence::MediaClockState::Seeking,
                            _ => crate::presence::MediaClockState::Playing,
                        },
                        seek_epoch: 0, pending_seek: std::env::var("YTM_TEST_CLOCK_STATE").ok().as_deref() == Some("seeking"),
                    }),
                    duration_seconds: Some(245),
                })
            } else {
                None
            };
            let test_scene = if fixture {
                let (fw, fh) = optics::Field::sample_size(px_w, px_h);
                let (fw, fh) = (fw as usize, fh as usize);
                Some(optics::Field::blur(
                    fw,
                    fh,
                    (0..fw * fh)
                        .map(|i| {
                            // Keep the same underlying synthetic scene when the
                            // sampling resolution changes.
                            let x = (i % fw) as f32 * 124. / fw as f32;
                            let y = (i / fw) as f32 * 181. / fh as f32;
                            let arc = ((x - 4.).powi(2) + (y + 49.).powi(2)).sqrt();
                            let flame = ((arc - 92.) / 25.).powi(2);
                            let z = (-flame).exp();
                            let cool = (-((x - 0.44 * y - 40.) / 32.).powi(2)).exp();
                            let glint = if (82. ..85.).contains(&arc) { 90. } else { 0. };
                            [
                                26. + 128. * cool + 47. * z + glint,
                                12. + 27. * cool + 82. * z + glint,
                                16. + 210. * z + glint,
                            ]
                        })
                        .collect(),
                ))
            } else {
                None
            };
            BRUSH_CACHE.with(|b| b.borrow_mut().glass = None);
            let mut frame = RenderFrame {
                sheet: if playing && include_lyrics && tab == PopupTab::Main {
                    Some(std::sync::Arc::new(tray_lyrics::Sheet {
                        timed: true,
                        lines: vec![
                            (0, "Первый свет далёкого окна".into()),
                            (40000, "Шорох ветра на старых ступенях".into()),
                            (55000, "Тихий вечер над крышами".into()),
                            (63000, if std::env::var_os("YTM_TEST_LONG_LYRIC").is_some() {
                                "Далеко за ночным окном медленно гаснут огни, и тихий город отражается в прозрачном дождливом стекле".into()
                            } else { "Мы смотрим на город, где медленно гаснут последние огни".into() }),
                            (70000, "Между домами идёт туман".into()),
                            (75000, "Каждая улица меняет цвет".into()),
                            (80000, "Вдали появляется свет".into()),
                            (90000, "На этом закончился день".into()),
                        ],
                        translation: if std::env::var_os("YTM_TEST_TRANSLATION_PENDING").is_some() {
                            Vec::new()
                        } else {
                            vec![None, None, Some("The quiet evening above the rooftops".into()),
                                Some(if std::env::var_os("YTM_TEST_LONG_LYRIC").is_some() {
                                    "Far beyond the window at night the lights slowly fade, and the quiet city is reflected in the transparent rain-covered glass along a winding street.".into()
                                } else { "We look at the city as the last lights slowly fade".into() }),
                                Some("Fog drifts between the houses".into()),
                                Some("Every street changes color".into()), None, None]
                        },
                        translating: std::env::var_os("YTM_TEST_TRANSLATION_PENDING").is_some(),
                        ..Default::default()
                    }))
                } else if playing && tab == PopupTab::Main {
                    Some(std::sync::Arc::new(tray_lyrics::Sheet { loading: std::env::var_os("YTM_TEST_LYRICS_LOADING").is_some(), ..Default::default() }))
                } else {
                    None
                },
                active_tab: tab,
                tab_anim_pos: tab.index(),
                open_anim: 1.0,
                scroll_y: 0.0,
                max_scroll: 0.0,
                lyric_motion: LyricMotion::default(),
                hovered: None,
                pressed: None,
                scrub_ratio: None,
                hits: Vec::new(),
                snap: settings::Settings {
                    tray_translation: std::env::var_os("YTM_TEST_NO_TRANSLATION").is_none(),
                    ..Default::default()
                },
                track,
                track_updated_at: Some(Instant::now()),
                theme,
                win_visible: std::env::var_os("YTM_TEST_HIDDEN_WINDOW").is_none(),
                blocked: 12,
                scene: test_scene.as_ref(),
                discord_status: "Включено: ожидание Discord",
            };
            render_frame_to_dc(mem_dc, bits.cast::<u32>(), px_w, px_h, scale, &mut frame);
            assert_eq!(
                frame.hits.iter().filter(|h| h.action == HitAction::Command(TRAY_TRANSLATE)).count(),
                usize::from(tab == PopupTab::Features),
                "tray translation switch must be available only in Features",
            );
            // Actual offscreen render must keep the same lower transport/footer
            // and upper tab coordinates across every tab and DPI.
            let find_hit = |action| frame.hits.iter().find(|h| h.action == action).map(|h| h.rect);
            for command in [PREVIOUS_ID, PLAY_PAUSE_ID, NEXT_ID] {
                let rect = find_hit(HitAction::Command(command)).expect("transport hit");
                assert!((rect.Y - 450.).abs() < 1.0 && (rect.Height - 38.).abs() < 0.1, "lower transport {:?}", rect);
            }
            let tabs = find_hit(HitAction::SelectTab(PopupTab::Main)).expect("tabs hit");
            assert!((tabs.Y - 103.).abs() < 0.1);
            let open = find_hit(HitAction::Command(TRAY_SHOW_ID)).expect("footer open action");
            let footer = find_hit(HitAction::Command(OPEN_SETTINGS_ID)).expect("footer settings hit");
            let quit = find_hit(HitAction::Command(TRAY_QUIT_ID)).expect("footer exit hit");
            for rect in [open, footer, quit] {
                assert!((rect.Y - 498.).abs() < 1.0 && (rect.Height - 34.).abs() < 0.1, "footer row {:?}", rect);
            }
            assert!((footer.X - (open.X + open.Width) - 8.).abs() < 0.1);
            assert!((quit.X - (footer.X + footer.Width) - 8.).abs() < 0.1);
            assert_eq!(frame.hits.iter().filter(|h| h.action == HitAction::Command(TRAY_SHOW_ID)).count(), 1, "one open action, footer only");
            if playing {
                let seek = find_hit(HitAction::SeekBar).expect("timeline hit");
                assert!((seek.Y - 422.).abs() < 1.0 && (seek.Height - 20.).abs() < 0.1, "lower seek {:?}", seek);
            }
            for (i, hit) in frame.hits.iter().enumerate() {
                let r = hit.rect;
                assert!(r.X >= -0.1 && r.Y >= -0.1 && r.Width > 0. && r.Height > 0.
                    && r.X + r.Width <= POPUP_W + 0.1 && r.Y + r.Height <= POPUP_H + 0.1,
                    "out of bounds {:?}: {:?}", hit.action, r);
                assert_eq!(hit_test(&frame.hits, r.X + r.Width / 2., r.Y + r.Height / 2.), Some(i));
                for next in &frame.hits[i+1..] {
                    let q = next.rect;
                    let w = (r.X + r.Width).min(q.X + q.Width) - r.X.max(q.X);
                    let h = (r.Y + r.Height).min(q.Y + q.Height) - r.Y.max(q.Y);
                    assert!(w <= 0.1 || h <= 0.1, "overlap {:?} {:?} / {:?} {:?}", hit.action, r, next.action, q);
                }
            }
            if fixture {
                if tab == PopupTab::System {
                    assert!(frame
                        .hits
                        .iter()
                        .any(|h| h.action == HitAction::Command(GLASS_STYLE_ID)))
                }
                if tab == PopupTab::Main && std::env::var_os("YTM_TEST_GPU").is_some() {
                    use windows::Win32::UI::WindowsAndMessaging::DestroyWindow;
                    let win = CreateWindowExW(
                        WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW,
                        w!("STATIC"),
                        w!("Glass test"),
                        WS_POPUP,
                        0,
                        0,
                        px_w,
                        px_h,
                        None,
                        None,
                        None,
                        None,
                    )
                    .unwrap();
                    with_d2d_resources(scale, |d2d, stroke, bank, _| {
                        let surf =
                            DcompGpuSurface::create(win, d2d, px_w, px_h).expect("DComp surface");
                        for n in 0..24 {
                            frame.tab_anim_pos = (n as f32 / 23.) * 2.;
                            render_frame_to_rt(
                                d2d, stroke, bank, &surf.dc, px_w, px_h, scale, &mut frame,
                            );
                            surf.swap_chain.Present(0, DXGI_PRESENT(0)).ok().unwrap();
                        }
                    })
                    .unwrap();
                    DestroyWindow(win).unwrap();
                    eprintln!("GPU: 24 frames submitted");
                }
            }
            let pixels =
                std::slice::from_raw_parts(bits.cast::<u32>(), (px_w * px_h) as usize).to_vec();

            SelectObject(mem_dc, old_obj);
            let _ = DeleteObject(dib.into());
            let _ = DeleteDC(mem_dc);
            ReleaseDC(None, screen_dc);
            (px_w, px_h, pixels, frame.hits.len())
        }
    }

    // This test-only diagnostic exercises
    // the shipping renderer with synthetic lyrics and simulated backdrop, without
    // starting Tauri/WebView, reading the main profile, or touching the screen.
    pub(crate) fn dump_fixtures(destination: &std::path::Path) -> Result<(), String> {
        std::fs::create_dir_all(destination).map_err(|e| e.to_string())?;
        let theme = controls::TrackThemePalette {
            primary: controls::RgbColor { r: 180, g: 53, b: 73 },
            secondary: controls::RgbColor { r: 60, g: 24, b: 36 },
            is_mono: false,
        };
        for scale in [1.0_f32, 1.5, 2.0] {
            for (tab, name, playing, lyrics) in [
                (PopupTab::Main, "lyrics", true, true),
                (PopupTab::Main, "empty", false, false),
                (PopupTab::Main, "no_lyrics", true, false),
                (PopupTab::General, "general", true, false),
                (PopupTab::System, "system", true, false),
                (PopupTab::Features, "features", true, false),
            ] {
                let (w, h, px, hits) = sample(tab, scale, playing, Some(theme), true, lyrics);
                if hits < 8 || px.is_empty() || px[0] >> 24 != 0 {
                    return Err(format!("Render invalid: {name}/{scale}"));
                }
                let path = destination.join(format!("{name}_{}.png", (scale * 100.) as u32));
                write_bgra_png(&path, w, h, &px);
                if !path.is_file() {
                    return Err(format!("Cannot write {}", path.display()));
                }
            }
        }
        // This test fixture owns the thread-local graphics resources.
        // Release target-dependent brushes before Direct2D/DirectWrite objects,
        // on the rendering thread and before Windows DLL teardown.
        BRUSH_CACHE.with(|cell| *cell.borrow_mut() = BrushCache::default());
        D2D_TLS.with(|cell| {
            let resources = cell.borrow_mut().take();
            drop(resources);
        });
        Ok(())
    }


    #[test]
    fn all_tabs_dpi_fixture() {
        let temp = tempfile::tempdir().unwrap();
        let output = std::env::var_os("YTM_TEST_DUMP_FIXTURES").map(std::path::PathBuf::from);
        dump_fixtures(output.as_deref().unwrap_or_else(|| temp.path())).unwrap();
    }

    #[test]
    fn native_corner_mask() {
        use windows::Win32::{
            Graphics::Gdi::{CreateRectRgn, GetWindowRgn, PtInRegion},
            UI::WindowsAndMessaging::DestroyWindow,
        };
        unsafe {
            for scale in [1.0_f32, 1.25, 1.5, 2.0] {
                let w = (scale * POPUP_W).round() as i32;
                let h = (scale * POPUP_H).round() as i32;
                let win = CreateWindowExW(
                    WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW,
                    w!("STATIC"),
                    w!("Corner test"),
                    WS_POPUP,
                    0,
                    0,
                    w,
                    h,
                    None,
                    None,
                    None,
                    None,
                )
                .unwrap();
                enable_frosted_glass(win);
                assert!(clip_popup(win, w, h, scale, true));
                update_glass_backdrop(win, 0);
                let mask = CreateRectRgn(0, 0, 1, 1);
                let _ = GetWindowRgn(win, mask);
                // Every corner texel touching the glass must survive the native mask.
                let radius = scale * CARD_RADIUS;
                for x in 0..radius.ceil() as i32 {
                    for y in 0..radius.ceil() as i32 {
                        if (radius - x as f32 - 0.5).hypot(radius - y as f32 - 0.5) <= radius + 0.5
                        {
                            for px in [x, w - 1 - x] {
                                for py in [y, h - 1 - y] {
                                    assert!(
                                        PtInRegion(mask, px, py).as_bool(),
                                        "clipped ({px},{py}) at {scale}"
                                    );
                                }
                            }
                        }
                    }
                }
                for x in [2, w - 3] {
                    for y in [2, h - 3] {
                        assert!(!PtInRegion(mask, x, y).as_bool());
                    }
                }
                for (x, y) in [
                    (w / 2, 0),
                    (w / 2, h - 1),
                    (0, h / 2),
                    (w - 1, h / 2),
                    (w / 2, h / 2),
                ] {
                    assert!(PtInRegion(mask, x, y).as_bool())
                }
                let _ = DeleteObject(mask.into());
                DestroyWindow(win).unwrap();
            }
        }
    }
    #[test]
    fn lens_fixture() {
        for (tab, name) in [
            (PopupTab::Main, "main"),
            (PopupTab::Features, "features"),
            (PopupTab::System, "system"),
        ] {
            let (w, h, px, hits) = sample(
                tab,
                1.,
                true,
                Some(controls::TrackThemePalette {
                    primary: controls::RgbColor {
                        r: 68,
                        g: 202,
                        b: 188,
                    },
                    secondary: controls::RgbColor {
                        r: 78,
                        g: 94,
                        b: 224,
                    },
                    is_mono: false,
                }),
                true,
                true,
            );
            assert!(hits >= 8);
            assert_eq!(px[0], 0);
            assert!(px[200 * w as usize + 8] >> 24 > 200);
            let mut levels = std::collections::BTreeSet::new();
            for row in px.chunks_exact(w as usize).take(CARD_RADIUS as usize) {
                for pixel in row.iter().take(CARD_RADIUS as usize) {
                    let a = pixel >> 24;
                    if a > 0 && a < 239 {
                        levels.insert(a);
                    }
                }
            }
            assert!(
                levels.len() > 12,
                "insufficient edge coverage levels: {levels:?}"
            );
            if let Some(dir) = std::env::var_os("YTM_DUMP_PREVIEW_DIR") {
                let dir = std::path::PathBuf::from(dir);
                std::fs::create_dir_all(&dir).unwrap();
                write_bgra_png(&dir.join(format!("lens_{name}.png")), w, h, &px);
            }
        }
    }
    #[test]
    fn empty_lyrics_states_keep_glass_and_hide_translation() {
        for scale in [1.0f32, 1.5, 2.0] {
            for (playing, name) in [(false, "empty_track"), (true, "no_lyrics")] {
                let (w, h, px, hits) = sample(PopupTab::Main, scale, playing, None, false, false);
                assert!(hits >= 8, "transport/navigation missing");
                // An empty lyric panel must not leave the previous opaque scrim.
                // This point is inside the playing-lyrics panel but outside the empty icon.
                let x = (32.0 * scale).round() as usize;
                let y = (270.0 * scale).round() as usize;
                assert!((px[y * w as usize + x] >> 24) < 180);
                if let Some(dir) = std::env::var_os("YTM_DUMP_PREVIEW_DIR") {
                    let dir = std::path::PathBuf::from(dir);
                    let _ = std::fs::create_dir_all(&dir);
                    write_bgra_png(
                        &dir.join(format!("{name}_{}.png", (scale * 100.0) as i32)),
                        w, h, &px,
                    );
                }
            }
        }
    }

    #[test]
    fn renders_crisp_direct2d_tabs_without_blank_output() {
        let dump_dir = std::env::var_os("YTM_DUMP_PREVIEW_DIR").map(std::path::PathBuf::from);
        for (tab, name, playing) in [
            (PopupTab::Main, "main", false),
            (PopupTab::Main, "lyrics", true),
            (PopupTab::General, "general", false),
            (PopupTab::Features, "features", true),
            (PopupTab::System, "system", true),
        ] {
            for scale in [1.0f32, 1.25f32, 1.5f32, 2.0f32] {
                let (w, h, px, hits) = render_offscreen(tab, scale, playing);
                assert!(hits >= 8, "tab {name} rendered too few hit regions: {hits}");
                let probe = ((h / 2) * w + (8.0 * scale).round() as i32) as usize;
                let bg_alpha = (px[probe] >> 24) & 0xFF;
                if tab == PopupTab::Main && playing {
                    // Playing lyrics deliberately use a full-width readability scrim.
                    // Check undecorated glass at the same pixel with no lyrics.
                    let (_, _, bare, _) = sample(tab, scale, playing, None, false, false);
                    let bare_alpha = (bare[probe] >> 24) & 0xFF;
                    assert!((25..=145).contains(&bare_alpha),
                        "bare glass must remain translucent: {bare_alpha}");
                    assert!((180..=254).contains(&bg_alpha) && bg_alpha > bare_alpha,
                        "lyric scrim must improve contrast without becoming opaque: {bg_alpha}");
                } else {
                    assert!((25..=145).contains(&bg_alpha),
                        "liquid-glass card background must be translucent: {name}/{scale}: {bg_alpha}");
                }
                let center = px[((h / 2) * w + (w / 2)) as usize];
                assert!(
                    ((center >> 24) & 0xFF) >= 25,
                    "interior alpha must be non-empty"
                );
                assert_eq!((px[0] >> 24) & 0xFF, 0, "outer corner must be transparent");
                if let Some(dir) = &dump_dir {
                    let _ = std::fs::create_dir_all(dir);
                    write_bgra_png(
                        &dir.join(format!("preview_{name}_{}.png", (scale * 100.0) as i32)),
                        w,
                        h,
                        &px,
                    );
                }
            }
        }
    }

    #[test]
    fn renders_distinct_themed_frames_for_track_palettes() {
        let dump_dir = std::env::var_os("YTM_DUMP_PREVIEW_DIR").map(std::path::PathBuf::from);
        let (_, _, default_px, _) = render_offscreen_with_theme(PopupTab::Main, 1.0, true, None);
        for (name, theme) in [
            (
                "blue",
                controls::TrackThemePalette {
                    primary: controls::RgbColor {
                        r: 45,
                        g: 132,
                        b: 235,
                    },
                    secondary: controls::RgbColor {
                        r: 26,
                        g: 74,
                        b: 158,
                    },
                    is_mono: false,
                },
            ),
            (
                "gold",
                controls::TrackThemePalette {
                    primary: controls::RgbColor {
                        r: 238,
                        g: 194,
                        b: 42,
                    },
                    secondary: controls::RgbColor {
                        r: 175,
                        g: 112,
                        b: 28,
                    },
                    is_mono: false,
                },
            ),
            (
                "mono",
                controls::TrackThemePalette {
                    primary: controls::RgbColor {
                        r: 135,
                        g: 138,
                        b: 144,
                    },
                    secondary: controls::RgbColor {
                        r: 108,
                        g: 112,
                        b: 118,
                    },
                    is_mono: true,
                },
            ),
        ] {
            let (w, h, px, hits) =
                render_offscreen_with_theme(PopupTab::Main, 1.0, true, Some(theme));
            assert!(hits >= 8);
            assert_ne!(px, default_px, "themed output for {name} should differ");
            let probe = ((h / 2) * w + 8) as usize;
            let bg_alpha = (px[probe] >> 24) & 0xFF;
            let (_, _, bare, _) = sample(PopupTab::Main, 1.0, true, Some(theme), false, false);
            let bare_alpha = (bare[probe] >> 24) & 0xFF;
            assert!((25..=145).contains(&bare_alpha), "bare {name} glass: {bare_alpha}");
            assert!((180..=254).contains(&bg_alpha) && bg_alpha > bare_alpha,
                "{name} lyric scrim: {bg_alpha} vs bare {bare_alpha}");
            assert_eq!((px[0] >> 24) & 0xFF, 0);
            if let Some(dir) = &dump_dir {
                let _ = std::fs::create_dir_all(dir);
                write_bgra_png(&dir.join(format!("preview_theme_{name}.png")), w, h, &px);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lyric_motion_tracks_intro_transitions_and_seeks() {
        let now = Instant::now();
        let mut motion = LyricMotion::default();
        assert_eq!(motion.update("first".into(), -1., now, true), -1.);
        assert!(!motion.running(now));
        assert_eq!(motion.update("first".into(), 0., now, true), -1.);
        let middle = now + Duration::from_millis(210);
        assert!((motion.position(middle) + 0.5).abs() < 0.02);
        // Repeated frame/translation hydration does not restart an in-flight transition.
        assert_eq!(motion.update("first".into(), 0., middle, true), motion.position(middle));
        let end = now + Duration::from_millis(420);
        assert_eq!(motion.position(end), 0.);
        assert!(!motion.running(end));
        assert_eq!(motion.update("first".into(), 25., end, true), 25.);
        assert!(!motion.running(end));
        assert_eq!(motion.update("first".into(), 24., end, false), 24.);
        assert_eq!(motion.update("second".into(), 0., end, true), 0.);
        // Paused playback leaves the same target and no fresh timer.
        assert_eq!(motion.update("second".into(), 0., end + Duration::from_secs(2), true), 0.);
        assert!(!motion.running(end + Duration::from_secs(2)));
    }

    #[test]
    fn tray_palette_derives_contrast_safe_track_themes() {
        let def = TrayPalette::from_track_theme(None);
        let blue = TrayPalette::from_track_theme(Some(controls::TrackThemePalette {
            primary: controls::RgbColor {
                r: 36,
                g: 110,
                b: 224,
            },
            secondary: controls::RgbColor {
                r: 20,
                g: 62,
                b: 138,
            },
            is_mono: false,
        }));
        let gold = TrayPalette::from_track_theme(Some(controls::TrackThemePalette {
            primary: controls::RgbColor {
                r: 242,
                g: 202,
                b: 48,
            },
            secondary: controls::RgbColor {
                r: 165,
                g: 108,
                b: 24,
            },
            is_mono: false,
        }));
        let mono = TrayPalette::from_track_theme(Some(controls::TrackThemePalette {
            primary: controls::RgbColor {
                r: 138,
                g: 140,
                b: 146,
            },
            secondary: controls::RgbColor {
                r: 110,
                g: 114,
                b: 120,
            },
            is_mono: true,
        }));

        assert_ne!(def.card_bg_top, blue.card_bg_top);
        assert_ne!(def.accent, blue.accent);
        assert_eq!(blue.on_accent, argb(255, 255, 255, 255));
        assert_eq!(gold.on_accent, argb(255, 16, 18, 24));
        assert_eq!(mono.on_accent, argb(255, 18, 20, 26));
    }

    #[test]
    fn popup_origin_clamps_above_taskbar_and_inside_work_area() {
        let work = RECT {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1032,
        };
        let (x, y) = compute_popup_origin(POINT { x: 1890, y: 1055 }, (384, 532), work, 14);
        assert!(x + 14 >= 0 && x + 384 - 14 <= 1920);
        assert!(y + 14 >= 0 && y + 532 - 14 <= 1032);
    }

    #[test]
    fn scroll_clamps_to_valid_range() {
        assert_eq!(clamp_scroll(-20.0, 120.0), 0.0);
        assert_eq!(clamp_scroll(50.0, 120.0), 50.0);
        assert_eq!(clamp_scroll(400.0, 120.0), 120.0);
        assert_eq!(clamp_scroll(10.0, 0.0), 0.0);
    }

    #[test]
    fn perf_lyric_layouts_reuse_exact_shape_and_bound_memory_at_multiple_dpi() {
        // Rendering context uses existing DWrite factory on this thread.
        unsafe {
            for scale in [1.0_f32, 1.25, 1.5, 2.0] {
                with_d2d_resources(scale, |_, _, bank, _| {
                    let line = "A synthetic long line with several words that wraps at narrower widths.";
                    let original = lyric_text_layout(bank, line, &bank.lyric, 210. * scale, 55. * scale, scale).unwrap();
                    for _ in 0..100 {
                        let again = lyric_text_layout(bank, line, &bank.lyric, 210. * scale, 55. * scale, scale).unwrap();
                        assert_eq!(original.as_raw(), again.as_raw(), "exact shape should reuse COM layout");
                    }
                    let narrow = lyric_text_layout(bank, line, &bank.lyric, 120. * scale, 95. * scale, scale).unwrap();
                    assert_ne!(original.as_raw(), narrow.as_raw());
                    let m1 = measured_lyric_height(bank, line, 210., scale, 37.);
                    let m2 = measured_lyric_height(bank, line, 210., scale, 37.);
                    assert_eq!(m1, m2);
                    let m3 = measured_lyric_height(bank, line, 100., scale, 37.);
                    assert!(m3 >= m1);
                    for n in 0..(LYRIC_LAYOUT_CACHE_CAP + 12) {
                        let text = format!("Sample lyric row {n}");
                        let _ = measured_lyric_height(bank, &text, 220., scale, 37.);
                        let _ = lyric_text_layout(bank, &text, &bank.lyric, 220. * scale, 42. * scale, scale);
                        let _ = lyric_text_layout(bank, &text, &bank.sub, 220. * scale, 36. * scale, scale);
                        let _ = lyric_text_layout(bank, &text, &bank.lyric, 220. * scale, 48. * scale, scale);
                    }
                    let cache = bank.lyric_cache.borrow();
                    assert!(cache.measured.len() <= LYRIC_LAYOUT_CACHE_CAP);
                    assert!(cache.layouts.len() <= LYRIC_LAYOUT_CACHE_CAP);
                    assert!(cache.layouts.values().all(|v| v.len() <= LYRIC_LAYOUT_VARIANTS));
                    assert!(!lyric_text_cacheable(&"x".repeat(LYRIC_CACHE_TEXT_MAX_BYTES + 1)));
                }).expect("DirectWrite resources");
            }
        }
    }

    #[test]
    fn media_clock_never_advances_paused_buffering_or_pending_seek() {
        use crate::presence::{MediaClock, MediaClockState, TrackMetadata};
        let now = Instant::now();
        let mut track = TrackMetadata {
            title: "Test".into(), artist: None, album: None, playing: true, url: None, cover_url: None,
            elapsed_seconds: Some(28),
            clock: Some(MediaClock { position_ms: Some(28123), duration_ms: Some(93600),
                state: MediaClockState::Playing, seek_epoch: 1, pending_seek: false }),
            duration_seconds: Some(94),
        };
        assert_eq!(compute_position_ms(Some(&track), Some(now), now + Duration::from_millis(100), 1., None), Some(28223));
        assert_eq!(compute_live_timing(Some(&track), Some(now), now, 1., None).map(|(p,d,_)|(p,d)), Some((28,94)));
        assert_eq!(compute_position_ms(Some(&track), Some(now), now + Duration::from_secs(13), 1., None), Some(28873)); // capped stale extrapolation
        for state in [MediaClockState::Paused, MediaClockState::Buffering, MediaClockState::Seeking, MediaClockState::Unknown] {
            track.clock.as_mut().unwrap().state = state;
            assert_eq!(compute_position_ms(Some(&track), Some(now), now + Duration::from_secs(13), 1., None), Some(28123));
        }
        track.clock.as_mut().unwrap().state = MediaClockState::Playing;
        track.clock.as_mut().unwrap().pending_seek = true;
        assert_eq!(compute_position_ms(Some(&track), Some(now), now + Duration::from_secs(13), 1., None), Some(28123));
        assert_eq!(compute_position_ms(Some(&track), Some(now), now, 1., Some(0.5)), Some(46800));
        track.clock.as_mut().unwrap().duration_ms = None;
        track.duration_seconds = None;
        assert_eq!(compute_position_ms(Some(&track), Some(now), now, 1., None), Some(28123));
        assert!(compute_live_timing(Some(&track), Some(now), now, 1., None).is_none());
    }

    #[test]
    fn hit_identity_stays_stable_when_lyrics_changes_hit_order() {
        let rect = RectF { X: 0., Y: 0., Width: 40., Height: 30. };
        let original = vec![HitRegion { rect, action: HitAction::Command(TRAY_SHOW_ID) },
            HitRegion { rect: RectF { X: 50., ..rect }, action: HitAction::Command(TRAY_QUIT_ID) }];
        let clicked = hit_test(&original, 60., 10.).map(|idx| original[idx].action);
        let changed = vec![original[1].clone()];
        assert_eq!(clicked, hit_test(&changed, 60., 10.).map(|idx| changed[idx].action));
        assert_eq!(clicked, Some(HitAction::Command(TRAY_QUIT_ID)));
    }

    #[test]
    fn hit_test_matches_topmost_region() {
        let hits = vec![
            HitRegion {
                rect: RectF {
                    X: 10.0,
                    Y: 10.0,
                    Width: 100.0,
                    Height: 50.0,
                },
                action: HitAction::SelectTab(PopupTab::Main),
            },
            HitRegion {
                rect: RectF {
                    X: 20.0,
                    Y: 20.0,
                    Width: 40.0,
                    Height: 20.0,
                },
                action: HitAction::Command(PREVIOUS_ID),
            },
        ];
        assert_eq!(hit_test(&hits, 30.0, 25.0), Some(1));
        assert_eq!(hit_test(&hits, 90.0, 45.0), Some(0));
        assert_eq!(hit_test(&hits, 2.0, 2.0), None);
    }

    #[test]
    fn scrolled_content_clip_does_not_overlap_tabs() {
        let mut c = DrawCtx {
            scale: 1.0,
            ox: 14.0,
            oy: 14.0,
            clip_y: None,
            hits: Vec::new(),
            hovered: None,
            pressed: None,
        };
        c.push_hit(
            17.0,
            103.0,
            110.0,
            26.0,
            HitAction::SelectTab(PopupTab::Main),
        );
        c.clip_y = Some((142.0, 416.0));
        // A scrolled row behind the upper navigation (100..136) is outside the content clip.
        c.push_hit(
            14.0,
            100.0,
            344.0,
            36.0,
            HitAction::Command(SYNCED_LYRICS_ID),
        );
        // A partially visible top row (125..161) only accepts clicks at y >= 142.
        c.push_hit(
            14.0,
            125.0,
            344.0,
            36.0,
            HitAction::Command(LYRICS_TRANSLATION_ID),
        );
        c.clip_y = None;

        assert_eq!(hit_test(&c.hits, 50.0, 115.0), Some(0));
        assert_eq!(c.hits.len(), 2);
        assert_eq!(hit_test(&c.hits, 50.0, 136.0), None);
        assert_eq!(hit_test(&c.hits, 50.0, 150.0), Some(1));
    }
}
