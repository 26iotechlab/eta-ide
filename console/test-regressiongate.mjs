// AUDIT 2026-12-07 (short real run, task 10): the after-run check said "the agent likely broke existing behaviour" while the 8 old tests passed
// and only the agent's own 6 new tests failed. regressiongate.mjs runs the project command once more WITHOUT the new test files.
// Fake `sh`, temp folders, no model, no GPU. One optional integration case runs a real pytest when it is installed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { newTestFiles, oldTestsStillPass } from "./regressiongate.mjs";
import { isTestFile } from "./agent.mjs";

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 400) : "")); } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rgate-"));
const put = (root, rel, text = "x") => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const isT = (f) => /(^|\/)(test_[^/]*|[^/]*_test)\.(py|js|mjs)$/.test(f);

// ---------- 1. which test files are new ----------
{
  const a = newTestFiles({ created: ["tests/test_new.py", "src/helper.py"], written: [], snap: new Map(), snapFull: false, isTest: isT });
  ok(a.length === 1 && a[0] === "tests/test_new.py", "files the run created are new test files; non-test files are left out", a);
  const b = newTestFiles({ created: [], written: ["tests/test_old.py", "tests/test_added.py"], snap: new Map([["tests/test_old.py", "x"]]), snapFull: false, isTest: isT });
  ok(b.length === 1 && b[0] === "tests/test_added.py", "a written file that was not there at the start counts as new (a Map of start files)", b);
  const c = newTestFiles({ created: [], written: ["tests/test_old.py"], snap: new Set(["tests/test_old.py"]), snapFull: false, isTest: isT });
  ok(c.length === 0, "a written file that was there at the start is an OLD test (a Set of start files)", c);
  const d = newTestFiles({ created: [], written: ["tests/test_old.py"], snap: new Map(), snapFull: true, isTest: isT });
  ok(d.length === 0, "when the start list was cut short (big project), a written file is NOT guessed to be new: old failures stay visible", d);
  const e = newTestFiles({ created: ["tests/test_new.py"], written: [], snap: new Map(), snapFull: true, isTest: isT });
  ok(e.length === 1, "files the engine itself created are still new even when the start list was cut short", e);
  const f = newTestFiles({ created: [null, 5, "", "tests/test_ok.py"], written: undefined, snap: null, isTest: isT });
  ok(f.length === 1 && f[0] === "tests/test_ok.py", "bad entries (null, number, empty) are dropped and missing lists do not crash", f);
  const g = newTestFiles({});
  ok(Array.isArray(g) && g.length === 0, "no input at all gives an empty list");
  const h = newTestFiles({ created: ["a.py", "tests/test_a.py"], isTest: undefined });
  ok(h.length === 2, "without an isTest function nothing is filtered by name", h);
  ok(isTestFile("tests/test_cli.py") && !isTestFile("src/cli.py"), "the engine's real isTestFile agrees on a normal pair");
}

// ---------- 2. pytest: the new files are left out with --ignore ----------
{
  const seen = [];
  const sh = async (c) => { seen.push(c); return { ok: true, out: "8 passed" }; };
  const r = await oldTestsStillPass({ root: tmp(), cmd: "python -m pytest -q", newTests: ["tests/test_new.py", "tests/test_more.py"], sh });
  ok(r.ran && r.ok === true && r.files.length === 2 && seen.length === 1, "pytest case: ran once and the old tests still pass", r);
  ok(seen[0] === "python -m pytest -q --ignore=tests/test_new.py --ignore=tests/test_more.py", "pytest case: the command leaves the new files out with --ignore", seen[0]);
  const r2 = await oldTestsStillPass({ root: tmp(), cmd: "pytest", newTests: ["tests/test_new.py"], sh: async () => ({ ok: false, out: "1 failed: test_old" }) });
  ok(r2.ran && r2.ok === false && /test_old/.test(r2.out), "pytest case: when old tests still fail it says so and keeps the output", r2);
  const r3 = await oldTestsStillPass({ root: tmp(), cmd: "pytest", newTests: ["tests/test_new.py"], sh: async () => null });
  ok(r3.ran && r3.ok === false && r3.out === "", "pytest case: an empty answer from the shell counts as a failure, not a crash", r3);
}

// ---------- 3. other tools: the new files are moved aside while the command runs, and always come back ----------
{
  const root = tmp(); const keep = put(root, "tests/test_new.test.js", "NEW CONTENT"); put(root, "tests/test_old.test.js", "OLD");
  let during = null;
  const sh = async (c) => { during = { newThere: fs.existsSync(keep), oldThere: fs.existsSync(path.join(root, "tests/test_old.test.js")), cmd: c }; return { ok: true, out: "ok" }; };
  const r = await oldTestsStillPass({ root, cmd: "npm test", newTests: ["tests/test_new.test.js"], sh });
  ok(r.ran && r.ok === true, "other tool: ran and passes without the new file", r);
  ok(during && during.newThere === false && during.oldThere === true && during.cmd === "npm test", "other tool: during the run the new file is gone, the old file stays, the command is unchanged", during);
  ok(fs.existsSync(keep) && fs.readFileSync(keep, "utf8") === "NEW CONTENT", "other tool: afterwards the new file is back with the same content");
  ok(!fs.existsSync(path.join(root, ".eta", "hidden-tests", "tests__test_new.test.js.hidden")), "other tool: nothing is left in the hidden folder");
}
{
  const root = tmp(); const f = put(root, "src/a_test.go", "package a");
  let threw = false;
  try { await oldTestsStillPass({ root, cmd: "go test ./...", newTests: ["src/a_test.go"], sh: async () => { throw new Error("shell crashed"); } }); } catch (e) { threw = /shell crashed/.test(e.message); }
  ok(threw && fs.existsSync(f) && fs.readFileSync(f, "utf8") === "package a", "if the shell call itself throws, the error is not hidden AND the new file is still put back");
}
{
  // pytest with a path the safe-name rule does not accept: use the move-aside way, not a broken --ignore
  const root = tmp(); const f = put(root, "my tests/test_x.py", "PYTEST");
  const seen = []; let there = null;
  const r = await oldTestsStillPass({ root, cmd: "pytest -q", newTests: ["my tests/test_x.py"], sh: async (c) => { seen.push(c); there = fs.existsSync(f); return { ok: true, out: "" }; } });
  ok(r.ran && seen[0] === "pytest -q" && there === false && fs.existsSync(f), "pytest with an unusual file name: the file is moved aside instead of a risky --ignore, then restored", { seen, there, ran: r.ran });
}

