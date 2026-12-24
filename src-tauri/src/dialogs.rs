use crate::controls;
use std::cell::RefCell;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::{
    take_pwstr, Microsoft::Web::WebView2::Win32::*, ScriptDialogOpeningEventHandler,
};
use windows::core::{HSTRING, PWSTR};

// WebView2's deferrals must be completed on the original UI thread.
type Reply = Box<dyn FnOnce(&str, &str)>;
thread_local! {
    static PENDING: RefCell<Option<(String, Reply)>> = const { RefCell::new(None) };
}

pub fn finish(app: &AppHandle, label: &str, action: &str, text: &str) {
    let reply = PENDING.with(|slot| {
        let mut pending = slot.borrow_mut();
        if pending.as_ref().is_some_and(|(id, _)| id == label) {
            pending.take()
        } else {
            None
        }
    });
    if let Some((_, done)) = reply {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.set_enabled(true);
            let _ = main.set_focus();
        }
        done(action, text);
    }
}

#[tauri::command]
pub fn liquid_reply(window: WebviewWindow, action: String, text: String) {
    if !window.label().starts_with("liquid-dialog-") {
        return;
    }
    let app = window.app_handle().clone();
    let _ = app.clone().run_on_main_thread(move || {
        finish(&app, window.label(), &action, &text);
        let _ = window.destroy();
    });
}

fn show(app: &AppHandle, kind: &'static str, title: &str, message: &str, value: &str, done: Reply) {
    if PENDING.with(|s| s.borrow().is_some()) {
        done("cancel", "");
        return;
    }
    let Some(main) = app.get_webview_window("main") else {
        done("cancel", "");
        return;
    };
    let id = format!("liquid-dialog-{}", rand::random::<u64>());
    PENDING.with(|s| *s.borrow_mut() = Some((id.clone(), done)));
    let color = controls::current_theme_palette(app).map(|c| c.primary);
    let config = serde_json::json!({"kind":kind, "title":title, "message":message,
        "value":value, "color":color});
    let app = app.clone();
    std::thread::spawn(move || {
        // Creating another WebView synchronously in the COM callback deadlocks.
        let created = WebviewWindowBuilder::new(&app, &id, WebviewUrl::App("dialog.html".into()))
            .additional_browser_args(crate::ADDITIONAL_BROWSER_ARGS)
            .title("YouTube Music · Liquid")
            .decorations(false)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .skip_taskbar(true)
            .visible(false)
            .shadow(true)
            .inner_size(
                426.,
                if matches!(kind, "login" | "reload" | "leave") {
                    228.
                } else {
                    260.
                },
            )
            .initialization_script(format!("window.liquidData = {config};"))
            .on_navigation(|url| {
                url.as_str() == "about:blank"
                    || (matches!(url.host_str(), Some("tauri.localhost"))
                        && matches!(url.scheme(), "tauri" | "http" | "https")
                        && url.path() == "/dialog.html")
            })
            .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
            .owner(&main)
            .and_then(|builder| builder.build());
        match created {
            Ok(dialog) => {
                if let (Ok(pos), Ok(outer), Ok(size)) = (
                    main.outer_position(),
                    main.outer_size(),
                    dialog.outer_size(),
                ) {
                    let _ = dialog.set_position(tauri::PhysicalPosition::new(
                        pos.x + (outer.width as i32 - size.width as i32) / 2,
                        pos.y + (outer.height as i32 - size.height as i32) / 2,
                    ));
                }
                let _ = main.set_enabled(false);
                if dialog.show().is_err() {
                    let _ = dialog.destroy();
                } else {
                    let _ = dialog.set_focus();
                }
            }
            Err(_) => {
                let _ = app
                    .clone()
                    .run_on_main_thread(move || finish(&app, &id, "cancel", ""));
            }
        }
    });
}

pub fn info(app: &AppHandle, title: &str, message: &str) {
    let (app, title, msg) = (app.clone(), title.to_owned(), message.to_owned());
    let _ = app
        .clone()
        .run_on_main_thread(move || show(&app, "alert", &title, &msg, "", Box::new(|_, _| {})));
}

pub fn confirm(app: &AppHandle, title: &str, message: &str, yes: impl FnOnce() + Send + 'static) {
    let (app, title, msg) = (app.clone(), title.to_owned(), message.to_owned());
    let _ = app.clone().run_on_main_thread(move || {
        show(
            &app,
            "reset",
            &title,
            &msg,
            "",
            Box::new(move |a, _| {
                if a == "ok" {
                    yes()
                }
            }),
        )
    });
}

