// RULES1 language plug-ins: unit tests (no GPU). Real runs of node, python and cargo where they exist on this machine; fake model for the end to end case.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { detectRulePlan, classifyProbe, guessLanguage, taskDescribesProgram, LANGS, RUNNERS, LEANG_SYSTEM_RULE_NODE, nodeTestNames, nodeDropTests, nodeFailedNames, nodeBroken, nodeFailureText, toolVersion } from "./leanlangs.mjs";
import { LEANG_SYSTEM, LEANG_SYSTEM_CODE, LEANG_SYSTEM_TESTS, leangSystemFor } from "./leangeneral.mjs";
import { LEANG_SYSTEM_RULE, ruleTestsToDrop } from "./leanrules.mjs";
import { Agent, setProvider, provider } from "./agent.mjs";

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 500) : "")); } };
const NL = String.fromCharCode(10);
const HAVE_ALL = { node: "v24.1.0", python: "Python 3.11", pytest: "yes", go: "go version go1.22", cargo: "cargo 1.80", java: "openjdk 17.0.1", dotnet: "8.0", ruby: "ruby 3.2", php: "PHP 8.2", tsx: null };
const haveOf = (o = {}) => (b) => (b in o ? o[b] : HAVE_ALL[b] || null);
const CLITASK = (cmd) => `Please change my small tool (${cmd} WORDS...).` + NL + NL + "- The tool prints its words in UPPER case, one per line." + NL + "- With the option --count it prints one more line, 'count N', after the words.";

