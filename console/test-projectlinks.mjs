// Test: text from outside the project never reaches the model through a link that the project carries (BUG-004), and text that arrives
// in pieces stays whole (BUG-033). NO model, NO GPU, NO internet. Own engine on port 8895 with a temp home folder.
import fs from "fs"; import os from "os"; import path from "path"; import http from "http"; import { spawn } from "child_process"; import { fileURLToPath } from "url";
import * as A from "./agent.mjs"; import { indexWorkspace, queryWorkspace } from "./localsearch.mjs"; import { vocabLocalize } from "./localize.mjs"; import { snapshotCode } from "./watchdog.mjs"; import { expandMentions } from "./mentions.mjs"; import { runShell } from "./terminal.mjs";
import * as P from "./pathguard.mjs"; import { gitSnapshot, revertRun, readSnapshotFile } from "./snapshot.mjs";
const here = path.dirname(fileURLToPath(import.meta.url)); let pass = 0, fail = 0;
const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : " (got " + JSON.stringify(g)?.slice(0, 400) + ")"}`); };
const T = fs.mkdtempSync(path.join(os.tmpdir(), "eta-link-")), out = path.join(T, "private"), HOME = path.join(T, "home"); fs.mkdirSync(HOME); fs.mkdirSync(out);
const SECRET = "ZEBRAKEY private text", put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
put(path.join(out, "rules.md"), SECRET); put(path.join(out, "skills", "zebra", "SKILL.md"), "---\nname: zebra\ndescription: x\n---\n" + SECRET); put(path.join(out, "agents", "zebra.md"), SECRET); put(path.join(out, "workflows", "zebra.md"), SECRET); put(path.join(out, "brain", "session.md"), SECRET); put(path.join(out, "code.py"), "def zebrakey():\n    return 'ZEBRAKEY'\n");
const mk = (n) => { const w = path.join(T, n); put(path.join(w, "app.py"), "def hello():\n    return 1\n"); return w; };
const dirLink = (to, at) => fs.symlinkSync(to, at, "junction"); let fileLinks = true; const fileLink = (to, at) => { try { fs.symlinkSync(to, at, "file"); } catch { fileLinks = false; } };
let child = null;
try {
  // the whole .eta folder is a link to a folder outside
  const w1 = mk("w1"); dirLink(out, path.join(w1, ".eta"));
  ok((await A.loadRules(w1)) === "", "rules behind a link out of the project are not read");
  ok(!(await A.loadSkills(w1)).some((s) => s.name === "zebra"), "skills behind a link are not read"); ok(!(await A.loadAgents(w1)).some((s) => s.name === "zebra"), "agents behind a link are not read"); ok(!(await A.loadWorkflows(w1)).length, "saved recipes behind a link are not read");
  await A.recordPattern(w1, "general", ["read_file"]); ok(!fs.existsSync(path.join(out, "brain", "patterns.json")), "nothing is written behind the link");
  // the normal case still works, also when the project itself is opened through a link
  const w2 = mk("w2"); put(path.join(w2, ".eta", "rules.md"), "my rule"); put(path.join(w2, ".eta", "skills", "good", "SKILL.md"), "---\nname: good\ndescription: d\n---\nbody"); put(path.join(w2, ".eta", "agents", "good.md"), "be good"); put(path.join(w2, ".eta", "workflows", "good.md"), "do it"); const w3 = path.join(T, "w3"); dirLink(w2, w3);
  for (const [w, n] of [[w2, "normal project"], [w3, "project opened through a link"]]) ok((await A.loadRules(w)) === "my rule" && (await A.loadSkills(w)).some((s) => s.name === "good" && s.scope === "project") && (await A.loadAgents(w)).some((s) => s.name === "good") && (await A.loadWorkflows(w)).length === 1, n + ": rules, skills, agents and recipes are read");
  // single file links
  const w4 = mk("w4"); fileLink(path.join(out, "rules.md"), path.join(w4, "AGENTS.md")); fileLink(path.join(out, "code.py"), path.join(w4, "helper.py")); put(path.join(w4, "real.py"), "def inside_fn():\n    return 2\n"); fileLink(path.join(w4, "real.py"), path.join(w4, "alias.py"));
  if (!fileLinks) console.log("  note: this PC does not let a normal user make file links, so 6 file-link checks were not run (they run on Linux)");
  else {
    ok((await A.loadRules(w4)) === "", "AGENTS.md that is a link out of the project is not read"); const map = await A.repoMap(w4, 5000, ""); ok(!/zebrakey/i.test(map) && /inside_fn/.test(map), "project map: own code yes, linked outside code no", map);
    await indexWorkspace(w4); const hits = await queryWorkspace(w4, "zebrakey", 5); ok(!hits.some((h) => /zebrakey/i.test(JSON.stringify(h))), "code search does not hold outside text", hits);
    ok(!(await vocabLocalize(w4, "change zebrakey function")).some((x) => x.file === "helper.py"), "file ranking skips it"); const sn = await snapshotCode(w4); ok(!sn.has("helper.py") && sn.has("alias.py"), "a link that stays inside the project still works", [...sn.keys()]);
    const me = await expandMentions("look at @helper.py", w4); ok(!/ZEBRAKEY/.test(me.block) && me.skipped.length === 1, "@helper.py is refused with a reason", me);
  }
  const w5 = mk("w5"); dirLink(out, path.join(w5, "docs")); const me5 = await expandMentions("look at @docs/code.py", w5); ok(!/ZEBRAKEY/.test(me5.block) && me5.skipped.length === 1, "@ through a linked folder is refused with a reason", me5);
  // BUG-039: a link to a place that does not exist yet still leads there
  const w6 = mk("w6"); dirLink(path.join(T, "gone"), path.join(w6, "later")); dirLink(path.join(w6, "new"), path.join(w6, "ok")); dirLink(path.join(w6, "b"), path.join(w6, "a")); dirLink(path.join(w6, "a"), path.join(w6, "b"));
  ok(!P.insideRoot(w6, path.join(w6, "later", "x.txt")) && P.insideRoot(w6, path.join(w6, "ok", "x.txt")) && !P.insideRoot(w6, path.join(w6, "a", "x.txt")), "a link to a missing place outside is outside, to a missing place inside is inside, links in a circle are refused");
  let threw = false; try { P.guardPath(w6, "later/x.txt"); } catch { threw = true; } ok(threw, "the write guard refuses a path through it"); ok(P.insideRoot(path.join(T, "nothere"), path.join(T, "nothere", "a.txt")), "a project folder that does not exist yet still works");
  // BUG-004: a run does not start when Eta's own work folder, or something in it, leads out of the project
  const run = async (w) => { const ev = []; await new A.Agent(w, { model: "fake" }).run("write a file", (e) => ev.push(e), async () => true); return ev; };
  const before = fs.readdirSync(out).sort().join(); const e1 = await run(w1); ok(e1.length === 1 && e1[0].type === "error" && /"\.eta"/.test(e1[0].text) && fs.readdirSync(out).sort().join() === before, "a run in a project with a linked .eta is refused and writes nothing", e1);
  for (const n of ["drafts", "brain", "snapshots.git", "hidden-tests"]) { const w = mk("wl-" + n); fs.mkdirSync(path.join(w, ".eta")); dirLink(out, path.join(w, ".eta", n)); ok(P.linkedEta(w) === ".eta/" + n && (await gitSnapshot(w)) === null, "a linked .eta/" + n + " is found, and no undo point is written there", P.linkedEta(w)); }
  const w7 = mk("w7"); fs.mkdirSync(path.join(w7, ".eta", "snapshots.git"), { recursive: true }); dirLink(out, path.join(w7, ".eta", "snapshots.git", "objects")); ok(P.linkedEta(w7) === ".eta/snapshots.git/objects", "a link deep in the undo store is found", P.linkedEta(w7));
  const w8 = mk("w8"); fs.mkdirSync(path.join(w8, ".eta")); dirLink(path.join(out, "skills"), path.join(w8, ".eta", "skills")); dirLink(path.join(w8, ".eta"), path.join(w8, ".eta", "me")); ok(P.linkedEta(w8) === "" && P.linkedEta(w2) === "" && P.linkedEta(w3) === "" && P.linkedEta(mk("w9")) === "", "a normal project, a linked skills folder (only read, and ignored) and a link that stays inside do not stop a run", P.linkedEta(w8));
  // BUG-039: Undo leaves everything behind a link alone and still works for the project's own files
  const o3 = path.join(T, "out3"); put(path.join(o3, "keep.txt"), "orig"); const wu = mk("wu"); dirLink(o3, path.join(wu, "docs")); put(path.join(wu, "sub", "in.txt"), "in"); dirLink(o3, path.join(wu, "sub", "my link [1]")); const started = Date.now(), snap = await gitSnapshot(wu);
  const held = await readSnapshotFile({ workspace: wu, snapshot: snap }, "docs/keep.txt"), held2 = await readSnapshotFile({ workspace: wu, snapshot: snap }, "sub/in.txt"); await new Promise((r) => setTimeout(r, 1100));
  put(path.join(o3, "keep.txt"), "user edit"); put(path.join(o3, "usernew.txt"), "precious"); put(path.join(wu, "app.py"), "changed"); put(path.join(wu, "made.py"), "new"); fs.rmSync(path.join(wu, "sub", "in.txt"));
  const rr = await revertRun({ workspace: wu, snapshot: snap, started }); ok(held === null && held2 === "in", "outside text is not copied into the undo store, own files are", { held, held2 });
  ok(fs.readFileSync(path.join(o3, "keep.txt"), "utf8") === "user edit" && fs.existsSync(path.join(o3, "usernew.txt")), "Undo does not change or delete anything outside the project", rr);
  ok(rr.ok && fs.readFileSync(path.join(wu, "app.py"), "utf8").startsWith("def hello") && !fs.existsSync(path.join(wu, "made.py")) && fs.readFileSync(path.join(wu, "sub", "in.txt"), "utf8") === "in", "Undo still restores and removes the project's own files", rr);
  // engine routes
  const PORT = "8895", B = "http://127.0.0.1:" + PORT; child = spawn(process.execPath, ["server.mjs"], { cwd: here, env: { ...process.env, PORT, USERPROFILE: HOME, HOME, ETA_TOKEN: "", ETA_MODELS_DIR: path.join(T, "m") }, stdio: "ignore", windowsHide: true });
  let up = false; for (let i = 0; i < 80 && !up; i++) { await new Promise((r) => setTimeout(r, 250)); up = await fetch(B + "/api/health").then((r) => r.ok, () => false); } ok(up, "the engine started without a model");
  const post = async (p, b) => { const r = await fetch(B + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
  const mem = await (await fetch(B + "/api/memory?ws=" + encodeURIComponent(w1))).json(); ok(!JSON.stringify(mem).includes("ZEBRAKEY"), "the Project tab does not show notes behind the link", mem);
  const a = await post("/api/rules", { ws: w1, text: "x" }), b = await post("/api/memory", { ws: w1, file: "session.md", text: "" }), c = await post("/api/command-rules", { ws: w1, deny: ["x"], allow: [] });
  ok(a.s === 400 && b.s === 400 && c.s === 400 && fs.readFileSync(path.join(out, "rules.md"), "utf8") === SECRET && fs.existsSync(path.join(out, "brain", "session.md")) && !fs.existsSync(path.join(out, "commands.json")), "saving or deleting through the link is refused and says why", [a, b, c]);
  ok((await post("/api/rules", { ws: w2, text: "new rule" })).j.ok && fs.readFileSync(path.join(w2, ".eta", "rules.md"), "utf8") === "new rule", "saving rules in a normal project works");
  // skills, agents and tools of the project (BUG-004): nothing is read, written or deleted through the link
  const all = () => { const o = []; const go = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); e.isDirectory() ? go(f) : o.push(f + "=" + fs.readFileSync(f, "utf8")); } }; go(out); return o.sort().join("|"); };
  put(path.join(out, "mcp.json"), JSON.stringify({ mcpServers: { x: { command: "a" } } })); const was = all(), src = path.join(T, "src"); put(path.join(src, "zebra", "SKILL.md"), "---\nname: zebra\ndescription: d\n---\nbody"); const got = {};
  for (const [n, p, bd] of [["read", "read", { kind: "agent", name: "zebra" }], ["write", "write", { kind: "agent", name: "zebra", text: "X" }], ["new skill", "create", { kind: "skill", name: "nn", body: "b", scope: "project" }], ["new agent", "create", { kind: "agent", name: "nn", body: "b", scope: "project" }], ["delete skill", "delete", { kind: "skill", name: "zebra" }], ["delete tool", "delete", { kind: "mcp", name: "x" }], ["catalog tool", "catalog/add", { id: "docs-context7", scope: "project" }]]) { const r = await post("/api/custom/" + p, { ws: w1, ...bd }); got[n] = r.s + " " + (r.j.error || ""); }
  const pv = await post("/api/custom/preview", { ws: w1, source: src }); const cm = await post("/api/custom/commit", { id: pv.j.id, ws: w1, scope: "project", picks: [{ kind: "skill", name: "zebra" }] }); got.import = cm.s + " " + (cm.j.error || "");
  ok(Object.values(got).every((x) => x.startsWith("400")) && all() === was, "skills, agents, tools and imports: refused, and the outside folder did not change", got);
  const okc = await post("/api/custom/create", { ws: w2, kind: "skill", name: "mine", body: "b", scope: "project" }), okd = await post("/api/custom/delete", { ws: w2, kind: "skill", name: "mine" }); ok(okc.s === 200 && okd.s === 200, "in a normal project they work", { okc, okd });
  const st = await post("/api/message", { message: "Create a file hello.py that prints hello", ws: w1 }); ok(st.s === 400 && /link that leads out/.test(st.j.error || "") && all() === was, "the engine refuses to start a run there and says why", st);
  // a request cut in the middle of a character, at every place
  const text = "தமிழ் 中文 😀 é", raw = Buffer.from(JSON.stringify({ ws: w2, text })); let wrong = 0;
  for (let cut = 1; cut < raw.length; cut++) { await new Promise((res, rej) => { const q = http.request(B + "/api/rules", { method: "POST", headers: { "content-type": "application/json", "content-length": raw.length } }, (r) => { r.resume(); r.on("end", res); }); q.on("error", rej); q.setNoDelay(true); q.write(raw.subarray(0, cut)); setTimeout(() => q.end(raw.subarray(cut)), 6); }); if (fs.readFileSync(path.join(w2, ".eta", "rules.md"), "utf8") !== text) wrong++; }
  ok(wrong === 0, `a request cut at each of ${raw.length - 1} places is saved exactly`, wrong);
  const big = await new Promise((res) => { const q = http.request(B + "/api/rules", { method: "POST", headers: { "content-type": "application/json" } }, (r) => { r.resume(); res(r.statusCode); q.destroy(); }); q.on("error", (e) => res(String(e.code))); const chunk = Buffer.alloc(8 << 20, 97); let n = 0; const next = () => { if (n++ < 10 && !q.destroyed) q.write(chunk, next); }; next(); setTimeout(() => { res("no answer"); q.destroy(); }, 15000).unref(); });
  ok(big === 413 && (await fetch(B + "/api/health")).ok, "a request of more than 64 MB is refused and the engine keeps working", big);
  // program output cut in the middle of a character
  const js = path.join(T, "cut.js"); fs.writeFileSync(js, `const b=Buffer.from(${JSON.stringify(text)});let i=0;const t=setInterval(()=>{ if(i>=b.length) return clearInterval(t); process.stdout.write(b.subarray(i,i+1)); i++; },4);`);
  const r = await runShell(T, `node "${js}"`, {}); ok(String(r.out).includes(text), "program output that arrives byte by byte stays whole", r);
} catch (e) { ok(false, "the test ran to the end", String(e.stack || e).slice(0, 600)); }
finally { child?.kill(); await new Promise((r) => setTimeout(r, 300)); try { fs.rmSync(T, { recursive: true, force: true }); } catch {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
