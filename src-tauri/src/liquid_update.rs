//! Only signed, newer Windows x64 releases from this project's stable feed.
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::blocking::Client;
use ring::signature;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs, io::{Cursor, Read, Write}, path::{Path, PathBuf},
    sync::{Mutex, OnceLock}, time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const REPO: &str = "Liebezx/YouTube-Music-Liquid";
const LIMIT: u64 = 64 * 1024 * 1024;
const NOTICE_INTERVAL_MS: u64 = 7 * 24 * 60 * 60 * 1000;
// A notice uses only a recent successful check from the existing six-hour
// cadence. It never makes a request when a view is opened or focused.
const NOTICE_FRESH_MS: u64 = (6 * 60 * 60 + 60) * 1000;
const INVALID: &str = "Обновление не прошло проверку. Версия сохранена.";
const NETWORK: &str = "GitHub недоступен. Повторите проверку позже.";
const DISK: &str = "Не удалось записать обновление. Проверьте доступ к папке.";
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Serialize, Default)]
pub struct Status {
    latest: Option<String>,
    message: &'static str,
    busy: bool,
    available: bool,
    notice_candidate: bool,
    checking: bool,
    checked_at: Option<u64>,
    recent: bool,
    progress: Option<u8>,
    pub ready: bool,
    revision: u64,
    #[serde(skip)]
    last: Option<Instant>,
}

fn state() -> &'static Mutex<Status> {
    static STATE: OnceLock<Mutex<Status>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(Status::default()))
}

pub fn status() -> Status {
    state().lock().unwrap().clone()
}

fn change(app: &tauri::AppHandle, update: impl FnOnce(&mut Status)) {
    let snapshot = {
        let mut s = state().lock().unwrap();
        update(&mut s);
        s.revision += 1;
        s.clone()
    };
    publish(app, &snapshot);
}

fn publish(app: &tauri::AppHandle, snapshot: &Status) {
    if let Some(window) = app.get_webview_window("main") {
        if let Ok(json) = serde_json::to_string(&snapshot) {
            let _ = window.eval(format!(
                "if(location.origin==='https://music.youtube.com'&&window===window.top){{try{{window.__liquidVersion?.({json});}}catch{{}}try{{window.__liquidUpdateNoticeStatus?.({json});}}catch{{}}}}"
            ));
        }
    }
}

// Fail closed: a preview may download a verified archive, but must never install
// the production executable.
static PRODUCTION: OnceLock<bool> = OnceLock::new();
fn install_enabled() -> bool { PRODUCTION.get() == Some(&true) }

pub fn start(app: tauri::AppHandle) {
    let _ = PRODUCTION.set(app.config().identifier == "app.ytmusic.desktop");
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(8));
        loop {
            request(&app);
            std::thread::sleep(Duration::from_secs(6 * 3600));
        }
    });
}

impl Status {
    fn begin_check(&mut self) -> bool {
        if self.busy || self.ready || self.last.is_some_and(|t| t.elapsed() < Duration::from_secs(15)) {
            return false;
        }
        self.last = Some(Instant::now());
        self.available = false;
        self.notice_candidate = false;
        // Keep the last successfully checked release visible while refreshing it.
        self.checking = true;
        self.recent = false;
        self.busy = true;
        self.progress = None;
        self.message = "Проверка GitHub…";
        true
    }

    fn report_recent_check(&mut self) -> bool {
        if self.busy || self.ready || !self.last.is_some_and(|t| t.elapsed() < Duration::from_secs(15)) { return false; }
        // A cache hit acknowledges the explicit request by revision only.
        // Preserve the previous real outcome, availability and timestamp.
        // The person explicitly opened update checking, so do not follow it
        // with a redundant unsolicited notice of the same cached release.
        self.notice_candidate = false;
        self.recent = true;
        true
    }

    fn begin_download(&mut self, expected: &str) -> bool {
        if self.busy || self.ready || !self.available || self.latest.as_deref() != Some(expected) {
            return false;
        }
        self.available = false;
        self.notice_candidate = false;
        self.checking = false;
        self.recent = false;
        self.busy = true;
        self.progress = Some(0);
        self.message = "Подготовка загрузки…";
        true
    }
}