// ---------- 1. choosing the language, the start command and the runner ----------
{
  let p = detectRulePlan({ task: CLITASK("node tool.js"), names: ["tool.js", "lib/a.js", "lib/b.js"], have: haveOf() });
  ok(p.ok && p.lang === "javascript" && p.runnerId === "node" && p.start.display === "node tool.js", "JS: 'node tool.js' in the task gives the node start command and the node runner", p);
  p = detectRulePlan({ task: "Fix my tool. It prints the wrong total." + NL + "- the total is wrong", names: ["src/index.js", "src/util.js"], manifests: { "package.json": JSON.stringify({ bin: { t: "src/index.js" } }) }, have: haveOf() });
  ok(p.ok && p.entry === "src/index.js", "JS: the entry comes from package.json bin when the task names no file", p);
  p = detectRulePlan({ task: "Add a helper function sum(a, b) to math.js and export it.", names: ["math.js", "util.js"], have: haveOf() });
  ok(!p.ok && /library task/.test(p.why), "a task about a library (no program, no output) gets no rule tests", p);
  p = detectRulePlan({ task: CLITASK("node tool.js"), names: ["tool.js"], have: haveOf({ node: null }) });
  ok(!p.ok && /node/.test(p.why) && /not installed/.test(p.why), "a missing tool is named, not guessed", p);
  p = detectRulePlan({ task: CLITASK("tsx cli.ts"), names: ["cli.ts", "src/a.ts"], have: haveOf() });
  ok(p.ok && p.lang === "typescript" && p.start.argv.join(" ") === "node --experimental-strip-types" && p.start.display.endsWith("cli.ts"), "TypeScript: started by Node itself (no build step) on Node 22.6+", p.start);
  p = detectRulePlan({ task: CLITASK("tsx cli.ts"), names: ["cli.ts"], have: haveOf({ node: "v20.11.0" }) });
  ok(!p.ok && /22\.6/.test(p.why), "TypeScript on old Node without tsx: skipped with the reason", p);
  p = detectRulePlan({ task: CLITASK("tsx cli.ts"), names: ["cli.ts"], have: haveOf({ node: "v20.11.0", tsx: "4.0" }) });
  ok(p.ok && p.start.argv[0] === "tsx", "TypeScript on old Node uses tsx when it is installed", p.start);
  p = detectRulePlan({ task: CLITASK("go run ."), names: ["main.go", "util.go"], manifests: { "go.mod": "module x" }, have: haveOf() });
  ok(p.ok && p.lang === "go" && p.start.argv.join(" ") === "go run ." && p.runnerId === "node", "Go: 'go run .' started from the project folder, tests run by node", p);
  p = detectRulePlan({ task: "Make the program print the sum of the numbers. It prints the result.", names: ["cmd/app/main.go", "util/u.go"], manifests: { "go.mod": "module x" }, have: haveOf() });
  ok(p.ok && p.start.display === "go run ./cmd/app", "Go: the only cmd/<name>/main.go is the program", p.start);
  p = detectRulePlan({ task: CLITASK("cargo run --"), names: ["src/main.rs", "src/lib.rs"], manifests: { "Cargo.toml": "[package]" }, have: haveOf() });
  ok(p.ok && p.lang === "rust" && p.start.display === "cargo run -q --", "Rust: cargo run", p);
  p = detectRulePlan({ task: CLITASK("cargo run --"), names: ["src/main.rs"], manifests: { "Cargo.toml": "[package]" }, have: haveOf({ node: null }) });
  ok(p.ok && p.runnerId === "py", "Rust without Node but with Python and pytest: the python runner is used", p);
  p = detectRulePlan({ task: CLITASK("cargo run --"), names: ["src/main.rs"], manifests: { "Cargo.toml": "[package]" }, have: haveOf({ node: null, pytest: null }) });
  ok(!p.ok && /Node 18\+/.test(p.why), "Rust with neither Node nor pytest: skipped, with the reason", p);
  p = detectRulePlan({ task: CLITASK("java Main.java"), names: ["Main.java"], have: haveOf() });
  ok(p.ok && p.lang === "java" && p.start.display === "java Main.java", "Java: a single-file program is started with 'java File.java'", p);
  p = detectRulePlan({ task: CLITASK("java Main.java"), names: ["src/main/java/A.java"], manifests: { "pom.xml": "<project/>" }, have: haveOf() });
  ok(!p.ok && /Maven|main class|mvn/.test(p.why), "Java with Maven but no main class / no mvn: skipped with a reason", p);
  p = detectRulePlan({ task: CLITASK("dotnet run"), names: ["Program.cs"], manifests: { "App/App.csproj": "" }, have: haveOf() });
  ok(p.ok && p.lang === "csharp" && /--project App/.test(p.start.display), "C#: dotnet run --project <folder of the csproj>", p);
  p = detectRulePlan({ task: CLITASK("ruby tool.rb"), names: ["tool.rb"], have: haveOf() });
  ok(p.ok && p.start.display === "ruby tool.rb", "Ruby", p);
  p = detectRulePlan({ task: CLITASK("php tool.php"), names: ["tool.php"], have: haveOf() });
  ok(p.ok && p.start.display === "php tool.php", "PHP", p);
  p = detectRulePlan({ task: CLITASK("python todo.py"), names: ["todo.py", "lib/a.py"], have: haveOf() });
  ok(p.ok && p.lang === "python" && p.runnerId === "py" && p.start.python === true, "Python is unchanged: python runner, python start", p);
  p = detectRulePlan({ task: "Make it print the total." + NL + "- prints the total", names: ["a.c", "b.c"], have: haveOf() });
  ok(!p.ok && /^C: /.test(p.why) && /compiler|Makefile/.test(p.why), "C without any compiler or build file: skipped with the reason", p);
  const g = guessLanguage("no command here", ["src/a.go", "src/b.go", "x.py"]);
  ok(g && g.lang.id === "go" && g.from === "files", "language guess by the most code files when the task gives no command");
  ok(taskDescribesProgram("it prints a list") && !taskDescribesProgram("rename the function foo to bar"), "program-or-library check");
  ok(LANGS.map((l) => l.id).join() === "python,javascript,typescript,go,rust,java,csharp,ruby,php,cpp,c,perl,lua,r,bash,julia,elixir,racket,nim,dart,swift,zig,haskell,deno", "adapters listed");
}

