// AUDIT 2026-12-07 (any language): the general lean path in a JavaScript project. The model's own new test file never counts as a
// project test (it is moved aside while the project's tests run), it is run and scored on its own, the Done text names only new tests
// that really ran, and the model's test example is a JavaScript test. End to end with a fake model, real node and npm.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { leangSystemFor, LEANG_SYSTEM } from "./leangeneral.mjs";
import { Agent, setProvider, provider } from "./agent.mjs";

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 600) : "")); } };
const NL = "\n";
const L = (...a) => a.join(NL);
const same = (a, b) => String(a ?? "").replace(/\s+$/, "") === String(b ?? "").replace(/\s+$/, "");
const JS_SYS = leangSystemFor("javascript");
ok(JS_SYS !== LEANG_SYSTEM && /test\/<topic>\.test\.js/.test(JS_SYS) && !/test_<topic>\.py/.test(JS_SYS), "the JavaScript system text asks for a JavaScript test file");
ok(leangSystemFor("python") === LEANG_SYSTEM && leangSystemFor("") === LEANG_SYSTEM && leangSystemFor("cobol") === LEANG_SYSTEM, "Python and unknown languages keep the old text exactly");
ok(/_test\.go/.test(leangSystemFor("go")) && /tests\/<topic>\.rs/.test(leangSystemFor("rust")) && /Test\.java/.test(leangSystemFor("java")), "Go, Rust and Java get their own test example");