fn start_change(app: &tauri::AppHandle, transition: impl FnOnce(&mut Status) -> bool) -> bool {
    let snapshot = {
        let mut s = state().lock().unwrap();
        if !transition(&mut s) { return false; }
        s.revision += 1;
        s.clone()
    };
    publish(app, &snapshot);
    true
}

// Called at startup, periodically and by "Проверить". Reads release metadata only.
pub fn request(app: &tauri::AppHandle) { check(app, false); }

pub fn request_manual(app: &tauri::AppHandle) { check(app, true); }

fn checked_at() -> Option<u64> {
    SystemTime::now().duration_since(UNIX_EPOCH).ok()
        .and_then(|elapsed| u64::try_from(elapsed.as_millis()).ok())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoticeRequest {
    pub version: String,
    pub checked_at: u64,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum NoticeClaim {
    Show { version: String },
    NotDue,
    Retry,
}

fn notice_due(last_version: Option<&str>, last_at: Option<u64>, candidate: &Version, now: u64) -> bool {
    // A rollback or the same already-announced release is not another notice.
    if let Some(previous) = last_version {
        let Ok(previous) = stable(previous) else { return false; };
        if candidate <= &previous { return false; }
    }
    // A clock rollback cannot prematurely reopen the weekly gate.
    if let Some(last) = last_at {
        if now.checked_sub(last).map_or(true, |elapsed| elapsed < NOTICE_INTERVAL_MS) {
            return false;
        }
    }
    true
}

impl Status {
    fn notice_offer(&self, request: &NoticeRequest, installed: &Version, now: u64) -> Option<Version> {
        if self.busy || self.ready || !self.available || !self.notice_candidate {
            return None;
        }
        let checked_at = self.checked_at?;
        if checked_at != request.checked_at || now.checked_sub(checked_at)? > NOTICE_FRESH_MS {
            return None;
        }
        let latest = self.latest.as_deref()?;
        if latest != request.version.as_str() { return None; }
        let version = stable(latest).ok()?;
        (version > *installed).then_some(version)
    }
}

fn notice_window_visible(window: &tauri::WebviewWindow) -> bool {
    window.label() == "main"
        && window.is_visible().unwrap_or(false)
        && window.is_focused().unwrap_or(false)
        && !window.is_minimized().unwrap_or(true)
        && window.url().ok().is_some_and(|url| url.origin().ascii_serialization() == "https://music.youtube.com")
}

// Invoked only by the ready, focused main-page toast controller. The native
// claim revalidates the exact checked version, visibility and durable cooldown;
// it never fetches metadata or downloads an archive.
pub fn claim_notice(window: &tauri::WebviewWindow, settings: &crate::settings::SharedSettings, request: &NoticeRequest) -> NoticeClaim {
    if !notice_window_visible(window) { return NoticeClaim::Retry; }
    let (Ok(installed), Some(now)) = (stable(VERSION), checked_at()) else { return NoticeClaim::NotDue; };
    let Some(version) = status().notice_offer(request, &installed, now) else { return NoticeClaim::NotDue; };
    // Recheck foreground immediately before touching the durable history. The
    // frontend holds a returned grant until visible if focus changes in flight.
    if !notice_window_visible(window) { return NoticeClaim::Retry; }
    let version_text = version.to_string();
    let committed = crate::settings::update_if_persisted(settings, |value| {
        if !notice_due(value.last_notified_version.as_deref(), value.last_update_notice_at, &version, now) {
            return false;
        }
        value.last_notified_version = Some(version_text.clone());
        value.last_update_notice_at = Some(now);
        true
    });
    if committed {
        NoticeClaim::Show { version: version_text }
    } else {
        NoticeClaim::NotDue
    }
}

fn check(app: &tauri::AppHandle, manual: bool) {
    if !start_change(app, Status::begin_check) {
        // Startup and background checks respect the same throttle, but an explicit
        // attempt gets an honest response rather than a fictitious "checking" flash.
        if manual {
            start_change(app, Status::report_recent_check);
        }
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let result = (|| {
            let current = stable(VERSION)?;
            let release = latest(&client()?)?;
            let (v, asset) = inspect(&release, &current)?;
            Ok::<_, &'static str>((v, asset.is_some(), current))
        })();
        change(&app, |s| {
            s.busy = false;
            s.checking = false;
            match result {
                Ok((v, available, current)) => {
                    s.message = if available { "Доступна новая версия. Скачивать сейчас необязательно." }
                        else if v == current { "Установлена последняя версия." }
                        else { "Установленная версия новее релиза на GitHub." };
                    s.latest = Some(v.to_string());
                    s.checked_at = checked_at();
                    s.available = available;
                    // An explicit manual check already shows the result in settings.
                    // The small unsolicited notice is only for automatic discoveries.
                    s.notice_candidate = available && !manual;
                }
                Err(msg) => s.message = msg,
            }
        });
    });
}

// The version shown when the user clicked must still be available on the stable feed.
pub fn download(app: &tauri::AppHandle, expected: &str) -> Result<()> {
    if !start_change(app, |s| s.begin_download(expected)) {
        return Err("Список версий изменился. Проверьте обновления ещё раз.");
    }
    let app = app.clone();
    let expected = expected.to_owned();
    std::thread::spawn(move || {
        let result = fetch(&app, &expected);
        change(&app, |s| {
            s.busy = false;
            s.ready = result.is_ok() && install_enabled();
            s.progress = result.is_ok().then_some(100);
            s.message = match result {
                Ok(()) if s.ready => "Подпись проверена. Для установки перезапустите плеер.",
                Ok(()) => "ZIP скачан и проверен рядом с тестовым плеером. Установка в Preview отключена.",
                Err(msg) => { s.last = None; msg }
            };
        });
    });
    Ok(())
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
}

fn stable(tag: &str) -> Result<Version> {
    let v = Version::parse(tag.strip_prefix('v').unwrap_or(tag)).map_err(|_| INVALID)?;
    if !v.pre.is_empty() || !v.build.is_empty() || tag.len() > 40 {
        return Err(INVALID);
    }
    Ok(v)
}

fn pending(exe: &Path) -> PathBuf {
    exe.with_extension("liquid-update.zip")
}

fn read_limited(input: impl Read, limit: u64) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    input.take(limit + 1).read_to_end(&mut bytes).map_err(|_| INVALID)?;
    if bytes.len() as u64 > limit { return Err(INVALID); }
    Ok(bytes)
}

