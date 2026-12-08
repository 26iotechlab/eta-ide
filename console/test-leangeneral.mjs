// LEANG (2026-12-04): general lean path for feature/bug tasks on 5-12 file projects. Offline: real temp folders, a fake model server, real python runs.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
import { Agent, setProvider, provider } from "./agent.mjs";
import { leanGeneralRoute, leangSystemFor, LEANG_EDIT_TEXT, LEANG_SYSTEM, LEANG_SYSTEM_CODE, LEANG_SYSTEM_TESTS, leanGeneralBetter, leanGeneralAccept, specExampleGaps, specExampleLiterals, taskMustLiterals, taskMustGaps, optionPresent, OPTION_LIBS, failedTestNames, dropTestFunctions, leanRunaway, leanGeneralPrompt, leanGeneralMayWrite, leanNoChange } from "./leangeneral.mjs";
import { snapshotCode } from "./watchdog.mjs";
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS", m); } else { fail++; console.log("FAIL", m, x === undefined ? "" : JSON.stringify(x).substring(0, 700)); } };
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), "eta-leang-" + n + "-"));
const w = (d, f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); };
const rd = (d, f) => fs.readFileSync(path.join(d, f), "utf8");
const file = (rel, body) => `=== FILE: ${rel} ===\n${body}=== END ===\n`;
const isTest = (f) => /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(f) || /(^|\/)tests?\//.test(f);
const isCode = (f) => /\.(py|js|mjs|ts)$/.test(f);
function proj(n, count = 6) {
  const d = tmp(n);
  for (let i = 1; i <= count; i++) w(d, `m${i}.py`, `def f${i}():\n    return ${i}\n`);
  w(d, "ops.py", "def add(a, b):\n    return a + b\n");
  w(d, "test_ops.py", "import unittest\nfrom ops import add\n\nclass T(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(2, 3), 5)\n\nif __name__ == '__main__':\n    unittest.main()\n");
  return d;
}
const TASK = "Add a function mul(a, b) to ops.py that returns the product. Keep add as it is.";

console.log("1. routing");
{
  const d = proj("route"); const snap = await snapshotCode(d);
  const base = { task: TASK, snap, isTestFile: isTest, isCodeFile: isCode, env: {} };
  const r = leanGeneralRoute(base);
  ok(r.ok && r.impl.length === 7 && r.tests.length === 1, "7 source files + 1 test: lean general path", r);
  ok(!leanGeneralRoute({ ...base, env: { ETA_LEANG: "0" } }).ok, "ETA_LEANG=0 turns it off");
  ok(!leanGeneralRoute({ ...base, planApproval: true }).ok, "plan approval on: not used");
  ok(!leanGeneralRoute({ ...base, resume: true }).ok, "resume: not used");
  ok(!leanGeneralRoute({ ...base, snap: new Map() }).ok, "empty project (greenfield): not used");
  const small = new Map([...snap].filter(([k]) => ["m1.py", "m2.py", "ops.py", "test_ops.py"].includes(k)));
  ok(leanGeneralRoute({ ...base, snap: small }).ok, "3 source files, task adds no test: used (speed, 2026-12-05)");
  ok(!leanGeneralRoute({ ...base, snap: small, env: { ETA_LEANG_SMALL: "0" } }).ok, "3 source files: ETA_LEANG_SMALL=0 turns the small route off");
  ok(!leanGeneralRoute({ ...base, snap: small, task: "Fix the bug in ops.py and add a test for it" }).ok, "3 source files, task asks to add a test: not used (old path)");
  ok(!leanGeneralRoute({ ...base, snap: small, task: "Write pytest tests for ops.py" }).ok, "3 source files, task writes tests: not used");
  const many = new Map(snap); for (let i = 0; i < 6; i++) many.set(`x${i}.py`, "y = 1\n");
  ok(!leanGeneralRoute({ ...base, snap: many }).ok, "13 source files: not used");
  const big = new Map(snap); big.set("m1.py", "x = 1\n".repeat(11000));
  ok(!leanGeneralRoute({ ...base, snap: big }).ok, "over 60000 characters: not used");
  ok(!leanGeneralRoute({ ...base, task: "x".repeat(17000) }).ok, "very long task text: not used");
  ok(leanGeneralRoute({ ...base, env: { ETA_LEANG_MIN_FILES: "3" }, snap: small }).ok, "ETA_LEANG_MIN_FILES lowers the start");
}
console.log("2. helpers");
{
  ok(leanGeneralBetter({ good: 3, fails: 0 }, { good: 5, fails: 1 }), "fewer fails wins");
  ok(leanGeneralBetter({ good: 5, fails: 1 }, { good: 3, fails: 1 }), "same fails: more good wins");
  ok(!leanGeneralBetter({ good: 3, fails: 1 }, { good: 3, fails: 1 }), "a tie is not better (keep the older state)");
  ok(leanGeneralBetter({ good: 0, fails: 0 }, null) && !leanGeneralBetter(null, { good: 1, fails: 0 }), "null handling");
  const snap = new Map([["a.py", "x"], ["test_a.py", "y"]]);
  const mw = (rel, o = {}) => leanGeneralMayWrite(rel, { snap, tests: new Set(["test_a.py"]), createdCount: 0, isTestFile: isTest, ...o });
  ok(mw("a.py").ok, "existing source may be written");
  ok(!mw("test_a.py").ok, "existing test never");
  ok(mw("new.py").ok && mw("new.py").isNew, "new file ok");
  ok(mw("tests/test_new.py").isTest, "new test file flagged");
  ok(!mw("../x.py").ok && !mw("/abs.py").ok && !mw("C:/x.py").ok && !mw(".git/x").ok, "unsafe paths refused");
  ok(!mw("n.py", { createdCount: 8 }).ok, "limit of new files");
  const p = leanGeneralPrompt({ task: "T", files: [["a.py", "code"]], report: { problems: ["P1"], tests: "FAILX" }, rejects: [{ rel: "b.py", why: "bad" }] });
  ok(/TASK:\nT/.test(p) && /--- a.py ---/.test(p) && /- P1/.test(p) && /FAILX/.test(p) && /b\.py \(bad\)/.test(p), "prompt holds task, files, problems, rejects");
}

