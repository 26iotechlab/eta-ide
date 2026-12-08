// AUDIT 2026-12-07: the reality harness driver now records the machine (free memory, GPU) and the model speed lines of every run,
// keeps the events of a run that hit the deadline, and does not count the engine's "still writing" progress lines as progress.
// This runs the REAL driver against a fake engine (no model, no GPU). Skipped when the harness folder is not on this machine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";

const DRIVER = process.env.REALITY_DRIVER_UNDER_TEST || "D:/eta-ide/dev-scratch/reality/reality-driver.mjs"; // the env name is only for checking that this test can fail (mutation check)
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 500) : "")); } };
if (!fs.existsSync(DRIVER)) { console.log("skip  the reality harness driver is not on this machine"); console.log("\n0 passed, 0 failed"); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rdrv-"));
const TASKS = path.join(tmp, "tasks", "01-demo");
fs.mkdirSync(path.join(TASKS, "start"), { recursive: true });
fs.writeFileSync(path.join(TASKS, "task.txt"), "Write done into hello.txt");
fs.writeFileSync(path.join(TASKS, "start", "hello.txt"), "not yet");
fs.writeFileSync(path.join(TASKS, "check.mjs"), 'import fs from "node:fs"; const t = fs.readFileSync(process.argv[2] + "/hello.txt", "utf8"); console.log(t.includes("done") ? "ok" : "hello.txt does not say done"); process.exit(t.includes("done") ? 0 : 1);\n');

const SPEED_LINES = [
  "tests-of-existing: model speed: 21.5 tokens per second while writing, and 140 tokens per second while reading the prompt (reported by the model server)",
  "tests-of-existing: model speed: about 10 characters per second, which is about 2.9 tokens per second (our own count over 70s, the call was cut; an estimate)",
  "lean general path: rule 2: model speed: 22.7 tokens per second while writing (reported by the model server)",
];
let MODE = "normal", POLLS = 0, CANCELS = 0;
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/api/message") {
      let body = {}; try { body = JSON.parse(b); } catch {}
      if (MODE === "normal") fs.writeFileSync(path.join(body.ws, "hello.txt"), "done"); // the engine "did the work"
      POLLS = 0; return res.end(JSON.stringify({ kind: "task", runId: "r1" }));
    }
    if (u.pathname === "/api/cancel") { CANCELS++; return res.end("{}"); }
    if (u.pathname === "/api/run") {
      POLLS++;
      const base = [{ type: "log", text: "tests-of-existing: writing tests/test_x.py" }];
      if (MODE === "normal") return res.end(JSON.stringify(POLLS < 2 ? { status: "running", warnings: [], events: base } : { status: "done", warnings: [], events: [...base, ...SPEED_LINES.map((t) => ({ type: "log", text: t })), { type: "answer", text: "Done: all good" }] }));
      if (MODE === "deadline") return res.end(JSON.stringify({ status: "running", warnings: [], events: [...base, { type: "log", text: SPEED_LINES[0] }, ...Array.from({ length: POLLS }, (_, i) => ({ type: "log", text: `tests-of-existing: the model is still writing (${60 * (i + 1)}s so far, ${100 * (i + 1)} characters)` }))] }));
      if (MODE === "heartbeat") return res.end(JSON.stringify({ status: "running", warnings: [], events: [...base, ...Array.from({ length: POLLS }, (_, i) => ({ type: "log", text: i % 2 ? `tests-of-existing: waiting for the model (${60 * (i + 1)}s so far, no text yet)` : `tests-of-existing: the model is still writing (${60 * (i + 1)}s so far, 12 characters)` }))] }));
    }
    res.statusCode = 404; res.end("{}");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URLBASE = `http://127.0.0.1:${server.address().port}`;

function drive(extraEnv, extraArgs = []) {
  const out = fs.mkdtempSync(path.join(tmp, "out-"));
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [DRIVER, "--out", out, "--repeats", "1", "--only", "01", ...extraArgs], { env: { ...process.env, ETA_ENGINE_URL: URLBASE, TASKS_DIR: path.join(tmp, "tasks"), REALITY_POLL_MS: "250", ...extraEnv }, windowsHide: true });
    let so = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (so += c));
    const kill = setTimeout(() => { try { p.kill(); } catch {} }, 90000);
    p.on("close", (code) => { clearTimeout(kill); resolve({ code, out, so, ms: Date.now() - t0, read: (f) => (fs.existsSync(path.join(out, f)) ? fs.readFileSync(path.join(out, f), "utf8") : null) }); });
  });
}