fn client() -> Result<Client> {
    Client::builder().https_only(true)
        .user_agent(concat!("YouTube-Music-Liquid/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(120))
        .build().map_err(|_| NETWORK)
}

fn latest(client: &Client) -> Result<Release> {
    let response = client.get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .timeout(Duration::from_secs(15)).send().and_then(|r| r.error_for_status()).map_err(|_| NETWORK)?;
    let bytes = read_limited(response, 1024 * 1024)?;
    serde_json::from_slice(&bytes).map_err(|_| NETWORK)
}

fn inspect<'a>(release: &'a Release, current: &Version) -> Result<(Version, Option<&'a Asset>)> {
    if release.draft || release.prerelease { return Err(INVALID); }
    let v = stable(&release.tag_name)?;
    if &v <= current { return Ok((v, None)); }
    let name = format!("YouTube-Music-Liquid-v{v}-Windows-x64.zip");
    let asset = release.assets.iter().find(|a| a.name == name && (1..=LIMIT).contains(&a.size))
        .ok_or("Релиз ещё не содержит сборку Windows x64.")?;
    Ok((v, Some(asset)))
}

fn fetch(app: &tauri::AppHandle, expected: &str) -> Result<()> {
    let exe = std::env::current_exe().map_err(|_| DISK)?;
    let current = stable(VERSION)?;
    let client = client()?;
    let release = latest(&client)?;
    let (v, asset) = inspect(&release, &current)?;
    let changed = "Релиз изменился. Проверьте обновления ещё раз.";
    if v.to_string() != expected { return Err(changed); }
    let asset = asset.ok_or(changed)?;
    let name = &asset.name;
    change(app, |s| s.message = "Загрузка и проверка подписи…");
    let url = format!("https://github.com/{REPO}/releases/download/{}/{name}", release.tag_name);
    let body = client.get(url).send().and_then(|r| r.error_for_status()).map_err(|_| NETWORK)?;
    let mut body = body.take(asset.size + 1);
    let mut zip = Vec::with_capacity(asset.size as usize);
    let mut buf = [0u8; 65536];
    let mut last = 0;
    loop {
        let n=body.read(&mut buf).map_err(|_| NETWORK)?;
        if n==0 {break}
        zip.extend_from_slice(&buf[..n]);
        let percent = (100 * zip.len() as u64 / asset.size).min(100) as u8;
        if percent >= last + 4 {
            last=percent;
            change(app,|s| {s.progress=Some(percent);s.message="Загрузка обновления";});
        }
    }
    change(app,|s| {s.progress=None;s.message="Проверка подписи…";});
    if zip.len() as u64 != asset.size || asset.digest.as_ref().is_some_and(|d| *d != format!("sha256:{:x}", Sha256::digest(&zip))) {
        return Err(INVALID);
    }
    let (signed, _) = verify(&zip, &current)?;
    if signed != v { return Err(INVALID); }
    let file = write_temp(&exe, &zip)?;
    let target = if install_enabled() { pending(&exe) } else { exe.with_extension("preview-download.zip") };
    file.persist(target).map_err(|_| DISK)?;
    Ok(())
}

fn verify(bytes: &[u8], current: &Version) -> Result<(Version, Vec<u8>)> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| INVALID)?;
    let meta = read_limited(archive.by_name("liquid.sig").map_err(|_| INVALID)?, 1024)?;
    let (version, encoded) = std::str::from_utf8(&meta).map_err(|_| INVALID)?
        .trim().split_once('\n').ok_or(INVALID)?;
    let v = stable(version.trim())?;
    if v <= *current { return Err(INVALID); }
    let name = format!("YouTube Music Liquid v{v}.exe");
    let exe = read_limited(archive.by_name(&name).map_err(|_| INVALID)?, LIMIT)?;
    let key = STANDARD.decode(include_str!("release-public-key.txt").trim()).map_err(|_| INVALID)?;
    let sig = STANDARD.decode(encoded.trim()).map_err(|_| INVALID)?;
    let msg = format!("YouTube Music Liquid Windows x64\n{v}\n{:x}", Sha256::digest(&exe));
    signature::UnparsedPublicKey::new(&signature::RSA_PKCS1_2048_8192_SHA256, key)
        .verify(msg.as_bytes(), &sig).map_err(|_| INVALID)?;
    Ok((v, exe))
}