console.log("2b. a round that changes no file: what the log says, and what the next prompt must tell the model");
{
  const none = leanNoChange({ round: 0, reply: "I looked at the code. It already does the job.", thinkChars: 1200, blocks: [], same: [], callFailed: false, finish: "stop" });
  ok(/no file block/.test(none.describe) && /1200 characters of thinking/.test(none.describe) && /the reply starts with "I looked at the code/.test(none.describe), "no block: the description names the missing block, the thinking and how the reply began", none.describe);
  ok(none.rejects.length === 1 && none.rejects[0].rel === "the whole reply" && /required format/.test(none.rejects[0].why), "no block: the next prompt is told the format was missing", none.rejects);
  ok(leanNoChange({ round: 0, reply: "", blocks: [], callFailed: true, finish: "" }).rejects.length === 0, "a call that failed or hit the time limit is not blamed on the format");
  ok(leanNoChange({ round: 0, reply: "=== FILE: a.py ===\nx", blocks: [], callFailed: false, finish: "length" }).rejects.length === 0, "a reply cut by the token limit is not blamed on the format");
  const same0 = leanNoChange({ round: 0, reply: "=== FILE: a.py ===\nx\n=== END ===", blocks: [{ rel: "a.py", body: "x\n" }], same: ["a.py"], finish: "stop" });
  ok(/1 file block \(a\.py\)/.test(same0.describe) && /same text as the file now: a\.py/.test(same0.describe) && same0.rejects.length === 1 && same0.rejects[0].same === true && /nothing changed/.test(same0.rejects[0].why), "draft with the file unchanged: described, and the next prompt is told", same0);
  ok(leanNoChange({ round: 1, reply: "x", blocks: [{ rel: "a.py", body: "x" }], same: ["a.py"], finish: "stop" }).rejects.length === 0, "repair round: the same-text reject is made in the write loop already, not added twice");
  ok(!leanNoChange({ round: 0, reply: "word ".repeat(200), blocks: [], finish: "stop" }).describe.includes("word ".repeat(30)), "the description shows only the first words, never the whole reply");
  const thinkOnly = leanNoChange({ round: 0, reply: "<think>" + "x".repeat(50) + "</think>", blocks: [], finish: "stop" });
  ok(!/the reply starts with/.test(thinkOnly.describe), "a reply that is only thinking shows no start text", thinkOnly.describe);
  const pr = leanGeneralPrompt({ task: "T", files: [["a.py", "x = 1\n"]], rejects: none.rejects });
  ok(/YOUR LAST REPLY WAS NOT KEPT FOR: the whole reply \(it had no file in the required format/.test(pr), "the prompt carries the no-block reason", pr.substring(pr.length - 300));
}

// ---------- 3. end to end, fake model ----------
let IS_MINE = (c) => c === LEANG_SYSTEM || c === LEANG_SYSTEM_CODE || c === LEANG_SYSTEM_TESTS;
let SCRIPT = [], SEEN = [];
process.env.ETA_LEANG_SPLIT = "0"; // the older tests below check the one-call mode; the split mode has its own tests (3f, 3g)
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
const saved = { ...provider }; const savedEnv = process.env.ETA_PROMPT_KEEPER; process.env.ETA_PROMPT_KEEPER = "0";
setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
const UCMD = 'python -B -m unittest discover -p "test_*.py"';
async function e2e(root, task, script, opts = {}) {
  SCRIPT = [...script]; SEEN = [];
  const ag = new Agent(root, { autoApprove: true, timeBudgetMs: 120000, numCtx: 16384, model: "fake", testCmd: UCMD, testBaselineOk: true, ...opts });
  ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
  const ev = []; await ag.run(task, (e) => ev.push(e), opts.approve || (async () => true));
  const mine = SEEN.filter((b) => (b.messages || []).some((m) => IS_MINE(m.content)));
  return { ev, calls: mine.length, other: SEEN.length - mine.length, prompts: mine.map((b) => b.messages[1].content), done: ev.filter((e) => e.type === "done").pop(), logs: ev.filter((e) => e.type === "log").map((e) => e.text), answers: ev.filter((e) => e.type === "answer").map((e) => e.text) };
}
const OPS_GOOD = "def add(a, b):\n    return a + b\n\n\ndef mul(a, b):\n    return a * b\n";
const NEWTEST = "import unittest\nfrom ops import mul\n\nclass T(unittest.TestCase):\n    def test_mul(self):\n        self.assertEqual(mul(3, 4), 12)\n\nif __name__ == '__main__':\n    unittest.main()\n";
try {
  console.log("3a. good first draft: one call, new test, existing test untouched");
  {
    const d = proj("good"); const before = rd(d, "test_ops.py");
    const r = await e2e(d, TASK, [file("ops.py", OPS_GOOD) + file("test_mul.py", NEWTEST)]);
    ok(rd(d, "ops.py") === OPS_GOOD, "ops.py holds the draft", r.logs.slice(-6));
    ok(r.calls === 1 && r.other === 0, "one model call, no other stages", { calls: r.calls, other: r.other });
    ok(rd(d, "test_ops.py") === before, "existing test file untouched");
    ok(fs.existsSync(path.join(d, "test_mul.py")), "new test file written");
    ok(r.done && r.answers.some((a) => /^Done/.test(a)), "honest Done answer", { done: r.done, a: r.answers });
  }
  console.log("3b. broken first draft is repaired from the real error");
  {
    const d = proj("repair");
    const r = await e2e(d, TASK, [file("ops.py", "def add(a, b):\n    return a + b\n\ndef mul(a, b):\n    return a +\n"), file("ops.py", OPS_GOOD)]);
    ok(rd(d, "ops.py") === OPS_GOOD, "second round fixed the file", r.logs.slice(-6));
    ok(r.calls === 2 && /ops\.py/.test(r.prompts[1] || "") && /[Ss]yntax|invalid/i.test(r.prompts[1] || ""), "repair prompt carries the real syntax error", { calls: r.calls });
  }
  console.log("3c. a reply that edits an existing test file is refused");
  {
    const d = proj("locked"); const before = rd(d, "test_ops.py");
    const r = await e2e(d, TASK, [file("ops.py", OPS_GOOD) + file("test_ops.py", "import unittest\n")]);
    ok(rd(d, "test_ops.py") === before, "test_ops.py unchanged", r.logs.slice(-6));
    ok(rd(d, "ops.py") === OPS_GOOD, "the source change was still kept");
  }
  console.log("3d. a reply that breaks the existing tests is not kept as final (best state restored)");
  {
    const d = proj("worse");
    const r = await e2e(d, TASK, [file("ops.py", "def add(a, b):\n    return 0\n"), file("ops.py", "def add(a, b):\n    return 0\n"), file("ops.py", "def add(a, b):\n    return 0\n")]);
    ok(rd(d, "ops.py").includes("return a + b") && !rd(d, "ops.py").includes("return 0"), "the original (better) state is put back", rd(d, "ops.py"));
    ok(r.answers.some((a) => /Not fully complete/.test(a)), "answer is honest: not complete", r.answers);
  }
  console.log("3d2. the same problems after a repair stop the loop (no third call)");
  {
    const d = proj("stall");
    w(d, "test_ops.py", "import unittest\nfrom ops import add, mul\n\nclass T(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(2, 3), 5)\n    def test_mul(self):\n        self.assertEqual(mul(3, 4), 12)\n\nif __name__ == '__main__':\n    unittest.main()\n");
    w(d, "ops.py", "def add(a, b):\n    return a + b\n\ndef mul(a, b):\n    return 0\n");
    const bad = (x) => file("ops.py", "def add(a, b):\n    return a + b\n\ndef mul(a, b):\n    return " + x + "\n");
    const r = await e2e(d, TASK, [bad("a + b"), bad("b + a"), bad("a - b")]);
    ok(r.calls === 2, "stopped after 2 calls (draft + one repair), not 3", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(r.logs.some((t) => /same problems came back/.test(t)), "log says why it stopped");
  }
  console.log("3f. split mode: one code call, then one separate test call");
  {
    process.env.ETA_LEANG_SPLIT = "1";
    const d = proj("split");
    const r = await e2e(d, TASK, [file("ops.py", OPS_GOOD), file("test_mul.py", NEWTEST)]);
    ok(r.calls === 2, "split: two model calls (code, tests)", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(SEEN[0]?.messages?.[0]?.content === LEANG_SYSTEM_CODE && SEEN[1]?.messages?.[0]?.content === LEANG_SYSTEM_TESTS, "split: first call asks for code only, second for tests only");
    ok(rd(d, "ops.py") === OPS_GOOD && fs.existsSync(path.join(d, "test_mul.py")), "split: code and new test file both written");
    ok(r.answers.some((a) => /^Done/.test(a)), "split: honest Done answer", r.answers);
  }
  console.log("3g. split mode: an empty test call never costs the code");
  {
    const d = proj("split2");
    const r = await e2e(d, TASK, [file("ops.py", OPS_GOOD), ""]);
    ok(rd(d, "ops.py") === OPS_GOOD, "split: the code is kept when the test call gives nothing", r.logs.slice(-6));
    process.env.ETA_LEANG_SPLIT = "0";
  }
  console.log("3h. no project tests and no new test in the draft: a safety test call is made");
  {
    const d = tmp("safety"); w(d, "ops.py", OPS_GOOD.split("def mul")[0].trim() + String.fromCharCode(10));
    const r = await e2e(d, TASK, [file("ops.py", OPS_GOOD), file("test_mul.py", NEWTEST)], { testCmd: "" });
    ok(r.calls === 2 && SEEN[1]?.messages?.[0]?.content === LEANG_SYSTEM_TESTS, "safety: a second call writes a check when the draft had no test", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(fs.existsSync(path.join(d, "test_mul.py")) && rd(d, "ops.py") === OPS_GOOD, "safety: the check file and the code are both written");
  }
  console.log("3i. a draft that returns the file unchanged: the log says so, the next prompt says why, and it is not the draft prompt again");
  {
    const d = proj("same"); const cur = rd(d, "ops.py");
    const r = await e2e(d, TASK, [file("ops.py", cur), file("ops.py", OPS_GOOD)]);
    ok(r.calls === 2, "same draft: a second call is made", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(r.logs.some((t) => /draft changed no file/.test(t) && /same text as the file now: ops\.py/.test(t)), "same draft: the log says the reply was the same text", r.logs.filter((t) => /changed no file/.test(t)));
    ok(/YOUR LAST REPLY WAS NOT KEPT FOR: ops\.py \(the reply was the same text as the file now, so nothing changed/.test(r.prompts[1] || ""), "same draft: the next prompt says why nothing was kept", (r.prompts[1] || "").substring((r.prompts[1] || "").length - 400));
    ok(r.prompts[0] !== r.prompts[1], "same draft: the next prompt is not the draft prompt again");
    ok(!/REAL PROBLEMS FOUND/.test(r.prompts[1] || ""), "same draft: when the checks of the unchanged code are clean, no problem is invented");
    ok(rd(d, "ops.py") === OPS_GOOD, "same draft: the second reply is kept");
  }
  console.log("3j. a draft with no file block: the log shows how the reply began, the next prompt says the format was missing");
  {
    const d = proj("noblock");
    const r = await e2e(d, TASK, ["I looked at the code. It already does what the task asks, so no change is needed.", file("ops.py", OPS_GOOD)]);
    ok(r.calls === 2, "no block: a second call is made", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(r.logs.some((t) => /draft changed no file/.test(t) && /no file block/.test(t) && /the reply starts with "I looked at the code/.test(t)), "no block: the log shows how the reply began", r.logs.filter((t) => /changed no file/.test(t)));
    ok(/YOUR LAST REPLY WAS NOT KEPT FOR: the whole reply \(it had no file in the required format/.test(r.prompts[1] || ""), "no block: the next prompt says the format was missing", (r.prompts[1] || "").substring((r.prompts[1] || "").length - 400));
    ok(rd(d, "ops.py") === OPS_GOOD, "no block: the second reply is kept");
  }
  console.log("3k. a draft that changes nothing: the next prompt carries the real failing test of the unchanged code");
  {
    const d = proj("showfail");
    w(d, "test_ops.py", "import unittest\nfrom ops import add, mul\n\nclass T(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(2, 3), 5)\n    def test_mul(self):\n        self.assertEqual(mul(3, 4), 12)\n\nif __name__ == '__main__':\n    unittest.main()\n");
    w(d, "ops.py", "def add(a, b):\n    return a + b\n\ndef mul(a, b):\n    return 0\n");
    const cur = rd(d, "ops.py");
    const r = await e2e(d, TASK, [file("ops.py", cur), file("ops.py", OPS_GOOD)]);
    ok(r.calls === 2 && !/REAL PROBLEMS FOUND/.test(r.prompts[0] || ""), "showfail: the draft prompt has no check report", { calls: r.calls });
    ok(/REAL PROBLEMS FOUND/.test(r.prompts[1] || "") && /test_mul/.test(r.prompts[1] || ""), "showfail: the next prompt shows the failing test of the unchanged code", (r.prompts[1] || "").substring((r.prompts[1] || "").length - 600));
    ok(r.logs.some((t) => /real checks of the unchanged code/.test(t)), "showfail: the log says the checks are shown", r.logs.filter((t) => /lean general/.test(t)));
    ok(rd(d, "ops.py") === OPS_GOOD, "showfail: the second reply (the real fix) is kept");
  }
  console.log("3l. a draft that rewrites the project's locked test file: the file stays, the log says refused, and the next prompt says why");
  {
    const d = proj("locked"); const t0 = rd(d, "test_ops.py");
    const r = await e2e(d, TASK, [file("test_ops.py", "import unittest\n\nclass T(unittest.TestCase):\n    def test_nothing(self):\n        pass\n"), file("ops.py", OPS_GOOD)]);
    ok(r.calls === 2, "locked test: a second call is made", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(r.logs.some((t) => /refused test_ops\.py/.test(t)), "locked test: the log says the write was refused", r.logs.filter((t) => /refused|changed no file/.test(t)));
    ok(/YOUR LAST REPLY WAS NOT KEPT FOR: test_ops\.py \(an existing test file is the spec and is never changed\)/.test(r.prompts[1] || ""), "locked test: the next prompt says why the reply was not kept", (r.prompts[1] || "").substring((r.prompts[1] || "").length - 400));
    ok(rd(d, "test_ops.py") === t0, "locked test: the project's test file is untouched");
    ok(rd(d, "ops.py") === OPS_GOOD, "locked test: the second reply (the code change) is kept");
  }
  console.log("3m. a draft that rewrites an existing non-code file: refused, and the next prompt says why");
  {
    const d = proj("notcode"); w(d, "notes.txt", "keep me\n");
    const r = await e2e(d, TASK, [file("notes.txt", "changed\n"), file("ops.py", OPS_GOOD)]);
    ok(r.calls === 2, "not code: a second call is made", { calls: r.calls, logs: r.logs.filter((t) => /lean general/.test(t)) });
    ok(/YOUR LAST REPLY WAS NOT KEPT FOR: notes\.txt \(an existing file that is not code is never rewritten here\)/.test(r.prompts[1] || ""), "not code: the next prompt says why the reply was not kept", (r.prompts[1] || "").substring((r.prompts[1] || "").length - 400));
    ok(rd(d, "notes.txt") === "keep me\n", "not code: the file is untouched");
    ok(rd(d, "ops.py") === OPS_GOOD, "not code: the second reply is kept");
  }
  console.log("3s. SAME1 (real run 2026-12-08, task 06): a refactor that changes results is caught by running old and new code; the repair gets the cases");
  {
    const T06 = "D:/eta-ide/dev-scratch/reality/tasks/06-refactor-shipping", BAD = "D:/eta-ide/dev-scratch/reality/runs/20261208-203441/06-r1/shipping.py";
    if (!fs.existsSync(T06 + "/start/shipping.py") || !fs.existsSync(BAD)) console.log("skip  SAME1: task 06 files not found");
    else {
      const T6 = fs.readFileSync(T06 + "/task.txt", "utf8").trim(), START = fs.readFileSync(T06 + "/start/shipping.py", "utf8"), REF6 = fs.readFileSync(T06 + "/ref/shipping.py", "utf8"), BADSRC = fs.readFileSync(BAD, "utf8");
      // a refactor (code is removed) uses the whole-file system prompt for the project's language, not the exact LEANG_SYSTEM text
      const IS_MINE0 = IS_MINE; const WHOLE = new Set(["python", "", null, undefined].map((l) => { try { return leangSystemFor(l).replace(LEANG_EDIT_TEXT, ""); } catch { return ""; } }).filter(Boolean)); IS_MINE = (c) => IS_MINE0(c) || WHOLE.has(c);
      try {
      const d = tmp("same1"); w(d, "shipping.py", START);
      const r = await e2e(d, T6, [file("shipping.py", BADSRC), "", file("shipping.py", REF6)], { testCmd: "" }); // draft, the safety test call (no tests), the repair
      const SEEN_LAST = SEEN.map((x) => String(((x.messages || []).slice(-1)[0] || {}).content || "")); // a repair may continue the draft conversation: its message is the last one
      ok(r.logs.some((t) => /same-behaviour check: shipping\.py differs from the old code in \d+ of \d+ calls/.test(t)), "SAME1: the broken refactor is caught", r.logs.filter((t) => /same-behaviour|lean general/.test(t)).slice(0, 6));
      const rep = SEEN_LAST.filter((t) => /results must stay exactly the same/.test(t)).pop() || "";
      ok(/calculate_shipping\([^)]*\): before [^,]+, now /.test(rep), "SAME1: the repair request shows real differing calls", rep.slice(0, 400) || r.prompts.map((x) => x.slice(0, 60)));
      ok(rd(d, "shipping.py").replace(/\r/g, "") === REF6.replace(/\r/g, ""), "SAME1: the repaired refactor (same results) is kept");
      ok(r.answers.length && /^Done/.test(r.answers[r.answers.length - 1]) && r.done && r.done.status !== "not-done", "SAME1: the run ends Done after the repair", r.answers.map((a) => a.slice(0, 120)));
      // only the broken one: no repair reply, so it ends "not complete" with the reason
      const d2 = tmp("same1b"); w(d2, "shipping.py", START);
      const r2 = await e2e(d2, T6, [file("shipping.py", BADSRC)], { testCmd: "" });
      ok(r2.done && r2.done.status === "not-done" && r2.answers.some((a) => /gives different results than the old code/.test(a)), "SAME1: a refactor that still changes results is not Done", r2.answers.map((a) => a.slice(0, 200)));
      // plain parts: not a refactor task, or the same results: nothing
      const fake = { root: d, _startSnap: new Map([["shipping.py", START]]) };
      ok((await Agent.prototype._sameBehaviour.call(fake, "Add a discount to shipping.py", ["shipping.py"])).length === 0, "SAME1: a task that is not a keep-the-results refactor is not checked");
      ok((await Agent.prototype._sameBehaviour.call(fake, T6, ["shipping.py"])).length === 0, "SAME1: the reference refactor (now on disk) gives the same results: nothing reported");
      const lg = []; await Agent.prototype._sameBehaviour.call(fake, T6, ["shipping.py"], (t) => lg.push(t));
      ok(lg.some((t) => /^same-behaviour check: shipping\.py: same results as the old code in (\d+) of \1 calls$/.test(t)), "SAME1: a check with the same results writes a log line (so a run shows the check ran)", lg);
      ok(fake._sameOld && fake._sameOld.size === 1 && [...fake._sameOld.values()][0].calls.length > 100, "SAME1: the old code's calls and results are kept for the next check", fake._sameOld && fake._sameOld.size);
      w(d, "shipping.py", REF6.replace(/\bcalculate_shipping\b/g, "shipping_cost"));
      const lg2 = []; const rn = await Agent.prototype._sameBehaviour.call(fake, T6, ["shipping.py"], (t) => lg2.push(t));
      ok(rn.length === 0 && lg2.some((t) => /no checked function exists in both/.test(t)), "SAME1: a renamed function is not counted as changed results", { rn, lg2 });
      const lg3 = []; await Agent.prototype._sameBehaviour.call({ root: d, _startSnap: null }, T6, ["shipping.py"], (t) => lg3.push(t));
      ok(lg3.some((t) => /skipped, no start copy/.test(t)), "SAME1: a skip says why", lg3);
      } finally { IS_MINE = IS_MINE0; }
    }
  }
  console.log("3e. small project is not taken");
  {
    const d = tmp("small"); w(d, "ops.py", "def add(a, b):\n    return a + b\n"); w(d, "test_ops.py", "import unittest\n");
    const r = await e2e(d, TASK + " Also add a test for it.", [file("ops.py", OPS_GOOD)]);
    ok(!r.logs.some((t) => /lean general path: (?!not used)/.test(t)), "lean general path not taken for a 1-file project that asks to add a test", r.logs.slice(0, 5));
  }
} finally { server.close(); setProvider(saved); if (savedEnv === undefined) delete process.env.ETA_PROMPT_KEEPER; else process.env.ETA_PROMPT_KEEPER = savedEnv; }
// accept rule: a real draft must not lose to the untouched start only because the model's own new tests fail
{
  const start = { score: { good: 0, fails: 0 }, files: new Map(), round: -1 };
  ok(leanGeneralAccept({ good: 0, fails: 7 }, start, 4) === true, "accept: draft with only failing model-written tests beats the untouched start");
  ok(leanGeneralAccept({ good: 0, fails: 100 }, start, 4) === false, "accept: draft with a syntax/import/project-test problem does not beat the start");
  ok(leanGeneralAccept({ good: 0, fails: 7 }, start, 0) === false, "accept: a draft that wrote no file is not accepted");
  const kept = { score: { good: 3, fails: 0 }, files: new Map([["a.py", "x"]]), round: 0 };
  ok(leanGeneralAccept({ good: 0, fails: 7 }, kept, 2) === false, "accept: once a good draft is kept, a worse repair is still refused");
  const badStart = { score: { good: 5, fails: 200 }, files: new Map(), round: -1 };
  ok(leanGeneralAccept({ good: 5, fails: 107 }, badStart, 2) === true, "accept: start with 2 failing project tests, draft fixes one and adds a failing new test is accepted");
  ok(leanGeneralAccept({ good: 5, fails: 300 }, badStart, 2) === false, "accept: draft that breaks more project tests than the start is refused");
}
// spec example check
{
  const t05 = "- The report line: A100 Desk lamp [home] stock=4 value=79.96\n- add one line per category:  CATEGORY electronics value=208.00\n- Use main.py tag NOTE_ID TAG and prints  tagged #1 with food";
  ok(specExampleLiterals(t05).map((x) => x.lit).sort().join() === "CATEGORY,stock=,value=", "spec example: literals are CATEGORY, stock=, value= (not the placeholders TAG/NOTE_ID)");
  ok(specExampleGaps(t05, ['print(f"{c.upper()} value={v} stock={s}")']).map((g) => g.lit).join() === "CATEGORY", "spec example: missing CATEGORY is found");
  ok(specExampleGaps(t05, ['print(f"CATEGORY {c} value={v} stock={s}")']).length === 0, "spec example: correct code has no gaps");
  ok(specExampleGaps(t05, []).length === 0, "spec example: no sources gives no gaps");
  ok(specExampleGaps("Make it fast and print hello", ["x=1"]).length === 0, "spec example: plain text task has no literals");
}
// main change check
{
  const T = "New command:  python main.py tag NOTE_ID TAG  It prints  tagged #1 with food  . For a bad tag, print  invalid tag: TAG  and exit. List gets --tag TAG. Stored under the key \"tags\". The old line  #2 [x] Call the dentist  stays.";
  const lits = taskMustLiterals(T).map((x) => x.kind + ":" + x.lit).join();
  ok(/command:tag/.test(lits) && /option:--tag/.test(lits) && /key:tags/.test(lits) && /message:tagged/.test(lits) && /message:invalid tag/.test(lits), "main change: command, option, key and printed messages are found", lits);
  ok(!/call the/i.test(lits), "main change: an example line that is not printed is not required");
  ok(taskMustGaps(T, ["def cmd_done(): pass"]).length >= 4, "main change: code without the new command has gaps");
  ok(taskMustGaps(T, ["sub.add_parser('tag') ; x['--tag'] ; j['tags'] ; print('Tagged #1') ; print('Invalid tag: x')"]).length === 0, "main change: code with everything has no gaps (case of messages is ignored)");
}
// RUN 3 (2026-12-07): a long option counts as present only when the code DECLARES it (real false Done in task 03: only a dictionary key "priority" was there)
{
  const T3 = "- \"add\" gets an optional flag --priority with the values high, medium or low.\n- An unknown priority value (for example --priority urgent) must print an error.";
  const gapsOf = (code, task = T3) => taskMustGaps(task, [code]).map((g) => g.lit);
  // the real false-Done draft (shortened): the word priority is everywhere, the flag is never read
  const draft = ['task = {"id": 1, "title": title, "done": False, "priority": "medium"}', 'priority_order = {"high": 0, "medium": 1, "low": 2}', 'sorted_tasks = sorted(tasks, key=lambda t: (priority_order.get(t.get("priority", "medium"), 1), t["id"]))', "def main(argv):", "    return COMMANDS[argv[1]](argv[2:])"].join("\n");
  ok(gapsOf(draft).join() === "--priority", "option: the real false-Done draft (word priority, flag never read) has a gap", gapsOf(draft));
  ok(gapsOf('priority = "medium"\nprint("priority=", priority)').join() === "--priority", "option: a variable and a printed word are no declaration");
  ok(gapsOf('opts = {"priority": "x"}\nopts["priority"]').join() === "--priority", "option: a dictionary key is no declaration");
  ok(gapsOf("x = argv[2:]\npriority = 1").join() === "--priority", "option: the slice argv[2:] is not a dash-stripping parser");
  const yes = {
    "python argparse": 'p.add_argument("--priority", default="medium")',
    "python click": '@click.option("--priority", default="medium")',
    "python optparse": "parser.add_option('-p', '--priority')",
    "python hand-written": 'if a == "--priority":\n    pri = args[i + 1]',
    "python startswith with =": 'if a.startswith("--priority="):\n    pri = a.split("=")[1]',
    "python typer": "import typer\ndef add(title: str, priority: str = typer.Option('medium')): pass",
    "python fire": "import fire\ndef add(title, priority='medium'): pass\nfire.Fire()",
    "python getopt": 'opts, rest = getopt.getopt(argv, "", ["priority="])',
    "python generic dash parser": 'for a in args:\n    if a.startswith("--"):\n        k, _, v = a[2:].partition("=")\n        priority = v',
    "node commander": ".option('-p, --priority <level>', 'priority')",
    "node indexOf": "const i = args.indexOf('--priority');",
    "node yargs": "const argv = yargs(hideBin(process.argv)).option('priority', { type: 'string', default: 'medium' }).argv;",
    "node minimist": "const argv = minimist(process.argv.slice(2)); const pri = argv.priority || 'medium';",
    "node parseArgs": "const { values } = parseArgs({ options: { priority: { type: 'string' } } });",
    "go flag": 'pri := flag.String("priority", "medium", "priority")',
    "go cobra": 'cmd.Flags().StringVar(&pri, "priority", "medium", "x")\n// cobra',
    "rust clap derive": 'use clap::Parser;\n#[derive(Parser)] struct Add { #[arg(long, default_value = "medium")] priority: String }',
    "rust by hand": 'if a == "--priority" { it.next(); }',
    "java picocli": '@Option(names = {"-p", "--priority"}) String priority;',
    "java commons-cli": 'options.addOption("p", "priority", true, "priority");',
    "c strcmp": 'if (strcmp(argv[i], "--priority") == 0) pri = argv[++i];',
    "c getopt_long": 'static struct option longopts[] = { {"priority", required_argument, 0, 1} }; getopt_long(argc, argv, "", longopts, 0);',
    "c++ cxxopts": 'cxxopts::Options o("todo"); o.add_options()("priority", "p", cxxopts::value<std::string>());',
    "c# attribute": "using CommandLine; class O { [Option('p', \"priority\")] public string Priority { get; set; } }",
    "ruby optparse": 'opts.on("--priority P", "priority") { |v| pri = v }',
    "ruby thor": 'class Todo < Thor\n  method_option :priority, default: "medium"\nend',
    "php getopt": '$o = getopt("", ["priority:"]);',
    "shell case": 'case "$1" in --priority) pri="$2";; esac',
  };
  for (const [name, code] of Object.entries(yes)) ok(gapsOf(code).length === 0, "option declared: " + name, gapsOf(code));
  ok(gapsOf("import typer\ndef add(title: str): pass").join() === "--priority", "option: a library without the name still has a gap");
  ok(gapsOf('p = argparse.ArgumentParser()\np.add_argument("--file")\npriority = "x"').join() === "--priority", "option: argparse without --priority has a gap (argparse is not a no-dash library)");
  ok(gapsOf('p.add_argument("--priority-level")\nprio = 1').join() === "--priority", "option: --priority-level is not --priority");
  ok(gapsOf('p.add_argument("--tags")', "List gets the option --tag TAG.").join() === "--tag", "option: --tags is not --tag");
  const T4 = "Add the option --due-date to add.";
  ok(gapsOf('p.add_argument("--due-date")', T4).length === 0, "option: a dashed name written out is present");
  ok(gapsOf("const argv = yargs(x).option('dueDate', {}).argv", T4).length === 0, "option: camelCase name with yargs is present", gapsOf("const argv = yargs(x).option('dueDate', {}).argv", T4));
  ok(gapsOf("due_date = None", T4).join() === "--due-date", "option: due_date as a variable is a gap", gapsOf("due_date = None", T4));
  const forb = taskMustLiterals("Do not use --force anywhere. Use --safe instead of --old. Run it without --verbose.").map((x) => x.lit);
  ok(forb.join() === "--safe", "option: forbidden and replaced options are not demanded", forb);
  const notOnly = taskMustLiterals("It must not only add the --priority flag but also sort.").map((x) => x.lit);
  ok(notOnly.join() === "--priority", "option: 'not only' is no forbidding", notOnly);
  ok(taskMustGaps(T3, []).length === 0, "option: no sources, no gap");
  ok(optionPresent("--priority", "--priority") && !optionPresent("priority", "--priority"), "option: optionPresent on its own");
  for (const [name, re] of OPTION_LIBS) ok(!re.test(draft), "option library row '" + name + "' does not match the false-Done draft");
}
// drop failing model-written tests
{
  const src = "import x\n@\n@@pytest.mark.a\ndef test_a():\n    assert 1\n\ndef test_b():\n    assert 0\n    y = 2\n\n\ndef test_c():\n    pass\n";
  const r = dropTestFunctions(src, new Set(["test_b"]));
  ok(r.dropped.join() === "test_b" && !/test_b|y = 2/.test(r.src) && /test_a/.test(r.src) && /test_c/.test(r.src) && /@pytest.mark.a/.test(r.src), "drop tests: only the failing function (and its body) is removed");
  const r2 = dropTestFunctions(src, new Set(["test_a"]));
  ok(r2.dropped.join() === "test_a" && !/pytest.mark.a/.test(r2.src), "drop tests: its decorator goes with it");
  ok(dropTestFunctions(src, new Set(["nothing"])).dropped.length === 0, "drop tests: unknown name changes nothing");
  const m = failedTestNames("FAILED tests/t.py::test_b - assert 0\nFAILED tests/t.py::K::test_z - x\n1 failed");
  ok([...m.get("tests/t.py")].join() === "test_b,test_z", "failed names: read from the pytest summary lines");
}

console.log("runaway guard");
{
  const line = (i) => "    value_" + i + " = compute(" + i + ") + other_" + i;
  const rep = (t, n) => Array.from({ length: n }, () => t).join(String.fromCharCode(10));
  ok(leanRunaway("short text", 1000) === null, "short text: no runaway");
  ok(leanRunaway(Array.from({ length: 400 }, (_, i) => line(i)).join(String.fromCharCode(10)), 40000) === null, "long but varied text: no runaway");
  ok(leanRunaway("x".repeat(30000), 6000) !== null, "much more text than the project files: runaway");
  ok(leanRunaway(rep("    assert result == expected_value_for_this_case", 20) + "y".repeat(4000), 0) !== null, "the same long line again and again: runaway");
  ok(leanRunaway(rep("    return x + 1", 1500), 0) === null, "short repeated lines (under 30 characters) are normal code");
}

console.log(`\nleangeneral: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
