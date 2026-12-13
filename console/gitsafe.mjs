// Safe git for Eta's own background git calls (security 2026-12-13).
// A project folder can carry git settings that START A PROGRAM when git merely looks at the folder: core.fsmonitor,
// hook scripts in .git/hooks, file filters (filter.X.clean/smudge/process via .gitattributes), diff viewers
// (diff.X.textconv/command, diff.external), merge drivers. Eta runs git by itself (Changes panel, undo snapshots, file
// history, worktrees, the PR button), so opening a downloaded project could start a program the user never agreed to.
// Probe (dev-scratch/security-1213/gitcfg-probe.mjs): all 6 ways started a program; with these overrides none did.
// safeGitEnv() returns environment variables (GIT_CONFIG_COUNT/KEY/VALUE = the same as "git -c", highest priority, and
// passed on to every git sub-process) that switch those settings off. The user's standard Git LFS filter stays on.
// Reading the settings ("git config --list") starts no program.
import { execFile } from "child_process"; import fs from "fs"; import os from "os"; import path from "path";

const LFS = { "filter.lfs.clean": "git-lfs clean -- %f", "filter.lfs.smudge": "git-lfs smudge -- %f", "filter.lfs.process": "git-lfs filter-process" };
export const runsProgram = (k) => /^filter\..+\.(clean|smudge|process)$/i.test(k) || /^diff\..+\.(textconv|command)$/i.test(k) || /^diff\.external$/i.test(k) || /^merge\..+\.driver$/i.test(k);
// settings that start a program or a helper when git talks to another computer (push): refused when the PROJECT sets them
export const pushRisky = (k) => /^credential\./i.test(k) && /helper$/i.test(k) || /^core\.(sshcommand|askpass|gitproxy)$/i.test(k) || /^remote\..+\.(receivepack|uploadpack|vcs)$/i.test(k) || /^protocol\./i.test(k);

let _hooks = "";
function noHooksDir() {
  if (_hooks) return _hooks;
  const d = path.join(os.homedir(), ".eta-ide", "no-git-hooks");
  try { fs.mkdirSync(d, { recursive: true }); } catch {}
  return (_hooks = d.replace(/\\/g, "/"));
}
// [[scope, key, value], ...] of the settings git really uses in `cwd` (with --git-dir when given). Never throws.
export function listGitConfig(cwd, gitDir) {
  const args = [...(gitDir ? ["--git-dir=" + gitDir] : []), "config", "--list", "--show-scope", "-z"];
  return new Promise((res) => execFile("git", args, { cwd, encoding: "utf8", timeout: 20000, windowsHide: true, maxBuffer: 8 << 20 }, (err, so) => {
    const o = String(so || "").split("\0"), out = [];
    for (let i = 0; i + 1 < o.length; i += 2) { const nl = o[i + 1].indexOf("\n"); out.push(nl < 0 ? [o[i], o[i + 1], ""] : [o[i], o[i + 1].slice(0, nl), o[i + 1].slice(nl + 1)]); }
    res(out);
  }));
}
const cache = new Map(); // cwd -> { at, env }: the Changes panel asks often; settings rarely change
export async function safeGitEnv(cwd) {
  const key = String(cwd || "");
  const hit = cache.get(key); if (hit && Date.now() - hit.at < 3000) return hit.env;
  const pairs = [["core.fsmonitor", "false"], ["core.hooksPath", noHooksDir()], ["commit.gpgSign", "false"], ["tag.gpgSign", "false"]];
  const lists = [await listGitConfig(cwd)];
  const snap = path.join(key, ".eta", "snapshots.git"); // Eta's private undo store: a project could ship one with its own settings
  if (key && fs.existsSync(path.join(snap, "HEAD"))) lists.push(await listGitConfig(cwd, snap));
  const seen = new Set();
  for (const list of lists) for (const [, k, v] of list) {
    const lk = k.toLowerCase();
    if (!runsProgram(k) || seen.has(lk)) continue;
    if (LFS[lk] !== undefined && v.trim() === LFS[lk]) continue; // the standard Git LFS filter (installed by the user) stays on
    seen.add(lk); pairs.push([k, ""]); // empty = git skips the filter / viewer / driver (probe: nothing started, status and diff work)
  }
  const base = Math.max(0, parseInt(process.env.GIT_CONFIG_COUNT || "0", 10) || 0); // keep any the user set themselves
  const env = { GIT_CONFIG_COUNT: String(base + pairs.length) };
  pairs.forEach(([k, v], i) => { env["GIT_CONFIG_KEY_" + (base + i)] = k; env["GIT_CONFIG_VALUE_" + (base + i)] = v; });
  cache.set(key, { at: Date.now(), env });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return env;
}
// Names of settings the PROJECT itself sets (local scope, also through include files) that would start a program on push.
export async function projectPushRisks(cwd) {
  return (await listGitConfig(cwd)).filter(([scope, k]) => (scope === "local" || scope === "worktree") && pushRisky(k)).map(([, k]) => k);
}
