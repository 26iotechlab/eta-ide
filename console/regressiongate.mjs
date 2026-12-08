// regressiongate.mjs - after a run: did the project's OLD tests break, or do only the NEW tests that the agent wrote fail?
//
// AUDIT 2026-12-07 (short real run, task 10): the run ended "not complete" (a new command was missing, so the agent's own new tests failed),
// and the old tests all still passed (8 passing). The after-run check ran the whole project command again, saw one failure and said
// "PASSED before this run but FAILS now - the agent likely broke existing behaviour. Consider Revert." That was wrong and could make a user
// throw away good work. Now, when the command fails and the run created test files, the command is run once more WITHOUT those new test
// files. Only if it still fails is it a real regression.
import fs from "node:fs/promises";
import path from "node:path";

const SAFE_NAME = /^[\w./-]+$/;

// Which test files did THIS run create? created: the engine's own list of newly created files (always right when it has the file);
// written: every file the run wrote; snap: the code files that were there when the run started (a Map or a Set of paths).
// A written file that is not in the start list counts as new only when that list is complete: a big project cuts the list short,
// and then an old test file could be mistaken for a new one and its real failures would be hidden.
export function newTestFiles({ created = [], written = [], snap = null, snapFull = false, isTest } = {}) {
  const out = new Set(created || []);
  if (snap && typeof snap.has === "function" && !snapFull) for (const f of written || []) if (!snap.has(f)) out.add(f);
  return [...out].filter((f) => typeof f === "string" && f && (typeof isTest !== "function" || isTest(f)));
}

// newTests: paths (relative to root) of test files this run created. sh(cmd) -> Promise<{ ok, out }>.
// Returns { ran, ok, out, files }: ran=false when there was nothing to leave out (then the first result stands).
export async function oldTestsStillPass({ root, cmd, newTests, sh }) {
  const files = [...new Set(newTests || [])].filter((f) => typeof f === "string" && f && !path.isAbsolute(f) && !f.split(/[\\/]/).includes(".."));
  if (!files.length || !cmd) return { ran: false, ok: null, out: "", files: [] };
  if (/\bpytest\b/.test(cmd) && files.every((f) => SAFE_NAME.test(f))) {
    const r = await sh(cmd + files.map((f) => ` --ignore=${f}`).join(""));
    return { ran: true, ok: !!(r && r.ok), out: String((r && r.out) || ""), files };
  }
  // every other test tool finds the new files by itself: move them aside while the project's tests run; they always come back
  const moved = [];
  try {
    for (const f of files) {
      const src = path.join(root, f), dst = path.join(root, ".eta", "hidden-tests", f.replace(/[\\/:]+/g, "__") + ".hidden");
      try { await fs.access(src); await fs.mkdir(path.dirname(dst), { recursive: true }); await fs.rename(src, dst); moved.push([src, dst]); } catch {}
    }
    if (!moved.length) return { ran: false, ok: null, out: "", files: [] }; // the new files are not there any more: nothing was left out
    const r = await sh(cmd);
    return { ran: true, ok: !!(r && r.ok), out: String((r && r.out) || ""), files };
  } finally {
    for (const [src, dst] of moved) { try { await fs.mkdir(path.dirname(src), { recursive: true }); await fs.rename(dst, src); } catch {} }
  }
}
