// AUDIT 2026-12-07: tests-of-existing (TOE) repair steps. Plain-code parts, then end-to-end runs with a fake model on the real
// task 07 source (textutils.py): a broken test or a wrong test is removed by plain code instead of throwing the file away, later rounds
// only ADD tests, and "Done" needs the tests to notice every automatic code change.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { inStringAt, makeMutants, testNameAtLine, syntaxErrorLine, dropTestsByName, failingTests, mergeNewTests, testsOfExistingRules, TESTS_OF_EXISTING_RULES, testsToAddRules, testsToAddPrompt, trimCutTail } from "./testsofexisting.mjs";
import { Agent, setProvider, provider } from "./agent.mjs";

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 500) : "")); } };
const NL = "\n";
const L = (...a) => a.join(NL);

// ---------- 1. the automatic code changes skip text strings ----------
{
  ok(inStringAt('x = "a <= b" + 1', 7) === true && inStringAt('x = "a" + 1', 8) === false, "inStringAt: inside and after a string");
  ok(inStringAt("s = 'it\\'s' + 2", 12) === false, "inStringAt: an escaped quote does not end the string");
  const m1 = makeMutants(L('def f(t):', '    t = re.sub(r"[^a-z0-9]+", "-", t)', '    return t'), 99);
  ok(!m1.some((m) => /9 -> 10|0 -> 1/.test(m.what)), "mutants: digits inside a regex string are not changed", m1.map((m) => m.what));
  const m2 = makeMutants(L('def f(x):', '    return "n=" + str(x + 1)'), 99);
  ok(m2.some((m) => m.what === "+ -> -" && /return "n=" - str\(x \+ 1\)/.test(m.text)), "mutants: the + after a string literal IS changed (the old check skipped it)", m2.map((m) => m.what + " :: " + m.text.split(NL)[1]));
  const m4 = makeMutants(L('def f(x):', '    return "a + b" + str(x)'), 99);
  ok(m4.some((m) => m.what === "+ -> -" && /return "a \+ b" - str\(x\)/.test(m.text)), "mutants: a + inside a string is skipped, the next one in code is changed", m4.map((m) => m.text.split(NL)[1]));
  const m3 = makeMutants(L('def f(x):', '    if x <= 3:  # "quoted" 5', '        return 1', '    return 0'), 99);
  ok(m3.some((m) => m.what === "<= -> <") && m3.some((m) => m.what === "3 -> 4") && !m3.some((m) => m.what === "5 -> 6"), "mutants: a number in a comment is not changed", m3.map((m) => m.what));
  ok(makeMutants(L('def f(s):', '    return s.count("#") + 2'), 99).some((m) => m.what === "2 -> 3"), "mutants: a '#' inside a string is not a comment");
}

// ---------- 2. find the broken test, drop tests by name ----------
{
  const src = L("import pytest", "", "def test_a():", "    assert f(1) == 2", "", "def _helper(x):", "    return (x", "", "def test_b():", "    assert f((2) == 3", "", "x = 1");
  ok(testNameAtLine(src, 10) === "test_b" && testNameAtLine(src, 4) === "test_a", "testNameAtLine: a line inside a test names that test");
  ok(testNameAtLine(src, 7) === "", "testNameAtLine: a line in a helper names no test");
  ok(testNameAtLine(src, 12) === "", "testNameAtLine: a top-level line after a test names no test");
  ok(testNameAtLine(src, 0) === "" && testNameAtLine(src, 99) === "", "testNameAtLine: no line or past the end names no test");
  ok(syntaxErrorLine('py_compile FAILED:   File "D:\\p\\tests\\test_x.py", line 10\n    assert f((2) == 3\n             ^\nSyntaxError: \'(\' was never closed') === 10, "syntaxErrorLine: reads the line number");
  ok(syntaxErrorLine("imports not installed: hypothesis") === 0, "syntaxErrorLine: no line number gives 0");
  const cls = L("import unittest", "class TestX(unittest.TestCase):", "    @unittest.skip('x')", "    def test_one(self):", "        self.assertEqual(1, 1)", "", "    def test_two(self):", "        self.assertEqual(2, 2)", "", "def test_three():", "    assert True");
  const d = dropTestsByName(cls, ["test_one", "test_three"]);
  ok(d.dropped.length === 2 && !/test_one|skip|test_three/.test(d.src) && /def test_two/.test(d.src) && /class TestX/.test(d.src), "dropTestsByName: a method with its decorator and a top-level test are removed, the rest stays", d.src);
}

