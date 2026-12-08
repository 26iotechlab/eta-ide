// Eta IDE scoreboard runner.
// For every task and every run number: copy the task start files into a fresh temp folder, send the task prompt
// to a RUNNING Eta engine (HTTP API), wait until the run is finished, then run the hidden check on the result.
// This script never starts an engine or a model. Start the engine yourself first.
//
// Usage:
//   node run-scoreboard.mjs --dry-run                 list what would run, touch nothing
//   node run-scoreboard.mjs                           all tasks, 3 runs each
//   node run-scoreboard.mjs --only bug-,feat-01 --runs 1 --timeout-min 10 --out my-results
// Env: ETA_ENGINE_URL (default http://127.0.0.1:8710)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listTasks, copyDir, runCheck, ROOT } from "./lib.mjs";

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const BASE = (process.env.ETA_ENGINE_URL || "http://127.0.0.1:8710").replace(/\/+$/, "");
const RUNS = Math.max(1, Number(opt("--runs", 3)));
const TIMEOUT_MS = Math.max(1, Number(opt("--timeout-min", 15))) * 60000;
const ONLY = opt("--only", "").split(",").map((s) => s.trim()).filter(Boolean);
const DRY = flag("--dry-run");

const tasks = listTasks(ONLY);
if (!tasks.length) { console.error("No tasks match."); process.exit(1); }

if (DRY) {
  console.log("DRY RUN: nothing will be started, copied or sent.");
  console.log("Engine URL: " + BASE + "   runs per task: " + RUNS + "   timeout per run: " + TIMEOUT_MS / 60000 + " min\n");
  let n = 0;
  for (const { meta } of tasks) for (let r = 1; r <= RUNS; r++) { n++; console.log(String(n).padStart(3) + ". " + meta.id.padEnd(28) + " run " + r + "/" + RUNS + "  [" + meta.language + ", " + meta.difficulty + ", " + meta.category + "]"); }
  console.log("\n" + tasks.length + " tasks x " + RUNS + " runs = " + n + " runs would be executed.");
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, p, body) {
  const res = await fetch(BASE + p, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(method + " " + p + " -> HTTP " + res.status + " " + text.slice(0, 200));
  return data;
}

// Send the prompt. /api/message may treat a short text as chat, so fall back to /api/spawn which always starts a task run.
async function startRun(prompt, workspace) {
  const m = await api("POST", "/api/message", { message: prompt, ws: workspace, autoApprove: true });
  if (m.kind === "task" && m.runId) return m.runId;
  const s = await api("POST", "/api/spawn", { task: prompt, workspace, autoApprove: true });
  if (s.runId) return s.runId;
  throw new Error("engine did not start a run: " + JSON.stringify(s).slice(0, 200));
}

// Wait until the run is not "running" any more. Answers questions the agent asks so it cannot get stuck.
async function waitForRun(runId) {
  const handled = new Set();
  const t0 = Date.now();
  for (;;) {
    const r = await api("GET", "/api/run?id=" + encodeURIComponent(runId));
    for (const e of r.events || []) {
      if (!e.id || handled.has(e.id)) continue;
      if (e.type === "approval") { handled.add(e.id); await api("POST", "/api/approve", { id: e.id, ok: true }); }
      else if (e.type === "plan_review") { handled.add(e.id); await api("POST", "/api/plan-decision", { id: e.id, action: "approve" }); }
      else if (e.type === "ask_user") { handled.add(e.id); await api("POST", "/api/ask-user-answer", { id: e.id, answer: "Use your best judgment and continue. Do not ask again." }); }
    }
    if (r.status !== "running") return { status: r.status, events: (r.events || []).length };
    if (Date.now() - t0 > TIMEOUT_MS) {
      try { await api("POST", "/api/cancel", { runId }); } catch {}
      await sleep(3000);
      return { status: "timeout", events: (r.events || []).length };
    }
    await sleep(2000);
  }
}

// Check that an engine answers before starting. This is a plain GET, it does not start anything.
let health;
try { health = await api("GET", "/api/health"); } catch (e) {
  console.error("Cannot reach the Eta engine at " + BASE + " (" + e.message + ").\nStart it first, or set ETA_ENGINE_URL. Nothing was run.");
  process.exit(2);
}
if (health.configured === false || health.eta === false) console.error("Warning: engine health says the model is not ready: " + JSON.stringify(health));

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const OUT = path.resolve(opt("--out", path.join(ROOT, "results", stamp)));
fs.mkdirSync(OUT, { recursive: true });
const startedAt = new Date().toISOString();
const rows = [];

function summarize() {
  const per = new Map();
  for (const r of rows) {
    const p = per.get(r.task) || { task: r.task, category: r.category, difficulty: r.difficulty, language: r.language, runs: 0, passed: 0, errors: 0, seconds: [] };
    p.runs++; if (r.pass) p.passed++; if (r.status === "infra-error") p.errors++; p.seconds.push(r.seconds);
    per.set(r.task, p);
  }
  return [...per.values()];
}

function writeResults(finished) {
  const perTask = summarize();
  const total = rows.length, passed = rows.filter((r) => r.pass).length;
  const byCat = {};
  for (const r of rows) { const c = (byCat[r.category] ||= { runs: 0, passed: 0 }); c.runs++; if (r.pass) c.passed++; }
  const json = {
    note: "Only runs that really happened are listed. A run counts as passed only when the hidden check exited 0.",
    finished, engineUrl: BASE, model: health.model || null, provider: health.kind || null, startedAt, endedAt: new Date().toISOString(),
    runsPerTask: RUNS, timeoutMinutes: TIMEOUT_MS / 60000, totalRuns: total, passedRuns: passed,
    passRate: total ? passed / total : null, byCategory: byCat, perTask, runs: rows,
  };
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(json, null, 2));
  const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "n/a");
  const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(0) : "-");
  const L = [];
  L.push("# Eta IDE scoreboard results", "");
  L.push("- Engine: " + BASE + "   model: " + (health.model || "unknown"));
  L.push("- Started: " + startedAt + (finished ? "   Finished: " + json.endedAt : "   STATUS: NOT FINISHED (partial results)"));
  L.push("- Runs per task: " + RUNS + "   timeout per run: " + TIMEOUT_MS / 60000 + " min");
  L.push("- **Overall: " + passed + " of " + total + " runs passed (" + pct(passed, total) + ")**", "");
  L.push("## By category", "", "| Category | Passed | Runs | Rate |", "|---|---|---|---|");
  for (const [c, v] of Object.entries(byCat)) L.push("| " + c + " | " + v.passed + " | " + v.runs + " | " + pct(v.passed, v.runs) + " |");
  L.push("", "## By task", "", "| Task | Category | Difficulty | Passed | Avg seconds | Per run |", "|---|---|---|---|---|---|");
  for (const p of perTask) {
    const marks = rows.filter((r) => r.task === p.task).map((r) => (r.pass ? "pass" : r.status === "infra-error" ? "error" : r.status === "timeout" ? "timeout" : "FAIL")).join(", ");
    L.push("| " + p.task + " | " + p.category + " | " + p.difficulty + " | " + p.passed + "/" + p.runs + " | " + avg(p.seconds) + " | " + marks + " |");
  }
  const failed = rows.filter((r) => !r.pass);
  L.push("", "## Failures (all shown, none hidden)", "");
  if (!failed.length) L.push("None.");
  for (const r of failed) L.push("- " + r.task + " run " + r.run + ": " + r.status + (r.error ? " (" + r.error.slice(0, 160) + ")" : "") + (r.checkOutput ? " - check said: " + r.checkOutput.split("\n").slice(-1)[0].slice(0, 160) : ""));
  L.push("", "Note: a run with status infra-error never reached the model properly (engine or network problem). It is counted as not passed and listed above.");
  fs.writeFileSync(path.join(OUT, "results.md"), L.join("\n") + "\n");
}

