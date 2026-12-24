// Private safety snapshots and Undo for agent runs (moved out of server.mjs so they can be tested on their own).
import * as fs from "fs"; import * as fsp from "fs/promises"; import * as path from "path"; import { exec, execFile } from "child_process"; import * as os from "os";
import { safeGitEnv } from "./gitsafe.mjs"; import { insideRoot, linkedEta } from "./pathguard.mjs";
const GIT = `git -c user.name="Eta IDE" -c user.email="eta@26io.local"`;
// Every command here is a git call Eta makes by itself: all run in safe git mode (security 2026-12-13, gitsafe.mjs), so a
// project's git settings (hooks, fsmonitor, filters) cannot start a program when Eta takes a snapshot or makes a worktree.
async function sh(cwd, cmd, timeout = 90000, extraEnv = null) {
  const env = { ...process.env, ...(await safeGitEnv(cwd)), ...(extraEnv || {}) };
  return new Promise((res) => exec(cmd, { cwd, timeout, maxBuffer: 4 << 20, windowsHide: true, env },
    (err, so, se) => res({ ok: !err, out: ((so || "") + (se || "")).slice(-3000) })));
}

// Keeps Eta's own folder out of the user's git: one line in the LOCAL .git/info/exclude (never committed, never pushed).
// Only when the folder already has git. Nothing else in the user's repository is touched.
export async function excludeEta(ws) {
  try {
    if (!(await sh(ws, "git rev-parse --is-inside-work-tree")).ok) return;
    const gd = (await sh(ws, "git rev-parse --git-common-dir")).out.trim();
    const gitDir = path.isAbsolute(gd) ? gd : path.join(ws, gd);
    const ex = path.join(gitDir, "info", "exclude"); if (!insideRoot(gitDir, ex)) return; // a link out of the git folder: leave it alone
    let cur = ""; try { cur = await fsp.readFile(ex, "utf8"); } catch {}
    if (!/^\.eta\/?$/m.test(cur)) { await fsp.mkdir(path.dirname(ex), { recursive: true }); await fsp.writeFile(ex, cur + (cur && !cur.endsWith("\n") ? "\n" : "") + ".eta/\n", "utf8"); }
  } catch {}
}

