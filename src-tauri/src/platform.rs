#[cfg(windows)]
use webview2_com::{
    Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Settings4, ICoreWebView2Settings5, ICoreWebView2Settings6, ICoreWebView2_19,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        COREWEBVIEW2_PROCESS_FAILED_KIND,
        COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    },
    ProcessFailedEventHandler,
};

#[cfg(windows)]
use windows::{
    core::{Interface, GUID, HSTRING, PCWSTR},
    Win32::{
        Foundation::{CloseHandle, HANDLE, PROPERTYKEY, RECT},
        System::{
            Com::{
                CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
                StructuredStorage::PROPVARIANT, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            },
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{
                AttachThreadInput, GetCurrentProcess, GetCurrentProcessId, GetCurrentThreadId,
                OpenProcess, ProcessPowerThrottling, SetPriorityClass, SetProcessInformation,
                BELOW_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
                PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
                PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, PROCESS_POWER_THROTTLING_STATE,
                PROCESS_QUERY_INFORMATION, PROCESS_SET_INFORMATION,
            },
        },
        UI::{
            Shell::{
                IShellLinkW,
                PropertiesSystem::{
                    IPropertyStore, PSCoerceToCanonicalValue, SHGetPropertyStoreForWindow,
                },
                ShellExecuteW, ShellLink,
            },
            WindowsAndMessaging::{
                AllowSetForegroundWindow, BringWindowToTop, GetForegroundWindow, GetWindowRect,
                GetWindowThreadProcessId, IsIconic, MessageBoxW, SetForegroundWindow, SetWindowPos,
                ShowWindow, ASFW_ANY, HWND_TOP, IDYES, MB_ICONERROR, MB_ICONINFORMATION,
                MB_ICONQUESTION, MB_OK, MB_YESNO, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
                SW_RESTORE, SW_SHOW, SW_SHOWNORMAL,
            },
        },
    },
};

#[cfg(windows)]
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const APP_NAME: &str = "YouTube Music";
const APP_USER_MODEL_ID: &str = "app.ytmusic.desktop";
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

#[cfg(windows)]
pub fn open_url(url: &str) -> bool {
    if !url.starts_with("https://")
        && !url.starts_with("http://127.0.0.1:")
        && !url.starts_with("http://localhost:")
    {
        return false;
    }

    let operation = HSTRING::from("open");
    let target = HSTRING::from(url);
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(operation.as_ptr()),
            PCWSTR(target.as_ptr()),
            None,
            None,
            SW_SHOWNORMAL,
        )
    };

    result.0 as isize > 32
}

#[cfg(not(windows))]
pub fn open_url(_url: &str) -> bool {
    false
}

#[cfg(windows)]
pub fn info(title: &str, message: &str) {
    message_box(title, message, MB_OK | MB_ICONINFORMATION);
}

#[cfg(not(windows))]
pub fn info(_title: &str, _message: &str) {}

#[cfg(windows)]
pub fn error(title: &str, message: &str) {
    message_box(title, message, MB_OK | MB_ICONERROR);
}

#[cfg(not(windows))]
pub fn error(_title: &str, _message: &str) {}

#[cfg(windows)]
pub fn confirm(title: &str, message: &str) -> bool {
    message_box(title, message, MB_YESNO | MB_ICONQUESTION) == IDYES.0
}

#[cfg(not(windows))]
pub fn confirm(_title: &str, _message: &str) -> bool {
    false
}

#[cfg(windows)]
fn message_box(
    title: &str,
    message: &str,
    style: windows::Win32::UI::WindowsAndMessaging::MESSAGEBOX_STYLE,
) -> i32 {
    let title = HSTRING::from(title);
    let message = HSTRING::from(message);

    unsafe {
        MessageBoxW(
            None,
            PCWSTR(message.as_ptr()),
            PCWSTR(title.as_ptr()),
            style,
        )
        .0
    }
}

#[cfg(windows)]
pub fn startup_enabled() -> bool {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(RUN_KEY)
        .ok()
        .and_then(|key| key.get_value::<String, _>(APP_NAME).ok())
        .is_some()
}

