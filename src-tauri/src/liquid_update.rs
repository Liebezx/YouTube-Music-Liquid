//! Only signed, newer Windows x64 releases from this project's stable feed.
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::blocking::Client;
use ring::signature;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs, io::{Cursor, Read, Write}, path::{Path, PathBuf},
    sync::{Mutex, OnceLock}, time::{Duration, Instant},
};
use tauri::Manager;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const REPO: &str = "Liebezx/YouTube-Music-Liquid";
const LIMIT: u64 = 64 * 1024 * 1024;
const INVALID: &str = "Обновление не прошло проверку. Версия сохранена.";
const NETWORK: &str = "GitHub недоступен. Повторите проверку позже.";
const DISK: &str = "Не удалось записать обновление. Проверьте доступ к папке.";
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Serialize, Default)]
pub struct Status {
    latest: Option<String>,
    message: &'static str,
    busy: bool,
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
    if let Some(window) = app.get_webview_window("main") {
        if let Ok(json) = serde_json::to_string(&snapshot) {
            let _ = window.eval(format!(
                "if(location.origin==='https://music.youtube.com')window.__liquidVersion?.({json})"
            ));
        }
    }
}

pub fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(8));
        loop {
            request(&app);
            std::thread::sleep(Duration::from_secs(6 * 3600));
        }
    });
}

pub fn request(app: &tauri::AppHandle) {
    {
        let mut s = state().lock().unwrap();
        if s.busy || s.ready || s.last.is_some_and(|t| t.elapsed() < Duration::from_secs(15)) {
            return;
        }
        s.last = Some(Instant::now());
        s.busy = true;
        s.progress = None;
    }
    let app = app.clone();
    change(&app, |s| s.message = "Проверка GitHub…");
    std::thread::spawn(move || {
        let result = fetch(&app);
        change(&app, |s| {
            s.busy = false;
            s.ready = matches!(result, Ok(true));
            s.progress = s.ready.then_some(100);
            s.message = match result {
                Ok(true) => "Подпись проверена. Для установки перезапустите плеер.",
                Ok(false) if s.latest.as_deref() == Some(VERSION) => "Установлена последняя версия.",
                Ok(false) => "Установленная версия новее релиза на GitHub.",
                Err(msg) => msg,
            };
        });
    });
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

fn fetch(app: &tauri::AppHandle) -> Result<bool> {
    let exe = std::env::current_exe().map_err(|_| DISK)?;
    let current = stable(VERSION)?;
    let client = Client::builder().https_only(true)
        .user_agent(concat!("YouTube-Music-Liquid/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(120))
        .build().map_err(|_| NETWORK)?;
    let response = client.get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .timeout(Duration::from_secs(15)).send().and_then(|r| r.error_for_status()).map_err(|_| NETWORK)?;
    let release: Release = serde_json::from_reader(response.take(1024 * 1024)).map_err(|_| NETWORK)?;
    if release.draft || release.prerelease { return Err(INVALID); }
    let v = stable(&release.tag_name)?;
    change(app, |s| s.latest = Some(v.to_string()));
    if v <= current { return Ok(false); }
    let name = format!("YouTube-Music-Liquid-v{v}-Windows-x64.zip");
    let asset = release.assets.iter().find(|a| a.name == name && (1..=LIMIT).contains(&a.size))
        .ok_or("Релиз ещё не содержит сборку Windows x64.")?;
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
    file.persist(pending(&exe)).map_err(|_| DISK)?;
    Ok(true)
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
    if let (Ok(exe), Ok(v)) = (std::env::current_exe(), stable(VERSION)) {
        let mirror = crate::is_packaged().then(|| Path::new(r"D:\yt-music-tauri-fixed.exe"));
        if let Err(msg) = install(&exe, &v, mirror) {
            eprintln!("Liquid: {msg}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
