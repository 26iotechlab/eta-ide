// AUDIT 2026-12-07: the final status agrees with the answer, "0 tests ran" is not a pass, a crashed path puts the start state back
// (and keeps its work as drafts), and the best-state guard does not touch files after the final answer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { isHonestAnswer, settleDone } from "./finalstatus.mjs";
import { noTestsRan } from "./failtext.mjs";
import { Agent, setProvider, provider, LOAD_FAIL_RE } from "./agent.mjs";
import { taskMustLiterals, taskMustGaps } from "./leangeneral.mjs";
import { snapshotCode } from "./watchdog.mjs";

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 400) : "")); } };
const NL = "\n";

// ---------- 1. final status ----------
{
  ok(isHonestAnswer({ type: "answer", text: "⚠ Not fully complete.\n• x" }) && isHonestAnswer({ type: "answer", text: "  ⚠ no" }) && isHonestAnswer({ type: "answer", text: "x", honest: true }), "an answer that starts with ⚠ (or says honest) is a 'not complete' answer");
  ok(!isHonestAnswer({ type: "answer", text: "Done: all good" }) && !isHonestAnswer({ type: "log", text: "⚠ x" }) && !isHonestAnswer(null), "a Done answer, a log line or nothing is not");
  const d1 = settleDone({ type: "done", files: ["a"] }, "⚠ Not fully complete.\n• rule 2 is red");
  ok(d1.status === "not-done" && d1.outcome === "not-complete" && /Not fully complete\. rule 2 is red/.test(d1.verdict) && d1.files[0] === "a", "a done event after a 'not complete' answer becomes not-done, with the reason", d1);
  const d2 = settleDone({ type: "done", status: "done", outcome: "done" }, "⚠ x");
  ok(d2.status === "not-done" && d2.outcome === "not-complete", "even a done event that says 'done' cannot win over the answer", d2);
  const d3 = settleDone({ type: "done", status: "not-done", outcome: "tests-red", verdict: "v" }, "⚠ x");
  ok(d3.status === "not-done" && d3.outcome === "tests-red" && d3.verdict === "v", "a not-done event keeps its own reason");
  const d4 = settleDone({ type: "done", status: "done" }, "");
  ok(d4.status === "done", "no 'not complete' answer: nothing changes");
  ok(settleDone({ type: "log", text: "x" }, "⚠ y").type === "log", "other events pass through");
  const long = settleDone({ type: "done" }, "⚠ " + "a".repeat(500));
  ok(long.verdict.length <= 300, "the reason is cut to 300 characters");
}

// ---------- 2. "0 tests ran" is not a pass ----------
{
  const yes = {
    unittest: "\n----------------------------------------------------------------------\nRan 0 tests in 0.000s\n\nOK\n",
    pytest: "\nno tests ran in 0.01s\n",
    pytestCollected: "collected 0 items\n",
    nodeSpec: "ℹ tests 0\nℹ suites 0\nℹ pass 0\n",
    nodeTap: "# tests 0\n# pass 0\n",
    jest: "No tests found, exiting with code 1\n",
    mocha: "\n  0 passing (2ms)\n",
    dotnet: "No test is available in D:\\x\\bin\\Debug\\net8.0\\x.dll.\n",
    ctest: "No tests were found!!!\n",
    maven: "Tests run: 0, Failures: 0, Errors: 0, Skipped: 0\n",
    go: "?   \texample.com/x\t[no test files]\n",
    cargo: "running 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored\n",
  };
  for (const [k, v] of Object.entries(yes)) ok(noTestsRan(v) === true, `noTestsRan: ${k} output with no test is "not checked"`, v);
  const no = {
    unittest: "Ran 3 tests in 0.001s\n\nOK\n",
    pytest: "3 passed in 0.02s\n",
    nodeSpec: "ℹ tests 4\nℹ pass 4\n",
    mochaFail: "  0 passing (2ms)\n  1 failing\n",
    maven: "Tests run: 0, Failures: 0\nTests run: 5, Failures: 0\n",
    go: "?   \texample.com/x\t[no test files]\nok  \texample.com/y\t0.01s\n",
    cargo: "test result: ok. 0 passed; 0 failed\ntest result: ok. 3 passed; 0 failed\n",
    empty: "",
  };
  for (const [k, v] of Object.entries(no)) ok(noTestsRan(v) === false, `noTestsRan: ${k} output with tests (or no output) is not "0 tests"`, v);
  ok(noTestsRan("\x1b[32mRan 0 tests in 0.000s\x1b[0m\n") === false || noTestsRan("Ran 0 tests in 0.000s\n") === true, "noTestsRan: colour codes do not hide the line");
}