// ---------- 2. the node runner: header, names, skip, TAP reading (real node) ----------
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), "langs-" + n + "-"));
const w = (d, rel, t) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), t); };
{
  const R = RUNNERS.node;
  const plan = { entry: "tool.js", start: { argv: ["node"], entry: "tool.js", display: "node tool.js", timeoutMs: 30000 } };
  const d = tmp("node");
  w(d, "tool.js", "const a = process.argv.slice(2); if (a.includes('--bad')) { console.error('bad option'); process.exit(1); }" + NL + "console.log(a.map((x) => x.toUpperCase()).join(NL));".replace("NL", "'\\n'") + NL);
  const body = [
    "test('upper case', () => { const r = runCli(['ab', 'cd']); assert.deepEqual(r.lines, ['AB', 'CD']); assert.equal(r.code, 0); });",
    "test('wrong on purpose', () => { const r = runCli(['ab']); assert.deepEqual(r.lines, ['ab']); });",
    "test('broken test', () => { const r = runCli(['ab']); r.stdout.splitlines(); });",
    "test('error goes to stderr', () => { const r = runCli(['--bad']); assert.equal(r.code, 1); assert.match(r.stderr, /bad option/); assert.equal(r.stdout, ''); });",
    "test('stdin and env reach the program', () => { const r = runCli([], { env: { X: '1' }, stdin: 'q' }); assert.equal(r.code, 0); });",
  ].join(NL) + NL;
  const rel = R.rel(1);
  ok(rel === "tests/test_rule_1.test.cjs", "node rule test file name");
  w(d, rel, R.header(plan) + body);
  const names = R.testNames(R.header(plan) + body);
  ok(names.length === 5 && names[0] === "upper case", "node test names are read from test('...') blocks", names);
  const o = spawnSync("node", ["--test", "--test-reporter=tap", rel], { cwd: d, encoding: "utf8" });
  const out = (o.stdout || "") + (o.stderr || "");
  const failed = R.failedNames(out, rel).get(rel);
  ok(failed && failed.has("wrong on purpose") && failed.has("broken test") && !failed.has("upper case") && !failed.has("error goes to stderr"), "real node run: the failing tests are named, the passing ones are not", failed && [...failed]);
  const br = R.broken(out);
  ok(br.names.has("broken test") && !br.names.has("wrong on purpose") && !br.whole, "a ReferenceError/'is not a function' inside the test is the TEST's fault; a wrong assertion is the program's", { names: [...br.names], whole: br.whole });
  const dr = ruleTestsToDrop({ src: R.header(plan) + body, out, failed, guard: false, runner: R });
  ok(dr.drop.has("broken test") && dr.drop.has("upper case") && !dr.drop.has("wrong on purpose") && dr.drop.has("stdin and env reach the program") && /already passes/.test(dr.why.get("stdin and env reach the program")), "drop rule works for node: broken and already-green tests of a new rule go, the red one stays", [...dr.drop]);
  const sk = R.dropTests(R.header(plan) + body, new Set(["broken test"]));
  ok(sk.src.includes("test.skip('broken test'") && R.testNames(sk.src).length === 4 && sk.dropped.join() === "broken test", "a dropped node test is switched off with test.skip (no code is cut)");
  w(d, rel, sk.src);
  const o2 = spawnSync("node", ["--test", "--test-reporter=tap", rel], { cwd: d, encoding: "utf8" });
  ok(/# skipped 1/.test(o2.stdout), "the skipped test really is skipped");
  ok(/FAILED wrong on purpose/.test(nodeFailureText(out)) && !/Test\.run/.test(nodeFailureText(out)), "failure text names the test and keeps no stack");
  // a syntax error in the test file: the whole file is thrown away
  w(d, "tests/test_rule_9.test.cjs", R.header(plan) + "test('x', () => {" + NL);
  const o3 = spawnSync("node", ["--test", "--test-reporter=tap", "tests/test_rule_9.test.cjs"], { cwd: d, encoding: "utf8" });
  ok(R.broken((o3.stdout || "") + (o3.stderr || "")).whole === true, "a test file that does not even load is dropped as a whole");
  // the fixed header is protected from the model
  ok(R.reject("function runCli() {}") && R.reject("const { spawnSync } = require('child_process')") && R.reject("import fs from 'fs'") && R.reject("const assert = require('assert')") && !R.reject(body), "the node test may not redefine the helper, import, or start the program by itself");
  ok(/runCli/.test(LEANG_SYSTEM_RULE_NODE) && /WHOLE output/.test(LEANG_SYSTEM_RULE_NODE) && /CommonJS/.test(LEANG_SYSTEM_RULE_NODE), "node system text: whole output, runCli, CommonJS");
  // a test with an unquoted name in an exotic form is not counted, and test.skip is not counted
  ok(nodeTestNames("test.skip('a', f); it('b', f); test(`c`, f); describe('d', f)").join() === "b,c", "names: it() and template names count, skip and describe do not");
}

// ---------- 3. python runner with a non-python program (needs pytest here) ----------
if (toolVersion("python")) {
  let hasPytest = false; try { hasPytest = spawnSync("python", ["-c", "import pytest"]).status === 0; } catch {}
  const R = RUNNERS.py;
  const d = tmp("pygo");
  const plan = { entry: "tool.js", start: { argv: ["node"], entry: "tool.js", display: "node tool.js", timeoutMs: 30000 } };
  const h = R.header(plan);
  ok(/START = \[.*\["node"\]/.test(h) && /ENTRY = "tool.js"/.test(h) && !/subprocess\.run\(\[sys\.executable/.test(h) && /cmd = list\(START\)/.test(h), "python runner header for a node program starts node, not python");
  const planGo = { entry: ".", start: { argv: ["go", "run", "."], entry: null, display: "go run .", timeoutMs: 120000 } };
  ok(/\["go","run","\."\]/.test(R.header(planGo)) && /ENTRY = null/.test(R.header(planGo)) && /timeout=(?:timeout or )?120/.test(R.header(planGo)), "python runner header for a Go program: go run . with a long timeout");
  if (hasPytest) {
    w(d, "tool.js", "console.log(process.argv.slice(2).map((x) => x.toUpperCase()).join(String.fromCharCode(10)));" + NL);
    w(d, "tests/test_rule_1.py", h + "def test_u():" + NL + "    r = run_cli('ab', 'cd')" + NL + "    assert r.stdout.splitlines() == ['AB', 'CD']" + NL + "    assert r.returncode == 0" + NL + "def test_w():" + NL + "    r = run_cli('ab')" + NL + "    assert r.stdout.splitlines() == ['ab']" + NL);
    const o = spawnSync("python", ["-B", "-m", "pytest", "tests/test_rule_1.py", "-q"], { cwd: d, encoding: "utf8" });
    const f = R.failedNames(o.stdout || "").get("tests/test_rule_1.py");
    ok(f && f.has("test_w") && !f.has("test_u"), "real pytest run of a node program through the python runner", o.stdout.slice(-300));
  } else console.log("SKIP real pytest run (pytest not installed here)");
}

// ---------- 4. the start probe ----------
{
  ok(classifyProbe({ status: 1, stderr: "usage: tool WORDS" }).ok, "probe: a usage message and exit code 1 is a working program");
  ok(classifyProbe({ status: 0, stdout: "" }).ok && classifyProbe({ timedOut: true }).ok, "probe: silence and waiting for input are fine");
  ok(!classifyProbe({ error: { code: "ENOENT", path: "go" } }).ok, "probe: a missing launcher is caught");
  ok(!classifyProbe({ status: 1, stderr: "Error [ERR_MODULE_NOT_FOUND]: Cannot find module './lib/x.js'" }).ok, "probe: a node module error means the program cannot start");
  ok(!classifyProbe({ status: 101, stderr: "error[E0432]: unresolved import" }).ok, "probe: a Rust compile error");
  ok(!classifyProbe({ status: 1, stderr: "main.go:3:2: undefined: foo" }).ok, "probe: a Go build error");
  ok(!classifyProbe({ status: 1, stderr: "Program.cs(4,5): error CS0103: The name 'x' does not exist" }).ok, "probe: a C# build error");
  ok(!classifyProbe({ status: 1, stderr: "Traceback...\nModuleNotFoundError: No module named 'inventory'" }).ok, "probe: a Python import error");
}

// ---------- 5. real: Rust through cargo, tested by node (only when cargo exists) ----------
if (toolVersion("cargo") && process.env.LANGS_SKIP_CARGO !== "1") {
  const d = tmp("rust");
  w(d, "Cargo.toml", '[package]\nname = "tool"\nversion = "0.1.0"\nedition = "2021"\n');
  w(d, "src/main.rs", 'fn main() { let a: Vec<String> = std::env::args().skip(1).collect(); for x in &a { println!("{}", x.to_uppercase()); } }\n');
  const p = detectRulePlan({ task: CLITASK("cargo run --"), names: ["src/main.rs"], manifests: { "Cargo.toml": "[package]" }, have: toolVersion });
  ok(p.ok && p.runnerId === "node", "real Rust: plan chosen on this machine", p);
  if (p.ok) {
    const pr = spawnSync(p.start.argv[0], p.start.argv.slice(1), { cwd: d, input: "", encoding: "utf8", timeout: 180000 });
    ok(classifyProbe({ status: pr.status, stdout: pr.stdout, stderr: pr.stderr, error: pr.error }).ok, "real Rust: the probe says the program can start", (pr.stderr || "").slice(-300));
    const R = p.runner; w(d, R.rel(1), R.header(p) + "test('upper', () => { const r = runCli(['ab', 'cd']); assert.deepEqual(r.lines, ['AB', 'CD']); assert.equal(r.code, 0); });" + NL + "test('wrong', () => { const r = runCli(['ab']); assert.deepEqual(r.lines, ['ab']); });" + NL);
    const o = spawnSync("node", ["--test", "--test-reporter=tap", R.rel(1)], { cwd: d, encoding: "utf8", timeout: 300000 });
    const f = R.failedNames((o.stdout || "") + (o.stderr || ""), R.rel(1)).get(R.rel(1));
    ok(f && f.has("wrong") && !f.has("upper"), "real Rust: the node rule tests run the compiled program and tell right from wrong", (o.stdout || "").slice(-300));
  }
} else console.log("SKIP real Rust run");

// ---------- 6. end to end with a fake model: a JavaScript project ----------
// AUDIT 2026-12-07: the code call's system text follows the project's language (leangSystemFor)
const LANG_SYSTEMS = ["javascript", "typescript", "go", "rust", "java", "kotlin", "csharp", "ruby", "php", "c", "cpp", "swift"].map((l) => leangSystemFor(l));
const IS_MINE = (c) => [LEANG_SYSTEM, LEANG_SYSTEM_CODE, LEANG_SYSTEM_TESTS, LEANG_SYSTEM_RULE, LEANG_SYSTEM_RULE_NODE, ...LANG_SYSTEMS].includes(c);
let SCRIPT = [], SEEN = [];
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "fake" }] })); }
    if (!req.url.endsWith("/chat/completions")) { res.statusCode = 404; return res.end("{}"); }
    let body = {}; try { body = JSON.parse(b); } catch {}
    SEEN.push(body);
    const mine = (body.messages || []).some((m) => m.role === "system" && IS_MINE(m.content));
    const out = mine ? (SCRIPT.length ? SCRIPT.shift() : "") : "OK";
    if (body.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`); res.write("data: [DONE]\n\n"); return res.end(); }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: out }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const saved = { ...provider }; const savedEnv = process.env.ETA_PROMPT_KEEPER; process.env.ETA_PROMPT_KEEPER = "0"; process.env.ETA_LEANG_SPLIT = "0";
setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
const file = (rel, body) => `=== FILE: ${rel} ===${NL}${body}${NL}=== END ===${NL}`;
const START = {
  "tool.js": "const { go } = require('./lib/a');" + NL + "process.exit(go(process.argv.slice(2)));" + NL,
  "lib/a.js": "exports.go = (args) => { console.log(args.join(' ')); return 0; };" + NL,
  "lib/b.js": "exports.X = 1;" + NL, "lib/c.js": "exports.Y = 2;" + NL, "lib/d.js": "exports.Z = 3;" + NL, "lib/e.js": "exports.W = 4;" + NL,
};
const TASK = ["Please change my small tool (node tool.js WORDS...).", "", "- The tool prints its words in UPPER case, one per line.", "- With the option --count it prints one more line, 'count N', after the words.", "- Keep the exit code at 0 for a normal run, as it is now."].join(NL);
const GOOD = "exports.go = (args) => {" + NL + "  const count = args.includes('--count'); const words = args.filter((a) => a !== '--count');" + NL + "  for (const x of words) console.log(x.toUpperCase());" + NL + "  if (count) console.log('count ' + words.length);" + NL + "  return 0;" + NL + "};" + NL;
const BAD = "exports.go = (args) => {" + NL + "  for (const x of args.filter((a) => a !== '--count')) console.log(x.toUpperCase());" + NL + "  return 0;" + NL + "};" + NL;
const R1 = "test('upper', () => { const r = runCli(['ab', 'cd']); assert.deepEqual(r.lines, ['AB', 'CD']); assert.equal(r.code, 0); });" + NL;
const R2 = "test('count', () => { const r = runCli(['ab', 'cd', '--count']); assert.deepEqual(r.lines, ['AB', 'CD', 'count 2']); });" + NL;
const R3 = "test('exit', () => { const r = runCli(['ab']); assert.equal(r.code, 0); });" + NL;
async function e2e(root, script, task = TASK) {
  SCRIPT = [...script]; SEEN = [];
  const ag = new Agent(root, { autoApprove: true, timeBudgetMs: 150000, numCtx: 16384, model: "fake", testCmd: "", testBaselineOk: true });
  ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
  const ev = []; await ag.run(task, (e) => ev.push(e), async () => true);
  const mine = SEEN.filter((b) => (b.messages || []).some((m) => IS_MINE(m.content)));
  return { ev, systems: mine.map((b) => b.messages[0].content), prompts: mine.map((b) => b.messages[1].content), logs: ev.filter((e) => e.type === "log").map((e) => e.text), answers: ev.filter((e) => e.type === "answer").map((e) => e.text) };
}
try {
  console.log("6a. a JavaScript project: rule calls use the node text, tests are node:test files, the draft makes them green");
  {
    const d = tmp("jsgood"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.cjs", R1), file("t.cjs", R2), file("t.cjs", R3), file("lib/a.js", GOOD)]);
    ok(r.systems.slice(0, 3).every((s) => s === LEANG_SYSTEM_RULE_NODE) && r.systems[3] === leangSystemFor("javascript") && /test\/<topic>\.test\.js/.test(r.systems[3]), "three node-style rule calls, then the code call (its test example is a JavaScript test)", { s: r.systems.map((x) => x.slice(0, 25)), logs: r.logs.filter((t) => /lean general|rule/.test(t)).slice(0, 14) });
    ok(/node tool\.js/.test(r.prompts[0]) && !/python/.test(r.prompts[0].replace(/PROJECT FILE NAMES[^]*/, "")), "the rule call is told to start the program with node tool.js", r.prompts[0].slice(0, 300));
    ok(fs.existsSync(path.join(d, "tests/test_rule_1.test.cjs")) && fs.existsSync(path.join(d, "tests/test_rule_2.test.cjs")) && fs.existsSync(path.join(d, "tests/test_rule_3.test.cjs")), "node rule test files written (rule 3 is a guard rule and its test is kept)", fs.existsSync(path.join(d, "tests")) && fs.readdirSync(path.join(d, "tests")));
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "honest Done, with the rules named", r.answers);
  }
  console.log("6b. the draft misses a rule: not Done, the rule is named, the red test stays");
  {
    const d = tmp("jsbad"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.cjs", R1), file("t.cjs", R2), file("t.cjs", R3), file("lib/a.js", BAD), file("lib/a.js", BAD), file("lib/a.js", BAD)]);
    ok(!r.answers.some((a) => /^Done/.test(a)), "no Done while a JavaScript rule is red", r.answers);
    ok(r.answers.some((a) => /Not fully complete/.test(a) && /(Rule 2 is not met|my test for rule 2 fails)/.test(a) && /--count/.test(a)), "the answer names rule 2 and its text", r.answers);
    ok(!fs.existsSync(path.join(d, "tests/test_rule_2.test.cjs")) && r.answers.some((a) => /(took my own rule tests that still fail out of your project|my rule tests that still failed were taken out of your project)/.test(a)), "W8: the red JavaScript rule test is taken out of the project at the end, and the answer says so", { files: fs.existsSync(path.join(d, "tests")) ? fs.readdirSync(path.join(d, "tests")) : [], answers: r.answers });
  }
  console.log("6c. a JavaScript library task (no program output): no rule tests");
  {
    const d = tmp("jslib"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("lib/a.js", GOOD)], ["Please add two functions to lib/a.js and export them.", "", "- add(a, b) returns the sum of a and b", "- sub(a, b) returns the difference of a and b"].join(NL));
    ok(!r.systems.some((s) => s === LEANG_SYSTEM_RULE_NODE) && r.logs.some((t) => /no rule tests - the task does not describe a program/.test(t)), "library task: skipped with the reason in the log", r.logs.filter((t) => /rule/.test(t)));
  }
  console.log("6d. the program cannot start (a broken require): no rule tests, reason logged");
  {
    const d = tmp("jsbroken"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    w(d, "tool.js", "const { go } = require('./lib/missing-file');" + NL + "process.exit(go(process.argv.slice(2)));" + NL);
    const r = await e2e(d, [file("lib/a.js", GOOD)]);
    ok(!r.systems.some((s) => s === LEANG_SYSTEM_RULE_NODE) && r.logs.some((t) => /no rule tests - the program cannot start/.test(t)), "start probe stops the rule step on a program that cannot start", r.logs.filter((t) => /rule/.test(t)));
  }
} finally { server.close(); setProvider(saved); if (savedEnv === undefined) delete process.env.ETA_PROMPT_KEEPER; else process.env.ETA_PROMPT_KEEPER = savedEnv; }
console.log(NL + `leanlangs: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
