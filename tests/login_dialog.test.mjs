import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const guard = readFileSync(new URL("../src-tauri/src/reload_guard.js", import.meta.url), "utf8");

function player(loggedIn, answer) {
  const events = {};
  let questions = 0;
  const window = {
    addEventListener(name, callback) { events[name] = callback; },
    ytcfg: { get: () => loggedIn },
    confirm() { questions++; return answer; },
  };
  window.top = window;
  runInNewContext(guard, {
    window, document: window, location: { origin: "https://music.youtube.com" },
  });
  return (selector) => {
    let prevented = false;
    let stopped = false;
    events.click({
      isTrusted: true,
      button: 0,
      composedPath: () => [{ matches: list => list.split(",").includes(selector) }],
      preventDefault() { prevented = true; },
      stopImmediatePropagation() { stopped = true; },
    });
    assert.equal(prevented, stopped);
    return [questions, prevented];
  };
}

test("sign-in requires confirmation on every click", () => {
  const click = player(false, false);
  assert.deepEqual(click(".sign-in-link"), [1, true]);
  assert.deepEqual(click("ytmusic-sign-in-button-renderer"), [2, true]);
  assert.deepEqual(player(false, true)(".sign-in-link"), [1, false]);
});

test("comment confirmation only appears for guests", () => {
  const editor = "ytmusic-comment-simplebox-renderer";
  assert.deepEqual(player(false, false)(editor), [1, true]);
  assert.deepEqual(player(false, true)(editor), [1, false]);
  assert.deepEqual(player(true, false)(editor), [0, false]);
  assert.deepEqual(player(false, false)("button"), [0, false]);
});