#[cfg(not(windows))]
pub fn startup_enabled() -> bool {
    false
}

#[cfg(windows)]
pub fn set_startup_enabled(enabled: bool, minimized: bool) -> std::io::Result<()> {
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN_KEY)?;

    if enabled {
        let executable = std::env::current_exe()?;
        let minimized = if minimized { " --minimized" } else { "" };
        key.set_value(
            APP_NAME,
            &format!("\"{}\"{minimized}", executable.display()),
        )
    } else {
        match key.delete_value(APP_NAME) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        }
    }
}

#[cfg(windows)]
struct ComApartmentGuard(bool);

#[cfg(windows)]
impl Drop for ComApartmentGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe {
                CoUninitialize();
            }
        }
    }
}

#[cfg(windows)]
fn app_user_model_id_property_key() -> PROPERTYKEY {
    PROPERTYKEY {
        fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
        pid: 5,
    }
}

#[cfg(windows)]
fn write_app_user_model_id(store: &IPropertyStore) -> windows::core::Result<()> {
    let property_key = app_user_model_id_property_key();
    let mut value = PROPVARIANT::from(APP_USER_MODEL_ID);

    unsafe {
        PSCoerceToCanonicalValue(&property_key, &mut value)?;
        store.SetValue(&property_key, &value)?;
        store.Commit()
    }
}

#[cfg(windows)]
fn register_friendly_application_name(classes: &RegKey, executable: &std::path::Path) {
    let Some(file_name) = executable.file_name().and_then(|name| name.to_str()) else {
        return;
    };
    if let Ok((app_key, _)) =
        classes.create_subkey(format!(r"Software\Classes\Applications\{file_name}"))
    {
        let _ = app_key.set_value("FriendlyAppName", &APP_NAME);
    }
}

#[cfg(windows)]
fn register_start_menu_shortcut(executable: &std::path::Path) -> Result<(), String> {
    let Some(appdata) = std::env::var_os("APPDATA") else {
        return Ok(());
    };
    let programs_dir = std::path::PathBuf::from(appdata)
        .join("Microsoft")
        .join("Windows")
        .join("Start Menu")
        .join("Programs");
    std::fs::create_dir_all(&programs_dir).map_err(|error| error.to_string())?;

    let shortcut_path = programs_dir.join(format!("{APP_NAME}.lnk"));
    let exe_str = executable.to_string_lossy();
    let exe_h = HSTRING::from(exe_str.as_ref());
    let desc_h = HSTRING::from(APP_NAME);
    let shortcut_h = HSTRING::from(shortcut_path.to_string_lossy().as_ref());

    unsafe {
        let _com = ComApartmentGuard(CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok());
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
            .map_err(|error| error.to_string())?;
        link.SetPath(PCWSTR(exe_h.as_ptr()))
            .map_err(|error| error.to_string())?;
        link.SetIconLocation(PCWSTR(exe_h.as_ptr()), 0)
            .map_err(|error| error.to_string())?;
        link.SetDescription(PCWSTR(desc_h.as_ptr()))
            .map_err(|error| error.to_string())?;
        if let Some(parent) = executable.parent() {
            let work_h = HSTRING::from(parent.to_string_lossy().as_ref());
            let _ = link.SetWorkingDirectory(PCWSTR(work_h.as_ptr()));
        }

        let store: IPropertyStore = link.cast().map_err(|error| error.to_string())?;
        write_app_user_model_id(&store).map_err(|error| error.to_string())?;

        let persist: IPersistFile = link.cast().map_err(|error| error.to_string())?;
        persist
            .Save(PCWSTR(shortcut_h.as_ptr()), true)
            .map_err(|error| error.to_string())
    }
}

