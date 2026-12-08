// Self-test of the 30 tasks. No model and no engine are needed.
// For every task: (a) the check must FAIL on the starting code, (b) the check must PASS once solution/ is applied.
// Usage: node verify-tasks.mjs [id-part ...]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listTasks, copyDir, runCheck } from "./lib.mjs";

const tasks = listTasks(process.argv.slice(2));
const REQUIRED = ["id", "title", "prompt", "language", "difficulty", "files", "category", "check"];
let ok = 0;
const bad = [];

for (const { dir, meta } of tasks) {
  const problems = [];
  for (const k of REQUIRED) if (meta[k] === undefined || meta[k] === "") problems.push("task.json missing " + k);
  if (!["easy", "medium", "hard"].includes(meta.difficulty)) problems.push("bad difficulty");
  if (meta.id !== path.basename(dir)) problems.push("id does not match folder name");
  for (const f of meta.files || []) if (!fs.existsSync(path.join(dir, "start", f))) problems.push("missing start file " + f);
  if (!fs.existsSync(path.join(dir, "solution"))) problems.push("no solution folder");
  if (!fs.existsSync(path.join(dir, meta.check || "x"))) problems.push("check file missing");

  let startResult = "skipped", solResult = "skipped";
  if (!problems.length) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "verify-"));
    try {
      copyDir(path.join(dir, "start"), tmp);
      const a = runCheck(dir, tmp);
      if (a.pass) problems.push("check PASSES on the starting code (it must fail)");
      if (a.timedOut) problems.push("check timed out on the starting code");
      startResult = a.pass ? "PASS(!)" : "fail";
      copyDir(path.join(dir, "solution"), tmp);
      const b = runCheck(dir, tmp);
      if (!b.pass) problems.push("check FAILS with the solution: " + b.output.slice(-300));
      solResult = b.pass ? "pass" : "FAIL(!)";
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const good = problems.length === 0;
  if (good) ok++; else bad.push({ id: meta.id, problems });
  console.log((good ? "OK   " : "BAD  ") + meta.id.padEnd(28) + " start=" + startResult + " solution=" + solResult);
}

console.log("\n" + ok + " of " + tasks.length + " tasks verified");
for (const b of bad) console.log("PROBLEM " + b.id + ": " + b.problems.join(" | "));
process.exit(bad.length ? 1 : 0);
