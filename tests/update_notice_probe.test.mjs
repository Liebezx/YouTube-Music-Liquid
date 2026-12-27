import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../src-tauri/src/update_notice_probe.js", import.meta.url), "utf8");
const featureSource = await readFile(new URL("../src-tauri/src/feature_probe.js", import.meta.url), "utf8");
const nativeSource = await readFile(new URL("../src-tauri/src/liquid_update.rs", import.meta.url), "utf8");
const settingsSource = await readFile(new URL("../src-tauri/src/settings_probe.js", import.meta.url), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
const offer = (revision=1, version="7.8.0", checkedAt=1800000000000) =>
  ({revision, latest:version, checked_at:checkedAt, available:true, notice_candidate:true, busy:false, ready:false});

function fixture({hidden=false,focused=true,online=true,origin="https://music.youtube.com",
                  initial={revision:0},claim=async version=>({kind:"show",version}),settingsOpen=false}={}) {
  const listeners = new Map(), timers = new Map();
  const calls = [], actions = [];
  let current = initial, nextTimer = 0, openCount = 0;
  const eventHub = label => ({
    addEventListener(type, callback) {
      const key = label+":"+type;
      if (!listeners.has(key)) listeners.set(key,[]);
      listeners.get(key).push(callback);
    },
    emit(type) { for (const fn of listeners.get(label+":"+type) || []) fn({type}); },
  });
  function node(tag) {
    const events = new Map(), attrs = new Map(), classes = new Set();
    const el = {
      tagName: tag.toUpperCase(), id:"", className:"", textContent:"", children:[], parentNode:null,
      classList:{contains:c=>classes.has(c), add:c=>classes.add(c), remove:c=>classes.delete(c)},
      setAttribute(k,v){attrs.set(k,String(v));}, getAttribute(k){return attrs.get(k)||null;},
      addEventListener(type,fn){events.set(type,fn);}, click(){events.get("click")?.();},
      appendChild(child){child.parentNode=this;this.children.push(child);return child;},
      append(...items){items.forEach(item=>this.appendChild(item));},
      remove(){if(this.parentNode){const list=this.parentNode.children;list.splice(list.indexOf(this),1);this.parentNode=null;}},
    };
    return el;
  }
  function find(root,id) {
    if (!root) return null;
    if (root.id===id) return root;
    for (const child of root.children) {const result=find(child,id);if(result)return result;}
    return null;
  }
  const document = {
    ...eventHub("doc"), hidden, fullscreenElement:null, hasFocus:()=>focused,
    head:node("head"), body:node("body"), createElement:node,
    getElementById(id){return find(this.body,id)||find(this.head,id);},
  };
  const modal=document.createElement("div");modal.id="ytm-settings-modal";
  if(settingsOpen)modal.classList.add("open");
  document.body.appendChild(modal);
  const context = {
    ...eventHub("win"), document, location:{origin}, navigator:{onLine:online},
    setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id;},
    clearTimeout(id){timers.delete(id);},
    __ytmOpenUpdateSettings(){openCount++;},
    __ytmFeatures:{
      async getAppStatus(){calls.push({type:"status"});return {body:JSON.stringify({liquid:current})};},
      async claimUpdateNotice(version,checkedAt){
        calls.push({type:"claim",version,checkedAt});
        return {body:JSON.stringify(await claim(version,checkedAt))};
      },
      triggerAction(action){actions.push(action);throw Error("notice must not perform updater actions");},
    },
  };
  context.window=context;context.top=context;
  vm.runInNewContext(source,context);
  return {
    context,document,modal,calls,actions,timers,
    notice:()=>document.getElementById("ytm-liquid-update-notice"),
    claims:()=>calls.filter(x=>x.type==="claim"),
    push(status){current=status;context.__liquidUpdateNoticeStatus?.(status);},
    setFocus(value){focused=value;context.emit(value?"focus":"blur");},
    setHidden(value){document.hidden=value;document.emit("visibilitychange");},
    setOnline(value){context.navigator.onLine=value;context.emit(value?"online":"offline");},
    closeSettings(){modal.classList.remove("open");context.__liquidUpdateNoticeReady?.();},
    openCount:()=>openCount,
    expire(){for(const [id,item] of timers){timers.delete(id);item.fn();}},
  };
}

test("only a focused, visible main player asks for the native claim",async()=>{
  const f=fixture({hidden:true,focused:false,initial:offer()});
  await tick();
  assert.equal(f.calls.length,0);
  f.push(offer());
  await tick();
  assert.equal(f.claims().length,0);
  assert.equal(f.notice(),null);
  f.setHidden(false);await tick();
  assert.equal(f.claims().length,0);
  f.setFocus(true);await tick();
  assert.equal(f.claims().length,1);
  assert.ok(f.notice());
  assert.match(f.notice().children[1].textContent,/v7\.8\.0/);
  assert.equal(f.actions.length,0);
});

test("a cached or repeated revision is neither another claim nor another toast",async()=>{
  const f=fixture({initial:offer()});
  await tick();
  assert.equal(f.claims().length,1);
  const notice=f.notice();assert.ok(notice);
  f.push(offer(1));
  f.push({...offer(2),recent:true});
  f.context.emit("focus");
  await tick();
  assert.equal(f.claims().length,1);
  assert.equal(f.notice(),notice);
  notice.children[2].children[1].click(); // dismiss, not download
  assert.equal(f.notice(),null);
  f.context.emit("focus");await tick();
  assert.equal(f.claims().length,1);
  assert.equal(f.actions.length,0);
});

