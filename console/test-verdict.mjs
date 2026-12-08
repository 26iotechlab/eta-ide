// VERDICT1 unit tests: the four answers (verdict.mjs), the old-code helpers (oldcode.mjs), the status gate (finalstatus.mjs).
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { decideVerdict, verdictText, mutationBlocks } from "./verdict.mjs";
import { isRefactorTask, oldCodeCopy, failedOnOld, pyTestNames } from "./oldcode.mjs";
import { settleDone, isHonestAnswer } from "./finalstatus.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };

// levels
ok(decideVerdict([]).level === "unproven", "no evidence = Done, not proven");
ok(decideVerdict([{ kind: "proof", text: "2 rule tests fail on the old code and pass now" }]).level === "proven", "proof alone = proven");
ok(decideVerdict([{ kind: "proof", text: "p" }, { kind: "absence", text: "no tests could run" }]).level === "unproven", "proof + missing evidence = not proven");
ok(decideVerdict([{ kind: "proof", text: "p" }, { kind: "guess", text: "command still failing: x" }]).level === "unproven", "command rule only stops proven");
ok(decideVerdict([{ kind: "own", text: "2 of my tests fail" }]).level === "probably-not", "own red tests = probably not");
ok(decideVerdict([{ kind: "rule", text: "rule 2 red" }]).level === "probably-not", "red rule test = probably not");
ok(decideVerdict([{ kind: "cover", text: "rule 3 has no test" }]).level === "probably-not", "rule without a test = probably not");
ok(decideVerdict([{ kind: "own", text: "x" }, { kind: "plain", text: "the code does not contain tag" }]).level === "not-complete", "a plain fact wins over guesses");
ok(decideVerdict([{ kind: "hard", text: "syntax" }, { kind: "proof", text: "p" }]).level === "not-complete", "a hard fact wins over proof");
ok(decideVerdict([{ kind: "count", text: "1 of 2 tests" }]).level === "not-complete", "too few new tests = not complete");
ok(decideVerdict([{ kind: "opinion", text: "the judge says NOT MET" }]).level === "unproven", "an opinion never blocks");
ok(decideVerdict([{ kind: "opinion", text: "judge" }, { kind: "proof", text: "p" }]).level === "proven", "an opinion does not stop proven");
ok(decideVerdict([{ kind: "hard", text: "" }]).level === "unproven", "empty text is ignored");
// statuses and outcomes
const vNC = decideVerdict([{ kind: "hard", text: "h" }]), vPN = decideVerdict([{ kind: "own", text: "o" }]), vU = decideVerdict([]), vP = decideVerdict([{ kind: "proof", text: "p" }]);
ok(vNC.status === "not-done" && vPN.status === "not-done" && vU.status === "done" && vP.status === "done", "statuses");
ok(vU.outcome === "done-unproven" && vP.outcome === "done" && vPN.outcome === "probably-not-complete" && vNC.outcome === "not-complete", "outcomes");
// mutation line: at least half missed blocks
ok(mutationBlocks(6, 12) && mutationBlocks(12, 12) && !mutationBlocks(5, 12) && !mutationBlocks(0, 0), "mutation half line");
ok(decideVerdict([{ kind: "mutation", survived: 2, total: 12, text: "miss 2 of 12" }]).level === "unproven", "few missed changes = not proven");
ok(decideVerdict([{ kind: "mutation", survived: 12, total: 12, text: "miss 12 of 12" }]).level === "probably-not", "most missed changes = probably not");
// texts: the "⚠" start marks exactly the two not-complete answers; Done answers name what to check
const tNC = verdictText(vNC), tPN = verdictText(vPN), tU = verdictText(vU, { check: "run tool.py list --open" }), tP = verdictText(vP, { changed: ["a.py"] });
ok(isHonestAnswer({ type: "answer", text: tNC }) && isHonestAnswer({ type: "answer", text: tPN }), "not-complete answers start with the warning sign");
ok(!isHonestAnswer({ type: "answer", text: tU }) && !isHonestAnswer({ type: "answer", text: tP }), "Done answers do not");
ok(/^⚠ Not fully complete - probably/.test(tPN) && /often wrong/.test(tPN), "probably-not text says my tests may be wrong");
ok(/NOT proven/.test(tU) && /Please check by hand: run tool.py list --open/.test(tU), "not-proven text names what to check");
ok(/^Done: proven by tests\. p Changed: a\.py\./.test(tP), "proven text");
ok(/Notes from a model's opinion/.test(verdictText(decideVerdict([{ kind: "opinion", text: "judge says no" }]))), "opinions are shown as notes");
// status gate: an earlier not-complete answer wins and sets the level
const s1 = settleDone({ type: "done", status: "done", level: "unproven" }, "⚠ Not fully complete.\n• x");
ok(s1.status === "not-done" && s1.level === "not-complete", "settleDone sets the level");
const s2 = settleDone({ type: "done", status: "done", level: "proven" }, "⚠ Not fully complete - probably. My own tests say");
ok(s2.level === "probably-not", "settleDone keeps 'probably' from the text");
const s3 = settleDone({ type: "done", status: "not-done", level: "probably-not" }, "⚠ x");
ok(s3.level === "probably-not", "a not-done event keeps its level");
// refactor task detection: the real task texts
const T = "D:/eta-ide/dev-scratch/reality/tasks";
const rt = async (d) => { try { return await fs.readFile(path.join(T, d, "task.txt"), "utf8"); } catch { return null; } };
const t06 = await rt("06-refactor-shipping"), t04 = await rt("04-bugfix-cart-discount"), t10 = await rt("10-feature-5files"), t03 = await rt("03-feature-todo-priority");
if (t06) { ok(isRefactorTask(t06), "task 06 is a refactor"); ok(!isRefactorTask(t04) && !isRefactorTask(t10) && !isRefactorTask(t03), "tasks 04, 10, 03 are not"); }
ok(isRefactorTask("Refactor utils.py without changing its behaviour."), "refactor + without changing");
ok(!isRefactorTask("Add a refactor command that prints the results."), "the word alone is not enough");
// test names and old-code failures
ok(pyTestNames("def test_a():\n  pass\nasync def test_b(x):\n  pass\ndef helper():\n").join(",") === "test_a,test_b", "pyTestNames");
ok([...failedOnOld("FAILED tests/test_x.py::test_a - assert 1 == 2\n1 failed, 1 passed", "tests/test_x.py", ["test_a", "test_b"])].join() === "test_a", "failedOnOld from FAILED lines");
ok(failedOnOld("ERROR tests/test_x.py - ImportError: cannot import name 'f'\n1 error", "tests/test_x.py", ["test_a", "test_b"]).size === 2, "a file that cannot be collected on the old code: all its tests count");
ok(failedOnOld("2 passed", "tests/test_x.py", ["test_a", "test_b"]).size === 0, "all pass on old = none");
// oldCodeCopy: real files; the user's folder is not touched
{
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "eta-vt-"));
  await fs.mkdir(path.join(root, "tests"), { recursive: true }); await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, "calc.py"), "def add(a, b):\n    return a + b + 1\n"); // the FIXED code now (old had the bug "- 1"? see snap)
  await fs.writeFile(path.join(root, "helper.py"), "X = 1\n"); // created by the run
  await fs.writeFile(path.join(root, "tests", "test_calc.py"), "from calc import add\ndef test_add():\n    assert add(1, 2) == 4\n");
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref");
  const snap = new Map([["calc.py", "def add(a, b):\n    return a + b\n"]]);
  const now = new Map([["calc.py", "def add(a, b):\n    return a + b + 1\n"], ["helper.py", "X = 1\n"], ["tests/test_calc.py", "from calc import add\n"]]);
  const tmp = await oldCodeCopy(root, snap, now, ["tests/test_calc.py"]);
  ok((await fs.readFile(path.join(tmp, "calc.py"), "utf8")).includes("return a + b\n"), "old code is back in the copy");
  ok(!(await fs.stat(path.join(tmp, "helper.py")).catch(() => null)), "a file the run created is gone from the copy");
  ok(!!(await fs.stat(path.join(tmp, "tests", "test_calc.py")).catch(() => null)), "the new test is kept in the copy");
  ok(!(await fs.stat(path.join(tmp, ".git")).catch(() => null)), ".git is not copied");
  ok((await fs.readFile(path.join(root, "calc.py"), "utf8")).includes("+ 1"), "the user's folder is unchanged");
  await fs.rm(tmp, { recursive: true, force: true }); await fs.rm(root, { recursive: true, force: true });
}
// "Please check by hand" names real commands from the task text
{
  const { taskExampleCommands, checkHintFor } = await import("./verdict.mjs");
  const t10 = await rt("10-feature-5files");
  if (t10) ok(JSON.stringify(taskExampleCommands(t10)) === JSON.stringify(["python main.py tag NOTE_ID TAG", "python main.py list --tag food"]), "task 10: two real commands, no prose after them", taskExampleCommands(t10));
  ok(taskExampleCommands("Fix the discount bug.").length === 0 && checkHintFor("Fix it.", "fallback") === "fallback", "no command in the task: the fallback text");
  ok(/^run `python todo\.py add --priority high`/.test(checkHintFor("Run python todo.py add --priority high to add one.", "x")), "the hint quotes the command");
}
// the engine methods on real files and real pytest: bug-fix proof, new-test count, red-gate kind
{
  const { Agent } = await import("./agent.mjs");
  const { snapshotCode } = await import("./watchdog.mjs");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "eta-vt2-"));
  await fs.mkdir(path.join(root, "tests"), { recursive: true });
  await fs.writeFile(path.join(root, "cart.py"), "def total(n, price):\n    s = n * price\n    if n > 10:\n        s = s * 0.9\n    return round(s, 2)\n");
  await fs.writeFile(path.join(root, "tests", "test_cart.py"), "from cart import total\n\ndef test_one():\n    assert total(1, 2.0) == 2.0\n");
  const snap = await snapshotCode(root);
  // the fix and a new test in the existing test file, plus a new test file
  await fs.writeFile(path.join(root, "cart.py"), "def total(n, price):\n    s = n * price\n    if n >= 10:\n        s = s * 0.9\n    return round(s, 2)\n");
  await fs.writeFile(path.join(root, "tests", "test_cart.py"), "from cart import total\n\ndef test_one():\n    assert total(1, 2.0) == 2.0\n\ndef test_ten_gets_discount():\n    assert total(10, 1.0) == 9.0\n");
  await fs.writeFile(path.join(root, "tests", "test_more.py"), "from cart import total\n\ndef test_eleven():\n    assert total(11, 1.0) == 9.9\n");
  const logs = []; const emit = (e) => { if (e && e.type === "log") logs.push(e.text); };
  const fake = { root, _startSnap: snap };
  const p = await Agent.prototype._bugfixProof.call(fake, ["tests/test_cart.py", "tests/test_more.py"], emit);
  ok(p && p.kind === "proof" && /^1 new test fails on the old code/.test(p.text), "bug-fix proof: exactly the new test that shows the bug fails on the old code", { p, logs });
  ok((await fs.readFile(path.join(root, "cart.py"), "utf8")).includes(">= 10"), "the user's folder keeps the fix");
  const n = await Agent.prototype._newTestCount.call(fake);
  ok(n === 2, "two new test functions were added", n);
  // red gate kind: an old test failing is a fact; only a new test failing is the model's own guess
  fake._finalTestOut = "FAILED tests/test_cart.py::test_one - assert 3 == 2\n1 failed, 2 passed";
  ok(await Agent.prototype._redGateKind.call(fake) === "hard", "an old project test failing = hard");
  fake._finalTestOut = "FAILED tests/test_cart.py::test_ten_gets_discount - assert\nFAILED tests/test_more.py::test_eleven\n2 failed, 1 passed";
  ok(await Agent.prototype._redGateKind.call(fake) === "own", "only tests the model added fail = own");
  fake._finalTestOut = "1 failed";
  ok(await Agent.prototype._redGateKind.call(fake) === "hard", "unknown names = hard, as before");
  // no proof when the new test also passes on the old code
  await fs.writeFile(path.join(root, "tests", "test_more.py"), "from cart import total\n\ndef test_small():\n    assert total(2, 1.0) == 2.0\n");
  const p2 = await Agent.prototype._bugfixProof.call(fake, ["tests/test_more.py"], emit);
  ok(p2 === null, "a new test that passes on the old code proves nothing", p2);
  await fs.rm(root, { recursive: true, force: true });
}
// UNDEF1: a name the changed code uses but nothing defines; names already undefined at the start do not count
{
  const { Agent } = await import("./agent.mjs");
  const { snapshotCode } = await import("./watchdog.mjs");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "eta-vt3-"));
  await fs.mkdir(path.join(root, "notes"), { recursive: true });
  await fs.writeFile(path.join(root, "notes", "commands.py"), "import os\n\ndef old():\n    return legacy_name\n");
  const snap = await snapshotCode(root);
  await fs.writeFile(path.join(root, "notes", "commands.py"), "import os\n\ndef old():\n    return legacy_name\n\ndef cmd_tag(t):\n    if not t:\n        print('invalid tag', file=sys.stderr)\n    return os.sep\n");
  await fs.writeFile(path.join(root, "notes", "fine.py"), "import json\nX = json.dumps([])\n");
  const hits = await Agent.prototype._newUndefinedNames.call({ root, _startSnap: snap }, ["notes/commands.py", "notes/fine.py", "tests/test_x.py"]);
  ok(hits.length === 1 && hits[0].name === "sys" && hits[0].file === "notes/commands.py" && hits[0].line === 8, "UNDEF1: the new missing name sys is found; the old legacy_name and the clean file are not", hits);
  await fs.rm(root, { recursive: true, force: true });
}
// CRASH1 (2026-12-08 real run, task 01): a crash inside a changed source file makes the answer "probably not complete"
{
  const { crashesInChanged } = await import("./verdict.mjs");
  const { Agent } = await import("./agent.mjs");
  const BS = String.fromCharCode(92); // a Windows backslash
  const root = ["D:", "eta-ide", "dev-scratch", "reality", "runs", "x", "01-r1"].join(BS);
  const W = root + BS + "csvstats.py";
  const tb = 'COMMAND FAILED (exit 1)\nTraceback (most recent call last):\n  File "' + W + '", line 50, in <module>\n    main()\n  File "' + W + '", line 34, in main\n    for row in reader:\nValueError: I/O operation on closed file.';
  const c = crashesInChanged(tb, ["csvstats.py", "test_notfound.py"], root);
  ok(c.length === 1 && c[0].file === "csvstats.py" && c[0].line === 34 && /^ValueError: I\/O operation/.test(c[0].error), "CRASH1: the real task 01 crash is found at the deepest line in the changed file");
  ok(crashesInChanged(tb, ["other.py"], root).length === 0, "CRASH1: a crash in a file this run did not change is not counted");
  ok(crashesInChanged(tb.replace(/csvstats\.py/g, "test_csv.py"), ["test_csv.py"], root).length === 0, "CRASH1: a crash in a test file is not counted");
  ok(crashesInChanged(tb.replace("ValueError: I/O operation on closed file.", "SystemExit: 2"), ["csvstats.py"], root).length === 0, "CRASH1: SystemExit is a normal exit, not a crash");
  ok(crashesInChanged("COMMAND FAILED (exit 1)\nerror: no numeric values", ["csvstats.py"], root).length === 0, "CRASH1: a clean error message without a traceback is not a crash");
  ok(crashesInChanged('Traceback (most recent call last):\n  File "pkg/mod.py", line 3, in f\nKeyError: 1', ["pkg/mod.py"], "").length === 1, "CRASH1: a relative path also matches");
  const v = decideVerdict([{ kind: "guess", text: "command still failing: python x.py" }, { kind: "crash", text: "the program crashed in csvstats.py line 34: ValueError" }]);
  ok(v.level === "probably-not" && v.status === "not-done", "CRASH1: a crash makes the answer probably not complete");
  const t = verdictText(v, { changed: ["csvstats.py"] });
  ok(/^⚠ Not fully complete - probably\. A command I ran crashed inside the code I changed/.test(t) && /csvstats\.py line 34/.test(t), "CRASH1: the answer says a command crashed in the changed code and names the line");
  ok(decideVerdict([{ kind: "crash", text: "c" }, { kind: "hard", text: "syntax" }]).level === "not-complete", "CRASH1: a hard fact still wins");
  const fake = { files: new Set(["csvstats.py"]), root, failedCmds: new Map([["python csvstats.py a.csv qty", true], ["python -m pytest -q", true]]),
    cmdLog: [{ command: "python csvstats.py a.csv qty", result: "old output" }, { command: "python csvstats.py a.csv qty", result: tb }, { command: "python -m pytest -q", result: tb }] };
  const f = Agent.prototype._crashFindings.call(fake, "python -m pytest -q");
  ok(f.length === 1 && /csvstats\.py line 34: ValueError/.test(f[0]) && /command: python csvstats\.py a\.csv qty/.test(f[0]), "CRASH1: _crashFindings uses the last output of a still-failing command and skips the test command");
  const longOut = "COMMAND FAILED (exit 1)\n" + "x".repeat(2000) + "\n" + tb.replace("COMMAND FAILED (exit 1)\n", "");
  const fake2 = { files: new Set(["csvstats.py"]), root, failedCmds: new Map([["python csvstats.py big.csv qty", true]]), cmdLog: [{ command: "python csvstats.py big.csv qty", result: longOut.slice(0, 800), tail: longOut.slice(-1500) }] };
  ok(Agent.prototype._crashFindings.call(fake2, "").length === 1, "CRASH1: a traceback at the end of a long output is found through the kept end of the output");
  process.env.ETA_VERDICT_CRASH = "0"; ok(Agent.prototype._crashFindings.call(fake, "").length === 0, "CRASH1: ETA_VERDICT_CRASH=0 turns it off"); delete process.env.ETA_VERDICT_CRASH;
}
console.log(`test-verdict: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
