// VERDICT1 (2026-12-08): run the model's NEW tests against the OLD code, in a scratch copy (the user's folder is never touched).
// Used for two things (reports\verdict-rootcause-20261208.md section 6):
//  1. proof: a new test that fails on the old code and passes now really checks the change ("Done" may then say "proven");
//  2. refactor tasks ("keep exactly the same results"): a model test that is red now AND red on the old code tests behaviour that
//     never existed, so it is a wrong test (replay: task 06 in both focus runs).
// The "keep it working" rule variant (a guard rule whose test fails on the old code) is NOT built yet: the report warns it needs care for
// commands whose output the task changes (task 03 rule 6). Deferred on purpose.
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { failedTestNames } from "./leangeneral.mjs";

const SKIP = new Set([".git", "node_modules", "__pycache__", ".pytest_cache", ".eta", ".venv", "venv", "dist", "target", "bin", "obj"]);
const MAX_BYTES = 5 * 1024 * 1024;

export function isRefactorTask(task) {
  const t = String(task || "");
  return /\brefactor/i.test(t) && /(same|identical|unchanged|keep)[^.]{0,60}(result|behaviou?r|output)|(result|behaviou?r|output)s?[^.]{0,40}(must not|should not|does not|must stay|stays?)\s*(change|the same)|without changing/i.test(t);
}

export function pyTestNames(src) {
  return [...String(src || "").matchAll(/^(?:async\s+)?def\s+(test\w*)\s*\(/gm)].map((m) => m[1]);
}

// a copy of the project where every code file the run changed has its start text again and every file the run created is gone,
// except `keep` (the new test files to run there). snap = the start snapshot (Map rel -> text), now = the current snapshot.
export async function oldCodeCopy(root, snap, now, keep = [], changed = null) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "eta-oldcode-"));
  await fs.cp(root, tmp, { recursive: true, filter: async (s) => {
    const b = path.basename(s); if (SKIP.has(b)) return false;
    try { const st = await fs.stat(s); if (st.isFile() && st.size >= MAX_BYTES) return false; } catch {}
    return true;
  } });
  const keepSet = new Set(keep.map((f) => String(f).replace(/\\/g, "/")));
  const list = changed || [...new Set([...now.keys(), ...snap.keys()])].filter((f) => snap.get(f) !== now.get(f));
  for (const f of list) {
    if (keepSet.has(f)) continue;
    const dst = path.join(tmp, f);
    try { if (snap.has(f)) { await fs.mkdir(path.dirname(dst), { recursive: true }); await fs.writeFile(dst, snap.get(f), "utf8"); } else await fs.rm(dst, { force: true }); } catch {}
  }
  return tmp;
}

// which test names of `file` failed in a pytest output (FAILED lines), or all of them when the file could not even be collected on the old code
export function failedOnOld(out, file, names) {
  const o = String(out || ""); const f = String(file).replace(/\\/g, "/");
  const esc = f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\//g, "[\\\\/]");
  if (new RegExp(`^ERROR\\s+${esc}\\b|ERROR collecting ${esc}\\b`, "m").test(o)) return new Set(names);
  if (/^(?:E\s+)?(?:ImportError|ModuleNotFoundError)\b/m.test(o) && !/\bpassed\b/.test(o) && !/^FAILED/m.test(o)) return new Set(names);
  let got = null;
  for (const [k, v] of failedTestNames(o)) if (k === f || k.endsWith("/" + f) || f.endsWith("/" + k)) got = new Set([...(got || []), ...v]);
  return new Set([...(got || [])].filter((n) => names.includes(n)));
}