#[cfg(windows)]
pub fn register_app_identity() -> std::io::Result<()> {
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    let key_path = format!(r"Software\Classes\AppUserModelId\{APP_USER_MODEL_ID}");
    let (key, _) = classes.create_subkey(key_path)?;
    let executable = std::env::current_exe()?;

    key.set_value("DisplayName", &APP_NAME)?;
    let registered_icon = key
        .get_value::<String, _>("IconUri")
        .ok()
        .filter(|path| std::path::Path::new(path).is_file());
    if registered_icon.is_none() {
        key.set_value("IconUri", &executable.to_string_lossy().as_ref())?;
    }
    key.set_value("ShowInSettings", &1_u32)?;

    register_friendly_application_name(&classes, &executable);
    let _ = register_start_menu_shortcut(&executable);
    Ok(())
}

#[cfg(windows)]
pub fn set_window_app_identity(window: &tauri::WebviewWindow) -> Result<(), String> {
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;

    unsafe {
        let store: IPropertyStore =
            SHGetPropertyStoreForWindow(hwnd).map_err(|error| error.to_string())?;
        write_app_user_model_id(&store).map_err(|error| error.to_string())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u8)]
pub enum EfficiencyLevel {
    Normal = 0,
    BackgroundPlaying = 1,
    BackgroundIdle = 2,
}

impl EfficiencyLevel {
    fn from_u8(value: u8) -> Self {
        match value {
            1 => Self::BackgroundPlaying,
            2 => Self::BackgroundIdle,
            _ => Self::Normal,
        }
    }
}

static MEMORY_LOW_STATE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[cfg(windows)]
static BACKGROUND_EFFICIENCY_LEVEL: std::sync::atomic::AtomicU8 =
    std::sync::atomic::AtomicU8::new(EfficiencyLevel::Normal as u8);
#[cfg(windows)]
static BACKGROUND_EFFICIENCY_EPOCH: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
#[cfg(windows)]
pub fn set_webview_visible(webview: &tauri::webview::PlatformWebview, visible: bool) {
    unsafe {
        let controller = webview.controller();
        let mut current = windows::core::BOOL::default();
        if controller.IsVisible(&mut current).is_ok() && current.as_bool() == visible {
            return;
        }
        let _ = controller.SetIsVisible(visible);
    }
}

#[cfg(windows)]
pub fn configure_webview_performance(webview: &tauri::webview::PlatformWebview) {
    unsafe {
        let Ok(core_webview) = webview.controller().CoreWebView2() else {
            return;
        };
        let Ok(settings) = core_webview.Settings() else {
            return;
        };
        let _ = settings.SetIsStatusBarEnabled(false);
        let _ = settings.SetIsZoomControlEnabled(false);
        if let Ok(settings4) = settings.cast::<ICoreWebView2Settings4>() {
            let _ = settings4.SetIsGeneralAutofillEnabled(false);
        }
        if let Ok(settings5) = settings.cast::<ICoreWebView2Settings5>() {
            let _ = settings5.SetIsPinchZoomEnabled(false);
        }
        if let Ok(settings6) = settings.cast::<ICoreWebView2Settings6>() {
            let _ = settings6.SetIsSwipeNavigationEnabled(false);
        }
    }
}

#[cfg(windows)]
pub fn set_memory_usage_low(webview: &tauri::webview::PlatformWebview, low: bool) {
    if MEMORY_LOW_STATE.load(std::sync::atomic::Ordering::Acquire) == low {
        return;
    }
    unsafe {
        let Ok(core_webview) = webview.controller().CoreWebView2() else {
            return;
        };
        if let Ok(wv19) = core_webview.cast::<ICoreWebView2_19>() {
            let level = if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            if wv19.SetMemoryUsageTargetLevel(level).is_ok() {
                MEMORY_LOW_STATE.store(low, std::sync::atomic::Ordering::Release);
            }
        }
    }
}

