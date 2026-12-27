//! Preview-only, bounded, anonymous stall diagnostics. No URL, title, cookie,
//! headers, media samples, or user/account data are accepted or written.
use serde::{Deserialize, Serialize};
use std::{fs, io::{self, Write}, path::Path, sync::Mutex, time::{Instant, SystemTime, UNIX_EPOCH}};

const MAX_FILE_BYTES: u64 = 64 * 1024;
const MAX_TIME_MS: u64 = 604_800_000;

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Phase { Begin, Ongoing, End }

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Event {
    Waiting, Stalled, Seeking, Seeked, Play, Loadstart, Error, Playing, Canplay,
    Canplaythrough, Progress, Loadedmetadata, Timeupdate, Ratechange, Pause,
    Ended, Emptied, Abort, Navigation, Pagehide, MediaChanged, ClockBuffering, PositionJump,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum AudioContext { None, Running, Suspended, Closed, Interrupted, Unknown }

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum TimingSource { Observer, Snapshot, Unavailable }

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct TransportCounts {
    completed: u16, partial: u16, ok: u16, client_error: u16, server_error: u16,
    other: u16, unknown: u16, known_bytes_count: u16, known_bytes_sum: u64, max_duration_ms: u64,
}
impl TransportCounts {
    fn valid(&self) -> bool {
        self.completed <= 512
            && self.known_bytes_count <= self.completed
            && self.known_bytes_sum <= 2_147_483_647
            && self.max_duration_ms <= MAX_TIME_MS
            && [self.partial, self.ok, self.client_error, self.server_error, self.other, self.unknown]
                .into_iter().map(u32::from).sum::<u32>() == u32::from(self.completed)
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct TransportTiming {
    source: TimingSource, inspected: u16, truncated: bool,
    media: TransportCounts, player_api: TransportCounts,
}
impl TransportTiming {
    fn valid(&self) -> bool {
        self.inspected <= 512 && self.media.valid() && self.player_api.valid()
            && u32::from(self.media.completed) + u32::from(self.player_api.completed) <= u32::from(self.inspected)
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Snapshot {
    phase: Phase,
    event: Event,
    trigger: Event,
    elapsed_ms: u64,
    position_ms: Option<u64>,
    duration_ms: Option<u64>,
    buffered_start_ms: Option<u64>,
    buffered_end_ms: Option<u64>,
    buffered_here: bool,
    ready_state: Option<u8>,
    network_state: Option<u8>,
    error_code: Option<u8>,
    rate_milli: Option<i32>,
    paused: bool,
    seeking: bool,
    ended: bool,
    hidden: bool,
    player_state: i8,
    ad_showing: bool,
    ad_interrupting: bool,
    ad_block: bool,
    audio_graph: bool,
    audio_context: AudioContext,
    #[serde(default)]
    transport: Option<TransportTiming>,
}

pub(crate) fn parse(value: &serde_json::Value) -> Option<Snapshot> {
    let data: Snapshot = serde_json::from_value(value.clone()).ok()?;
    let times = [Some(data.elapsed_ms), data.position_ms, data.duration_ms,
        data.buffered_start_ms, data.buffered_end_ms];
    if times.into_iter().flatten().any(|ms| ms > MAX_TIME_MS)
        || data.ready_state.is_some_and(|n| n > 4)
        || data.network_state.is_some_and(|n| n > 3)
        || data.error_code.is_some_and(|n| n > 4)
        || data.rate_milli.is_some_and(|n| !(-32_000..=32_000).contains(&n))
        || ![-2, -1, 0, 1, 2, 3, 5].contains(&data.player_state)
        || data.transport.as_ref().is_some_and(|timing| !timing.valid())
    { return None; }
    Some(data)
}

/// Rate-limit before a diagnostic worker is spawned (remote document is not trusted).
pub(crate) fn permit() -> bool {
    static LAST_PERMIT: Mutex<Option<Instant>> = Mutex::new(None);
    let Ok(mut last) = LAST_PERMIT.lock() else { return false; };
    if last.is_some_and(|at| at.elapsed().as_millis() < 100) { return false; }
    *last = Some(Instant::now());
    true
}

pub(crate) fn append(dir: &Path, record: &Snapshot) -> io::Result<()> {
    // Only trusted typed fields are serialized. Cap writes/rate, and avoid
    // retaining more than 64 KiB across launches. A tiny local write is
    // performed by the bridge worker, never in the playback/UI callback.
    static LAST: Mutex<Option<(Instant, String)>> = Mutex::new(None);
    let snapshot = serde_json::to_string(record).map_err(io::Error::other)?;
    let mut last = LAST.lock().map_err(|_| io::Error::other("stall log lock"))?;
    if last.as_ref().is_some_and(|(at, key)|
        (key == &snapshot && at.elapsed().as_secs() < 3) || at.elapsed().as_millis() < 100)
    { return Ok(()); }
    let timestamp_ms = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
    let line = format!("{{\"timestamp_ms\":{timestamp_ms},\"stall\":{snapshot}}}\n");
    fs::create_dir_all(dir)?;
    let path = dir.join("playback-stall-r9.jsonl");
    let over_limit = fs::metadata(&path).map_or(false, |m| m.len().saturating_add(line.len() as u64) > MAX_FILE_BYTES);
    let mut opts = fs::OpenOptions::new();
    opts.create(true).write(true);
    if over_limit { opts.truncate(true); } else { opts.append(true); }
    opts.open(&path)?.write_all(line.as_bytes())?;
    *last = Some((Instant::now(), snapshot));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn typed_report_rejects_privacy_fields_and_impossible_state() {
        let mut value = serde_json::json!({
            "phase":"begin","event":"waiting","trigger":"waiting","elapsed_ms":4000,
            "position_ms":59000,"duration_ms":180000,"buffered_start_ms":0,
            "buffered_end_ms":59000,"buffered_here":true,"ready_state":2,"network_state":2,
            "error_code":null,"rate_milli":1000,"paused":false,"seeking":false,
            "ended":false,"hidden":false,"player_state":3,"ad_showing":false,
            "ad_interrupting":false,"ad_block":true,"audio_graph":false,"audio_context":"none"
        });
        assert!(parse(&value).is_some());
        value["url"] = serde_json::json!("private");
        assert!(parse(&value).is_none());
        value.as_object_mut().unwrap().remove("url");
        value["ready_state"] = serde_json::json!(99);
        assert!(parse(&value).is_none());
        value["ready_state"] = serde_json::json!(2);
        let counts = serde_json::json!({
            "completed":1,"partial":1,"ok":0,"client_error":0,"server_error":0,
            "other":0,"unknown":0,"known_bytes_count":1,"known_bytes_sum":500,
            "max_duration_ms":400
        });
        let empty = serde_json::json!({
            "completed":0,"partial":0,"ok":0,"client_error":0,"server_error":0,
            "other":0,"unknown":0,"known_bytes_count":0,"known_bytes_sum":0,
            "max_duration_ms":0
        });
        value["transport"] = serde_json::json!({
            "source":"observer","inspected":1,"truncated":false,"media":counts,"player_api":empty
        });
        assert!(parse(&value).is_some());
        value["transport"]["media"]["url"] = serde_json::json!("private");
        assert!(parse(&value).is_none());
        value["transport"]["media"].as_object_mut().unwrap().remove("url");
        value["transport"]["inspected"] = serde_json::json!(513);
        assert!(parse(&value).is_none());
    }
}
