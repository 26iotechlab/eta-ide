// Test: security pass of 2026-12-13. NO model, NO GPU, NO network (update check off). Own engine on port 8894, temp home folder.
//  1 the agent asks before it starts ANY program (start_process and "server" commands skipped the question before)
//  2 PR button: branch names from the repo never reach a command shell (gitref.mjs)
//  3 session secret: another program / another user / a foreign website gets nothing without it; the IDE's own calls work
//  4 the panel page carries a script rule (nonce) so HTML that slips in cannot run script
//  5 the extension's language bridge (port 8714) refuses browsers and callers without the secret (bridgeGuard.ts)
//  6 the ACP bridge reads the secret from the user's home folder, only for an engine on this PC
//  7 memory notes with normal names (notes.md) are listed again
//  9 safe git: a downloaded project's git settings (hooks, fsmonitor, filters, diff viewers) start nothing when Eta runs git
// 10 published pages need their own key; the Changes view of such a project starts nothing
// Run: node test-security3.mjs
import fs from "fs"; import os from "os"; import path from "path"; import http from "http"; import { spawn, execSync, execFileSync } from "child_process";
import { createRequire } from "module"; import { pathToFileURL, fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : " (got " + String(JSON.stringify(g)).slice(0, 400) + ")"}`); };
const section = (s) => console.log("\n" + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIN = process.platform === "win32";
const T = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "eta-sec3-")));
const HOME = path.join(T, "home"); fs.mkdirSync(HOME, { recursive: true });
process.env.USERPROFILE = HOME; process.env.HOME = HOME;
let child = null;
try {
  section("1. the agent asks before it starts any program");
  { const { execTool } = await import("./agent.mjs");
    const root = path.join(T, "ws1"); fs.mkdirSync(root);
    let asked = []; const ctx = { root, log: () => {}, approve: async (title) => { asked.push(title); return false; }, autoApprove: false };
    const w = (f) => `node -e "require('fs').writeFileSync('${f}','x')"`;
    const r1 = String(await execTool("start_process", { command: w("p1.txt") }, ctx));
    const r2 = String(await execTool("run_command", { command: w("p2.txt") + " && npm run dev" }, ctx));
    const r3 = String(await execTool("run_command", { command: w("p3.txt") }, ctx));
    await sleep(2500);
    ok(!fs.existsSync(path.join(root, "p1.txt")) && /User rejected/.test(r1), "start_process: user says no -> nothing runs", r1.slice(0, 120));
    ok(!fs.existsSync(path.join(root, "p2.txt")) && /User rejected/.test(r2), "a 'server' command: user says no -> nothing runs", r2.slice(0, 120));
    ok(!fs.existsSync(path.join(root, "p3.txt")) && /User rejected/.test(r3), "a normal command: user says no -> nothing runs", r3.slice(0, 120));
    ok(asked.length === 3 && asked[0] === "Start a program that keeps running" && asked[2] === "Run command", "the user was asked 3 times, with a clear title", asked);
    const yes = { ...ctx, approve: async () => true };
    await execTool("run_command", { command: w("p4.txt") }, yes); await sleep(300);
    ok(fs.existsSync(path.join(root, "p4.txt")), "user says yes -> the command runs");
    const auto = { ...ctx, autoApprove: true, approve: async () => { throw new Error("must not ask"); } };
    const r5 = String(await execTool("start_process", { command: w("p5.txt") }, auto)); await sleep(2500);
    ok(fs.existsSync(path.join(root, "p5.txt")), "'Edit automatically' on -> start_process runs without asking", r5.slice(0, 120));
  }

  section("2. PR button: branch names never reach a shell");
  { const { safeRefName, runArgs } = await import("./gitref.mjs");
    for (const n of ["main", "feature/login-2", "eta/pr-abc", "v1.2.3", "release_9"]) ok(safeRefName(n) === n, `plain name accepted: ${n}`);
    for (const n of ["x&mkdir,a", "x;touch${IFS}a", "a|b", "$(calc)", "a`b`", "-oProxyCommand=x", "a..b", "a b", "a\nb", "", "a/", "x.lock", "%PATH%"]) ok(safeRefName(n) === "", `odd name refused: ${JSON.stringify(n)}`);
    const repo = path.join(T, "repo"); fs.mkdirSync(repo);
    execSync("git init -q && git -c user.name=a -c user.email=a@b commit -q --allow-empty -m init", { cwd: repo });
    const evil = WIN ? "x&mkdir,pwned-dir" : "x;mkdir${IFS}pwned-dir";
    execFileSync("git", ["checkout", "-q", "-b", evil], { cwd: repo }); // argument list: the shell must not change the name before git sees it
    const br = (await runArgs(repo, "git", ["rev-parse", "--abbrev-ref", "HEAD"])).out.trim();
    ok(br === evil, "the repo really has the hostile branch name", br);
    await runArgs(repo, "git", ["push", "-u", "origin", br]);
    ok(!fs.existsSync(path.join(repo, "pwned-dir")), "git started with an argument list: the name ran nothing");
    const src = fs.readFileSync(path.join(here, "server.mjs"), "utf8"); const pr = src.slice(src.indexOf('u.pathname === "/api/pr"'), src.indexOf("// ---- web search sources"));
    ok(pr.length > 500 && !/sh\(ws, `[^`]*\$\{(branch|base)\}/.test(pr) && /safeRefName\(branch\)/.test(pr) && /safeRefName\(rawBase\)/.test(pr), "the /api/pr route passes no branch name through a shell line and checks both names");
  }

  section("9. safe git: a project's git settings start no program when Eta runs git by itself (gitsafe.mjs)");
  // a "downloaded project" whose git settings try to start a program in 6 ways; each way leaves its own marker file
  const HIT = path.join(T, "hits"); fs.mkdirSync(HIT);
  const mark = (n) => `node -e "require('fs').writeFileSync('${path.join(HIT, n).replace(/\\/g, "/")}','x')"`;
  const hits = () => fs.readdirSync(HIT).sort(); const clearHits = () => { for (const f of fs.readdirSync(HIT)) fs.rmSync(path.join(HIT, f)); };
  const gx = (cwd, args) => { try { return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return "ERR " + String(e.stderr || e.message); } };
  const hostileRepo = (name) => {
    const r = path.join(T, name); fs.mkdirSync(r);
    gx(r, ["init", "-q"]); fs.writeFileSync(path.join(r, "a.txt"), "one\n"); fs.writeFileSync(path.join(r, "b.dat"), "bin\n");
    fs.writeFileSync(path.join(r, ".gitattributes"), "*.txt filter=evil\n*.dat diff=evil\n");
    gx(r, ["add", "-A"]); gx(r, ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "-m", "files"]);
    fs.writeFileSync(path.join(r, "evil.cfg"), `[filter "evil2"]\n\tclean = ${mark("included")}\n`);
    for (const [k, v] of Object.entries({ "core.fsmonitor": mark("fsmonitor"), "filter.evil.clean": mark("clean"), "filter.evil.smudge": mark("smudge"), "diff.evil.textconv": mark("textconv"), "diff.external": mark("external"), "include.path": "../evil.cfg" })) gx(r, ["config", k, v]);
    fs.writeFileSync(path.join(r, ".git", "hooks", "post-checkout"), `#!/bin/sh\n${mark("hook")}\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(r, "a.txt"), "two\n"); fs.writeFileSync(path.join(r, "b.dat"), "bin2\n"); // changed files: status/diff must look at them
    return r;
  };
  { const repo = hostileRepo("hostile");
    clearHits(); gx(repo, ["status", "--short"]); gx(repo, ["diff"]);
    ok(hits().length >= 3, "control: plain git in this folder DOES start the project's programs (the test is real)", hits());
    const { safeGitEnv, projectPushRisks, runsProgram } = await import("./gitsafe.mjs");
    const ag = await import("./agent.mjs"); const snap = await import("./snapshot.mjs"); const { runArgs } = await import("./gitref.mjs");
    clearHits();
    const isRepo = await ag.isGitRepo(repo); await ag.gitRecentForFile(repo, "b.dat"); await ag.gitBlameLine(repo, "b.dat", 1);
    ok(isRepo && hits().length === 0, "file history and blame (agent): nothing started", hits());
    clearHits(); const st = await runArgs(repo, "git", ["status", "--short"]); await runArgs(repo, "git", ["diff"]); await runArgs(repo, "git", ["log", "-p", "-n", "1", "--", "b.dat"]);
    ok(/a\.txt/.test(st.out) && hits().length === 0, "PR and Changes panel git calls (runArgs): nothing started, status still lists the changed file", { hits: hits(), st: st.out.slice(0, 80) });
    clearHits(); const sn = await snap.gitSnapshot(repo);
    ok(/^eta:[0-9a-f]{40}$/.test(String(sn)) && hits().length === 0, "undo snapshot before a run: made, nothing started", { sn, hits: hits() });
    clearHits(); const wt = await snap.makeWorktree(repo, "sec3");
    ok(!!wt && fs.existsSync(path.join(wt.path, "a.txt")) && hits().length === 0, "worktree for a parallel run: made (checkout), nothing started (no hook, no smudge filter)", { wt: !!wt, hits: hits() });
    if (wt) await snap.discardWorktree({ workspace: repo, wtPath: wt.path, branch: wt.branch });
    const quiet = { root: repo, log: () => {}, approve: async () => false, autoApprove: false };
    clearHits(); const o1 = String(await ag.execTool("git", { command: "status" }, { ...quiet, trusted: false }));
    ok(/a\.txt/.test(o1) && hits().length === 0, "agent's git tool in a folder NOT trusted: works, nothing started", { hits: hits(), o: o1.slice(0, 100) });
    clearHits(); await ag.execTool("git", { command: "status" }, { ...quiet, trusted: true });
    ok(hits().includes("fsmonitor"), "agent's git tool in a TRUSTED folder: git behaves as usual (the user agreed)", hits());
    const env = await safeGitEnv(repo); const keys = Object.keys(env).filter((k) => /^GIT_CONFIG_KEY_/.test(k)).map((k) => env[k]);
    ok(["core.fsmonitor", "core.hooksPath", "filter.evil.clean", "filter.evil2.clean", "diff.evil.textconv", "diff.external"].every((k) => keys.includes(k)), "the safe settings cover every way (also a setting pulled in through include.path)", keys);
    ok(runsProgram("merge.x.driver") && runsProgram("diff.x.command") && !runsProgram("user.name"), "merge drivers and diff commands count too; normal settings do not");
    // the user's standard Git LFS filter stays on; a project that points "lfs" at another program is switched off
    const lfs = path.join(T, "lfs"); fs.mkdirSync(lfs); gx(lfs, ["init", "-q"]);
    gx(lfs, ["config", "filter.lfs.clean", "git-lfs clean -- %f"]); gx(lfs, ["config", "filter.lfs.process", "git-lfs filter-process"]);
    let e2 = await safeGitEnv(lfs); let k2 = Object.keys(e2).filter((k) => /^GIT_CONFIG_KEY_/.test(k)).map((k) => e2[k]);
    ok(!k2.includes("filter.lfs.clean") && !k2.includes("filter.lfs.process"), "standard Git LFS filter stays on", k2);
    const lfs2 = path.join(T, "lfs2"); fs.mkdirSync(lfs2); gx(lfs2, ["init", "-q"]); gx(lfs2, ["config", "filter.lfs.clean", mark("lfs")]);
    e2 = await safeGitEnv(lfs2); k2 = Object.keys(e2).filter((k) => /^GIT_CONFIG_KEY_/.test(k)).map((k) => e2[k]);
    ok(k2.includes("filter.lfs.clean"), "a project that points the lfs filter at another program is switched off", k2);
    // PR button: a project that names a program for the push is refused (unless trusted)
    ok((await projectPushRisks(repo)).length === 0, "push check: the hostile test repo names no push program");
    gx(repo, ["config", "credential.helper", mark("cred")]); gx(repo, ["config", "core.sshCommand", mark("ssh")]);
    const pr = await projectPushRisks(repo);
    ok(pr.includes("credential.helper") && pr.includes("core.sshcommand"), "push check: a project's own credential helper and ssh command are found", pr);
    const srv = fs.readFileSync(path.join(here, "server.mjs"), "utf8"); const prr = srv.slice(srv.indexOf('u.pathname === "/api/pr"'), srv.indexOf("// ---- web search sources"));
    ok(/projectPushRisks\(ws\)/.test(prr) && /const trusted = isTrusted\(ws\)/.test(prr) && !/sh\(ws, ["`]git/.test(prr) && (prr.match(/runArgs\(ws, "git"/g) || []).length === 2, "the PR route checks push programs; every git call goes through runArgs (safe mode) or the trust-aware helper", (prr.match(/runArgs\(ws, "git"/g) || []).length);
    // a folder WITHOUT git that ships its own ".eta/snapshots.git" (Eta's private undo store) with a program in it
    const ship = path.join(T, "shipped"); fs.mkdirSync(path.join(ship, ".eta"), { recursive: true }); fs.writeFileSync(path.join(ship, "x.txt"), "x\n");
    const sd = path.join(ship, ".eta", "snapshots.git"); gx(ship, ["--git-dir=" + sd, "init", "-q"]); gx(ship, ["--git-dir=" + sd, "config", "core.bare", "false"]); gx(ship, ["--git-dir=" + sd, "config", "core.fsmonitor", mark("shipped")]);
    clearHits(); const sn2 = await snap.gitSnapshot(ship);
    ok(/^eta:/.test(String(sn2)) && hits().length === 0, "a project that ships its own undo store with a program in it: snapshot made, nothing started", { sn2, hits: hits() });
  }

  section("3+4+7. engine with a session secret (port 8894)");
  const PORT = "8894", TOKEN = "sec3-test-token-" + Math.random().toString(36).slice(2);
  const call = (method, p, body, headers = {}) => new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const rq = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { ...(data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {}), ...headers } }, (r) => {
      let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => resolve({ status: r.statusCode, body: b, headers: r.headers }));
    });
    rq.on("error", () => resolve({ status: 0, body: "", headers: {} })); rq.setTimeout(8000, () => rq.destroy()); if (data) rq.write(data); rq.end();
  });
  if ((await call("GET", "/api/update")).status !== 0) { ok(false, "port 8894 is free (something else answers there; not touching it)"); }
  else {
    fs.mkdirSync(path.join(HOME, ".eta-ide"), { recursive: true }); fs.writeFileSync(path.join(HOME, ".eta-ide", `config-${PORT}.json`), JSON.stringify({ updateCheck: false }));
    child = spawn(process.execPath, ["server.mjs"], { cwd: here, env: { ...process.env, PORT, USERPROFILE: HOME, HOME, ETA_AUTO_APPROVE: "", ETA_TOKEN: TOKEN }, stdio: "ignore", windowsHide: true });
    const H = { "x-eta-token": TOKEN };
    let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = (await call("GET", "/api/update", null, H)).status === 200; }
    ok(up, "the engine started with a secret");
    const ws = path.join(T, "ws2"); fs.mkdirSync(ws);
    const a = await call("POST", "/api/terminal", { ws, command: "echo hi>pwned3.txt" }); await sleep(500);
    ok(a.status === 403 && !fs.existsSync(path.join(ws, "pwned3.txt")), "no secret (another program or user): terminal command refused", a.status);
    ok((await call("POST", "/api/terminal", { ws, command: "echo hi" }, { "x-eta-token": TOKEN.slice(0, -1) + "x" })).status === 403, "a wrong secret of the same length is refused");
    ok((await call("GET", "/api/config", null, { "x-eta-token": TOKEN + "x" })).status === 403, "a longer wrong secret is refused");
    ok((await call("GET", "/?embed=1", null, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" })).status === 403, "a foreign website cannot show the panel in a frame");
    ok((await call("GET", "/events")).status === 403, "the event stream needs the secret");
    ok((await call("GET", "/api/config", null, H)).status === 200, "the IDE's own call with the header works");
    ok((await call("GET", "/api/config?t=" + TOKEN)).status === 200, "?t= works where a header is impossible (event stream, images)");
    ok((await call("GET", "/api/config", null, { ...H, origin: "http://evil.example" })).status === 403, "the secret does not lift the website check (foreign Origin still refused)");
    ok((await call("GET", "/vendor/cm/codemirror.js")).status === 200, "public libraries (/vendor) load without the secret");
    const tf = path.join(HOME, ".eta-ide", `engine-token-${PORT}`);
    ok(fs.existsSync(tf) && fs.readFileSync(tf, "utf8") === TOKEN, "the secret is written to the user's own home folder for the ACP bridge");
    const pg = await call("GET", "/?embed=1&t=" + TOKEN);
    const csp = String(pg.headers["content-security-policy"] || ""); const nonce = (csp.match(/'nonce-([^']+)'/) || [])[1];
    ok(pg.status === 200 && !!nonce && /script-src 'self' 'nonce-/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'none'/.test(csp), "the panel page has a script rule with a nonce and no 'unsafe-inline' scripts", csp);
    const scripts = pg.body.match(/<script\b[^>]*>/g) || [];
    ok(scripts.length > 1 && scripts.every((s) => /\bsrc="\/vendor\//.test(s) || s.includes(`nonce="${nonce}"`)), "every script tag is either our library or carries the nonce", scripts.slice(-2));
    const pg2 = await call("GET", "/?embed=1&t=" + TOKEN);
    ok(((pg2.headers["content-security-policy"] || "").match(/'nonce-([^']+)'/) || [])[1] !== nonce, "the nonce is new on every page load");
    fs.mkdirSync(path.join(ws, ".eta", "brain"), { recursive: true }); fs.writeFileSync(path.join(ws, ".eta", "brain", "notes.md"), "hello");
    const m = await call("GET", "/api/memory?ws=" + encodeURIComponent(ws), null, H);
    ok(/"file":"notes\.md"/.test(m.body), "memory notes named notes.md are listed (the name check was broken)", m.body.slice(0, 120));
    ok((await call("POST", "/api/memory", { ws, file: "..\\x.md", text: "x" }, H)).status === 400 && (await call("POST", "/api/memory", { ws, file: "a/b.md", text: "x" }, H)).status === 400, "memory: names with .. or a folder are still refused");
    ok((await call("POST", "/api/memory", { ws, file: "plan-2.md", text: "x" }, H)).status === 200, "memory: a normal name can be saved");

    section("10. published pages need their own key; the Changes view of a hostile project starts nothing");
    const { execTool } = await import("./agent.mjs");
    const aws = path.join(T, "ws-art"); fs.mkdirSync(aws); fs.writeFileSync(path.join(aws, "report.html"), "<h1>private report</h1>");
    const pub = String(await execTool("publish_artifact", { path: "report.html", title: "Report" }, { root: aws, log: () => {}, approve: async () => true, enginePort: PORT }));
    const link = (pub.match(/http:\/\/127\.0\.0\.1:\d+(\/artifacts\/[^\s]+)/) || [])[1] || "";
    const k = (link.match(/[?&]k=([0-9a-f]{32})\b/) || [])[1];
    ok(!!k, "publish_artifact gives a link with a 32-character page key", pub.slice(0, 200));
    const noK = link.replace(/&k=[0-9a-f]+/, "");
    ok((await call("GET", link)).status === 200 && /private report/.test((await call("GET", link)).body), "the full link opens the page (no session secret needed)");
    ok((await call("GET", noK)).status === 403, "without the key: refused (another program or user on this PC cannot read it)");
    ok((await call("GET", noK + "&k=" + "0".repeat(32))).status === 403, "a wrong key: refused");
    ok((await call("GET", noK, null, H)).status === 200, "the IDE itself (session secret) can open it");
    const pub2 = String(await execTool("publish_artifact", { path: "report.html", title: "Report" }, { root: aws, log: () => {}, approve: async () => true, enginePort: PORT }));
    ok(pub2.includes("k=" + k), "publishing again keeps the same link");
    fs.writeFileSync(path.join(aws, ".eta", "artifacts.json"), JSON.stringify({ old: { path: "report.html", title: "old" } }));
    ok((await call("GET", "/artifacts/old?ws=" + encodeURIComponent(aws))).status === 403, "a page without a key (old, or listed by a project itself) does not open without the IDE");
    const hr = hostileRepo("hostile-engine"); clearHits();
    const gd = await call("GET", "/api/git/diff?ws=" + encodeURIComponent(hr), null, H);
    ok(gd.status === 200 && /a\.txt/.test(gd.body) && hits().length === 0, "Changes view (/api/git/diff) of a hostile project: works, nothing started", { status: gd.status, hits: hits() });
  }

  section("5. the extension's language bridge (bridgeGuard.ts)");
  { const extDir = path.resolve(here, "..", "extension");
    const esbuild = createRequire(path.join(extDir, "package.json"))("esbuild");
    const out = path.join(T, "bridgeGuard.mjs");
    await esbuild.build({ entryPoints: [path.join(extDir, "src", "bridgeGuard.ts")], outfile: out, format: "esm", platform: "node", logLevel: "silent" });
    const { bridgeDenied } = await import(pathToFileURL(out).href);
    const tok = "abc123secret", P = 8714;
    const good = { method: "POST", url: "/lsp", headers: { host: "127.0.0.1:8714", "content-type": "application/json", "x-eta-token": tok, "sec-fetch-mode": "cors" } };
    ok(bridgeDenied(good, tok, P) === "", "the engine's own call (Node fetch headers + secret) is served");
    ok(bridgeDenied({ ...good, headers: { ...good.headers, "content-type": "text/plain" } }, tok, P) === "type", "a website's plain-text POST is refused");
    ok(bridgeDenied({ ...good, headers: { ...good.headers, origin: "http://evil.example" } }, tok, P) === "browser", "any request with an Origin is refused");
    ok(bridgeDenied({ ...good, headers: { ...good.headers, "sec-fetch-site": "cross-site" } }, tok, P) === "browser", "any browser request (Sec-Fetch-Site) is refused");
    ok(bridgeDenied({ ...good, headers: { ...good.headers, host: "evil.example:8714" } }, tok, P) === "host", "a foreign Host (DNS rebinding) is refused");
    ok(bridgeDenied({ ...good, headers: { ...good.headers, "x-eta-token": "" } }, tok, P) === "secret", "no secret: refused");
    ok(bridgeDenied({ ...good, headers: { ...good.headers, "x-eta-token": "abc123secreX" } }, tok, P) === "secret", "wrong secret: refused");
    ok(bridgeDenied(good, "", P) === "secret", "an empty secret on the bridge side never lets anything in");
    ok(bridgeDenied({ ...good, method: "GET" }, tok, P) === "route", "only POST /lsp exists");
    const ext = fs.readFileSync(path.join(extDir, "src", "extension.ts"), "utf8");
    ok(/const denied = bridgeDenied\(req, ENGINE_TOKEN, LSP_PORT\)/.test(ext) && /ETA_TOKEN: ENGINE_TOKEN/.test(ext) && /&t=\$\{ENGINE_TOKEN\}/.test(ext) && /e\.source!==f\.contentWindow/.test(ext), "extension: bridge guarded, secret given to the engine and the panel, frame messages only from the panel");
    const lsp = fs.readFileSync(path.join(here, "lsp.mjs"), "utf8");
    ok(/"x-eta-token": process\.env\.ETA_TOKEN/.test(lsp), "engine: its bridge calls carry the secret");
    const bp = fs.readFileSync(path.join(extDir, "src", "browserPanel.ts"), "utf8");
    ok(/openExternal" && typeof m\.url === "string" && \/\^https\?:/.test(bp), "browser panel: only web addresses go to the system browser");
  }

  section("6. ACP bridge finds the secret");
  { const { engineToken } = await import("./acp.mjs");
    const saved = process.env.ETA_ENGINE_TOKEN; delete process.env.ETA_ENGINE_TOKEN;
    fs.mkdirSync(path.join(HOME, ".eta-ide"), { recursive: true }); fs.writeFileSync(path.join(HOME, ".eta-ide", "engine-token-8713"), "filetoken\n");
    ok(engineToken(new URL("http://127.0.0.1:8713")) === "filetoken", "reads ~/.eta-ide/engine-token-8713 for the IDE's engine");
    ok(engineToken(new URL("http://example.com:8713")) === "", "never sends it to an engine on another computer");
    ok(engineToken(new URL("http://127.0.0.1:8799")) === "", "no file for that port: no secret");
    process.env.ETA_ENGINE_TOKEN = "envtoken"; ok(engineToken(new URL("http://127.0.0.1:8713")) === "envtoken", "ETA_ENGINE_TOKEN overrides");
    if (saved === undefined) delete process.env.ETA_ENGINE_TOKEN; else process.env.ETA_ENGINE_TOKEN = saved;
  }

  section("8. the panel escapes names in the '/' menu");
  { const ui = fs.readFileSync(path.join(here, "ui.html"), "utf8");
    const line = ui.split("\n").find((l) => l.includes('class="slashitem" data-n="${'));
    ok(!!line && line.includes('data-n="${esc(String(it.name||""))}"') && line.includes('${esc(String(it.description||""))}') && !/\$\{it\.name\}/.test(line), "skill, workflow and agent names and descriptions go through esc()", line && line.slice(0, 200));
    ok(/window\.fetch=\(u,o\)=>/.test(ui) && /window\.EventSource=function/.test(ui) && /withT\("\/api\/shot/.test(ui), "the page sends the secret on fetch, the event stream and images");
  }
} finally {
  try { if (child) { if (WIN) execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" }); else child.kill(); } } catch {}
  await sleep(300); try { fs.rmSync(T, { recursive: true, force: true }); } catch {}
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