test("cooldown denial is silent and only a new actual check can reconsider it",async()=>{
  const f=fixture({initial:offer(),claim:async()=>({kind:"not_due"})});
  await tick();
  assert.equal(f.claims().length,1);
  assert.equal(f.notice(),null);
  f.push({...offer(2),recent:true});
  f.setFocus(false);f.setFocus(true);await tick();
  assert.equal(f.claims().length,1);
  f.push(offer(3,"7.8.1",1800000015000));await tick();
  assert.equal(f.claims().length,2);
  assert.equal(f.notice(),null);
  assert.equal(f.actions.length,0);
});

test("manual, busy, old, missing, invalid and failed checks do not offer a notice",async()=>{
  const f=fixture();
  await tick();
  for(const status of [
    {...offer(1),notice_candidate:false},
    {...offer(2),available:false},
    {...offer(3),busy:true,checking:true},
    {...offer(4),ready:true},
    {...offer(5),latest:"7.8.0-rc.1"},
    {...offer(6),checked_at:null},
    {...offer(7),available:false,message:"GitHub недоступен."},
  ]) { f.push(status);await tick(); }
  assert.equal(f.claims().length,0);
  assert.equal(f.notice(),null);
  assert.equal(f.actions.length,0);
});

test("offline or settings-open state does not consume the weekly claim",async()=>{
  const f=fixture({online:false,settingsOpen:true,initial:offer()});
  f.push(offer());await tick();
  assert.equal(f.claims().length,0);
  f.setOnline(true);await tick();
  assert.equal(f.claims().length,0);
  f.closeSettings();await tick();
  assert.equal(f.claims().length,1);
  assert.ok(f.notice());
});

test("a grant arriving after focus loss is held until visible instead of discarded",async()=>{
  let resolveClaim;
  const f=fixture({initial:offer(),claim:()=>new Promise(resolve=>{resolveClaim=resolve;})});
  await tick();
  assert.equal(f.claims().length,1);
  f.setFocus(false);
  resolveClaim({kind:"show",version:"7.8.0"});
  await tick();
  assert.equal(f.notice(),null);
  f.setFocus(true);await tick();
  assert.ok(f.notice());
  assert.equal(f.claims().length,1);
});

test("clicking opens System settings only; timeout and unavailable release dismiss independently",async()=>{
  const f=fixture({initial:offer()});await tick();
  const n=f.notice();assert.ok(n);
  n.children[2].children[0].click();
  assert.equal(f.openCount(),1);
  assert.equal(f.notice(),null);
  assert.equal(f.actions.length,0);
  const f2=fixture({initial:offer()});await tick();
  assert.ok(f2.notice());
  assert.ok([...f2.timers.values()].every(item=>item.ms===12000));
  f2.expire();
  assert.equal(f2.notice(),null);
  f2.context.emit("focus");await tick();
  assert.equal(f2.claims().length,1);
  const f3=fixture({initial:offer()});await tick();
  f3.push({...offer(2),available:false,notice_candidate:false});
  assert.equal(f3.notice(),null);
});

test("login pages do not install notification controllers",async()=>{
  const f=fixture({origin:"https://accounts.google.com",initial:offer()});
  await tick();
  assert.equal(f.context.__liquidUpdateNoticeInstalled,undefined);
  assert.equal(f.calls.length,0);
});

test("actual feature runtime sends only the bounded claim request and restores the native title",async()=>{
  let id=0;
  const context={
    clearTimeout(){},console,Date,
    document:{title:"YouTube Music",readyState:"complete",documentElement:{},
      addEventListener(){},querySelector(){return null;},getElementById(){return null;},
      createElement(){return {appendChild(){}};}},
    setTimeout(){return ++id;},addEventListener(){},
  };
  context.window=context;
  vm.runInNewContext(featureSource,context);
  const result=context.__ytmFeatures.claimUpdateNotice("7.8.0",1800000000000);
  const req=JSON.parse(context.document.title.slice("YTMFEATURE:".length));
  assert.equal(req.kind,"claim_update_notice");
  assert.deepEqual(req.value,{version:"7.8.0",checked_at:1800000000000});
  assert.equal(req.action,undefined);
  context.__ytmFeatures.receive(req.id,{ok:true,body:JSON.stringify({kind:"not_due"})});
  await result;
  assert.equal(context.document.title,"YouTube Music");
});

test("notice path uses existing native release state, persistent gate and no automatic download/check",()=>{
  const start=nativeSource.indexOf("pub fn claim_notice(");
  const end=nativeSource.indexOf("fn check(",start);
  assert.ok(start>=0&&end>start);
  const claim=nativeSource.slice(start,end);
  assert.match(nativeSource,/NOTICE_INTERVAL_MS: u64 = 7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(nativeSource,/s\.notice_candidate = available && !manual/);
  assert.match(nativeSource,/now\.checked_sub\(last\)/);
  assert.match(claim,/notice_window_visible\(window\)/);
  assert.match(claim,/update_if_persisted\(/);
  assert.doesNotMatch(claim,/fetch\(|latest\(\&client|\bdownload\(|\brequest\(/);
  assert.doesNotMatch(source,/download_release|refresh_release|restart_release|\bfetch\(/);
  assert.match(settingsSource,/window\.__ytmOpenUpdateSettings = \(\) => \{\s*activeTab = "system";/);
});
