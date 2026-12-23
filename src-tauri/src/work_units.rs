//! Publish only this player's missing Work Units. WebView2 already labels its
//! renderer, GPU and services. Never replace its labels or poll while idle.
//! https://learn.microsoft.com/windows/win32/perfctrs/using-workunit-perf_counters
use std::{
    collections::HashMap,
    mem::size_of,
    ptr::{null, null_mut},
    sync::mpsc,
    time::Duration,
};
use webview2_com::{
    Microsoft::Web::WebView2::Win32::ICoreWebView2Environment8, ProcessInfosChangedEventHandler,
};
use windows::core::Interface;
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
}

impl Drop for Units {
    fn drop(&mut self) {
        unsafe {
            PerfStopProvider(self.provider);
        }
    }
}

impl Units {
    fn new() -> Option<Self> {
        let mut handle = null_mut();
        if unsafe { PerfStartProvider(&PROVIDER, None, &mut handle) } != 0 {
            return None;
        }
        let units = Self {
            provider: handle,
            entries: HashMap::new(),
            next: 1,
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
            "YouTube Music"
        } else {
            "YouTube Music · WebView2"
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

    fn refresh(&mut self) {
        let Some(pids) = crate::platform::player_pids() else {
            return;
        };
        self.entries.retain(|pid, entry| {
            if pids.contains(pid) {
                return true;
            }
            unsafe {
                PerfDeleteInstance(self.provider, *entry);
            }
            false
        });
        // If the OS counters are unavailable, do not duplicate WebView2 entries.
        let Some(reported) = published_hosts() else {
            return;
        };
        for pid in pids {
            if !self.entries.contains_key(&pid) && !reported.contains(&pid) {
                self.add(pid);
            }
        }
    }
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

pub fn install(webview: &tauri::webview::PlatformWebview) {
    let Ok(env) = webview.environment().cast::<ICoreWebView2Environment8>() else {
        return;
    };
    let (tx, rx) = mpsc::sync_channel(1);
    let _ = tx.try_send(());
    let handler = ProcessInfosChangedEventHandler::create(Box::new(move |_, _| {
        let _ = tx.try_send(());
        Ok(())
    }));
    if unsafe { env.add_ProcessInfosChanged(&handler, &mut 0) }.is_err() {
        return;
    }
    std::thread::spawn(move || {
        let Some(mut units) = Units::new() else {
            return;
        };
        units.add(std::process::id());
        while rx.recv().is_ok() {
            // Allow the runtime to publish its own counters after process creation.
            while rx.recv_timeout(Duration::from_millis(750)).is_ok() {}
            units.refresh();
        }
    });
}

#[test]
fn player_reports_its_own_pid() {
    let mut units = Units::new().expect("Work Unit provider");
    let pid = std::process::id();
    units.add(pid);
    assert!(units.entries.contains_key(&pid));
    assert!(published_hosts().is_some_and(|hosts| hosts.contains(&pid)));
}