// ---------- 4. nothing to leave out, or unsafe paths ----------
{
  let called = 0; const sh = async () => { called++; return { ok: true, out: "" }; };
  const r1 = await oldTestsStillPass({ root: tmp(), cmd: "pytest", newTests: [], sh });
  ok(!r1.ran && r1.ok === null && called === 0, "no new tests: nothing is run, the first result stands", r1);
  const r2 = await oldTestsStillPass({ root: tmp(), cmd: "", newTests: ["tests/test_a.py"], sh });
  ok(!r2.ran && called === 0, "no command: nothing is run", r2);
  const r3 = await oldTestsStillPass({ root: tmp(), cmd: "pytest", newTests: undefined, sh });
  ok(!r3.ran && called === 0, "newTests missing: nothing is run");
  const outside = tmp(); const victim = put(outside, "test_victim.py", "KEEP");
  const root = tmp();
  const r4 = await oldTestsStillPass({ root, cmd: "npm test", newTests: ["../" + path.basename(outside) + "/test_victim.py", victim, "a/../../b_test.js"], sh });
  ok(!r4.ran && called === 0 && fs.existsSync(victim), "paths that leave the project (.. or absolute) are never touched", { r4, exists: fs.existsSync(victim) });
  const r5 = await oldTestsStillPass({ root: tmp(), cmd: "npm test", newTests: ["tests/test_gone.test.js"], sh });
  ok(!r5.ran && r5.ok === null && called === 0, "the new files are not there any more: nothing was left out, so nothing is run", r5);
  const r6 = await oldTestsStillPass({ root: tmp(), cmd: "pytest", newTests: ["tests/test_a.py", "tests/test_a.py"], sh: async (c) => ({ ok: true, out: c }) });
  ok(r6.files.length === 1 && (r6.out.match(/--ignore=/g) || []).length === 1, "the same file listed twice is used once", r6);
}

// ---------- 5. a real pytest run, when pytest is installed ----------
let py = null;
for (const cand of ["python", "py", "python3"]) { try { execFileSync(cand, ["-m", "pytest", "--version"], { stdio: "pipe", timeout: 30000 }); py = cand; break; } catch {} }
if (!py) console.log("SKIP real pytest case: pytest is not installed on this machine");
else {
  const root = tmp();
  put(root, "calc.py", "def add(a, b):\n    return a + b\n");
  put(root, "tests/test_old.py", "from calc import add\n\ndef test_add():\n    assert add(1, 2) == 3\n");
  put(root, "tests/test_new.py", "from calc import add, sub\n\ndef test_sub():\n    assert sub(3, 1) == 2\n"); // the agent's own new test: fails (sub is missing)
  put(root, "conftest.py", "import sys, os\nsys.path.insert(0, os.path.dirname(__file__))\n");
  // calc.py changes twice within one second and keeps its size, so Python would reuse its saved copy of the old code (measured on Linux 2026-12-22: 15 of 25 runs). Eta clears that cache after its own edits.
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1" };
  const sh = (c) => { try { const out = execFileSync(process.platform === "win32" ? "cmd" : "sh", process.platform === "win32" ? ["/c", c] : ["-c", c], { cwd: root, env, stdio: "pipe", timeout: 120000 }).toString(); return Promise.resolve({ ok: true, out }); } catch (e) { return Promise.resolve({ ok: false, out: String(e.stdout || "") + String(e.stderr || "") }); } };
  const cmd = `${py} -m pytest -q`;
  const whole = await sh(cmd);
  ok(!whole.ok, "real pytest: the whole project command fails (the new test fails)", whole.out.slice(-200));
  const r = await oldTestsStillPass({ root, cmd, newTests: ["tests/test_new.py"], sh });
  ok(r.ran && r.ok === true && /1 passed/.test(r.out), "real pytest: without the new test file the old test passes, so no old behaviour was broken", r);
  put(root, "calc.py", "def add(a, b):\n    return a - b\n"); // now really break old behaviour
  const r2 = await oldTestsStillPass({ root, cmd, newTests: ["tests/test_new.py"], sh });
  ok(r2.ran && r2.ok === false && /test_add/.test(r2.out), "real pytest: when old behaviour is really broken the old test still fails, so the warning stays", r2.out.slice(-200));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
