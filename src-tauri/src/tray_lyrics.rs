use crate::{lyrics, presence::TrackMetadata};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

pub const INSTRUMENTAL_MARKER: &str = "♪ Instrumental ♪";

pub fn instrumental_text(text: &str) -> bool {
    matches!(text.trim(), "" | "♪" | "..." | "•••" | INSTRUMENTAL_MARKER)
}

// Match the web renderer's insertInstrumentalBreaks exactly: retain provider
// markers and blank timed entries, create explicit intro/gap rows.
fn timed_timeline(mut raw: Vec<lyrics::LyricLine>) -> Vec<(i64, String)> {
    raw.sort_by_key(|line| line.time_in_ms);
    let mut result = Vec::with_capacity(raw.len() + 8);
    if raw.first().is_some_and(|line| line.time_in_ms > 7500) {
        result.push((0, INSTRUMENTAL_MARKER.to_owned()));
    }
    for (i, line) in raw.iter().enumerate() {
        let text = if instrumental_text(&line.text) { INSTRUMENTAL_MARKER.to_owned() } else { line.text.clone() };
        result.push((line.time_in_ms, text));
        if let Some(next) = raw.get(i + 1) {
            let duration = if line.duration < 60_000 { line.duration.max(0) } else { 3_000 };
            let start = line.time_in_ms.saturating_add(duration);
            if next.time_in_ms.saturating_sub(start) > 9500 {
                result.push((start, INSTRUMENTAL_MARKER.to_owned()));
            }
        }
    }
    result
}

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

fn sheet_from_result(result: lyrics::LyricsResult) -> Sheet {
    let mut sheet = Sheet::default();
    let raw = result.lines.unwrap_or_default();
    sheet.timed = raw.iter().any(|line| line.time_in_ms > 0);
    sheet.lines = if sheet.timed {
        timed_timeline(raw)
    } else {
        raw.into_iter().filter(|l| !l.text.trim().is_empty())
            .map(|l| (l.time_in_ms, l.text)).collect()
    };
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
    sheet
}

// No background polling. Ignore stale responses after a quick skip.
pub fn snapshot(
    app: &tauri::AppHandle,
    track: Option<&TrackMetadata>,
    translate: bool,
) -> Option<Arc<Sheet>> {
    let Some(t) = track.filter(|t| !t.title.is_empty()) else {
        if let Ok(mut c) = cache().lock() {
            if !c.key.is_empty() {
                c.generation += 1;
                c.key.clear();
                c.sheet = Arc::new(Sheet::default());
                c.retry = None;
            }
        }
        return None;
    };
    let q = lyrics::TrackQuery::from_track(t);
    let key = lyrics::cache_key(&q);
    let mut c = cache().lock().ok()?;
    if c.key == key && !c.sheet.loading && c.sheet.lines.is_empty() {
        if let Some(result) = lyrics::cached_result(&q) {
            let sheet = sheet_from_result(result);
            if !sheet.lines.is_empty() {
                c.retry = None;
                c.sheet = Arc::new(sheet);
            }
        }
    }
    if c.key != key || c.retry.is_some_and(|time| Instant::now() >= time) {
        c.generation += 1;
        c.key = key;
        c.retry = None;
        c.sheet = Arc::new(Sheet {
            loading: true,
            ..Default::default()
        });
        let generation = c.generation;
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(220));
            if !cache().lock().is_ok_and(|c| c.generation == generation) {
                return;
            }
            let sheet = lyrics::lookup(&q).ok().flatten().map(sheet_from_result).unwrap_or_default();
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
                    lines: chunk.iter().map(|l| if instrumental_text(&l.1) { String::new() } else { l.1.clone() }).collect(),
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
    fn timeline_matches_web_instrumental_intro_gaps_and_provider_markers() {
        let line = |time_in_ms, duration, text: &str| lyrics::LyricLine {
            time: String::new(), time_in_ms, duration, text: text.into(), words: Vec::new(),
        };
        let timeline = timed_timeline(vec![line(9000, 2000, "A"), line(23000, 3000, "B"), line(26000, 5000, "")]);
        assert_eq!(timeline, vec![(0, INSTRUMENTAL_MARKER.to_owned()), (9000, "A".into()),
            (11000, INSTRUMENTAL_MARKER.to_owned()), (23000, "B".into()), (26000, INSTRUMENTAL_MARKER.to_owned())]);
        let sheet = Sheet { lines: timeline, timed: true, ..Default::default() };
        assert_eq!(sheet.current(11000, 0.), Some(2));
        assert_eq!(sheet.current(22999, 0.), Some(2));
        assert_eq!(sheet.current(23000, 0.), Some(3));
        assert!(instrumental_text("♪"));
        assert!(instrumental_text("•••"));
        assert!(!instrumental_text("A"));
    }

    #[test]
    fn shared_result_converts_without_inventing_text() {
        let base = lyrics::LyricsResult { title: "Synthetic fixture".into(),
            artists: vec!["Synthetic Artist".into()], lines: None,
            lyrics: Some("Invented first line\n\nInvented second line".into()) };
        let sheet = sheet_from_result(base.clone());
        assert!(!sheet.timed);
        assert_eq!(sheet.lines, vec![(0,"Invented first line".into()),(0,"Invented second line".into())]);
        let timed = lyrics::LyricsResult {
            lines: Some(vec![
                lyrics::LyricLine {time:"00:01".into(),time_in_ms:1000,duration:1000,text:"Invented timed line".into(),words:vec![]},
                lyrics::LyricLine {time:"00:03".into(),time_in_ms:3000,duration:1000,text:"Second invented timed line".into(),words:vec![]}
            ]), lyrics: None, ..base.clone()
        };
        let sheet = sheet_from_result(timed);
        assert!(sheet.timed);
        assert_eq!(sheet.lines[1].1, "Second invented timed line");
        let empty = sheet_from_result(lyrics::LyricsResult {lyrics:None,..base});
        assert!(empty.lines.is_empty() && !empty.loading);
    }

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
