//! Best-effort ownership hints for Windows Task Manager, not process renaming.
//! Publish only this player's missing Work Units. Use the actual WebView2
//! environment in addition to the direct process tree, because its browser
//! process can be re-parented by Windows. Never overwrite runtime labels.
//! Leave the browser's process model, user data folder and sandbox unchanged.
//! https://learn.microsoft.com/windows/win32/perfctrs/using-workunit-perf_counters
use std::{
    collections::HashMap,
    mem::size_of,
    path::Path,
    ptr::{null, null_mut},
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
use webview2_com::{
    take_pwstr, Microsoft::Web::WebView2::Win32::ICoreWebView2Environment8, ProcessInfosChangedEventHandler,
};
use windows::{
    core::{Interface, PWSTR},
    Win32::{
        Foundation::{CloseHandle, FILETIME},
        System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    },
};
use windows_sys::{
    core::{w, GUID},
    Win32::{Foundation::HANDLE, System::Performance::*},
};

// Built-in WorkUnitCounterProvider and Work Unit counter set (Perflib v2).
const PROVIDER: GUID = GUID::from_u128(0x259c400d_d6de_59ef_3655_4a62cb1f9c41);
const SET: GUID = GUID::from_u128(0xdd36a036_c923_4794_b696_70577630b5cf);
const OWNER: u32 = 1;
const HOST: u32 = 2;

#[repr(C)]
struct Template {
    header: PERF_COUNTERSET_INFO,
    counters: [PERF_COUNTER_INFO; 2],
}

struct Units {
    provider: HANDLE,
    entries: HashMap<u32, *mut PERF_COUNTERSET_INSTANCE>,
    next: u32,
    app_name: String,
}

impl Drop for Units {
    fn drop(&mut self) {
        unsafe {
            PerfStopProvider(self.provider);
        }
    }
}

impl Units {
    fn new(app_name: &str) -> Option<Self> {
        let mut handle = null_mut();
        if unsafe { PerfStartProvider(&PROVIDER, None, &mut handle) } != 0 {
            return None;
        }
        let units = Self {
            provider: handle,
            entries: HashMap::new(),
            next: 1,
            app_name: app_name.replace('|', "·").replace('\0', ""),
        };
        let mut template = Template {
            header: PERF_COUNTERSET_INFO {
                CounterSetGuid: SET,
                ProviderGuid: PROVIDER,
                NumCounters: 2,
                InstanceType: PERF_COUNTERSET_MULTI_INSTANCES,
            },
            counters: [OWNER, HOST].map(|id| PERF_COUNTER_INFO {
                CounterId: id,
                Type: PERF_NUMBER_DECIMAL,
                Size: 4,
                DetailLevel: PERF_DETAIL_NOVICE,
                Offset: (id - 1) * 4,
                ..Default::default()
            }),
        };
        // Perflib expects both descriptors immediately after the header.
        let status = unsafe {
            PerfSetCounterSetInfo(
                handle,
                std::ptr::addr_of_mut!(template).cast(),
                size_of::<Template>() as u32,
            )
        };
        (status == 0).then_some(units)
    }

    fn add(&mut self, pid: u32) {
        let owner = std::process::id();
        let title = if owner == pid {
            self.app_name.clone()
        } else {
            format!("{} · WebView2", self.app_name)
        };
        let id = self.next;
        self.next += 1;
        let label: Vec<_> = format!("WorkUnit|{id}|{pid}|{owner}|{title}")
            .encode_utf16()
            .chain([0])
            .collect();
        unsafe {
            let entry = PerfCreateInstance(self.provider, &SET, label.as_ptr(), id);
            if entry.is_null() {
                return;
            }
            if PerfSetULongCounterValue(self.provider, entry, OWNER, owner) != 0
                || PerfSetULongCounterValue(self.provider, entry, HOST, pid) != 0
            {
                PerfDeleteInstance(self.provider, entry);
                return;
            }
            self.entries.insert(pid, entry);
        }
    }

    fn refresh(&mut self, environment: Option<&[(u32, u64)]>) {
        let tree = crate::platform::player_pids();
        if tree.is_none() && environment.is_none() {
            return;
        }
        let owner = std::process::id();
        let pids = owned_candidates(owner, tree.unwrap_or_default(), environment.unwrap_or_default(), process_creation);
        let reported = published_hosts();
        self.entries.retain(|pid, entry| {
            // Runtime labels can appear after our initial grace period. Remove
            // our redundant child hint rather than keep a second counter row.
            let redundant = *pid != owner && reported.as_ref().is_some_and(|hosts| {
                hosts.iter().filter(|host| *host == pid).take(2).count() > 1
            });
            if pids.contains(pid) && !redundant {
                return true;
            }
            unsafe {
                PerfDeleteInstance(self.provider, *entry);
            }
            false
        });
        // If the OS counters are unavailable, or any owner already reports
        // this child, do not claim it. This also protects shared WebView2 hosts.
        let Some(reported) = reported else {
            return;
        };
        for pid in pids {
            if !self.entries.contains_key(&pid) && !reported.contains(&pid) {
                self.add(pid);
            }
        }
    }
}

// A PID captured at an event is not sufficient identity: it can be recycled
// during the debounce interval. Match process creation time before publishing.
fn process_creation(pid: u32) -> Option<u64> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let (mut created, mut exited, mut kernel, mut user) =
            (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
        let result = GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user);
        let _ = CloseHandle(process);
        result.ok()?;
        Some((u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
    }
}

// Tauri uses the identifier-specific app-local data directory by default.
// An environment variable or policy may override it. In that situation do
// not make additional claims from a potentially shared environment.
fn own_environment(env: &ICoreWebView2Environment8, expected: Option<&Path>) -> bool {
    let Some(expected) = expected else { return false; };
    let mut folder = PWSTR::null();
    let folder = unsafe {
        if env.UserDataFolder(&mut folder).is_err() || folder.is_null() { return false; }
        take_pwstr(folder)
    };
    if folder.is_empty() { return false; }
    match (std::fs::canonicalize(Path::new(&folder)), std::fs::canonicalize(expected)) {
        (Ok(actual), Ok(expected)) => actual == expected,
        _ => false,
    }
}

// GetProcessInfos is scoped by WebView2's existing user data folder; unlike a
// process-tree guess, it includes a browser process launched by Explorer.
// Query on the UI/COM thread, transmit only verified primitive PID snapshots.
fn environment_snapshot(env: &ICoreWebView2Environment8) -> Option<Vec<(u32, u64)>> {
    unsafe {
        let infos = env.GetProcessInfos().ok()?;
        let mut count = 0;
        infos.Count(&mut count).ok()?;
        let mut observed = Vec::new();
        for index in 0..count {
            let info = infos.GetValueAtIndex(index).ok()?;
            let mut pid: i32 = 0;
            info.ProcessId(&mut pid).ok()?;
            if pid > 0 {
                let pid = pid as u32;
                if let Some(created) = process_creation(pid) {
                    observed.push((pid, created));
                }
            }
        }
        Some(observed)
    }
}

fn owned_candidates(
    owner: u32,
    mut tree: Vec<u32>,
    environment: &[(u32, u64)],
    creation: impl Fn(u32) -> Option<u64>,
) -> Vec<u32> {
    tree.push(owner);
    tree.extend(environment.iter().filter_map(|&(pid, observed_creation)| {
        (pid != 0 && creation(pid) == Some(observed_creation)).then_some(pid)
    }));
    tree.retain(|pid| *pid != 0);
    tree.sort_unstable();
    tree.dedup();
    tree
}

fn published_hosts() -> Option<Vec<u32>> {
    unsafe {
        let mut query = null_mut();
        if PdhOpenQueryW(null(), 0, &mut query) != 0 {
            return None;
        }
        let result = (|| {
            let mut counter = null_mut();
            if PdhAddEnglishCounterW(query, w!(r"\Work Unit(*)\Host Process ID"), 0, &mut counter)
                != 0
                || PdhCollectQueryData(query) != 0
            {
                return None;
            }
            let (mut bytes, mut count) = (0, 0);
            if PdhGetRawCounterArrayW(counter, &mut bytes, &mut count, null_mut()) != PDH_MORE_DATA
            {
                return None;
            }
            // The buffer also holds the UTF-16 names past the item array.
            let len = (bytes as usize).div_ceil(size_of::<PDH_RAW_COUNTER_ITEM_W>());
            let mut items = vec![PDH_RAW_COUNTER_ITEM_W::default(); len];
            if PdhGetRawCounterArrayW(counter, &mut bytes, &mut count, items.as_mut_ptr()) != 0 {
                return None;
            }
            Some(
                items
                    .get(..count as usize)?
                    .iter()
                    .filter(|v| v.RawValue.CStatus <= 1)
                    .map(|v| v.RawValue.FirstValue as u32)
                    .collect(),
            )
        })();
        PdhCloseQuery(query);
        result
    }
}

pub fn install(webview: &tauri::webview::PlatformWebview, app_name: &str, expected_udf: Option<&Path>) {
    let Ok(env) = webview.environment().cast::<ICoreWebView2Environment8>() else {
        return;
    };
    let own_environment = own_environment(&env, expected_udf);
    let (tx, rx) = mpsc::sync_channel(1);
    let latest = Arc::new(Mutex::new(None));
    let latest_event = Arc::clone(&latest);
    let event_tx = tx.clone();
    let handler = ProcessInfosChangedEventHandler::create(Box::new(move |sender, _| {
        let snapshot = if own_environment {
            sender.and_then(|s| s.cast::<ICoreWebView2Environment8>().ok())
                .and_then(|env| environment_snapshot(&env))
        } else { None };
        if let Ok(mut value) = latest_event.lock() {
            *value = snapshot;
        }
        let _ = event_tx.try_send(());
        Ok(())
    }));
    if unsafe { env.add_ProcessInfosChanged(&handler, &mut 0) }.is_err() {
        return;
    }
    // COM may re-enter an event callback; never hold a Rust mutex around it.
    let initial_snapshot = if own_environment { environment_snapshot(&env) } else { None };
    if let Ok(mut value) = latest.lock() {
        *value = initial_snapshot;
    }
    let _ = tx.try_send(());
    // The environment owns the event sender after this setup returns.
    let app_name = app_name.to_owned();
    std::thread::spawn(move || {
        let Some(mut units) = Units::new(&app_name) else {
            return;
        };
        units.add(std::process::id());
        while rx.recv().is_ok() {
            // Allow the runtime to publish its own counters after process creation.
            while rx.recv_timeout(Duration::from_millis(750)).is_ok() {}
            let snapshot = latest.lock().ok().and_then(|value| value.clone());
            units.refresh(snapshot.as_deref());
        }
    });
}

#[test]
fn player_reports_its_own_pid() {
    let mut units = Units::new("YouTube Music").expect("Work Unit provider");
    let pid = std::process::id();
    units.add(pid);
    assert!(units.entries.contains_key(&pid));
    assert!(published_hosts().is_some_and(|hosts| hosts.contains(&pid)));
}

#[test]
fn reparented_environment_processes_need_matching_lifetime() {
    let pids = owned_candidates(
        10, vec![10, 20, 20], &[(20, 99), (30, 77), (40, 5), (50, 6), (0, 0)],
        |pid| match pid { 20 => Some(99), 30 => Some(77), 40 => Some(9), _ => None },
    );
    // 30 is absent from the direct tree but belongs to the environment.
    // 40 has been recycled, 50 exited, and a zero PID is never claimed.
    assert_eq!(pids, vec![10, 20, 30]);
}