// ---------- 3. names of failing tests ----------
{
  const py = L("FAILED tests/test_t.py::test_a - AssertionError: assert 1 == 2", "FAILED tests/test_t.py::TestCls::test_b - assert 0", "FAILED tests/test_t.py::test_c[1-2] - assert 0", "ERROR tests/test_t.py::test_d - fixture 'db' not found", "ERROR tests/test_t.py - ImportError: x");
  const f = failingTests(py);
  ok(f.size === 4 && ["test_a", "test_b", "test_c", "test_d"].every((n) => f.has(n)), "failingTests: pytest FAILED and ERROR lines, with a class and a parameter", [...f]);
  const ut = L("FAIL: test_e (tests.test_t.TestX.test_e)", "ERROR: test_f (tests.test_t.TestX)", "Ran 5 tests in 0.01s");
  const g = failingTests(ut);
  ok(g.size === 2 && g.has("test_e") && g.has("test_f"), "failingTests: unittest FAIL and ERROR lines", [...g]);
  ok(failingTests("ERROR tests/test_t.py - ImportError").size === 0, "failingTests: a collection error names no test");
}

// ---------- 4. ADD mode: plain code adds the new tests to the kept file ----------
{
  const more = ["c", "d", "e", "f"].flatMap((k) => ["", "", `def test_${k}():`, `    assert slugify('${k}') == '${k}'`]);
  const base = L("import os, sys", "from textutils import slugify, truncate", "", "", "def test_a():", "    assert slugify('A') == 'a'", "", "", "def test_b():", "    assert truncate('abc', 10) == 'abc'", ...more, "");
  const add = L("Here are the new tests:", "import pytest", "from textutils import (", "    truncate,", ")", "", "def test_a():", "    assert slugify('A') == 'a'", "", "def test_b():", "    assert truncate('abcdefgh', 4) == 'a...'", "", "@pytest.mark.parametrize('w', [", "    1, 2,", "])", "def test_small(w):", "    with pytest.raises(ValueError):", "        truncate('x', w)", "", "if __name__ == '__main__':", "    pass");
  const m = mergeNewTests(base, add);
  ok(!m.full && m.added.includes("test_b_2") && m.added.includes("test_small") && m.skipped.includes("test_a"), "merge: an exact copy is skipped, a changed test with a taken name is renamed, a new test is added", m);
  ok(/^from textutils import slugify, truncate\nimport pytest\nfrom textutils import \(\n    truncate,\n\)\n/m.test(m.src), "merge: new import lines go right after the last import (a multi-line import stays whole)", m.src.slice(0, 200));
  ok(!/Here are/.test(m.src) && !/__main__/.test(m.src), "merge: prose and a main block are dropped");
  ok(/@pytest\.mark\.parametrize\('w', \[\n    1, 2,\n\]\)\ndef test_small/.test(m.src), "merge: a multi-line decorator stays with its test", m.src);
  ok((m.src.match(/def test_a\(/g) || []).length === 1 && /def test_b_2\(\):\n    assert truncate\('abcdefgh', 4\)/.test(m.src), "merge: the kept tests are unchanged, the renamed one is added", m.src);
  const full = mergeNewTests(base, L("import pytest", "def test_a():", "    assert 1", "def test_b():", "    assert 2", "def test_c():", "    assert 3"));
  ok(full.full === true, "merge: a reply that repeats most kept tests is a whole new file", full);
  const cls = mergeNewTests(L("import unittest", "class TestA(unittest.TestCase):", "    def test_one(self):", "        self.assertTrue(True)"), L("class TestA(unittest.TestCase):", "    def test_one(self):", "        self.assertTrue(1)", "    def test_two(self):", "        self.assertTrue(2)"));
  ok(!cls.full && /class TestA_2\(/.test(cls.src) && /def test_one_2\(/.test(cls.src) && cls.added.includes("test_two"), "merge: a new class with a taken name and a taken method name is renamed (names stay unique)", cls);
  ok(mergeNewTests(base, "def _helper():\n    return 1\n").added.length === 0, "merge: a helper alone adds no test");
}

// ---------- 5. prompts and rules ----------
{
  ok(TESTS_OF_EXISTING_RULES === testsOfExistingRules("pytest") && /pytest\.raises/.test(TESTS_OF_EXISTING_RULES), "rules: the pytest text is unchanged");
  const ut = testsOfExistingRules("unittest");
  ok(/unittest\.TestCase/.test(ut) && /assertRaises/.test(ut) && !/pytest\.raises/.test(ut) && /Never import pytest/.test(ut), "rules: without pytest the tests are unittest classes", ut);
  ok(/ONLY the NEW tests/.test(testsToAddRules()) && /new unittest\.TestCase class/.test(testsToAddRules("unittest")), "rules: the add rules ask only for new tests");
  const p = testsToAddPrompt({ task: "t", src: "m.py", srcText: L("def f(x):", "    if x < 4:", "        return 1"), module: "m", names: new Set(["f"]), testRel: "tests/test_m.py", current: "def test_x(): pass", survivors: [{ line: 2, what: "< -> <=" }], removed: ["test_bad"], note: "N1" });
  ok(/line 2: "if x < 4:" changed \(< -> <=\)/.test(p) && /test_bad/.test(p) && /N1/.test(p) && /def test_x/.test(p), "prompt: the add prompt shows the kept file, the missed changes, the removed tests and the note", p);
}

// ---------- 6. end to end with a fake model on the real task 07 source ----------
const T07 = "D:/eta-ide/dev-scratch/reality/tasks/07-write-tests-textutils";
const IS_MINE = (c) => /^You (write a (pytest|unittest) test file|ADD tests)/.test(String(c || ""));
let SCRIPT = [], SEEN = [];
const OPEN = new Set(); let CLOSED = 0; // connections the fake model keeps open on purpose (a model that never answers), and how many the client closed itself
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "fake" }] })); }
    if (!req.url.endsWith("/chat/completions")) { res.statusCode = 404; return res.end("{}"); }
    let body = {}; try { body = JSON.parse(b); } catch {}
    SEEN.push(body);
    const mine = (body.messages || []).some((m) => m.role === "system" && IS_MINE(m.content));
    const item = mine ? (SCRIPT.length ? SCRIPT.shift() : "") : "OK";
    // AUDIT 2026-12-07: { hang: true } = a model that never answers; { stall: "text" } = it writes some text and then sends nothing more.
    // The connection stays open until the engine gives up and closes it (that is what a stuck or very slow model looks like).
    if (item && typeof item === "object" && (item.hang || item.stall !== undefined)) {
      OPEN.add(res); res.on("close", () => { OPEN.delete(res); CLOSED++; });
      if (item.stall !== undefined && body.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: item.stall } }] })}\n\n`); }
      return;
    }
    const out = typeof item === "string" ? item : item.content, fin = typeof item === "string" ? "stop" : item.finish;
    // the real model server ends a finished reply with a finish_reason chunk; the engine now reads the reply as a stream and needs it to see "length"
    if (body.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`); if (fin) res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: fin }] })}\n\n`); res.write("data: [DONE]\n\n"); return res.end(); }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: out }, finish_reason: fin }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });
});
const TASK = fs.existsSync(T07 + "/task.txt") ? fs.readFileSync(T07 + "/task.txt", "utf8").trim() : "";
const REF = fs.existsSync(T07 + "/ref/tests/test_textutils.py") ? fs.readFileSync(T07 + "/ref/tests/test_textutils.py", "utf8").replace(/\r/g, "") : "";
async function e2e(script) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "toe2-"));
  fs.copyFileSync(T07 + "/start/textutils.py", path.join(d, "textutils.py"));
  SCRIPT = [...script]; SEEN = [];
  const ag = new Agent(d, { autoApprove: true, timeBudgetMs: 300000, numCtx: 16384, model: "fake", testCmd: "", testBaselineOk: true });
  ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
  const t0 = Date.now(); const ev = []; await ag.run(TASK, (e) => ev.push(e), async () => true); const ms = Date.now() - t0;
  const mine = SEEN.filter((b) => (b.messages || []).some((m) => m.role === "system" && IS_MINE(m.content)));
  const testFile = path.join(d, "tests", "test_textutils.py");
  return { d, ev, ms, created: [...ag.createdFiles], systems: mine.map((b) => b.messages[0].content), prompts: mine.map((b) => b.messages[1].content), logs: ev.filter((e) => e.type === "log").map((e) => e.text),
    answers: ev.filter((e) => e.type === "answer").map((e) => e.text), done: ev.filter((e) => e.type === "done"), test: fs.existsSync(testFile) ? fs.readFileSync(testFile, "utf8") : null,
    srcSame: fs.readFileSync(path.join(d, "textutils.py"), "utf8") === fs.readFileSync(T07 + "/start/textutils.py", "utf8") };
}
if (!TASK || !REF) console.log("skip  e2e: task 07 files not found");
else {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const saved = { ...provider }; const savedEnv = process.env.ETA_PROMPT_KEEPER; process.env.ETA_PROMPT_KEEPER = "0";
  setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
  try {
    console.log("6a. round 1 has a broken test and a wrong test: both removed by plain code; round 2 only ADDS tests; Done");
    {
      const WRONG = L("", "", "def test_wrong_slug():", "    assert slugify(\"A B\") == \"a_b\"", "");
      const BROKEN = L("", "", "def test_broken():", "    assert truncate(\"abc\", 10 == \"abc\"", "");
      const ADD = L("def test_truncate_width_four():", "    assert truncate(\"abcdefgh\", 4) == \"a...\"", "", "", "def test_new_wrong():", "    assert truncate(\"abcdefgh\", 5) == \"ab..x\"", "");
      const r = await e2e([REF.replace(/\s+$/, "") + NL + WRONG + BROKEN, ADD]);
      ok(r.logs.some((t) => /1 test\(s\) with a syntax error removed by plain code \(test_broken\)/.test(t)), "the broken test is removed by plain code, the file is not thrown away", r.logs.filter((t) => /tests-of-existing/.test(t)));
      ok(r.logs.some((t) => /fail on the real code, so their expected values are wrong; removed by plain code \(test_wrong_slug\)/.test(t)), "the wrong test is removed by name, the other tests pass");
      ok(r.logs.some((t) => /round 1: tests pass on the real code; they caught 10 of 12/.test(t)), "round 1 catches 10 of 12 changes (the reference tests)", r.logs.filter((t) => /caught/.test(t)));
      ok(r.systems.length === 2 && IS_MINE(r.systems[1]) && /^You ADD tests/.test(r.systems[1]), "round 2 asks only for new tests", r.systems.map((s) => s.slice(0, 40)));
      ok(/does NOT notice/.test(r.prompts[1] || "") && /if width < 4:/.test(r.prompts[1] || "") && /test_wrong_slug/.test(r.prompts[1] || ""), "round 2 shows the missed changes and the removed test", (r.prompts[1] || "").slice(-700));
      ok(r.logs.some((t) => /2 new test\(s\) added to the kept file/.test(t)) && r.logs.some((t) => /removed by plain code \(test_new_wrong\)/.test(t)), "round 2: two tests added, the wrong new one removed");
      ok(r.logs.some((t) => /round 2: tests pass on the real code; they caught 12 of 12/.test(t)), "round 2 catches 12 of 12", r.logs.filter((t) => /caught/.test(t)));
      ok(r.answers.length === 1 && /^Done: (proven by tests\. )?tests\/test_textutils\.py/.test(r.answers[0]) && /2 tests were removed because they failed on the real code/.test(r.answers[0]), "honest Done that says which work was removed", r.answers);
      ok(r.test && /def test_truncate_width_four/.test(r.test) && /def test_parse_duration_bad/.test(r.test) && !/test_wrong_slug|test_broken|test_new_wrong/.test(r.test), "the kept file has the reference tests and the good new test only", r.test && r.test.slice(-400));
      ok(r.srcSame, "textutils.py is unchanged");
      ok(r.done.length === 1 && r.done[0].status !== "not-done", "the final status agrees with Done", r.done);
      ok(r.created.length === 1 && /(^|\/)test_textutils\.py$/.test(r.created[0]), "the new test file is listed as created by this run (so the after-run check can leave it out)", r.created);
      ok(r.logs.every((t) => !/CUT OFF/.test(t)), "a normal reply that ends with a finish marker is not called cut", r.logs.filter((t) => /CUT/.test(t)));
    }
    console.log("6g. TOE3 (real run 2026-12-08, task 07): the first reply is a short sentence, not a test file; the next request says so and is NOT the same request");
    {
      const r = await e2e(["Sure! I will write tests for textutils.py now.", REF]);
      const mineSeen = SEEN.filter((b) => (b.messages || []).some((m) => m.role === "system" && IS_MINE(m.content)));
      ok(r.prompts.length >= 2 && r.prompts[0] !== r.prompts[1], "TOE3: the second request is different from the first", r.prompts.map((p) => p.length));
      ok(/YOUR LAST REPLY WAS NOT USABLE: Your reply was not a Python test file \(it began: "Sure! I will write tests/.test(r.prompts[1] || "") && /The first line must be an import line/.test(r.prompts[1] || ""), "TOE3: the second request says the last reply was not a test file and shows how it began", (r.prompts[1] || "").slice(-260));
      ok(mineSeen.length >= 2 && mineSeen[0].temperature === 0.2 && mineSeen[1].temperature === 0.7, "TOE3: the retry after a bad reply uses more variety (temperature 0.7)", mineSeen.map((b) => b.temperature));
      ok(r.logs.some((t) => /reply was not a Python test file, asking again \(finish: stop, cut: no, \d+ characters, starts: "Sure!/.test(t)), "TOE3: the log keeps the finish reason and the start of the bad reply", r.logs.filter((t) => /not a Python/.test(t)));
      ok(r.answers.length === 1 && /^Done/.test(r.answers[0]) && r.test && r.srcSame, "TOE3: the second reply is used and the run ends Done", r.answers);
    }
    console.log("6b. a cut reply with tests as class methods: the complete methods are kept; later rounds add nothing: honest 'not complete'");
    {
      const CLS = L("import unittest", "from textutils import slugify, truncate, parse_duration", "", "", "class TestText(unittest.TestCase):", "    def test_slug(self):", "        self.assertEqual(slugify(\"Hello, World!\"), \"hello-world\")", "", "    def test_fits(self):", "        self.assertEqual(truncate(\"abc\", 10), \"abc\")", "", "    def test_hours(self):", "        self.assertEqual(parse_duration(\"2h\"), 7200)", "", "    def test_cut(self):", "        self.assertEqual(truncate(\"abcdefghij\", 7), \"ab");
      const r = await e2e([{ content: CLS, finish: "length" }, "", "", ""]);
      ok(r.logs.some((t) => /CUT OFF/.test(t) && /complete tests are kept/.test(t)), "the cut reply keeps its complete methods", r.logs.filter((t) => /tests-of-existing/.test(t)));
      ok(r.logs.some((t) => /round 1: tests pass on the real code/.test(t)), "the three complete methods pass on the real code");
      ok(r.systems.slice(1).every((s) => /^You ADD tests/.test(s)) && r.systems.length >= 2, "later rounds ask only for new tests", r.systems.map((s) => s.slice(0, 30)));
      ok(r.answers.length === 1 && /^⚠ Not fully complete/.test(r.answers[0]) && /do not notice \d+ of 12 small code changes/.test(r.answers[0]), "honest not complete, with the missed changes", r.answers);
      ok(r.test && /def test_hours/.test(r.test) && !/def test_cut/.test(r.test), "the kept file has the complete methods only", r.test);
      ok(r.done.length === 1 && r.done[0].status === "not-done", "the final status is not-done", r.done);
      ok(r.logs.every((t) => !/too slow/.test(t)) && r.answers.every((a) => !/the model was too slow/.test(a)), "a reply cut by the LENGTH limit is not blamed on a slow model", r.answers);
    }

    // ---- the slow-call protection (short real run 2026-12-07, task 07: one model call with no time limit, 14 minutes of silence) ----
    const savedCap = process.env.ETA_TOE_CALL_CAP_MS, savedIdle = process.env.ETA_TOE_IDLE_MS;
    const restoreCaps = () => { for (const [k, v] of [["ETA_TOE_CALL_CAP_MS", savedCap], ["ETA_TOE_IDLE_MS", savedIdle]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
    try {
      console.log("6c. the model NEVER answers: every call is stopped at the time limit, the run ends on its own with an honest message");
      {
        process.env.ETA_TOE_CALL_CAP_MS = "1000"; CLOSED = 0;
        const r = await e2e([{ hang: true }, { hang: true }, { hang: true }, { hang: true }, { hang: true }]);
        ok(r.ms < 40000, "the run ends in seconds, it does not wait for a model that never answers", r.ms);
        ok(r.systems.length === 4, "it asked 4 times (one per round) and then stopped asking", r.systems.length);
        ok(r.logs.some((t) => /the reply was CUT OFF by the time limit of 1s \(the model is too slow for this\); no complete test was left/.test(t)), "every stuck call is reported as cut by the time limit", r.logs.filter((t) => /tests-of-existing/.test(t)));
        await new Promise((res) => setTimeout(res, 200));
        ok(CLOSED >= 4 && OPEN.size === 0, "the engine closes the connection of a call it gave up on (the model server is told to stop)", { CLOSED, open: OPEN.size });
        ok(r.answers.length === 1 && /^⚠ Not fully complete/.test(r.answers[0]) && /no usable test file was produced/.test(r.answers[0]) && /the model was too slow: all 4 model calls were stopped early \(limit: 1s per call, or 180s with no new text\)/.test(r.answers[0]), "the answer says honestly that the model was too slow, with the numbers", r.answers);
        ok(r.test === null && r.srcSame, "no test file is left behind and the source is unchanged");
        ok(r.created.length === 0, "a file that was never written is not listed as created", r.created);
        ok(r.done.length === 1 && r.done[0].status === "not-done", "the final status is not-done", r.done);
      }
      console.log("6d. the model writes three tests, then goes silent: the complete tests are kept and checked (not thrown away)");
      {
        process.env.ETA_TOE_CALL_CAP_MS = "1500"; delete process.env.ETA_TOE_IDLE_MS; CLOSED = 0;
        const PART = L("import unittest", "from textutils import slugify, truncate, parse_duration", "", "", "class TestText(unittest.TestCase):", "    def test_slug(self):", "        self.assertEqual(slugify(\"Hello, World!\"), \"hello-world\")", "", "    def test_fits(self):", "        self.assertEqual(truncate(\"abc\", 10), \"abc\")", "", "    def test_hours(self):", "        self.assertEqual(parse_duration(\"2h\"), 7200)", "", "    def test_cut(self):", "        self.assertEqual(truncate(\"abcdefghij\", 7), \"ab");
        const r = await e2e([{ stall: PART }, "", "", ""]);
        ok(r.logs.some((t) => /the reply was CUT OFF by the time limit of 2s \(the model is too slow for this\); the unfinished last test was dropped, the complete tests are kept/.test(t)), "the call is stopped at the time limit and its complete tests are kept", r.logs.filter((t) => /tests-of-existing/.test(t)));
        ok(r.logs.some((t) => /round 1: tests pass on the real code/.test(t)), "the kept tests were really run on the real code");
        ok(r.test && /def test_hours/.test(r.test) && !/def test_cut/.test(r.test), "the kept file has the complete tests only", r.test);
        ok(r.answers.length === 1 && /^⚠ Not fully complete/.test(r.answers[0]) && /the model was too slow: 1 of the \d model calls was stopped early \(limit: 2s per call, or 180s with no new text\)/.test(r.answers[0]), "the answer names the slow model as one reason, next to the missed code changes", r.answers);
        ok(r.created.length === 1, "the kept file is listed as created", r.created);
        await new Promise((res) => setTimeout(res, 200));
        ok(CLOSED >= 1 && OPEN.size === 0, "the connection of the stuck call was closed");
      }
      console.log("6e. the model writes some text and then sends nothing for a while: stopped by the idle limit, long before the full time limit");
      {
        process.env.ETA_TOE_CALL_CAP_MS = "30000"; process.env.ETA_TOE_IDLE_MS = "1000"; CLOSED = 0;
        const PART = L("import unittest", "from textutils import slugify, truncate", "", "", "class TestText(unittest.TestCase):", "    def test_slug(self):", "        self.assertEqual(slugify(\"Hello, World!\"), \"hello-world\")", "", "    def test_fits(self):", "        self.assertEqual(truncate(\"abc\", 10), \"abc\")", "", "    def test_cut(self):", "        self.assertEqual(truncate(\"abcdefghij\", 7), \"ab");
        const r = await e2e([{ stall: PART }, "", "", ""]);
        ok(r.ms < 25000, "stopped by the idle limit, not by the 30 s time limit", r.ms);
        ok(r.logs.some((t) => /the reply was CUT OFF by the model sending nothing new for 1s \(\d+s\); the unfinished last test was dropped, the complete tests are kept/.test(t)), "the log names the idle limit as the reason", r.logs.filter((t) => /CUT OFF/.test(t)));
        ok(r.test && /def test_fits/.test(r.test) && !/def test_cut/.test(r.test), "the complete tests are kept", r.test);
      }
      console.log("6f. one call is cut because the model is slow, but the next round repairs everything: a clean Done, no slow-model alarm");
      {
        process.env.ETA_TOE_CALL_CAP_MS = "1500"; delete process.env.ETA_TOE_IDLE_MS;
        const ADD = L("def test_truncate_width_four():", "    assert truncate(\"abcdefgh\", 4) == \"a...\"", "");
        const r = await e2e([{ stall: REF.replace(/\s+$/, "") + NL + NL + "def test_partial():" + NL + "    assert truncate(\"abc" }, ADD]);
        ok(r.logs.some((t) => /CUT OFF by the time limit of 2s/.test(t)), "the first call is cut by the time limit", r.logs.filter((t) => /CUT/.test(t)));
        ok(r.logs.some((t) => /round 2: tests pass on the real code; they caught 12 of 12/.test(t)), "round 2 catches 12 of 12", r.logs.filter((t) => /caught/.test(t)));
        ok(r.answers.length === 1 && /^Done: (proven by tests\. )?tests\/test_textutils\.py/.test(r.answers[0]) && !/too slow/.test(r.answers[0]), "a clean Done: a slow call that was recovered gives no alarm", r.answers);
        ok(r.done.length === 1 && r.done[0].status !== "not-done", "the final status agrees with Done", r.done);
      }
    } finally { restoreCaps(); }
  } finally {
    setProvider(saved); if (savedEnv === undefined) delete process.env.ETA_PROMPT_KEEPER; else process.env.ETA_PROMPT_KEEPER = savedEnv;
    server.close(); try { server.closeAllConnections?.(); } catch {}
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
