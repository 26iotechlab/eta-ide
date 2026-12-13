// gitref.mjs — SECURITY 2026-12-13. A branch name comes from the project's own git data, and git allows names like
// "x&mkdir,a" or "x;touch${IFS}a". Put into a command line, such a name runs a command. Two rules close this:
//  1) safeRefName(): only plain names pass (letters, digits, . _ / -), never one that starts with "-" (git would read an option);
//  2) runArgs(): git and gh are started with an argument list, never through a command shell.
import { execFile } from "child_process";
import { safeGitEnv } from "./gitsafe.mjs";

export function safeRefName(name) {
  const s = String(name ?? "").trim();
  if (!s || s.length > 200) return "";
  if (!/^[A-Za-z0-9._/-]+$/.test(s)) return "";
  if (s.startsWith("-") || s.startsWith("/") || s.endsWith("/") || s.endsWith(".") || s.includes("..") || s.includes("//") || /\.lock$/i.test(s)) return "";
  return s;
}

// Runs a program with an argument list (no shell). Same reply shape as server.mjs sh(): { ok, out }.
// git and gh (gh starts git itself) run in safe git mode: the project's git settings cannot start programs (gitsafe.mjs).
// { trusted: true } = the user trusted this folder: git behaves as usual (for example the project's pre-push hook runs).
export async function runArgs(cwd, file, args, timeout = 90000, { trusted = false } = {}) {
  const safe = !trusted && (file === "git" || file === "gh") ? await safeGitEnv(cwd) : null;
  return new Promise((res) => execFile(file, args, { cwd, timeout, maxBuffer: 4 << 20, windowsHide: true, ...(safe ? { env: { ...process.env, ...safe } } : {}) },
    (err, so, se) => res({ ok: !err, out: ((so || "") + (se || "")).slice(-3000) })));
}