// ---------- 1. a normal run: machine numbers and the model speed are recorded ----------
{
  MODE = "normal";
  const r = await drive({ REALITY_DEADLINE_MS: "30000", REALITY_STALL_MS: "30000" });
  ok(r.code === 0, "the driver ends normally", { code: r.code, so: r.so.slice(-300) });
  const tel = (r.read("telemetry.txt") || "").trim().split(/\r?\n/);
  ok(tel.length === 2 && /^task\trun\tlowest_free_memory_mb\ttotal_memory_mb\tgpu_memory_max_mb\tgpu_use_max_pct\tmodel_speed$/.test(tel[0]), "telemetry.txt has a header and one row per run", tel);
  const cols = (tel[1] || "").split("\t");
  ok(cols[0] === "01-demo" && cols[1] === "1" && Number(cols[2]) > 0 && Number(cols[3]) === Math.round(os.totalmem() / 1048576), "the row has the task, the run, the lowest free memory and the total memory", cols);
  ok(cols[4] === "-" || Number(cols[4]) >= 0, "GPU memory is a number, or '-' when there is no GPU tool on this PC", cols[4]);
  ok(/^3 call\(s\): slowest 2\.9, middle 21\.5, fastest 22\.7 tokens per second \(some from the model server, some our own estimate\)$/.test(cols[6] || ""), "the three model speed lines are read; the estimate is marked as an estimate", cols[6]);
  const sum = r.read("summary.txt") || "";
  ok(/Machine and model speed per run \(this PC has \d+ MB of memory\):/.test(sum) && /01-demo\s+run 1: lowest free memory \d+ MB/.test(sum) && /slowest 2\.9/.test(sum), "summary.txt has the machine section", sum.slice(-500));
  ok(/\tPASS\t/.test(r.read("results.txt") || ""), "results.txt keeps its old format (task, run, PASS)", r.read("results.txt"));
  ok((r.read("results.txt") || "").split(/\r?\n/)[0].startsWith("task\trun\tresult\tseconds\tengine_status\tengine_warnings\tcheck_reason"), "the results.txt header keeps its first 7 columns (VERDICT1 adds answer_level at the end), so older readers still work");
  ok(/machine: lowest free memory \d+ of \d+ MB; GPU memory at most .* MB; model speed: 3 call/.test(r.so), "the console shows the machine line after the run", r.so.slice(-500));
  ok(/model speed: 21\.5 tokens per second/.test(r.read("01-r1.events.txt") || ""), "the events file keeps the model speed lines");
}

// ---------- 2. a run that hits the deadline keeps its events (it used to lose them) ----------
{
  MODE = "deadline"; CANCELS = 0;
  const r = await drive({ REALITY_DEADLINE_MS: "2000", REALITY_STALL_MS: "60000" });
  const row = (r.read("results.txt") || "").trim().split(/\r?\n/)[1] || "";
  ok(/\tFAIL\t/.test(row) && /timeout-/.test(row), "the deadline ends the run with a timeout status", row);
  ok(CANCELS === 1, "the run is cancelled once", CANCELS);
  const ev = r.read("01-r1.events.txt");
  ok(ev && /writing tests\/test_x\.py/.test(ev) && /model speed: 21\.5/.test(ev), "the events file of a run that hit the deadline is saved", ev && ev.slice(0, 200));
  ok(/slowest 21\.5, middle 21\.5, fastest 21\.5 tokens per second \(numbers from the model server\)/.test(r.read("telemetry.txt") || ""), "the speed is recorded for a timed-out run too", r.read("telemetry.txt"));
}

// ---------- 3. "still writing" lines are not progress: a silent run is still caught as stalled ----------
{
  MODE = "heartbeat"; CANCELS = 0;
  const r = await drive({ REALITY_DEADLINE_MS: "60000", REALITY_STALL_MS: "1500" });
  const row = (r.read("results.txt") || "").trim().split(/\r?\n/)[1] || "";
  ok(/stalled-/.test(row), "only progress lines of the engine's heartbeat: the run is stopped as stalled", row);
  ok(r.ms < 30000 && CANCELS === 1, "it was stopped in seconds, not at the 60 s deadline", { ms: r.ms, CANCELS });
  ok(/No model speed|no speed line/.test(r.read("telemetry.txt") || ""), "a run with no speed line says so plainly", r.read("telemetry.txt"));
}

// ---------- 4. a dry run (no engine): no machine section, no crash ----------
{
  const r = await drive({}, ["--dry"]);
  ok(r.code === 0 && !/Machine and model speed/.test(r.read("summary.txt") || ""), "dry run: no machine section, no crash", r.so.slice(-300));
  const cols = ((r.read("telemetry.txt") || "").trim().split(/\r?\n/)[1] || "").split("\t");
  ok(cols[2] === "-", "dry run: free memory is '-' because nothing was sampled", cols);
}

server.close(); try { server.closeAllConnections?.(); } catch {}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