#[cfg(windows)]
pub fn install_process_recovery(webview: tauri::webview::PlatformWebview) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static LAST_RELOAD_SECS: AtomicU64 = AtomicU64::new(0);

    unsafe {
        let Ok(core_webview) = webview.controller().CoreWebView2() else {
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            if args.ProcessFailedKind(&mut kind).is_ok()
                && (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                    || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED)
            {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs();
                let prev = LAST_RELOAD_SECS.load(Ordering::Relaxed);
                if now.saturating_sub(prev) >= 15
                    && LAST_RELOAD_SECS
                        .compare_exchange(prev, now, Ordering::SeqCst, Ordering::Relaxed)
                        .is_ok()
                {
                    if let Some(wv) = sender {
                        let _ = wv.Reload();
                    }
                }
            }
            Ok(())
        }));
        let mut token = 0;
        let _ = core_webview.add_ProcessFailed(&handler, &mut token);
    }
}

// Restrict both accounting and priority changes to this WebView2 tree.
// A browser started by an external link must keep its own policy.
#[cfg(windows)]
pub(crate) fn player_pids() -> Option<Vec<u32>> {
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut pairs = Vec::new();
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut ok = Process32FirstW(snapshot, &mut entry).is_ok();
        let started = ok;
        while ok {
            let end = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            if end == "msedgewebview2.exe".len()
                && String::from_utf16_lossy(&entry.szExeFile[..end])
                    .eq_ignore_ascii_case("msedgewebview2.exe")
            {
                pairs.push((entry.th32ParentProcessID, entry.th32ProcessID));
            }
            ok = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
        started.then(|| collect_process_tree_pids(GetCurrentProcessId(), &pairs))
    }
}

#[cfg(windows)]
unsafe fn for_each_process_tree_handle(
    desired_access: windows::Win32::System::Threading::PROCESS_ACCESS_RIGHTS,
    mut apply: impl FnMut(HANDLE),
) {
    apply(GetCurrentProcess());
    if let Some(pids) = player_pids() {
        for &pid in pids.iter().skip(1) {
            if let Ok(handle) = OpenProcess(desired_access, false, pid) {
                apply(handle);
                let _ = CloseHandle(handle);
            }
        }
    }
}

fn collect_process_tree_pids(root_pid: u32, pairs: &[(u32, u32)]) -> Vec<u32> {
    let mut tree_pids: Vec<u32> = Vec::with_capacity(16);
    tree_pids.push(root_pid);
    let mut idx = 0;
    while idx < tree_pids.len() {
        let parent = tree_pids[idx];
        for &(ppid, pid) in pairs {
            if ppid == parent && !tree_pids.contains(&pid) {
                tree_pids.push(pid);
            }
        }
        idx += 1;
    }
    tree_pids
}

fn apply_efficiency_level_transition(
    level: EfficiencyLevel,
    expected_epoch: Option<u64>,
    epoch: &std::sync::atomic::AtomicU64,
    state: &std::sync::atomic::AtomicU8,
    apply: impl FnOnce(EfficiencyLevel),
) -> bool {
    use std::sync::atomic::Ordering;

    if let Some(expected) = expected_epoch {
        if epoch.load(Ordering::Acquire) != expected {
            return false;
        }
    } else {
        epoch.fetch_add(1, Ordering::AcqRel);
    }

    if EfficiencyLevel::from_u8(state.load(Ordering::Acquire)) == level {
        return false;
    }

    apply(level);
    state.store(level as u8, Ordering::Release);
    true
}

#[cfg(windows)]
fn apply_efficiency_level(level: EfficiencyLevel, expected_epoch: Option<u64>) {
    apply_efficiency_level_transition(
        level,
        expected_epoch,
        &BACKGROUND_EFFICIENCY_EPOCH,
        &BACKGROUND_EFFICIENCY_LEVEL,
        |next_level| {
            let priority = match next_level {
                EfficiencyLevel::Normal | EfficiencyLevel::BackgroundPlaying => {
                    NORMAL_PRIORITY_CLASS
                }
                EfficiencyLevel::BackgroundIdle => BELOW_NORMAL_PRIORITY_CLASS,
            };
            let power_flags = PROCESS_POWER_THROTTLING_EXECUTION_SPEED
                | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION;
            let throttling = PROCESS_POWER_THROTTLING_STATE {
                Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
                ControlMask: power_flags,
                StateMask: if next_level == EfficiencyLevel::BackgroundIdle {
                    power_flags
                } else {
                    0
                },
            };
            unsafe {
                for_each_process_tree_handle(
                    PROCESS_SET_INFORMATION | PROCESS_QUERY_INFORMATION,
                    |handle| {
                        let _ = SetPriorityClass(handle, priority);
                        let _ = SetProcessInformation(
                            handle,
                            ProcessPowerThrottling,
                            (&raw const throttling).cast(),
                            std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
                        );
                    },
                );
            }
        },
    );
}

