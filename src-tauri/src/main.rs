#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(windows)]
fn set_windows_app_identity() {
    use windows::core::w;
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;

    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(w!("app.ytmusic.desktop"));
    }
}

#[cfg(not(windows))]
fn set_windows_app_identity() {}

// A direct .exe launch (including login startup) should share the package
// identity and process group with launches through the Start menu.
#[cfg(windows)]
fn activate_installed_player() -> bool {
    use windows::core::{w, HSTRING};
    use windows::Win32::{
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_LOCAL_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{ApplicationActivationManager, IApplicationActivationManager, AO_NOERRORUI},
    };
    if yt_music_tauri_lib::is_packaged()
        || !std::env::current_exe().is_ok_and(|p| {
            p.with_file_name("AppxManifest.xml").is_file()
                || p == std::path::Path::new(r"D:\yt-music-tauri-fixed.exe")
        })
        || std::env::args().any(|a| a == "--package-activation")
    {
        return false;
    }
    let flags = if std::env::args().any(|a| a == "--minimized") {
        "--package-activation --minimized"
    } else {
        "--package-activation"
    };
    unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return false;
        }
        let result = CoCreateInstance::<_, IApplicationActivationManager>(
            &ApplicationActivationManager,
            None,
            CLSCTX_LOCAL_SERVER,
        )
        .and_then(|manager| {
            manager.ActivateApplication(
                w!("Liebe.YtmLiquid_g88ve4ek22x6g!Player"),
                &HSTRING::from(flags),
                AO_NOERRORUI,
            )
        });
        CoUninitialize();
        result.is_ok()
    }
}

fn main() {
    #[cfg(windows)]
    if activate_installed_player() {
        return;
    }
    let mut args = format!(
        "--autoplay-policy=no-user-gesture-required --user-agent=\"{}\"",
        yt_music_tauri_lib::DESKTOP_USER_AGENT
    );
    if let Ok(extra) = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        args.push(' ');
        args.push_str(&extra);
    }
    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
    if !yt_music_tauri_lib::is_packaged() {
        set_windows_app_identity();
    }
    yt_music_tauri_lib::run();
}