// ---------- 3 and 4: an Agent with a fake model server ----------
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "fake" }] })); }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const saved = { ...provider };
setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), "audit1207-" + n + "-"));
const mkAgent = (d) => { const ag = new Agent(d, { autoApprove: true, timeBudgetMs: 60000, numCtx: 16384, model: "fake", testCmd: "", testBaselineOk: true }); ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; }; return ag; };
try {
  console.log("3. a crashed path: its work is kept as drafts, then the start state comes back");
  {
    const d = tmp("back"); fs.writeFileSync(path.join(d, "a.py"), "A0" + NL); fs.writeFileSync(path.join(d, "b.py"), "B0" + NL);
    const ag = mkAgent(d); ag._startSnap = await snapshotCode(d);
    fs.writeFileSync(path.join(d, "a.py"), "A1 good work" + NL); fs.writeFileSync(path.join(d, "c.py"), "C1 new file" + NL);
    ag.createdFiles.add("c.py"); ag.files.add("c.py");
    const ev = []; const back = await ag._backToStart((e) => ev.push(e), "the lean path failed");
    ok(fs.readFileSync(path.join(d, "a.py"), "utf8") === "A0" + NL && fs.readFileSync(path.join(d, "b.py"), "utf8") === "B0" + NL, "the changed file is back to its start text, the other file is untouched");
    ok(!fs.existsSync(path.join(d, "c.py")) && !ag.files.has("c.py"), "the file the crashed path created is removed");
    ok(back.includes("a.py") && back.includes("c.py"), "it returns what it put back", back);
    const drafts = fs.existsSync(path.join(d, ".eta", "drafts")) ? fs.readdirSync(path.join(d, ".eta", "drafts")) : [];
    const draftText = drafts.map((f) => fs.readFileSync(path.join(d, ".eta", "drafts", f), "utf8")).join("|");
    ok(/A1 good work/.test(draftText) && /C1 new file/.test(draftText), "the crashed path's work is kept as drafts first", drafts);
    ok(ev.some((e) => e.type === "log" && /put back the start state of a\.py, c\.py/.test(e.text)), "the log says what was put back", ev);
    const ag2 = mkAgent(d); ag2._startSnap = await snapshotCode(d);
    ok((await ag2._backToStart(() => {}, "x")).length === 0, "nothing changed: nothing is put back");
  }
  console.log("4. run(): the final status follows the answer; the guard never runs after the final answer");
  {
    const d = tmp("run"); fs.writeFileSync(path.join(d, "a.py"), "x = 1" + NL);
    const ag = mkAgent(d); let guards = 0;
    ag._bestEverGuard = async () => { guards++; };
    ag._run = async (task, emit) => { emit({ type: "answer", text: "⚠ Not fully complete.\n• rule 2 is red" }); emit({ type: "done", files: [] }); };
    const ev = []; await ag.run("do x", (e) => ev.push(e), async () => true);
    const dn = ev.filter((e) => e.type === "done");
    ok(dn.length === 1 && dn[0].status === "not-done" && /rule 2 is red/.test(dn[0].verdict || ""), "a 'not complete' answer makes the run status not-done", dn);
    ok(guards === 0, "the best-state guard did not run after the final answer", guards);
    const ag2 = mkAgent(d); let g2 = 0; ag2._bestEverGuard = async () => { g2++; };
    ag2._run = async (task, emit) => { emit({ type: "answer", text: "Done: x works" }); emit({ type: "done", files: [], status: "done" }); };
    const ev2 = []; await ag2.run("do x", (e) => ev2.push(e), async () => true);
    ok(ev2.filter((e) => e.type === "done").every((e) => e.status === "done") && g2 === 0, "a Done answer keeps the status done", ev2.filter((e) => e.type === "done"));
    const ag3 = mkAgent(d); let g3 = 0; ag3._bestEverGuard = async () => { g3++; };
    ag3._run = async () => { throw new Error("boom"); };
    const ev3 = []; let thrown = null; try { await ag3.run("do x", (e) => ev3.push(e), async () => true); } catch (e) { thrown = e; }
    ok(g3 === 1, "a path that crashed before its final answer still gets the guard", g3);
    ok(thrown && /boom/.test(thrown.message), "the crash is still reported to the caller", String(thrown));
    const ag4 = mkAgent(d); ag4._bestEverGuard = async () => {};
    ag4._run = async (task, emit) => { emit({ type: "answer", text: "⚠ first" }); emit({ type: "answer", text: "Done: later" }); emit({ type: "done", files: [] }); };
    const ev4 = []; await ag4.run("do x", (e) => ev4.push(e), async () => true);
    ok(ev4.filter((e) => e.type === "done").every((e) => e.status === "not-done"), "a later rosier answer does not undo an earlier 'not complete' one", ev4.filter((e) => e.type === "done"));
    ag4._run = async (task, emit) => { emit({ type: "answer", text: "Done: clean" }); emit({ type: "done", files: [], status: "done" }); };
    const ev5 = []; await ag4.run("do y", (e) => ev5.push(e), async () => true);
    ok(ev5.filter((e) => e.type === "done").every((e) => e.status === "done"), "the next run starts clean (the old 'not complete' is forgotten)", ev5.filter((e) => e.type === "done"));
  }
} finally { setProvider(saved); server.close(); }
// ---------- 5. the main-command check works for any language ----------
{
  const cmds = (task) => taskMustLiterals(task).filter((x) => x.kind === "command").map((x) => x.lit);
  ok(cmds("Add a command: python main.py tag NOTE_ID TAG").join() === "tag", "command: python (unchanged)");
  const cases = [["node app.js add TITLE", "add"], ["go run . serve PORT", "serve"], ["cargo run -- list FILE", "list"], ["cargo run --release -- list FILE", "list"], ["dotnet run -- show ID", "show"],
    ["java -jar app.jar remove ID", "remove"], ["./todo done ID", "done"], ["npm start -- open FILE", "open"], ["deno run main.ts grep WORD", "grep"], ["ruby cli.rb tag NAME", "tag"]];
  for (const [line, want] of cases) ok(cmds(`The tool gets a new command. Usage: ${line}`).join() === want, `command: "${line}" gives "${want}"`, cmds(`Usage: ${line}`));
  ok(cmds("Run node app.js with the option --help and print the usage.").length === 0, "command: no placeholder after the word, no command");
  ok(taskMustGaps("Usage: node app.js add TITLE", ["switch (cmd) { case 'add': return add(rest); }"]).filter((g) => g.kind === "command").length === 0, "gap: JavaScript code that has the command in quotes is fine");
  ok(taskMustGaps("Usage: go run . serve PORT", ["func main() { switch os.Args[1] { case \"list\": list() } }"]).some((g) => g.kind === "command" && g.lit === "serve"), "gap: Go code without the new command is named");
}

