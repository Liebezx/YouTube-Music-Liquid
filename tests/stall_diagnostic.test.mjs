import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source = readFileSync(new URL("../src-tauri/src/stall_diagnostic_probe.js", import.meta.url), "utf8");

function fixture() {
  let time = 0, serial = 0, track, state = 3, graph = false, ad = false;
  const timers = new Map(), listeners = new Map(), reports = [], resources = [], observers = [];
  let observedCount = 0, disconnectedCount = 0;
  class Observer { constructor(cb){ this.cb=cb; this.active=false; observers.push(this); }
    observe(options){ this.active=true; this.options=options; observedCount++; }
    takeRecords(){ return []; }
    disconnect(){ if(this.active) disconnectedCount++; this.active=false; }
  }
  const makeMedia = () => ({
    tagName: "VIDEO", currentTime: 59, duration: 180, paused: false, ended: false,
    seeking: false, readyState: 2, networkState: 2, playbackRate: 1, error: null,
    buffered: {length: 2, start: i => [0, 76][i], end: i => [60, 90][i]},
    currentSrc: "private-stream-url",
  });
  track = makeMedia();
  const player = {getPlayerState: () => state, classList: {contains: c => c === "ad-showing" && ad}};
  const doc = {
    hidden: false, addEventListener(name, fn) {
      const list = listeners.get(name) || [];
      list.push(fn); listeners.set(name,list);
    },
    getElementById: () => player,
    querySelector: () => player,
    title: "private-title",
  };
  const api = {
    media: () => track,
    audioEngine: {diagnosticState: () => ({graph, context: graph ? "running" : "none"})},
    reportStall(value) { reports.push(JSON.parse(JSON.stringify(value))); return Promise.resolve({ok:true}); },
  };
  const context = {
    document: doc, URL, PerformanceObserver: Observer, performance: {now: () => time,getEntriesByType: () => resources},
    __ytmFeatures: api, __ytMusicTauriAdBlockEnabled: true,
    setTimeout(fn, delay) { const id=++serial; timers.set(id,{fn,at:time+delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener: (n, fn) => doc.addEventListener(n, fn),
  };
  context.window = context;
  vm.runInNewContext(source,context);
  function event(name, target = track) { for(const fn of listeners.get(name)||[]) fn({target}); }
  function advance(delta) {
    const until=time+delta;
    for (;;) {
      const next=[...timers].filter(([,v])=>v.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next) break;
      const [id,v]=next; timers.delete(id); time=v.at; v.fn();
    }
    time=until;
  }
  return {event,advance,timers,reports,doc,context,makeMedia,resources,observers, get observedCount(){return observedCount},get disconnectedCount(){return disconnectedCount},
    emitResources(entries){for(const obs of observers)if(obs.active)obs.cb({getEntries:()=>entries})},
    clock(state){ for(const fn of listeners.get("ytm-clock-change")||[]) fn({detail:{state}}); },
    get media(){return track}, set media(v){track=v},
    set playerState(v){state=v}, set graph(v){graph=v}, set ad(v){ad=v}};
}

test("normal timeupdates allocate no timer or report", () => {
  const f=fixture();for(let i=0;i<300;i++){f.media.currentTime+=0.1;f.event("timeupdate");f.advance(100);}
  assert.equal(f.timers.size,0);assert.equal(f.reports.length,0);assert.equal(f.observedCount,0);
});

test("brief waiting that recovers without changing playback logs nothing", () => {
  const f=fixture();f.event("waiting");f.advance(1500);f.media.currentTime+=0.3;f.event("timeupdate");f.advance(10000);
  assert.equal(f.reports.length,0);assert.equal(f.timers.size,0);
  assert.equal(f.media.playbackRate,1);assert.equal(f.media.paused,false);
});

test("a real 0:59 stall reports once after 4s, sparse followup, and motion recovery", () => {
  const f=fixture();f.ad=true;f.graph=true;f.event("waiting");f.advance(3999);assert.equal(f.reports.length,0);
  f.event("stalled");f.advance(1);assert.equal(f.reports.length,1);
  const first = f.reports[0];
  assert.equal(first.phase,"begin");assert.equal(first.trigger,"waiting");assert.equal(first.event,"stalled");
  assert.equal(first.elapsed_ms,4000);assert.equal(first.position_ms,59000);
  assert.equal(first.buffered_start_ms,0);assert.equal(first.buffered_end_ms,60000);assert.equal(first.buffered_here,true);
  assert.equal(first.ready_state,2);assert.equal(first.network_state,2);assert.equal(first.player_state,3);
  assert.equal(first.audio_graph,true);assert.equal(first.audio_context,"running");assert.equal(first.ad_showing,true);
  assert.doesNotMatch(JSON.stringify(first),/private|currentSrc|title|https|url/i);
  f.advance(19999);assert.equal(f.reports.length,1);f.advance(1);assert.equal(f.reports[1].phase,"ongoing");
  f.media.currentTime=59.3;f.event("timeupdate");assert.equal(f.reports[2].phase,"end");
  assert.equal(f.reports[2].event,"progress");assert.equal(f.timers.size,0);
});

test("explicit user seek closes prior stall without claiming recovery and starts a separate seek episode", () => {
  const f=fixture();f.event("waiting");f.advance(4000);f.media.seeking=true;f.media.currentTime=82;f.event("seeking");
  assert.equal(f.reports.length,2);assert.equal(f.reports[1].event,"seeking");assert.equal(f.reports[1].phase,"end");
  f.media.seeking=false;f.event("seeked");f.advance(4000);
  assert.equal(f.reports.length,3);assert.equal(f.reports[2].position_ms,82000);
  assert.equal(f.reports[2].buffered_start_ms,76000);assert.equal(f.reports[2].phase,"begin");
  f.media.currentTime=82.2;f.event("timeupdate");assert.equal(f.reports[3].event,"progress");
});

test("pause and media replacement stop diagnostic timer, stale detached events ignored", () => {
  const f=fixture();f.event("waiting");f.advance(4000);f.playerState=2;f.media.paused=true;f.event("pause");
  assert.equal(f.reports[1].event,"pause");assert.equal(f.timers.size,0);
  f.media.paused=false;f.playerState=3;f.event("waiting");f.advance(4000);
  const old=f.media;f.media=f.makeMedia();f.event("waiting", old);f.event("waiting",f.media);
  assert.equal(f.reports[3].event,"media_changed");f.event("yt-navigate-finish");
  assert.equal(f.timers.size,0);
});

test("network gap and media error code logged without raw error text, hidden state and no graph", () => {
  const f=fixture();f.media.currentTime=65;f.media.error={code:2, message:"private URL https://example.invalid/"};
  f.doc.hidden=true;f.event("error");f.advance(4000);
  const row=f.reports[0];assert.equal(row.error_code,2);assert.equal(row.buffered_here,false);
  assert.equal(row.buffered_end_ms,60000);assert.equal(row.hidden,true);assert.equal(row.audio_graph,false);
  assert.doesNotMatch(JSON.stringify(row),/private|example|https|message/i);
});

test("no duplicate event subscriptions or timers when installed again", () => {
  const f=fixture();vm.runInNewContext(source,f.context);f.event("waiting");assert.equal(f.timers.size,1);
  f.advance(4000);assert.equal(f.reports.length,1);
});

test("existing clock buffering signal catches a quiet stall with a ten-minute sample cap", () => {
  const f=fixture();
  f.clock("playing");assert.equal(f.timers.size,0);
  f.clock("buffering");f.advance(4000);
  assert.equal(f.reports[0].trigger,"clock_buffering");
  f.advance(11*60*1000);
  assert.equal(f.timers.size,0);
  const count=f.reports.length;
  assert.ok(count>=30&&count<=32,"bounded periodic samples");
  f.advance(600000);assert.equal(f.reports.length,count);
  f.media.currentTime+=0.25;f.event("timeupdate");assert.equal(f.reports.at(-1).phase,"end");
});

test("unannounced backward jump is not logged as normal playback recovery", () => {
  const f=fixture();f.event("waiting");f.advance(4000);f.media.currentTime=23.197;f.event("timeupdate");
  assert.equal(f.reports[1].phase,"end");assert.equal(f.reports[1].event,"position_jump");
  assert.equal(f.timers.size,0);assert.equal(f.disconnectedCount,1);
});

test("stall-only resource observer classifies completed transport without storing URLs or tokens", () => {
  const f=fixture(); f.event("waiting"); f.advance(4000);assert.equal(f.observedCount,1);
  const make=(name,status,bytes=0,duration=100,responseEnd=4500)=>({name,responseStatus:status,transferSize:bytes,duration,responseEnd});
  const entries=[
    make("https://rr1.googlevideo.com/videoplayback?private_token=secret",206,4000,300),
    make("https://rr2.googlevideo.com/videoplayback?private_token=other",403,0,20),
    make("https://rr3.googlevideo.com/videoplayback",0,0,50),
    make("https://rr4.googlevideo.com/videoplayback",503,0,1000),
    make("https://music.youtube.com/youtubei/v1/player?secret",200,10,25),
    make("https://googlevideo.com.evil.invalid/videoplayback",200,5000),
    make("https://example.com/image.png",200,5000),
    make("https://rr5.googlevideo.com/videoplayback",200,100,50,-1),
  ];
  f.emitResources(entries);f.advance(20000);const stats=f.reports[1].transport;
  assert.equal(stats.source,"observer");assert.equal(stats.media.completed,4);assert.equal(stats.media.partial,1);
  assert.equal(stats.media.client_error,1);assert.equal(stats.media.server_error,1);assert.equal(stats.media.unknown,1);
  assert.equal(stats.media.known_bytes_count,1);assert.equal(stats.media.known_bytes_sum,4000);assert.equal(stats.media.max_duration_ms,1000);
  assert.equal(stats.player_api.completed,1);assert.equal(stats.player_api.ok,1);assert.ok(JSON.stringify({id:1,kind:"stall_diagnostic",value:f.reports[1]}).length<2048);
  assert.doesNotMatch(JSON.stringify(stats),/https|private_token|secret|googlevideo|example|name/i);
  f.media.currentTime+=0.3;f.event("timeupdate");assert.equal(f.disconnectedCount,1);
  const saved=JSON.stringify(f.reports.at(-1).transport);f.emitResources(entries);assert.equal(JSON.stringify(f.reports.at(-1).transport),saved);
});

test("transport observation is bounded and disconnected at its inspection limit",()=>{
  const f=fixture();f.event("waiting");f.advance(4000);
  const entry={name:"https://rr1.googlevideo.com/videoplayback",responseStatus:206,transferSize:100,duration:1,responseEnd:4000};
  for(let i=0;i<8;i++)f.emitResources(Array.from({length:150},()=>entry));
  f.advance(20000);const stats=f.reports[1].transport;
  assert.equal(stats.inspected,512);assert.equal(stats.media.completed,512);assert.equal(stats.truncated,true);assert.equal(f.disconnectedCount,1);
});

test("snapshot fallback handles unavailable Resource Timing honestly",()=>{
  const f=fixture();delete f.context.PerformanceObserver;f.resources.push({name:"https://googlevideo.com/videoplayback",responseEnd:4100,responseStatus:0,transferSize:0,duration:100});
  f.event("waiting");f.advance(4000);assert.equal(f.reports[0].transport.source,"snapshot");
  assert.equal(f.reports[0].transport.media.unknown,1);assert.equal(f.reports[0].transport.media.known_bytes_count,0);
  delete f.context.performance.getEntriesByType;f.advance(20000);assert.equal(f.reports[1].transport.source,"unavailable");
});