// ---- PRIVATE safety snapshots (Gokul, 2026-11-10: "fix it") ----
// Before: every run committed ALL the user's work (also secrets like .env) into the user's OWN branch, ran "git init" in
// folders without git, untracked node_modules in the user's index, and Undo did "git reset --hard" + "git clean"
// (moved the branch back and deleted the user's own new files). Now snapshots live in a hidden store inside the project,
// .eta/snapshots.git, with the project as its work tree. The user's .git, branch, index and history are never touched,
// and a folder without git stays without git. The project's .gitignore still applies.
const snapDir = (ws) => path.join(ws, ".eta", "snapshots.git");
const SNAP_EXCLUDE = ".eta/\n.git\n.git/\nnode_modules/\n__pycache__/\n*.pyc\n.venv/\nvenv/\n.next/\n.nuxt/\n.cache/\n.parcel-cache/\ntarget/\n";
const SG = (ws) => `git --git-dir="${snapDir(ws)}" --work-tree="${ws}" -c user.name="Eta IDE" -c user.email="eta@26io.local" -c core.autocrlf=false -c core.safecrlf=false -c core.longpaths=true -c gc.auto=0`;
// WINDOWS: git walks INTO a folder link (junction) as if it were a normal folder. Undo then changed and deleted files outside the project, and the
// outside text was copied into the undo store (BUG-039, 2026-12-24). These are the links that lead out of the project; every git call below leaves
// them out. On Linux git stores a link as a link and does not follow it, so nothing is needed there.
const NO_WALK = new Set([".eta", ".git", "node_modules", "__pycache__", ".venv", "venv", ".next", ".nuxt", ".cache", ".parcel-cache", "target"]);
export async function linksOut(ws) {
  const out = []; if (process.platform !== "win32") return out;
  let level = [""];
  while (level.length) {
    const next = [];
    for (let i = 0; i < level.length; i += 32) await Promise.all(level.slice(i, i + 32).map(async (d) => {
      let ents; try { ents = await fsp.readdir(path.join(ws, d), { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (NO_WALK.has(e.name)) continue; const rel = d ? d + "/" + e.name : e.name;
        if (e.isSymbolicLink()) {
          const full = path.join(ws, rel); if (!insideRoot(ws, full)) { out.push(rel); continue; }
          try { if ((await fsp.lstat(full)).isDirectory()) next.push(rel); } catch {} // a cloud-drive folder also looks like a link here
        } else if (e.isDirectory()) next.push(rel);
      }
    }));
    level = next;
  }
  return out;
}
const sgArgs = (ws) => SG(ws).match(/(?:[^\s"]+|"[^"]*")+/g).slice(1).map((a) => a.replace(/"/g, "")); // the options of SG(ws) for a call without a shell
const sg = (ws, args) => new Promise((res) => gitRaw(ws, [...sgArgs(ws), ...args], "utf8", (r) => res({ ok: r.ok, out: (r.out || "") + (r.err || "") }), 180000));
const butNot = (links) => ["--", ".", ...links.map((l) => ":(top,exclude,literal)" + l)];
async function addAll(ws, links) {
  if (!links.length) return sh(ws, `${SG(ws)} add -A`, 180000);
  for (let i = 0; i < links.length; i += 50) await sg(ws, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", ...links.slice(i, i + 50).map((l) => ":(top,literal)" + l)]); // an older undo store may hold them
  return sg(ws, ["add", "-A", ...butNot(links)]);
}
export async function gitSnapshot(ws) {
  if (linkedEta(ws)) return null; // the undo store itself would be outside
  if (!(await sh(ws, "git --version")).ok) return null; // git not installed: no undo point, the run still works
  const d = snapDir(ws);
  if (!fs.existsSync(path.join(d, "HEAD"))) {
    await fsp.mkdir(d, { recursive: true });
    if (!(await sh(ws, `git --git-dir="${d}" init -q`)).ok) return null;
    await sh(ws, `git --git-dir="${d}" config core.bare false`);
    await fsp.mkdir(path.join(d, "info"), { recursive: true });
    await fsp.writeFile(path.join(d, "info", "exclude"), SNAP_EXCLUDE, "utf8");
  }
  await excludeEta(ws);
  await addAll(ws, await linksOut(ws));
  await sh(ws, `${SG(ws)} commit --allow-empty --no-verify -q -m "snapshot ${new Date().toISOString()}"`, 120000);
  const h = await sh(ws, `${SG(ws)} rev-parse HEAD`);
  return h.ok && /^[0-9a-f]{40}/.test(h.out.trim()) ? "eta:" + h.out.trim().split("\n").pop().trim() : null;
}
// Undo a run: files the run changed or deleted get their snapshot content back; files that appeared during the run
// (newer than its start) are removed. Files the user did not have in the snapshot and that are older stay.
export async function revertRun(r) {
  const ws = r.workspace;
  if (!String(r.snapshot).startsWith("eta:")) { // a run saved the old way (a commit in the user's repo): restore files only, never move the branch
    const a = await sh(ws, `git checkout ${r.snapshot} -- .`);
    return { ok: a.ok, detail: a.out.slice(0, 200) };
  }
  if (linkedEta(ws)) return { ok: false, detail: "Undo did not run: " + linkedEta(ws) + " is a link that leads out of the project folder." };
  const h = r.snapshot.slice(4), S = SG(ws), links = await linksOut(ws);
  await addAll(ws, links);
  const added = (await sh(ws, `${S} diff --cached --name-only --no-renames --diff-filter=A ${h}`)).out.split("\n").map((x) => x.trim()).filter(Boolean);
  const a = links.length ? await sg(ws, ["checkout", "-f", h, ...butNot(links)]) : await sh(ws, `${S} checkout -f ${h} -- .`, 180000);
  const since = (r.started || Date.now()) - 2000; let removed = 0;
  for (const rel of added) {
    const f = path.join(ws, rel); if (!insideRoot(ws, path.dirname(f))) continue; // never delete outside the project
    try { if (fs.statSync(f).mtimeMs >= since) { fs.rmSync(f, { force: true }); removed++; } } catch {}
  }
  await sh(ws, `${S} reset -q`); // the private store's own index back to its last snapshot
  return { ok: a.ok, detail: (a.ok ? `restored the files, removed ${removed} new file(s)` : a.out).slice(0, 200) };
}

// A file's content as it was at a run's snapshot (job B2: undo one block). Returns the text, null when the file did
// not exist at the snapshot, undefined when not supported (not an "eta:" snapshot, a binary file, not UTF-8 text).
// With { raw: true } it returns the bytes (Buffer) and does no text checks. Uses git without a shell (no quoting risk).
export async function readSnapshotFile(r, rel, opts = {}) {
  const ws = r?.workspace, snap = String(r?.snapshot || "");
  if (!ws || !/^eta:[0-9a-f]{40}$/.test(snap)) return undefined;
  const p = String(rel || "").replace(/\\/g, "/").replace(/^\.\//, "");
  if (!p || p.includes("\0")) return null;
  const args = sgArgs(ws);
  const run = (extra, enc) => new Promise((res) => gitRaw(ws, [...args, ...extra], enc, res));
  const spec = `${snap.slice(4)}:${p}`;
  if (!(await run(["cat-file", "-e", spec], "utf8")).ok) return null; // not in the snapshot
  const got = await run(["cat-file", "blob", spec], "buffer");
  if (!got.ok) throw new Error("could not read the snapshot: " + String(got.err).slice(0, 200));
  const buf = got.out;
  if (opts.raw) return buf;
  const hasNul = (b) => b.subarray(0, 8000).includes(0);
  if (hasNul(buf)) return undefined;
  try { const fd = fs.openSync(path.join(ws, p), "r"); try { const b = Buffer.alloc(8000); const n = fs.readSync(fd, b, 0, 8000, 0); if (hasNul(b.subarray(0, n))) return undefined; } finally { fs.closeSync(fd); } } catch {}
  const text = buf.toString("utf8");
  return Buffer.from(text, "utf8").equals(buf) ? text : undefined; // bytes that are not UTF-8 would be damaged on write-back
}
// The tree (the exact set of file contents) of an "eta:" snapshot, or null. Two snapshots with the same tree hold the same files (B3).
export async function snapshotTree(ws, snap) {
  if (!ws || !/^eta:[0-9a-f]{40}$/.test(String(snap || ""))) return null;
  const args = sgArgs(ws);
  const r = await new Promise((res) => gitRaw(ws, [...args, "rev-parse", snap.slice(4) + ":"], "utf8", res)); // "<commit>:" = the commit's root tree (no shell, so no ^ problem on Windows)
  const t = r.ok ? String(r.out).trim() : "";
  return /^[0-9a-f]{40}$/.test(t) ? t : null;
}
function gitRaw(cwd, args, encoding, done, timeout = 60000, extraEnv = null) {
  safeGitEnv(cwd).then((safe) => execFile("git", args, { cwd, encoding, maxBuffer: 64 << 20, timeout, windowsHide: true, env: { ...process.env, ...safe, ...(extraEnv || {}) } }, (err, so, se) => done({ ok: !err, out: so, err: err ? (se || err.message) : "" })));
}

// ---- parallel agents: git worktree isolation ----
// Each parallel run works in its OWN worktree+branch so concurrent agents can't
// collide on files; afterward the user merges the good ones and discards the rest.
const gitLocks = new Map(); // serialize git ops per workspace (avoid index.lock races)
export function withGitLock(ws, fn) {
  const prev = gitLocks.get(ws) || Promise.resolve();
  const next = prev.then(() => fn(), () => fn());
  gitLocks.set(ws, next.then(() => {}, () => {}));
  return next;
}
// Removes a run's working copy and its branch. "git worktree remove" can fail on Windows (short path names, open files),
// and then the branch cannot be deleted; so the folder is removed directly and git's list is tidied first.
async function dropWorktree(ws, run) {
  if (run.wtPath) { await sh(ws, `git worktree remove --force "${run.wtPath}"`); try { fs.rmSync(run.wtPath, { recursive: true, force: true }); } catch {} await sh(ws, "git worktree prune"); }
  if (run.branch) await sh(ws, `git branch -D ${run.branch}`);
}
export async function makeWorktree(ws, runId) {
  return withGitLock(ws, async () => {
    // Needs the user's own git; without it the run goes direct (with a private snapshot). The start point is a commit
    // made from a TEMPORARY index (git commit-tree): the user's branch, index and files do not change.
    if (!(await sh(ws, "git rev-parse --is-inside-work-tree")).ok) return null;
    await excludeEta(ws);
    const idx = path.join(os.tmpdir(), `eta-idx-${runId}-${Date.now().toString(36)}`);
    // the temporary index goes in through the process environment (a "set X=..&&" shell prefix was not reliable)
    const tmpIdx = { GIT_INDEX_FILE: idx };
    const links = await linksOut(ws); // links out of the project do not go into the run's copy
    if (!links.length) await sh(ws, `git add -A`, 180000, tmpIdx);
    else await new Promise((res) => gitRaw(ws, ["add", "-A", ...butNot(links)], "utf8", res, 180000, tmpIdx));
    const tree = (await sh(ws, `git write-tree`, 90000, tmpIdx)).out.trim().split("\n").pop().trim();
    try { fs.rmSync(idx, { force: true }); } catch {}
    if (!/^[0-9a-f]{40}$/.test(tree)) return null;
    const head = await sh(ws, "git rev-parse --verify -q HEAD");
    const c = await sh(ws, `${GIT} commit-tree ${tree}${head.ok ? " -p " + head.out.trim().split("\n").pop().trim() : ""} -m "eta: start point of run ${runId}"`);
    const base = c.out.trim().split("\n").pop().trim();
    if (!/^[0-9a-f]{40}$/.test(base)) return null;
    await sh(ws, "git worktree prune");
    const branch = `eta/run-${runId}`;
    const wt = path.join(os.tmpdir(), "eta-wt", path.basename(ws) + "-" + runId + "-" + Date.now().toString(36));
    await fsp.mkdir(path.dirname(wt), { recursive: true });
    // autocrlf off while checking out: the run must see the user's files byte for byte (Windows line endings were added)
    const r = await sh(ws, `${GIT} -c core.autocrlf=false worktree add "${wt}" -b ${branch} ${base}`);
    if (!r.ok) return null;
    await sh(wt, "git config core.autocrlf false");
    return { path: wt, branch, base };
  });
}
export async function mergeWorktree(run, strategy) {
  return withGitLock(run.workspace, async () => {
    const ws = run.workspace;
    // The run's result is committed on ITS OWN branch only. Into the user's folder it goes as plain file changes (no commit,
    // no merge commit, the user's index untouched): the user reviews and commits it the normal way.
    //   default: apply each changed file as a patch; a file that cannot apply cleanly is a conflict (left as the user had it)
    //   theirs:  take the run's version of every changed file      ours: apply what applies, keep the user's version elsewhere
    if (run.wtPath) { await sh(run.wtPath, `${GIT} add -A`); await sh(run.wtPath, `${GIT} commit --allow-empty --no-verify -q -m "eta: run ${run.id} result"`); }
    const changes = (await sh(ws, `git diff --name-status --no-renames ${run.base} ${run.branch}`)).out.split("\n").map((l) => l.trim()).filter((l) => /^[AMDT]\t/.test(l)).map((l) => ({ s: l[0], f: l.slice(2) }));
    const files = []; let out = "";
    for (const c of changes) {
      const abs = path.join(ws, c.f); if (!insideRoot(ws, path.dirname(abs))) { files.push(c.f); out += c.f + " is behind a link that leads out of the project folder; it was not changed.\n"; continue; }
      if (strategy === "theirs") {
        if (c.s === "D") { try { fs.rmSync(abs, { force: true }); } catch {} continue; }
        const r = await sh(ws, `git restore --source=${run.branch} --worktree -- "${c.f}"`); if (!r.ok) { files.push(c.f); out += r.out; }
        continue;
      }
      const patch = path.join(os.tmpdir(), `eta-run-${run.id}-${Math.random().toString(36).slice(2)}.patch`);
      await sh(ws, `git diff --binary --no-renames ${run.base} ${run.branch} -- "${c.f}" > "${patch}"`);
      const r = await sh(ws, `git apply --whitespace=nowarn "${patch}"`);
      try { fs.rmSync(patch, { force: true }); } catch {}
      if (!r.ok) { files.push(c.f); out += r.out; }
    }
    const conflict = files.length > 0 && strategy !== "ours";
    if (!conflict) {
      await dropWorktree(ws, run);
      run.wtPath = null;
    }
    run.merged = !conflict; run.conflicted = conflict;
    return { ok: !conflict, conflict, files, out: out.slice(0, 2000) };
  });
}
export async function discardWorktree(run) {
  return withGitLock(run.workspace, async () => {
    await dropWorktree(run.workspace, run);
    run.discarded = true; run.wtPath = null;
    return { ok: true };
  });
}
