use crate::{lyrics, presence::TrackMetadata};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Default, Clone)]
pub struct Sheet {
    pub lines: Vec<(i64, String)>,
    pub translation: Vec<Option<String>>,
    pub timed: bool,
    pub loading: bool,
    pub translating: bool,
}
impl Sheet {
    pub fn current(&self, ms: i64, offset: f32) -> Option<usize> {
        if self.lines.is_empty() {
            return None;
        }
        if self.timed {
            self.lines.partition_point(|l| l.0 <= ms).checked_sub(1)
        } else {
            Some(((offset / 42.).round() as usize).min(self.lines.len() - 1))
        }
    }
}
#[derive(Default)]
struct Cache {
    key: String,
    sheet: Arc<Sheet>,
    generation: u64,
    retry: Option<Instant>,
}
static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
fn cache() -> &'static Mutex<Cache> {
    CACHE.get_or_init(Default::default)
}

// No background polling. Ignore stale responses after a quick skip.
pub fn snapshot(
    app: &tauri::AppHandle,
    track: Option<&TrackMetadata>,
    translate: bool,
) -> Option<Arc<Sheet>> {
    let t = track.filter(|t| !t.title.is_empty())?;
    let artist = t.artist.clone().unwrap_or_default();
    let key = format!(
        "{}\0{}\0{}",
        artist,
        t.title,
        t.duration_seconds.unwrap_or_default()
    );
    let mut c = cache().lock().ok()?;
    if c.key != key || c.retry.is_some_and(|time| Instant::now() >= time) {
        c.generation += 1;
        c.key = key;
        c.retry = None;
        c.sheet = Arc::new(Sheet {
            loading: true,
            ..Default::default()
        });
        let q = lyrics::TrackQuery {
            title: t.title.clone(),
            artist,
            album: t.album.clone(),
            duration: t.duration_seconds.unwrap_or_default() as f64,
            browse_id: None,
        };
        let generation = c.generation;
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(220));
            if !cache().lock().is_ok_and(|c| c.generation == generation) {
                return;
            }
            let mut sheet = Sheet::default();
            if let Ok(Some(result)) = lyrics::lookup(&q) {
                sheet.lines = result
                    .lines
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|l| !l.text.trim().is_empty())
                    .map(|l| (l.time_in_ms, l.text))
                    .collect();
                sheet.lines.sort_by_key(|l| l.0);
                sheet.timed = sheet.lines.iter().any(|l| l.0 > 0);
                if sheet.lines.is_empty() {
                    sheet.lines = result
                        .lyrics
                        .unwrap_or_default()
                        .lines()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|s| (0, s.to_owned()))
                        .collect();
                }
            }
            if let Ok(mut c) = cache().lock() {
                if c.generation != generation {
                    return;
                }
                if sheet.lines.is_empty() {
                    c.retry = Some(Instant::now() + Duration::from_secs(180));
                }
                c.sheet = Arc::new(sheet);
            }
            super::refresh(&app);
        });
    } else if translate
        && !c.sheet.lines.is_empty()
        && c.sheet.translation.is_empty()
        && !c.sheet.translating
    {
        let generation = c.generation;
        let app = app.clone();
        Arc::make_mut(&mut c.sheet).translating = true;
        let source = c.sheet.clone();
        std::thread::spawn(move || {
            let mut translated = Vec::new();
            for chunk in source.lines.chunks(36) {
                if !cache().lock().is_ok_and(|c| c.generation == generation) {
                    return;
                }
                let req = lyrics::TranslateRequest {
                    target: "ru".into(),
                    lines: chunk.iter().map(|l| l.1.clone()).collect(),
                };
                translated.extend(lyrics::translate_lines(&req).translations);
            }
            if let Ok(mut c) = cache().lock() {
                if c.generation != generation {
                    return;
                }
                let s = Arc::make_mut(&mut c.sheet);
                s.translation = translated;
                s.translating = false;
            }
            super::refresh(&app);
        });
    }
    Some(c.sheet.clone())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seek_pause_intro_and_plain_text() {
        let mut s = Sheet {
            timed: true,
            lines: vec![(300, "A".into()), (1000, "B".into())],
            ..Default::default()
        };
        assert_eq!(s.current(299, 0.), None);
        assert_eq!(s.current(1000, 0.), Some(1));
        assert_eq!(s.current(301, 0.), Some(0));
        s.timed = false;
        assert_eq!(s.current(0, 99.), Some(1));
    }
}
