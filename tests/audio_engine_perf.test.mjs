import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../src-tauri/src/audio_engine_probe.js", import.meta.url), "utf8");

function makeEnv() {
  const makeMedia = () => ({
    paused: false,
    listeners: new Map(),
    addEventListener(type, handler) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) { this.listeners.get(type)?.delete(handler); },
  });
  const a = makeMedia(), b = makeMedia();
  let media = a;
  const stats = { contexts: 0, sources: 0, disconnects: 0, eq: [], sink: [], fades: [], ad: [], gains: [], resumes: 0, mediaReads: 0 };
  const param = () => ({ value: 0, setTargetAtTime() {} });
  const node = () => ({ connect() {} });
  class AudioContext {
    constructor() { stats.contexts++; this.state = "running"; this.currentTime = 0; this.destination = {}; }
    createMediaElementSource() { stats.sources++; return { ...node(), disconnect() { stats.disconnects++; } }; }
    createBiquadFilter() {
      const gain = param();
      // Model Web Audio target writes without pretending its current value
      // instantly reaches the final target: unchanged ramps must not restart.
      gain.setTargetAtTime = (target, time, constant) => stats.eq.push({ target, time, constant, gain });
      return { ...node(), frequency: param(), gain, Q: param() };
    }
    createDynamicsCompressor() {
      return { ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() };
    }
    createGain() {
      const calls = stats.gains.length ? stats.ad : stats.fades;
      const gain = {
        value: 1, cancelScheduledValues(time) { calls.push(["cancel", time]); },
        setValueAtTime(value, time) { this.value = value; calls.push(["set", value, time]); },
        setValueCurveAtTime(curve, time, duration) { calls.push(["curve", curve.length, time, duration]); },
      };
      stats.gains.push(gain);
      return { ...node(), gain };
    }
    setSinkId(id) { stats.sink.push(id); return Promise.resolve(); }
    resume() { stats.resumes++; this.state = "running"; return Promise.resolve(); }
  }
  const ctx = {
    AudioContext, document: { addEventListener() {} },
    window: { __ytmFeatures: { media: () => {stats.mediaReads++;return media;} } },
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
  };
  vm.runInNewContext(source, ctx);
  return { a, b, stats, engine: ctx.window.__ytmFeatures.audioEngine, setMedia(next) { media = next; } };
}

test("reusing media elements neither duplicates play listeners nor keeps old ones", () => {
  const { a, b, stats, engine, setMedia } = makeEnv();
  const graph = engine.ensure();
  assert.equal(a.listeners.get("play").size, 1);
  for (let i = 0; i < 10; i++) {
    setMedia(i % 2 === 0 ? b : a);
    assert.equal(engine.ensure().context, graph.context);
  }
  assert.equal(a.listeners.get("play").size, 1);
  assert.equal(b.listeners.get("play").size, 0);
  assert.equal(stats.contexts, 1);
  assert.equal(stats.sources, 2, "each media element must reuse its source");
  assert.equal(stats.disconnects, 10);
  graph.context.state = "suspended";
  for (const handler of a.listeners.get("play")) handler();
  assert.equal(stats.resumes, 1);
});

test("identical EQ targets do not requeue AudioParam automation; real changes keep the ramp", () => {
  const { a, b, stats, engine, setMedia } = makeEnv();
  const graph = engine.ensure();
  const desired = [6, 5.5, 4, 2, 0, 0, 0, 0, 0, 0];
  assert.equal(engine.setEqualizerGains(desired), true);
  assert.equal(stats.eq.length, 4);
  assert.ok(stats.eq.every(call => call.constant === 0.015));
  graph.context.currentTime = 0.25;
  engine.setEqualizerGains(desired);
  assert.equal(stats.eq.length, 4, "unchanged targets must not restart smoothing");
  const revised = [...desired]; revised[2] = 7;
  engine.setEqualizerGains(revised);
  assert.equal(stats.eq.length, 5);
  assert.equal(stats.eq.at(-1).target, 7);
  assert.equal(stats.eq.at(-1).time, 0.25);
  assert.equal(stats.eq.at(-1).constant, 0.015);

  setMedia(b); engine.setEqualizerGains(revised);
  assert.equal(stats.eq.length, 5, "shared filter graph preserves gains on media switch");
  assert.equal(stats.contexts, 1);
  assert.equal(stats.sources, 2);
  assert.equal(engine.ensure().media, b);
  assert.equal(a.listeners.get("play").size, 0);

  engine.setEqualizerGains(Array(10).fill(0)); // stop/flat reset
  assert.equal(stats.eq.length, 9);
  assert.deepEqual(stats.eq.slice(-4).map(call => call.target), [0, 0, 0, 0]);
  engine.setEqualizerGains(Array(10).fill(0));
  assert.equal(stats.eq.length, 9);
});

