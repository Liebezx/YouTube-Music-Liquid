import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const lyricSource = await readFile(new URL("../src-tauri/src/synced_lyrics_probe.js", import.meta.url), "utf8");
const trackSource = await readFile(new URL("../src-tauri/src/track_probe.js", import.meta.url), "utf8");
const videoA = "aaaaaaaaaaa";
const videoB = "bbbbbbbbbbb";
const sample = { title: "Synthetic sequel (new mix) 3", artist: "Artist One, Artist Two", album: "Version album", duration_seconds: 129, video_id: videoB, url: "https://music.youtube.com/watch?v=" + videoB };
function watchData(videoId, browseId) {
  return {
    currentVideoEndpoint: { watchEndpoint: { videoId } },
    contents: { singleColumnMusicWatchNextResultsRenderer: {
      tabbedRenderer: { watchNextTabbedResultsRenderer: { tabs: [{
        tabRenderer: { endpoint: { browseEndpoint: { browseId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: "MUSIC_PAGE_TYPE_TRACK_LYRICS" } } } } },
      }] } },
    }},
  };
}
function setup() {
  const calls = [], probes = [];
  let currentVideo = videoB;
  let metadata = { ...sample };
  let response = watchData(videoB, "VerifiedB");
  let lookup = async () => ({ body: JSON.stringify({ title: "Synthetic sequel (new mix) 3", artists: ["Artist One"], lines: [{ timeInMs: 0, text: "Fixture row A" }, {timeInMs: 1000, text:"Fixture row B"}] }) });
  const doc = {
    documentElement: {dataset:{ytmLyricsTabActive:"true"}}, hidden:false,
    getElementById: () => null,
    querySelector(selector) {
      if (selector === "ytmusic-player-page") return {data:watchData(videoA, "StaleA")};
      return null;
    },
    querySelectorAll:()=>[], createElement:()=>({setAttribute(){},appendChild(){}}),
  };
  const ctx = {
    console, URL, AbortController, Date, setTimeout, clearTimeout,
    location:{hostname:"music.youtube.com",origin:"https://music.youtube.com",href:"https://music.youtube.com/home"},
    navigator:{mediaSession:{metadata:null}}, document:doc,
    __ytmCurrentVideoId:()=>currentVideo,
    __ytmLyricsTrack:()=>metadata,
    __ytmFeatures:{
      config:{}, register(){}, media:()=>null,
      app(){return{networkManager:{fetch:(url, req)=>{probes.push([url,req.videoId]);return Promise.resolve(response)}}}},
      lyrics:query=>{calls.push(JSON.parse(JSON.stringify(query)));return lookup(query)},
    },
  };
  ctx.window=ctx;
  const exposed = 'window.fixture = { trackInfo, lyricCacheKey, CACHE, ensureTrack, resolveYtmBrowseId, fetchUnified, renderLyricsStatus, setActive(info){activeTrack=info;} }; runtime.register("synced_lyrics",';
  vm.runInNewContext(lyricSource.replace('runtime.register("synced_lyrics",',exposed),ctx);
  return {
    f:ctx.fixture, calls, probes,
    setResponse:data=>{response=data}, setMetadata:data=>{metadata=data},
    setVideo:id=>{currentVideo=id}, setLookup:fn=>{lookup=fn},
    document:doc,
  };
}

test("current player URL ignores arbitrary or stale player-bar href", () => {
  const oldHref = "https://music.youtube.com/watch?v="+videoA+"&list=old";
  let href=oldHref;
  const player={isConnected:true,getVideoData:()=>({video_id:videoB})};
  const bar={isConnected:true,querySelector:()=>({getAttribute:()=>href})};
  const ctx={
    URL, location:{hostname:"music.youtube.com",href:"https://music.youtube.com/home"},
    document:{documentElement:{},querySelector(s){if(s.includes("#movie_player"))return player; if(s.includes("ytmusic-player-bar"))return bar;return null;},addEventListener(){}},
    MutationObserver:class {observe(){}disconnect(){}},
    setTimeout(){},clearTimeout(){},setInterval(){},clearInterval(){},
  };
  ctx.window=ctx;
  const instrumented=trackSource.replace('  installObserver();','  window.testUrl=readTrackUrl;\n  installObserver();');
  vm.runInNewContext(instrumented,ctx);
  assert.equal(ctx.testUrl(),"https://music.youtube.com/watch?v="+videoB);
  href="https://music.youtube.com/watch?v="+videoB+"&list=valid";
  assert.equal(ctx.testUrl(),href,"same verified video retains playback list");
});