#[cfg(windows)]
pub fn request_efficiency(app: &tauri::AppHandle, level: EfficiencyLevel) {
    use std::sync::{atomic::Ordering, mpsc, OnceLock};
    use std::time::Duration;
    use tauri::Manager;

    // One worker owns process enumeration. Bursts of focus/resize events
    // collapse to the last request without blocking the window thread.
    type Request = (tauri::AppHandle, EfficiencyLevel, u64);
    static WORKER: OnceLock<mpsc::Sender<Request>> = OnceLock::new();
    let sender = WORKER.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<Request>();
        std::thread::spawn(move || {
            let mut next = rx.recv().ok();
            while let Some(mut request) = next.take() {
                while let Ok(newer) = rx.try_recv() {
                    request = newer;
                }
                let (app, level, epoch) = request;
                apply_efficiency_level(level, Some(epoch));
                if level == EfficiencyLevel::BackgroundIdle {
                    // WebView2 can reclaim a long-idle page. Keep recent frames
                    // resident across quick switches and never evict audio buffers.
                    match rx.recv_timeout(Duration::from_secs(45)) {
                        Ok(newer) => {
                            next = Some(newer);
                            continue;
                        }
                        Err(mpsc::RecvTimeoutError::Disconnected) => break,
                        Err(mpsc::RecvTimeoutError::Timeout) => {}
                    }
                    let handle = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        if BACKGROUND_EFFICIENCY_EPOCH.load(Ordering::Acquire) != epoch {
                            return;
                        }
                        if let Some(window) = handle.get_webview_window("main") {
                            let hidden = !window.is_visible().unwrap_or(true)
                                || window.is_minimized().unwrap_or(false);
                            let playing = crate::controls::current_track(&handle)
                                .is_some_and(|track| track.playing);
                            if hidden && !playing {
                                let _ = window.with_webview(|wv| set_memory_usage_low(&wv, true));
                            }
                        }
                    });
                }
                next = rx.recv().ok();
            }
        });
        tx
    });

    let epoch = BACKGROUND_EFFICIENCY_EPOCH.fetch_add(1, Ordering::AcqRel) + 1;
    if level != EfficiencyLevel::BackgroundIdle && MEMORY_LOW_STATE.load(Ordering::Acquire) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.with_webview(|wv| set_memory_usage_low(&wv, false));
        }
    }
    let _ = sender.send((app.clone(), level, epoch));
}

#[cfg(windows)]
pub fn allow_foreground_any() {
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

#[cfg(windows)]
pub fn force_show_window(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    unsafe {
        let cmd = if IsIconic(hwnd).as_bool() {
            SW_RESTORE
        } else {
            SW_SHOW
        };
        let _ = ShowWindow(hwnd, cmd);

        // Recover if minimized state ever saved off-screen coordinates (e.g. -32000).
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_ok() && (rect.left < -10000 || rect.top < -10000) {
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOP),
                120,
                80,
                0,
                0,
                SWP_NOSIZE | SWP_SHOWWINDOW,
            );
        } else {
            let _ = SetWindowPos(
                hwnd,
                Some(HWND_TOP),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
            );
        }

        let fg = GetForegroundWindow();
        if !fg.is_invalid() && fg != hwnd {
            let fg_tid = GetWindowThreadProcessId(fg, None);
            let cur_tid = GetCurrentThreadId();
            if fg_tid != 0 && fg_tid != cur_tid {
                let attached = AttachThreadInput(cur_tid, fg_tid, true).as_bool();
                let _ = SetForegroundWindow(hwnd);
                let _ = BringWindowToTop(hwnd);
                if attached {
                    let _ = AttachThreadInput(cur_tid, fg_tid, false);
                }
                return;
            }
        }

        let _ = SetForegroundWindow(hwnd);
        let _ = BringWindowToTop(hwnd);
    }
}