test("fader curves, output sink selection and shared AudioContext remain functional", async () => {
  const { stats, engine } = makeEnv();
  const graph = engine.ensure();
  assert.equal(engine.setFaderGain(0.5, 400), true);
  assert.deepEqual(stats.fades.at(-1), ["curve", 64, 0, 0.4]);
  assert.equal(engine.setFaderGain(1, 0), true);
  assert.deepEqual(stats.fades.at(-1), ["set", 1, 0]);
  assert.equal(await engine.setOutput("device-test"), true);
  assert.deepEqual(stats.sink, ["device-test"]);
  assert.equal(engine.ensure().context, graph.context);
  assert.equal(stats.contexts, 1);
});


test("ad mute and passive diagnostics never create, bind or resume DSP", () => {
  const {stats,engine} = makeEnv();
  assert.equal(engine.diagnosticState().graph,false);
  assert.equal(engine.diagnosticState().context,"none");
  engine.setAdMuted(true);
  engine.setAdMuted(false);
  assert.deepEqual([stats.contexts,stats.sources,stats.mediaReads,stats.resumes],[0,0,0,0]);
  engine.setAdMuted(true);
  const graph=engine.ensure(); // user explicitly enables DSP while ad is active
  assert.equal(stats.gains[1].value,0);
  assert.equal(engine.diagnosticState().graph,true);
  assert.equal(engine.diagnosticState().context,"running");
  graph.context.state="suspended";
  const mediaReads=stats.mediaReads;
  assert.equal(engine.diagnosticState().context,"suspended");
  engine.setAdMuted(false);
  assert.equal(stats.gains[1].value,1);
  assert.equal(stats.resumes,0);
  assert.equal(stats.mediaReads,mediaReads);
});

test("ad gate leaves existing fader gain and scheduled crossfade untouched, including repeated ad ticks", () => {
  const {stats,engine} = makeEnv();
  const graph=engine.ensure();
  engine.setFaderGain(0.4,0);
  engine.setFaderGain(0.8,500);
  const fades=JSON.stringify(stats.fades);
  const reads=stats.mediaReads;
  engine.setAdMuted(true);
  assert.equal(stats.gains[1].value,0);
  const changes=stats.ad.length;
  engine.setAdMuted(true);
  assert.equal(stats.ad.length,changes);
  assert.equal(JSON.stringify(stats.fades),fades);
  assert.equal(stats.gains[0].value,0.4);
  assert.equal(stats.mediaReads,reads);
  assert.equal(stats.contexts,1);
  assert.equal(stats.sources,1);
  engine.setFaderGain(0.1,300); // legitimate crossfade changes during an ad
  assert.equal(stats.gains[1].value,0);
  const after=JSON.stringify(stats.fades);
  engine.setAdMuted(false);
  assert.equal(stats.gains[1].value,1);
  assert.equal(JSON.stringify(stats.fades),after);
  assert.equal(graph.faderGain.gain.value,0.4);
});

test("ad mute on a changed media element never rebinds it; explicit DSP rebind keeps gate state", () => {
  const {a,b,stats,engine,setMedia} = makeEnv();
  engine.ensure();
  setMedia(b);
  const reads=stats.mediaReads;
  engine.setAdMuted(true);
  assert.equal(stats.mediaReads,reads);
  assert.equal(stats.sources,1);
  assert.equal(stats.disconnects,0);
  assert.equal(a.listeners.get("play").size,1);
  assert.equal(b.listeners.get("play"),undefined);
  engine.ensure(); // explicit feature request may rebind
  assert.equal(stats.sources,2);
  assert.equal(stats.disconnects,1);
  assert.equal(stats.gains[1].value,0);
  engine.setAdMuted(false);
  assert.equal(stats.sources,2);
  assert.equal(stats.gains[1].value,1);
  assert.equal(a.listeners.get("play").size,0);
});