pub fn install(app: AppHandle, webview: &tauri::webview::PlatformWebview) {
    unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        let Ok(settings) = core.Settings() else {
            return;
        };
        let handler = ScriptDialogOpeningEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_SCRIPT_DIALOG_KIND::default();
            args.Kind(&mut kind)?;
            let mut p = PWSTR::null();
            args.Uri(&mut p)?;
            let source = Url::parse(&take_pwstr(p))
                .ok()
                .and_then(|u| u.host_str().map(str::to_owned))
                .unwrap_or_else(|| "YouTube Music".into());
            let (mode, title, body) = if kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_BEFOREUNLOAD {
                (
                    "leave",
                    "Покинуть страницу?".to_owned(),
                    "Несохранённые изменения могут пропасть.".to_owned(),
                )
            } else {
                let mut msg = PWSTR::null();
                args.Message(&mut msg)?;
                let mode = if kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_PROMPT {
                    "prompt"
                } else if kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_CONFIRM {
                    "confirm"
                } else {
                    "alert"
                };
                let body: String = take_pwstr(msg).chars().take(3000).collect();
                if mode == "confirm"
                    && source == "music.youtube.com"
                    && body == "Несохранённый текст может пропасть."
                {
                    ("reload", "Обновить плеер?".to_owned(), body)
                } else if mode == "confirm"
                    && source == "music.youtube.com"
                    && matches!(
                        body.as_str(),
                        "Чтобы оставить комментарий, войдите в YouTube Music."
                            | "Страница входа Google откроется в этом окне."
                    )
                {
                    ("login", "Войти в аккаунт?".to_owned(), body)
                } else {
                    (mode, source, body)
                }
            };
            let value = if mode == "prompt" {
                let mut v = PWSTR::null();
                args.DefaultText(&mut v)?;
                take_pwstr(v)
            } else {
                String::new()
            };
            let wait = args.GetDeferral()?;
            show(
                &app,
                mode,
                &title,
                &body,
                &value,
                Box::new(move |answer, text| {
                    if answer == "ok" {
                        if mode == "login" {
                            approve_sign_in_once();
                        }
                        if mode == "prompt" {
                            let _ = args.SetResultText(&HSTRING::from(text));
                        }
                        let _ = args.Accept();
                    }
                    let _ = wait.Complete();
                }),
            );
            Ok(())
        }));
        let mut token = 0;
        if core.add_ScriptDialogOpening(&handler, &mut token).is_ok() {
            let _ = settings.SetAreDefaultScriptDialogsEnabled(false);
        }
    }
}

pub fn sign_in_url(u: &Url) -> bool {
    if u.scheme() != "https" || u.port().is_some() || crate::url_policy::is_auth_recovery_url(u) {
        return false;
    }
    let path = u.path().trim_end_matches('/');
    match u.host_str() {
        Some("music.youtube.com" | "www.youtube.com" | "youtube.com") => path == "/signin",
        Some("accounts.google.com") => {
            !u.path().contains("signin_passive")
                && !u
                    .query_pairs()
                    .any(|(k, v)| (k == "passive" && v == "true") || k == "prompt" && v == "none")
                && (matches!(path, "/ServiceLogin" | "/AccountChooser" | "/signin")
                    || path.starts_with("/v3/signin/")
                    || path.starts_with("/signin/"))
        }
        _ => false,
    }
}

// Only the main webview uses this gate. A sign-in redirect from a guest
// action is paused before the document (and playback) can be replaced.
thread_local! {
    static FROM_PLAYER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static APPROVED_LOGIN: std::cell::Cell<Option<std::time::Instant>> = const { std::cell::Cell::new(None) };
}

fn approve_sign_in_once() {
    APPROVED_LOGIN.set(Some(std::time::Instant::now()));
}

pub fn intercept_login(app: &AppHandle, url: &Url) -> bool {
    if !sign_in_url(url) {
        if crate::url_policy::is_youtube_music_url(url) {
            FROM_PLAYER.set(true);
        }
        return false;
    }
    if !FROM_PLAYER.get() {
        return false;
    }
    if APPROVED_LOGIN
        .take()
        .is_some_and(|t| t.elapsed().as_millis() < 1200)
    {
        FROM_PLAYER.set(false);
        return false;
    }
    let handle = app.clone();
    let target = url.clone();
    show(
        app,
        "login",
        "Войти в аккаунт?",
        "Страница входа Google откроется в этом окне.",
        "",
        Box::new(move |action, _| {
            if action != "ok" {
                return;
            }
            if let Some(w) = handle.get_webview_window("main") {
                FROM_PLAYER.set(false);
                if w.navigate(target).is_err() {
                    FROM_PLAYER.set(true);
                }
            }
        }),
    );
    true
}