#[cfg(not(windows))]
pub fn allow_foreground_any() {}

#[cfg(not(windows))]
pub fn force_show_window(_window: &tauri::WebviewWindow) {}

#[cfg(not(windows))]
pub fn request_efficiency(_app: &tauri::AppHandle, _level: EfficiencyLevel) {}

#[cfg(not(windows))]
pub fn configure_webview_performance(_webview: &tauri::webview::PlatformWebview) {}

#[cfg(not(windows))]
pub fn install_process_recovery(_webview: tauri::webview::PlatformWebview) {}

#[cfg(not(windows))]
pub fn set_webview_visible(_webview: &tauri::webview::PlatformWebview, _visible: bool) {}

#[cfg(not(windows))]
pub fn set_memory_usage_low(_webview: &tauri::webview::PlatformWebview, _low: bool) {}

#[cfg(not(windows))]
pub fn register_app_identity() -> std::io::Result<()> {
    Ok(())
}

#[cfg(not(windows))]
pub fn set_window_app_identity(_window: &tauri::WebviewWindow) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub fn set_startup_enabled(_enabled: bool, _minimized: bool) -> std::io::Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{apply_efficiency_level_transition, collect_process_tree_pids, EfficiencyLevel};
    use std::sync::atomic::{AtomicU64, AtomicU8};

    #[test]
    fn collects_process_tree_descendants_without_cycles() {
        let pairs = [(1, 10), (10, 20), (10, 30), (20, 40), (40, 10), (99, 100)];
        assert_eq!(collect_process_tree_pids(10, &pairs), vec![10, 20, 30, 40]);
    }

    #[test]
    fn sync_efficiency_invalidates_stale_async_throttles() {
        let epoch = AtomicU64::new(0);
        let state = AtomicU8::new(EfficiencyLevel::Normal as u8);
        let stale_epoch = epoch.fetch_add(1, std::sync::atomic::Ordering::AcqRel) + 1;

        // Window restores synchronously before async background task runs.
        assert!(!apply_efficiency_level_transition(
            EfficiencyLevel::Normal,
            None,
            &epoch,
            &state,
            |_| unreachable!("already at Normal")
        ));

        // Stale async request must abort and leave priority Normal.
        let mut applied = Vec::new();
        assert!(!apply_efficiency_level_transition(
            EfficiencyLevel::BackgroundIdle,
            Some(stale_epoch),
            &epoch,
            &state,
            |value| applied.push(value)
        ));
        assert!(applied.is_empty());
        assert_eq!(
            state.load(std::sync::atomic::Ordering::Acquire),
            EfficiencyLevel::Normal as u8
        );

        // Valid async transitions cleanly promote through BackgroundPlaying -> BackgroundIdle -> Normal.
        let playing_epoch = epoch.fetch_add(1, std::sync::atomic::Ordering::AcqRel) + 1;
        assert!(apply_efficiency_level_transition(
            EfficiencyLevel::BackgroundPlaying,
            Some(playing_epoch),
            &epoch,
            &state,
            |value| applied.push(value)
        ));
        let idle_epoch = epoch.fetch_add(1, std::sync::atomic::Ordering::AcqRel) + 1;
        assert!(apply_efficiency_level_transition(
            EfficiencyLevel::BackgroundIdle,
            Some(idle_epoch),
            &epoch,
            &state,
            |value| applied.push(value)
        ));
        assert!(apply_efficiency_level_transition(
            EfficiencyLevel::Normal,
            None,
            &epoch,
            &state,
            |value| applied.push(value)
        ));
        assert_eq!(
            applied,
            vec![
                EfficiencyLevel::BackgroundPlaying,
                EfficiencyLevel::BackgroundIdle,
                EfficiencyLevel::Normal,
            ]
        );
    }
}