test("old DOM cached watch tab can never become current track browse id", async () => {
  const e=setup(), info=e.f.trackInfo();
  assert.equal(info.videoId,videoB);
  assert.equal(await e.f.resolveYtmBrowseId(info,0,null),"VerifiedB");
  assert.deepEqual(e.probes,[["/next?prettyPrint=false",videoB]]);
  e.setResponse(watchData(videoA,"StaleResponse"));
  assert.equal(await e.f.resolveYtmBrowseId(info,0,null),null);
  const noIdentity=watchData(videoB,"Unbound");
  delete noIdentity.currentVideoEndpoint;
  e.setResponse(noIdentity);
  assert.equal(await e.f.resolveYtmBrowseId(info,0,null),null);
});

test("main query has same raw identity as the published metadata", async () => {
  const e=setup(), info=e.f.trackInfo();
  assert.ok(await e.f.fetchUnified(info));
  assert.deepEqual(e.calls[0],{title:sample.title,artist:sample.artist,album:sample.album,duration:129,video_id:videoB,browse_id:"VerifiedB"});
  e.setVideo(videoA);
  assert.equal(await e.f.fetchUnified(info),null,"old snapshot cannot launch after actual video changes");
  assert.equal(e.calls.length,1);
});

test("same video with corrected title, artist or duration has no old lyric cache hit", async () => {
  const e=setup(), info=e.f.trackInfo();
  e.f.setActive(info);
  const old={providers:{Unified:{state:"done",data:{title:"Old fixture",lyrics:"old"}}}, selectedProvider:"Unified", songDuration:129};
  e.f.CACHE.set(e.f.lyricCacheKey(info),old);
  for (const corrected of [
    {...sample,title:sample.title+" alternate"},
    {...sample,artist:"Corrected artist"},
    {...sample,duration_seconds:159},
    {...sample,album:"Corrected album"},
  ]) {
    e.setMetadata(corrected);
    const next=e.f.trackInfo(); e.f.setActive(next);
    assert.notEqual(e.f.lyricCacheKey(next),e.f.lyricCacheKey(info));
    const entry=e.f.ensureTrack(next);
    assert.notEqual(entry,old);
    assert.equal(entry.providers.Unified.data,null);
  }
});

test("late previous lookup cannot paint after current player changes or corrects metadata", async () => {
  for(const advance of ["video","metadata"]){
    const e=setup(), info=e.f.trackInfo();
    e.f.setActive(info);
    let release;
    const entered=new Promise(resolve=>e.setLookup(()=>new Promise(done=>{release=done;resolve()})));
    const pending=e.f.fetchUnified(info);
    await entered;
    if(advance==="video")e.setVideo(videoA); else e.setMetadata({...sample,title:"Corrected fixture"});
    release({body:JSON.stringify({lyrics:"Stale fixture"})});
    assert.equal(await pending,null);
  }
});

test("a recent miss stays quiet; existing later sync retries an expired miss once", async () => {
  const e=setup(), info=e.f.trackInfo();e.f.setActive(info);
  const p={state:"done",data:null,error:null,completedAt:Date.now()};
  const entry={providers:{Unified:p},selectedProvider:"Unified",songDuration:129};
  e.f.CACHE.set(e.f.lyricCacheKey(info),entry);
  assert.equal(e.f.ensureTrack(info),entry);
  assert.equal(e.probes.length,0);
  p.completedAt=Date.now()-31_000;
  let entered,release;
  const started=new Promise(resolve=>{entered=resolve});
  e.setLookup(()=>new Promise(resolve=>{release=resolve;entered()}));
  assert.equal(e.f.ensureTrack(info),entry);
  await started;
  assert.equal(p.state,"fetching");
  assert.equal(e.f.ensureTrack(info),entry);
  assert.equal(e.calls.length,1);
  release({body:JSON.stringify({lyrics:"Invented recovered fixture"})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(p.state,"done");
  assert.equal(p.data.lyrics,"Invented recovered fixture");
});

test("empty and loading states are plain Russian labels and scoped to lyrics",()=>{
  const e=setup(), classes=new Set(), target={children:[],classList:{add(c){classes.add(c)}},appendChild(n){this.children.push(n)}};
  e.f.renderLyricsStatus(target,"Текст песни недоступен");
  assert.equal(target.children[0].className,"ytm-lyrics-status");
  assert.equal(target.children[0].textContent,"Текст песни недоступен");
  assert.ok(classes.has("is-status"));
  assert.match(lyricSource,/\.synced-lyrics-vlist\.is-status\s*\{[^}]*justify-content:\s*center/);
  assert.match(lyricSource,/\.synced-lyrics-vlist\.is-status::after\s*\{ display: none/);
  assert.match(lyricSource, /#\$\{CONTAINER_ID\} \.ytm-lyrics-status/);
  assert.match(lyricSource, /Загрузка текста…/);
  assert.doesNotMatch(lyricSource, /\{ \(>_<\) \}|＼\(〇_ｏ\)／/);
});