fn write_temp(target: &Path, data: &[u8]) -> Result<tempfile::NamedTempFile> {
    let mut f = tempfile::NamedTempFile::new_in(target.parent().ok_or(DISK)?).map_err(|_| DISK)?;
    f.write_all(data).map_err(|_| DISK)?;
    f.as_file().sync_all().map_err(|_| DISK)?;
    Ok(f)
}

// The mapped Windows image can be renamed but cannot be overwritten in place.
// Both files are on the same volume. Keep the last working image for rollback.
fn replace(exe: &Path, bytes: &[u8]) -> Result<()> {
    let next = write_temp(exe, bytes)?;
    let previous = exe.with_extension("liquid-previous");
    fs::rename(exe, &previous).map_err(|_| DISK)?;
    if next.persist_noclobber(exe).is_err() {
        fs::rename(previous, exe).map_err(|_| DISK)?;
        return Err(DISK);
    }
    Ok(())
}

fn install(exe: &Path, current: &Version, mirror: Option<&Path>) -> Result<()> {
    let staged = pending(exe);
    if !staged.is_file() { return Ok(()); }
    let zip = read_limited(fs::File::open(&staged).map_err(|_| DISK)?, LIMIT)?;
    // Never trust the staged file across process boundaries.
    let (_, bytes) = verify(&zip, current)?;
    let same = mirror.filter(|other| {
        if !other.is_file() || other.is_symlink() { return false; }
        let Ok(old) = fs::read(exe) else { return false };
        fs::metadata(other).is_ok_and(|m| m.len() == old.len() as u64)
            && fs::read(other).is_ok_and(|copy| copy == old)
    });
    replace(exe, &bytes)?;
    if let Some(other) = same {
        if let Ok(f) = write_temp(other, &bytes) {
            let _ = f.persist(other);
        }
    }
    let _ = fs::remove_file(staged);
    Ok(())
}