let SCRIPT = [], SEEN = [];
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "fake" }] })); }
    if (!req.url.endsWith("/chat/completions")) { res.statusCode = 404; return res.end("{}"); }
    let body = {}; try { body = JSON.parse(b); } catch {}
    SEEN.push(body);
    const mine = (body.messages || []).some((m) => m.role === "system" && m.content === JS_SYS);
    const out = mine ? (SCRIPT.length ? SCRIPT.shift() : "") : "OK";
    if (body.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`); res.write("data: [DONE]\n\n"); return res.end(); }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: out }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });
});
const file = (rel, body) => `=== FILE: ${rel} ===${NL}${body}${NL}=== END ===${NL}`;
const w = (d, rel, t) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), t); };
const START = {
  "tool.js": L("const { shout } = require('./lib/a.js');", "console.log(shout(process.argv[2] || ''));"),
  "lib/a.js": L("function shout(s) { return s; }", "module.exports = { shout };"),
  "lib/b.js": L("function b() { return 2; }", "module.exports = { b };"),
  "lib/c.js": L("module.exports = { c: 3 };"), "lib/d.js": L("module.exports = { d: 4 };"),
};
const PROJECT_TESTS = {
  "package.json": JSON.stringify({ name: "shout", version: "1.0.0", scripts: { test: "node --test" } }),
  "test/a.test.js": L("const test = require('node:test'); const assert = require('node:assert');", "const { b } = require('../lib/b.js');", "test('b works', () => { assert.strictEqual(b(), 2); });"),
};
const GOOD_A = L("function shout(s) { return String(s).toUpperCase() + '!'; }", "module.exports = { shout };");
const NEW_RIGHT = L("const test = require('node:test'); const assert = require('node:assert');", "const { shout } = require('../lib/a.js');", "test('shout upper', () => { assert.strictEqual(shout('hi'), 'HI!'); });", "test('shout empty', () => { assert.strictEqual(shout(''), '!'); });");
const NEW_WRONG = NEW_RIGHT + NL + "test('shout wrong', () => { assert.strictEqual(shout('a'), 'a!'); });";
const TASK = "Change shout in lib/a.js: it must return the text in upper case, followed by one exclamation mark.";
async function e2e(files, script) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "leangjs-")); for (const [k, v] of Object.entries(files)) w(d, k, v);
  SCRIPT = [...script]; SEEN = [];
  const ag = new Agent(d, { autoApprove: true, timeBudgetMs: 300000, numCtx: 16384, model: "fake" });
  ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
  const ev = []; await ag.run(TASK, (e) => ev.push(e), async () => true);
  const mine = SEEN.filter((b) => (b.messages || []).some((m) => m.role === "system" && m.content === JS_SYS));
  const hid = path.join(d, ".eta", "hidden-tests");
  return { d, ev, calls: mine.length, prompts: mine.map((b) => (b.messages.filter((m) => m.role === "user").slice(-1)[0] || {}).content || ""), /* W3: a continued repair carries its news in the LAST user message */ logs: ev.filter((e) => e.type === "log").map((e) => e.text), answers: ev.filter((e) => e.type === "answer").map((e) => e.text),
    hiddenLeft: fs.existsSync(hid) ? fs.readdirSync(hid) : [], read: (rel) => { try { return fs.readFileSync(path.join(d, rel), "utf8"); } catch { return null; } } };
}
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const saved = { ...provider }; const savedEnv = process.env.ETA_PROMPT_KEEPER; process.env.ETA_PROMPT_KEEPER = "0";
setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
try {
  console.log("A. right code and a right new test: Done, and the new test is named because it really ran");
  {
    const r = await e2e({ ...START, ...PROJECT_TESTS }, [file("lib/a.js", GOOD_A) + file("test/new.test.js", NEW_RIGHT)]);
    ok(r.calls >= 1, "the code call used the JavaScript system text", { calls: r.calls, logs: r.logs.filter((t) => /lean/.test(t)).slice(0, 6) });
    ok(r.answers.length === 1 && /^Done\b/.test(r.answers[0]) && /including the new tests in test\/new\.test\.js/.test(r.answers[0]), "Done names the new test that ran", r.answers);
    ok(same(r.read("test/new.test.js"), NEW_RIGHT) && same(r.read("lib/a.js"), GOOD_A), "the new test and the change are on disk");
    ok(r.hiddenLeft.length === 0, "no file is left moved aside", r.hiddenLeft);
  }
  console.log("B. right code but a WRONG new test the model never fixes: the code is kept (the wrong test is not a project test), honest not-complete");
  {
    const reply = file("lib/a.js", GOOD_A) + file("test/new.test.js", NEW_WRONG);
    const r = await e2e({ ...START, ...PROJECT_TESTS }, [reply, reply, reply]);
    ok(same(r.read("lib/a.js"), GOOD_A), "the right code change is kept (before the audit the wrong model test counted 100x and the start state won)", { a: r.read("lib/a.js"), logs: r.logs.filter((t) => /lean general/.test(t)).slice(-6) });
    ok(r.prompts.length >= 2 && /THE NEW TESTS \(test\/new\.test\.js, run with npm test --silent\) FAIL/.test(r.prompts[1]), "the repair call is told the new test fails, as the model's own test", (r.prompts[1] || "").slice(-900));
    ok(!/THE PROJECT TESTS/.test(r.prompts[1] || ""), "the project's own tests are not reported as failing", (r.prompts[1] || "").slice(-600));
    ok(r.answers.length === 1 && /^⚠ Not fully complete/.test(r.answers[0]) && /(THE NEW TESTS|tests I wrote myself fail \(test\/new\.test\.js\))/.test(r.answers[0]), "honest not complete, naming the failing new test", r.answers);
    ok(r.read("test/a.test.js") === PROJECT_TESTS["test/a.test.js"] && r.hiddenLeft.length === 0, "the project's test is untouched and nothing is left moved aside", r.hiddenLeft);
  }
  console.log("C. no test command in the project: the JavaScript new test runs with node --test; a TypeScript one that cannot run is named as not checked");
  {
    const r = await e2e({ ...START }, [file("lib/a.js", GOOD_A) + file("test/new.test.js", NEW_RIGHT) + file("test/extra.test.ts", "import { shout } from '../lib/a.js';" + NL + "// typescript test" + NL)]);
    ok(r.answers.length === 1 && /^Done\b/.test(r.answers[0]) && /including the new tests in test\/new\.test\.js\./.test(r.answers[0]) && !/including the new tests in[^.]*extra/.test(r.answers[0]), "Done names only the new test that ran", r.answers);
    ok(/test\/extra\.test\.ts could not be run here/.test(r.answers[0] || ""), "the test that could not run is named as not checked", r.answers);
  }
} finally {
  setProvider(saved); if (savedEnv === undefined) delete process.env.ETA_PROMPT_KEEPER; else process.env.ETA_PROMPT_KEEPER = savedEnv;
  server.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