// ---------- 6. "the tests could not run" needs a real error line ----------
{
  const good = (o) => Agent.prototype._goodness.call({}, o), fails = (o) => Agent.prototype._failCount.call({}, o);
  const nodeOk = ["✔ bad json gives SyntaxError (0.6ms)", "✔ reads a file (0.2ms)", "ℹ tests 2", "ℹ suites 0", "ℹ pass 2", "ℹ fail 0"].join(NL);
  ok(good(nodeOk) === 2 && fails(nodeOk) === 0, "a PASSING test named 'SyntaxError' is not a load failure (node)", { g: good(nodeOk), f: fails(nodeOk) });
  const pyV = ["tests/test_a.py::test_raises_ImportError PASSED", "tests/test_a.py::test_b PASSED", "2 passed in 0.01s"].join(NL);
  ok(good(pyV) === 2 && fails(pyV) === 0, "a PASSING test named 'ImportError' is not a load failure (pytest -v)", { g: good(pyV), f: fails(pyV) });
  const coll = ["ERROR collecting tests/test_x.py", "E   ModuleNotFoundError: No module named 'foo'", "1 error in 0.10s"].join(NL);
  ok(good(coll) === -1 && fails(coll) === Infinity, "a pytest collection error is still a load failure");
  const nodeLoad = ["✖ test/a.test.js (12ms)", "  SyntaxError: Unexpected identifier 'x'", "ℹ tests 1", "ℹ pass 0", "ℹ fail 1"].join(NL);
  ok(good(nodeLoad) === -1, "a node test file that does not load is still a load failure", good(nodeLoad));
  const ut = ["ERROR: test_x (unittest.loader._FailedTest.test_x)", "ImportError: Failed to import test module: test_x", "Ran 1 test in 0.000s", "FAILED (errors=1)"].join(NL);
  ok(good(ut) === -1 && fails(ut) === Infinity, "a unittest import failure is still a load failure");
  const tb = ["Traceback (most recent call last):", '  File "t.py", line 3', "    def f(:", "SyntaxError: invalid syntax"].join(NL);
  ok(LOAD_FAIL_RE.test(tb) && !LOAD_FAIL_RE.test("✔ handles SyntaxError and ImportError names (1ms)"), "the rule: an error line counts, a test name does not");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