pub fn on_exit() {
    if !install_enabled() { return; }
    if let (Ok(exe), Ok(v)) = (std::env::current_exe(), stable(VERSION)) {
        if let Err(msg) = install(&exe, &v, None) {
            eprintln!("Liquid: {msg}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn update_notice_is_once_per_release_and_globally_weekly() {
        let v = stable("7.8.0").unwrap();
        let week = NOTICE_INTERVAL_MS;
        let first = 1_800_000_000_000_u64;
        assert!(notice_due(None, None, &v, first)); // new installation
        assert!(!notice_due(Some("7.8.0"), Some(first), &v, first + 5 * week));
        assert!(!notice_due(Some("7.9.0"), Some(first), &v, first + 5 * week)); // GitHub rollback
        assert!(!notice_due(Some("7.7.1"), Some(first), &v, first + week - 1));
        assert!(notice_due(Some("7.7.1"), Some(first), &v, first + week));
        assert!(!notice_due(Some("7.7.1"), Some(first), &v, first - 1)); // clock rollback
        assert!(!notice_due(None, Some(first), &v, first + 1)); // timestamp survives partial legacy state
        assert!(!notice_due(Some("invalid"), None, &v, first)); // inconsistent stored history, fail closed
    }

    #[test]
    fn notice_requires_current_successful_automatic_newer_release() {
        let installed = stable("7.7.0").unwrap();
        let now = 1_800_000_000_000_u64;
        let req = NoticeRequest {version: "7.8.0".into(), checked_at: now};
        let mut s = Status::default();
        assert!(s.notice_offer(&req, &installed, now).is_none()); // missing/offline
        s.latest = Some("7.8.0".into());
        s.checked_at = Some(now);
        s.available = true;
        assert!(s.notice_offer(&req, &installed, now).is_none()); // explicit manual check
        s.notice_candidate = true;
        assert_eq!(s.notice_offer(&req, &installed, now), Some(stable("7.8.0").unwrap()));
        assert!(s.notice_offer(&req, &installed, now + NOTICE_FRESH_MS + 1).is_none());
        assert!(s.notice_offer(&req, &installed, now - 1).is_none());
        let stale = NoticeRequest {version: "7.8.0".into(), checked_at: now - 1};
        assert!(s.notice_offer(&stale, &installed, now).is_none());
        let wrong = NoticeRequest {version: "7.9.0".into(), checked_at: now};
        assert!(s.notice_offer(&wrong, &installed, now).is_none());
        s.busy = true;
        assert!(s.notice_offer(&req, &installed, now).is_none());
        s.busy = false;
        s.ready = true;
        assert!(s.notice_offer(&req, &installed, now).is_none());
        s.ready = false;
        s.available = false;
        assert!(s.notice_offer(&req, &installed, now).is_none());
        s.available = true;
        s.latest = Some("7.6.5".into());
        let older = NoticeRequest {version:"7.6.5".into(), checked_at: now};
        assert!(s.notice_offer(&older, &installed, now).is_none());
        s.latest = Some("7.8.0-rc.1".into());
        let pre = NoticeRequest {version:"7.8.0-rc.1".into(), checked_at: now};
        assert!(s.notice_offer(&pre, &installed, now).is_none());
    }

    #[test]
    fn check_never_grants_implicit_or_stale_download_consent() {
        let current = stable("7.7.0").unwrap();
        let mut release = Release {
            tag_name: "v7.8.0".into(), draft: false, prerelease: false,
            assets: vec![Asset { name: "YouTube-Music-Liquid-v7.8.0-Windows-x64.zip".into(), size: 5, digest: None }],
        };
        let (v, asset) = inspect(&release, &current).unwrap();
        let mut s = Status::default();
        s.latest = Some("7.6.4".into());
        assert!(!s.begin_download("7.8.0"));
        assert!(s.begin_check());
        assert_eq!(s.latest.as_deref(), Some("7.6.4"));
        assert!(s.checking);
        assert!(!s.report_recent_check());
        assert!(!s.begin_check());
        s.busy = false;
        s.checking = false;
        s.latest = Some(v.to_string());
        s.available = asset.is_some();
        s.message = "Доступна новая версия.";
        s.checked_at = Some(123456);
        assert!(!s.begin_check()); // throttle
        assert!(s.report_recent_check());
        assert!(s.recent);
        assert_eq!(s.message, "Доступна новая версия.");
        assert_eq!(s.checked_at, Some(123456));
        assert_eq!(s.latest.as_deref(), Some("7.8.0"));
        assert!(s.available);
        assert!(!s.busy && !s.checking);
        assert!(!s.begin_download("7.7.1")); // stale rendered button
        assert!(s.begin_download("7.8.0")); // explicit click
        assert!(!s.begin_download("7.8.0")); // no duplicate
        assert!(!s.begin_check());
        release.prerelease = true;
        assert!(inspect(&release, &current).is_err());
        release.prerelease = false;
        release.tag_name = "v7.7.0".into();
        assert!(inspect(&release, &current).unwrap().1.is_none());
        release.tag_name = "v7.6.0".into();
        assert!(inspect(&release, &current).unwrap().1.is_none());
    }
    #[test]
    fn only_newer_stable_versions_win() {
        assert!(stable("v7.6.10").unwrap() > stable("7.6.9").unwrap());
        assert!(stable("v7.6.2").unwrap() < stable("7.6.4").unwrap());
        for invalid in ["latest", "v7.6", "v7.7.0-rc.1", "v8.0.0+local", "v8.0.0/other"] {
            assert!(stable(invalid).is_err());
        }
    }
    #[test]
    fn malformed_update_preserves_player() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("app.exe");
        fs::write(&exe, b"original").unwrap();
        fs::write(pending(&exe), b"invalid").unwrap();
        assert!(install(&exe, &stable(VERSION).unwrap(), None).is_err());
        assert_eq!(fs::read(&exe).unwrap(), b"original");
        assert!(read_limited(&b"abc"[..], 2).is_err());
    }
    #[test]
    #[ignore = "requires a locally signed release ZIP in LIQUID_TEST_ZIP"]
    fn signed_release_replaces_only_matching_binaries() {
        let archive = fs::read(std::env::var_os("LIQUID_TEST_ZIP").unwrap()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("player.exe");
        let mirror = dir.path().join("mirror.exe");
        let old = stable("7.6.5").unwrap();
        assert!(stable(VERSION).unwrap()>old);
        let (v, image) = verify(&archive, &old).unwrap();
        assert_eq!(v, stable(VERSION).unwrap());
        assert!(verify(&archive, &v).is_err());
        fs::write(&exe, b"old").unwrap();
        fs::write(&mirror, b"old").unwrap();
        fs::write(pending(&exe), &archive).unwrap();
        install(&exe, &old, Some(&mirror)).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), image);
        assert_eq!(fs::read(&mirror).unwrap(), image);
        assert!(!pending(&exe).exists());
        assert_eq!(fs::read(exe.with_extension("liquid-previous")).unwrap(), b"old");
        let mut original = zip::ZipArchive::new(Cursor::new(&archive)).unwrap();
        let meta = read_limited(original.by_name("liquid.sig").unwrap(), 1024).unwrap();
        let mut bad = zip::ZipWriter::new(Cursor::new(Vec::new()));
        bad.start_file("liquid.sig", zip::write::SimpleFileOptions::default()).unwrap();
        bad.write_all(&meta).unwrap();
        bad.start_file(format!("YouTube Music Liquid v{v}.exe"), zip::write::SimpleFileOptions::default()).unwrap();
        bad.write_all(b"tampered").unwrap();
        let bad = bad.finish().unwrap().into_inner();
        assert!(verify(&bad, &old).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn update_while_image_is_mapped() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("test.exe");
        fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        let mut child = std::process::Command::new(&exe)
            .args(["--ignored", "--exact", "liquid_update::tests::standin_player"])
            .spawn().unwrap();
        let result = replace(&exe, b"new");
        let _ = child.kill();
        let _ = child.wait();
        result.unwrap();
        assert_eq!(fs::read(exe).unwrap(), b"new");
    }
    #[test]
    #[ignore = "stand-in for running process"]
    fn standin_player() {
        std::thread::sleep(Duration::from_secs(5));
    }

}