console.log("Engine: " + BASE + "  tasks: " + tasks.length + "  runs each: " + RUNS + "\nResults go to: " + OUT + "\n");
let consecutiveInfra = 0, aborted = false;
outer: for (const { dir, meta } of tasks) {
  for (let run = 1; run <= RUNS; run++) {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), "eta-score-" + meta.id + "-"));
    copyDir(path.join(dir, "start"), ws);
    const row = { task: meta.id, run, category: meta.category, difficulty: meta.difficulty, language: meta.language, status: "", pass: false, seconds: 0, runId: null, checkOutput: "", error: "" };
    const t0 = Date.now();
    try {
      row.runId = await startRun(meta.prompt, ws);
      const w = await waitForRun(row.runId);
      row.status = w.status; // done | error | cancelled | timeout (engine's own word)
    } catch (e) {
      row.status = "infra-error"; row.error = String(e.message || e);
    }
    row.seconds = Math.round((Date.now() - t0) / 100) / 10;
    // The check always runs on whatever is in the folder, even after an engine error, so partial work still counts honestly.
    const c = runCheck(dir, ws);
    row.pass = c.pass && row.status !== "infra-error";
    row.checkOutput = c.pass ? "" : c.output;
    try { copyDir(ws, path.join(OUT, "workspaces", meta.id + "-run" + run)); } catch {}
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch {}
    rows.push(row);
    writeResults(false);
    console.log((row.pass ? "PASS " : "FAIL ") + meta.id.padEnd(28) + " run " + run + "/" + RUNS + "  " + row.seconds + "s  engine=" + row.status);
    consecutiveInfra = row.status === "infra-error" ? consecutiveInfra + 1 : 0;
    if (consecutiveInfra >= 3) { console.error("Three engine errors in a row. Stopping. Results so far are saved."); aborted = true; break outer; }
  }
}
writeResults(!aborted);
const ok = rows.filter((r) => r.pass).length;
console.log("\nDone: " + ok + " of " + rows.length + " runs passed. See " + path.join(OUT, "results.md"));
process.exit(aborted ? 3 : 0);
