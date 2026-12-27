import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
const units=await readFile(new URL("../src-tauri/src/work_units.rs",import.meta.url),"utf8");
const lib=await readFile(new URL("../src-tauri/src/lib.rs",import.meta.url),"utf8");
test("Work Unit attribution uses the official environment and validates process identity",()=>{
  assert.match(units,/env\.GetProcessInfos\(\)/);
  assert.match(units,/env\.UserDataFolder\(&mut folder\)/);
  assert.match(units,/canonicalize\(expected\)/);
  assert.match(units,/if own_environment \{ environment_snapshot\(&env\) \} else \{ None \}/);
  assert.match(units,/creation\(pid\) == Some\(observed_creation\)/);
  assert.match(units,/GetProcessTimes\(/);
  assert.match(units,/!self\.entries\.contains_key\(&pid\) && !reported\.contains\(&pid\)/);
  assert.match(units,/fn reparented_environment_processes_need_matching_lifetime\(/);
});
test("preview and production keep their existing identity and process model",()=>{
  assert.match(lib,/work_unit_udf = app\.path\(\)\.app_local_data_dir\(\)\.ok\(\)/);
  assert.match(lib,/work_units::install\(&webview, &work_unit_title, work_unit_udf\.as_deref\(\)\)/);
  assert.doesNotMatch(units,/SetCurrentProcessExplicitAppUserModelID|SetPriorityClass|SetProcessInformation|register_app_identity|ShellExecute|CreateProcess/);
  assert.doesNotMatch(lib,/--single-process(?:\s|")|--no-sandbox(?:\s|")/);
});
