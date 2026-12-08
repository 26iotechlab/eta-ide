// Shared helpers for verify-tasks.mjs and run-scoreboard.mjs. No model or engine is used here.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const TASKS_DIR = path.join(ROOT, "tasks");

export function listTasks(filter = []) {
  const out = [];
  for (const name of fs.readdirSync(TASKS_DIR).sort()) {
    const dir = path.join(TASKS_DIR, name);
    const metaFile = path.join(dir, "task.json");
    if (!fs.existsSync(metaFile)) continue;
    const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
    if (filter.length && !filter.some((f) => meta.id.includes(f))) continue;
    out.push({ dir, meta });
  }
  return out;
}

export function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
}

let _py;
export function pythonCmd() {
  if (_py) return _py;
  for (const c of ["python", "python3", "py"]) {
    const r = spawnSync(c, ["--version"], { encoding: "utf8" });
    if (r.status === 0) return (_py = c);
  }
  throw new Error("Python 3 was not found on PATH");
}

// Runs the hidden check of a task inside a workspace folder. Pass = exit code 0.
export function runCheck(taskDir, workspace, timeoutMs = 90000) {
  const meta = JSON.parse(fs.readFileSync(path.join(taskDir, "task.json"), "utf8"));
  const checkFile = path.join(taskDir, meta.check);
  const t0 = Date.now();
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
  const r = meta.check.endsWith(".py")
    ? spawnSync(pythonCmd(), ["-B", checkFile], { cwd: workspace, encoding: "utf8", timeout: timeoutMs, env })
    : spawnSync(process.execPath, [checkFile], { cwd: workspace, encoding: "utf8", timeout: timeoutMs, env });
  const text = ((r.stdout || "") + (r.stderr || "")).trim();
  return {
    pass: r.status === 0,
    exitCode: r.status,
    timedOut: !!(r.error && r.error.code === "ETIMEDOUT"),
    seconds: (Date.now() - t0) / 1000,
    output: text.slice(-1500),
  };
}
