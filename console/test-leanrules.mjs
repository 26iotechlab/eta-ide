// RULES1 tests: plain-code parts (split, guard, helper, sanity drop) and an end-to-end run with a fake model on a small CLI project.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { repairPyRuleBody, splitTaskRules, ruleIsGuard, ruleEntry, ruleHeader, slimRuleTestForPrompt, RULE_START_PY, LEANG_SYSTEM_RULE, leanRulePrompt, testFuncNames, brokenRuleTests, ruleTestsToDrop, fixNearMissLiterals, oldRunArgs, oldRunsText, ruleCoverage, ruleWhyFrom, uncheckedRulesText, checkedRulesText } from "./leanrules.mjs";
import { LEANG_SYSTEM, LEANG_SYSTEM_CODE, LEANG_SYSTEM_TESTS, LEANG_EDIT_TEXT } from "./leangeneral.mjs";
import { Agent, setProvider, provider } from "./agent.mjs";

let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 400) : "")); } };
const NL = String.fromCharCode(10);

// ---------- 1. split ----------
const T03 = ["Add priorities to my todo app (todo.py).", "", '- "add" gets an optional flag --priority with the values high, medium or low. The default is medium.', "- An unknown priority value must print an error to stderr, exit with code 1, and not add anything.", '- "list" shows the priority as a letter after the done mark.', "- Old todo.json files that have no priority field must still work; treat those tasks as medium.", "- Keep everything else working as it is now."].join(NL);
{
  const p = splitTaskRules(T03);
  ok(p.rules.length === 5 && p.rules[0].n === 1 && /--priority/.test(p.rules[0].text), "split: five bullet rules, numbered from 1", p.rules.map((r) => r.text.slice(0, 20)));
  ok(/todo app/.test(p.intro), "split: the first line is the intro, not a rule");
  ok(p.rules[3].guard === true && p.rules[4].guard === true && p.rules[0].guard === false, "split: 'must still work' and 'keep ...' are guard rules, new features are not", p.rules.map((r) => r.guard));
  ok(splitTaskRules("Fix the bug in cart.py. It is wrong.").rules.length === 0, "split: a task without a list has no rules (old checks stay in charge)");
  ok(splitTaskRules("- only one rule here is not enough").rules.length === 0, "split: a single bullet is no list");
  const long = ["Do things."].concat(Array.from({ length: 9 }, (_, i) => `- rule number ${i + 1} says something quite long enough`)).join(NL);
  const q = splitTaskRules(long, { max: 6 });
  ok(q.rules.length === 6 && /rule number 9/.test(q.rules[5].text), "split: more than 6 rules are merged into the last one, nothing is lost", q.rules.length);
  const num = splitTaskRules(["Two bug reports:", '1. "Anna may have at most 3 books and borrowed a 4th."', '2. "A late fee is wrong: 0.25 per day."', "Please fix both."].join(NL));
  ok(num.rules.length === 2 && /Please fix both/.test(num.closing), "split: numbered rules work, the closing line is kept apart", num);
  const cont = splitTaskRules(["Intro.", "- first rule is here and long enough", "    continued on the next line", "- second rule is here and long enough"].join(NL));
  ok(cont.rules.length === 2 && /continued on the next line/.test(cont.rules[0].text), "split: an indented line continues the rule above");
  ok(splitTaskRules(["Intro.", "- add x", "- second rule is here and long enough"].join(NL)).rules.length === 0 || splitTaskRules(["Intro.", "- add x", "- second rule is here and long enough"].join(NL)).rules[0].text.includes("add x"), "split: a very short rule is merged, not lost");
}
ok(ruleIsGuard("Keep the existing --file option working") && ruleIsGuard("old files must still work") && !ruleIsGuard('"list" sorts by priority'), "guard words");

// ---------- 2. entry + header + prompt ----------
ok(ruleEntry("run: python todo.py add x", ["todo.py"]) === "todo.py", "entry: taken from the task text");
ok(ruleEntry("no command here", ["main.py", "inventory/store.py"]) === "main.py", "entry: main.py when present");
ok(ruleEntry("nothing", ["tool.py", "lib/a.py"]) === "tool.py", "entry: the only top-level .py file");
{
  const h = ruleHeader("todo.py");
  ok(/SCRIPT = "todo.py"/.test(h) && /sys\.executable/.test(h) && !/-c/.test(h) && /def run_cli/.test(h), "header: starts the program with sys.executable and the script path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-hdr-"));
  fs.mkdirSync(path.join(dir, "tests"));
  fs.writeFileSync(path.join(dir, "todo.py"), "import sys" + NL + 'print("hi", *sys.argv[1:])' + NL + "sys.exit(3)" + NL);
  fs.writeFileSync(path.join(dir, "tests", "test_rule_1.py"), h + "def test_x():" + NL + '    r = run_cli("a", "b")' + NL + '    assert r.stdout.splitlines() == ["hi a b"]' + NL + "    assert r.returncode == 3" + NL);
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync("python", ["-B", "-m", "pytest", "-q", "tests/test_rule_1.py"], { cwd: dir, encoding: "utf8" });
  ok(r.status === 0, "header: a test using run_cli really runs the program and reads output + exit code", (r.stdout + r.stderr).slice(-300));
}
{
  const p = leanRulePrompt({ task: "THE TASK", rule: { n: 2, text: "do the thing" }, names: ["a.py", "b.py"], entry: "a.py", files: [["products.csv", "sku,name"]] });
  ok(/THE TASK/.test(p) && /rule 2/.test(p) && /do the thing/.test(p) && /products\.csv/.test(p) && /python a\.py/.test(p) && /hidden from you/.test(p), "prompt: holds task, the one rule, the file names, data files, how to start");
  ok(!/def |import /.test(p.split("THE RULE YOU MUST TEST")[0].replace(/THE TASK|PROJECT FILE NAMES[^]*/g, "")), "prompt: no code in it");
  ok(/WHOLE output/.test(LEANG_SYSTEM_RULE) && /run_cli/.test(LEANG_SYSTEM_RULE) && /never use python -c/.test(LEANG_SYSTEM_RULE), "system text: whole output, run_cli, no python -c");
}

// ---------- 3. sanity drop ----------
{
  const src = "def test_a():" + NL + "    pass" + NL + "def test_b():" + NL + "    pass" + NL + "def test_c():" + NL + "    pass" + NL;
  ok(testFuncNames(src).join() === "test_a,test_b,test_c", "test names found");
  const out = "FAILED tests/test_rule_1.py::test_a - assert 1 == 2" + NL;
  const d = ruleTestsToDrop({ src, out, failed: new Set(["test_a"]), guard: false });
  ok(!d.drop.has("test_a") && d.drop.has("test_b") && d.drop.has("test_c") && /already passes/.test(d.why.get("test_b")), "drop: a new-rule test that passes on the old code is thrown away, the failing one stays", [...d.drop]);
  const g = ruleTestsToDrop({ src, out, failed: new Set(["test_a"]), guard: true });
  ok(g.drop.size === 0, "drop: a guard rule keeps its tests that pass on the old code");
  const broken = ["____ test_b ____", "E   NameError: name 'x' is not defined", "____ test_c ____", "E   AssertionError: assert 1 == 2", "FAILED tests/test_rule_1.py::test_b", "FAILED tests/test_rule_1.py::test_c"].join(NL);
  const b = ruleTestsToDrop({ src, out: broken, failed: new Set(["test_a", "test_b", "test_c"]), guard: true });
  ok(b.drop.has("test_b") && !b.drop.has("test_c") && !b.drop.has("test_a"), "drop: a test that dies with NameError is broken and dropped, even for a guard rule; an assertion failure stays", [...b.drop]);
  const coll = ["_____ ERROR collecting tests/test_rule_1.py _____", "E   ModuleNotFoundError: No module named 'inventory'", "ERROR tests/test_rule_1.py"].join(NL);
  ok(brokenRuleTests(coll).whole === true && ruleTestsToDrop({ src, out: coll, guard: true }).whole === true, "drop: a file that cannot even be collected is dropped as a whole");
  ok(brokenRuleTests("E   KeyError: 'priority'").whole === false, "drop: a KeyError is a real failure of the code, not a broken test");
  // W9: real pytest output of the final run 2026-12-08, task 03 (rule 5 test_3 on the old code)
  const nsrc = ["def test_1(tmp_path):", "    r = run_cli('list')", "    assert r.stdout.splitlines() == ['1 [ ] (M) old task']", "", "def test_3(tmp_path):", "    r = run_cli(\"list\")", "    assert r.stdout.splitlines() == [\"No tasks.\"]", ""].join(NL);
  const nout = ["____ test_1 ____", "E       AssertionError: assert ['1 [ ] old task'] == ['1 [ ] (M) old task']", "E         At index 0 diff: '1 [ ] old task' != '1 [ ] (M) old task'", "____ test_3 ____", "E       AssertionError: assert ['no tasks'] == ['No tasks.']", "E         At index 0 diff: 'no tasks' != 'No tasks.'", "FAILED tests/test_rule_5.py::test_1", "FAILED tests/test_rule_5.py::test_3"].join(NL);
  const nf = fixNearMissLiterals({ src: nsrc, out: nout, task: "Keep the \"no tasks\" message." });
  ok(nf.fixed.size === 1 && nf.fixed.has("test_3") && nf.src.includes("== [\"no tasks\"]") && !nf.src.includes("No tasks.") && nf.src.includes("(M) old task"), "W9: a test that only guessed the capital letters and punctuation of an old message is changed to the old text; a real new-format test is left alone", [...nf.fixed]);
  const nf2 = fixNearMissLiterals({ src: nsrc, out: nout, task: "The empty list must now print \"No tasks.\" instead." });
  ok(nf2.fixed.size === 0 && nf2.src === nsrc, "W9: when the task itself asks for the new wording, the test is kept as it is");
  // W13: each rule test runs the program in its own fresh copy of the project (real python + pytest run)
  {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "rules-iso-"));
    fs.writeFileSync(path.join(d, "app.py"), ["import json, os, sys", "f = 'data.json'", "items = json.load(open(f)) if os.path.exists(f) else []", "items.append(sys.argv[1])", "json.dump(items, open(f, 'w'))", "print(len(items))", ""].join(NL));
    fs.writeFileSync(path.join(d, "data.json"), "[]");
    fs.mkdirSync(path.join(d, "tests"));
    const body = ["def test_a():", "    assert run_cli('x').stdout.strip() == '1'", "def test_b():", "    assert run_cli('y').stdout.strip() == '1'", "def test_c(tmp_path):", "    os.chdir(str(tmp_path))", "    assert run_cli('z').stdout.strip() == '1'", "    assert (tmp_path / 'data.json').exists()", ""].join(NL);
    fs.writeFileSync(path.join(d, "tests", "test_rule_1.py"), ruleHeader("app.py") + body);
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync("python", ["-B", "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_rule_1.py"], { cwd: d, encoding: "utf8", timeout: 120000, windowsHide: true });
    ok(/3 passed/.test(r.stdout) && fs.readFileSync(path.join(d, "data.json"), "utf8") === "[]", "W13: two tests that each add one item both see a fresh project (1 item each), a test that moved into its own folder keeps it, and the project's own data file is untouched", (r.stdout + r.stderr).slice(-400));
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
  // W12: which real runs of the old program the rule writer gets (task 03 text of the reality set)
  const t03 = ["Add priorities to my todo app (todo.py).", "", "- \"add\" gets an optional flag --priority with the values high, medium or low. The default is medium. The flag can be before or after the title, for example: python todo.py add --priority high \"pay rent\"  or  python todo.py add \"pay rent\" --priority high", "- \"list\" shows the priority as a letter after the done mark, like this:  3 [ ] (H) pay rent   (H, M or L).", "- Keep everything else working as it is now (add, list, done, the TODO_FILE variable, the \"no tasks\" message)."].join(NL);
  const oa = oldRunArgs(t03, "todo.py").map((a) => JSON.stringify(a));
  ok(oa[0] === "[]" && oa.includes('["list"]') && oa.includes('["done"]') && oa.includes('["add","--priority","high","pay rent"]') && oa.includes('["done","1"]') && oa[oa.length - 1] === '["done"]' || oa.slice(-3).includes('["list"]'), "W12: the old program is run bare, with each command the task names, with the task's own example line, and the commands again at the end", oa);
  const t10 = "- New command:  python main.py tag NOTE_ID TAG  It prints tagged #1 with food. For an unknown note id, print no note with id 7, like the done command does.";
  const ob = oldRunArgs(t10, "main.py").map((a) => JSON.stringify(a));
  ok(ob.includes('["tag","1","x"]') && ob.includes('["done"]') && ob.includes('["tag"]'), "W12: placeholder words (NOTE_ID, TAG) become a sample id and a sample word; 'the done command' is a command too", ob);
  ok(JSON.stringify(oldRunArgs("Add a category column. Keep the --file option.", "main.py")) === "[[]]", "W12: a task that names no command: only the bare run");
  const ot = oldRunsText([{ args: [], stdout: "", stderr: "usage: todo.py add|list|done\n", code: 2 }, { args: ["add", "pay rent"], stdout: "added 1: pay rent\n", stderr: "", code: 0 }, { args: ["list"], stdout: "1 [ ] pay rent\n", stderr: "", code: 0 }], "python todo.py");
  ok(ot === ["$ python todo.py", "[stderr] usage: todo.py add|list|done", "(exit code 2)", "$ python todo.py add \"pay rent\"", "added 1: pay rent", "(exit code 0)", "$ python todo.py list", "1 [ ] pay rent", "(exit code 0)"].join(NL), "W12: the runs are shown as a plain terminal log with the exit codes", ot);
  ok(/NEVER invent the wording of a message/.test(LEANG_SYSTEM_RULE) && /old program prints it/.test(LEANG_SYSTEM_RULE) && !/Never only check that some text is 'in' the output/.test(LEANG_SYSTEM_RULE), "W12: the rule writer is told to take exact lines only from the task or the old program, and never to invent a message", LEANG_SYSTEM_RULE.slice(0, 200));
}

// ---------- 3b. coverage gate (run 06:28 of 2026-12-07: "Done" with 1 of 6 rules tested) ----------
{
  const R = (n, guard, text) => ({ n, guard, text: text || `rule text ${n}` });
  const six = [R(1, false, '"add" gets --priority'), R(2, false), R(3, false), R(4, false), R(5, true, "old files must still work"), R(6, true, "keep everything else working")];
  // the real 06:28 case: only rule 1 had a test, and no project test could run
  const c1 = ruleCoverage({ rules: six, tested: [1], testsRun: false, why: new Map([[2, "cut"], [3, "cut"], [4, "time"]]) });
  ok(c1.total === 6 && c1.tested.join() === "1" && c1.projectOnly.length === 0 && c1.unchecked.map((x) => x.n).join() === "2,3,4,5,6", "coverage: 1 of 6 tested and no project tests -> 5 rules unchecked (the 06:28 false Done)", c1);
  ok(c1.unchecked.find((x) => x.n === 2).why === "cut" && c1.unchecked.find((x) => x.n === 4).why === "time" && c1.unchecked.find((x) => x.n === 5).why === "noproject" && c1.unchecked.find((x) => x.n === 3).guard === false, "coverage: the reason is kept per rule; a guard rule without project tests says 'noproject'", c1.unchecked);
  const c2 = ruleCoverage({ rules: six, tested: [1, 2, 3, 4], testsRun: true });
  ok(c2.unchecked.length === 0 && c2.projectOnly.join() === "5,6" && c2.tested.join() === "1,2,3,4", "coverage: guard rules count as checked only when the project's own tests ran", c2);
  const c3 = ruleCoverage({ rules: six, tested: [1, 2, 3, 4], testsRun: false });
  ok(c3.unchecked.map((x) => x.n).join() === "5,6", "coverage: the same run without project tests leaves the two guard rules unchecked", c3);
  const c4 = ruleCoverage({ rules: six, tested: [1, 2, 3, 4, 5, 6], testsRun: false });
  ok(c4.unchecked.length === 0 && c4.projectOnly.length === 0 && c4.tested.length === 6, "coverage: every rule with its own test that ran is checked, project tests or not", c4);
  const c5 = ruleCoverage({ rules: six, tested: ["1", "2"], testsRun: true });
  ok(c5.tested.join() === "1,2", "coverage: rule numbers may arrive as text", c5);
  const c6 = ruleCoverage({ rules: [R(1, false)], tested: [], testsRun: true, why: { 1: "vacuous" } });
  ok(c6.unchecked.length === 1 && c6.unchecked[0].why === "vacuous", "coverage: a plain object works as the reason list; a new-feature rule is never covered by project tests", c6);
  ok(ruleCoverage({}).total === 0 && ruleCoverage({}).unchecked.length === 0 && uncheckedRulesText(ruleCoverage({})) === "" && checkedRulesText(ruleCoverage({})) === "", "coverage: no rules, no text");
  ok(ruleWhyFrom(["already passes on the old code", "broken"]) === "vacuous" && ruleWhyFrom(["it never starts the program"]) === "nostart" && ruleWhyFrom(["broken"]) === "broken" && ruleWhyFrom([]) === "broken", "why: vacuous first, then nostart, else broken");

  const u = uncheckedRulesText(c1);
  ok(/^5 of the 6 rules of the task have no test that ran and passed, so I could not check them: /.test(u) && /rule 2 \("rule text 2"\): the model's test reply was cut by the time limit/.test(u) && /rule 4 \("rule text 4"\): no time was left to write its test/.test(u) && /rule 5 \("old files must still work"\): it only says to keep things working, and no test of the project could run/.test(u) && /Please try them by hand\.$/.test(u), "text: the not-checked line names every rule with its text and its plain reason", u);
  const u1 = uncheckedRulesText(ruleCoverage({ rules: [R(1, false, "one"), R(2, false, "two")], tested: [1], why: { 2: "vacuous" } }));
  ok(/^1 of the 2 rules of the task has no test that ran and passed, so I could not check it: rule 2 \("two"\): its test already passed on the old code, so it proved nothing\. Please try it by hand\.$/.test(u1), "text: one unchecked rule uses 'has' and 'it'", u1);
  const long = uncheckedRulesText(ruleCoverage({ rules: [R(1, false, 'a "quoted"   word' + NL + "and a second line " + "x".repeat(300))], tested: [] }), { max: 60 });
  ok(!/\n/.test(long) && !/"quoted"/.test(long) && /\.\.\."\)/.test(long) && /^[\x20-\x7e]*$/.test(long), "text: a long, quoted, many-line rule text becomes one short plain line", long);
  const dn = checkedRulesText(c2);
  ok(dn === "All 6 rules of the task are checked. Checked by a test of its own that passes: rules 1, 2, 3, 4. Checked only by the project's own tests: rules 5, 6.", "text: the Done line says which rules have their own test and which rest on the project's tests", dn);
  ok(/^All 1 rule of the task is checked\. Checked by a test of its own that passes: rule 1\.$/.test(checkedRulesText(ruleCoverage({ rules: [R(1, false)], tested: [1] }))), "text: one rule, singular words");
  ok(checkedRulesText(c1) === "" && checkedRulesText(c3) === "", "text: no 'checked' line when any rule is unchecked");
}

// ---------- 4. end to end with a fake model ----------
const IS_MINE = (c) => c === LEANG_SYSTEM || c === LEANG_SYSTEM_CODE || c === LEANG_SYSTEM.replace(LEANG_EDIT_TEXT, "") || c === LEANG_SYSTEM_TESTS || c === LEANG_SYSTEM_RULE;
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
    if (body.stream && out && typeof out === "object") {  // G3: a slow, steady writer: { slow: text, parts, gapMs }
      res.writeHead(200, { "content-type": "text/event-stream" }); const txt = out.slow, n = out.parts || 20, step = Math.max(1, Math.ceil(txt.length / n)); let i = 0, dead = false; res.on("close", () => { dead = true; });
      const tick = () => { if (dead) return; if (i >= txt.length) { res.write("data: [DONE]\n\n"); return res.end(); } res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: txt.slice(i, i + step) } }] })}\n\n`); i += step; setTimeout(tick, out.gapMs || 100); };
      if (out.firstDelayMs) { setTimeout(tick, out.firstDelayMs); return; } return tick();
    }
    if (body.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`); res.write("data: [DONE]\n\n"); return res.end(); }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: out }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const saved = { ...provider }; const savedEnv = process.env.ETA_PROMPT_KEEPER; process.env.ETA_PROMPT_KEEPER = "0"; process.env.ETA_LEANG_SPLIT = "0";
setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
const file = (rel, body) => `=== FILE: ${rel} ===${NL}${body}${NL}=== END ===${NL}`;
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), "rules-" + n + "-"));
const w = (d, rel, t) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), t); };
// a 5-file project (the lean general path starts at 5 source files): a tiny text tool
const START = {
  "tool.py": "import sys" + NL + "from lib.a import go" + NL + "raise SystemExit(go(sys.argv[1:]))" + NL,
  "lib/__init__.py": "",
  "lib/a.py": "def go(args):" + NL + "    print(' '.join(args))" + NL + "    return 0" + NL,
  "lib/b.py": "X = 1" + NL, "lib/c.py": "Y = 2" + NL, "lib/d.py": "Z = 3" + NL,
};
const TASK = ["Please change my small tool (python tool.py WORDS...).", "", "- The tool prints its words in UPPER case, one per line.", "- With the option --count it prints one more line, 'count N', after the words.", "- Keep the exit code at 0 for a normal run, as it is now."].join(NL);
const GOOD = "def go(args):" + NL + "    count = '--count' in args" + NL + "    words = [a for a in args if a != '--count']" + NL + "    for x in words:" + NL + "        print(x.upper())" + NL + "    if count:" + NL + "        print('count %d' % len(words))" + NL + "    return 0" + NL;
const BAD = "def go(args):" + NL + "    words = [a for a in args if a != '--count']" + NL + "    for x in words:" + NL + "        print(x.upper())" + NL + "    return 0" + NL;
const RULE1 = "def test_upper(tmp_path):" + NL + "    r = run_cli('ab', 'cd')" + NL + "    assert r.stdout.splitlines() == ['AB', 'CD']" + NL + "    assert r.returncode == 0" + NL;
const RULE2 = "def test_count():" + NL + "    r = run_cli('ab', 'cd', '--count')" + NL + "    assert r.stdout.splitlines() == ['AB', 'CD', 'count 2']" + NL;
const RULE3 = "def test_exit():" + NL + "    r = run_cli('ab')" + NL + "    assert r.returncode == 0" + NL;
async function e2e(root, script, task = TASK) {
  SCRIPT = [...script]; SEEN = [];
  const ag = new Agent(root, { autoApprove: true, timeBudgetMs: 120000, numCtx: 16384, model: "fake", testCmd: "", testBaselineOk: true });
  ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
  const ev = []; await ag.run(task, (e) => ev.push(e), async () => true);
  const mine = SEEN.filter((b) => (b.messages || []).some((m) => IS_MINE(m.content)));
  return { ev, msgs: mine.map((b) => b.messages), calls: mine.length, systems: mine.map((b) => b.messages[0].content), prompts: mine.map((b) => b.messages[1].content), logs: ev.filter((e) => e.type === "log").map((e) => e.text), answers: ev.filter((e) => e.type === "answer").map((e) => e.text) };
}
try {
  console.log("4a. rules found: one blind call per rule, then the code call; every rule test is red on the old code and green after the draft");
  {
    const d = tmp("good"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    const rc = r.systems.filter((s) => s === LEANG_SYSTEM_RULE).length;
    ok(rc === 3 && r.systems[3] === LEANG_SYSTEM, "three rule calls first, then the code call", { systems: r.systems.map((s) => s.slice(0, 30)), logs: r.logs.filter((t) => /lean general/.test(t)).slice(0, 12) });
    ok(!/def go/.test(r.prompts[0]) && !/print\(/.test(r.prompts[0]) && /rule 1/.test(r.prompts[0]), "the rule call does not see the code", r.prompts[0].slice(0, 200));
    ok(/WHAT THE OLD PROGRAM PRINTS NOW/.test(r.prompts[0]) && /\$ python tool\.py/.test(r.prompts[0]) && /\(exit code 0\)/.test(r.prompts[0]) && r.logs.some((t) => /the rule writer sees \d+ real run\(s\) of the old program/.test(t)), "W12: the rule call sees real runs of the old program (made in a scratch copy)", r.prompts[0].slice(-700));
    ok(fs.readdirSync(d).every((f) => !/^eta-oldruns/.test(f)) && !fs.existsSync(path.join(d, "WORDS...")), "W12: nothing of the old-program runs is left in the project folder", fs.readdirSync(d));
    ok(fs.existsSync(path.join(d, "tests/test_rule_1.py")) && fs.existsSync(path.join(d, "tests/test_rule_2.py")), "rule 1 and rule 2 test files are written", r.logs.filter((t) => /rule/.test(t)));
    ok(fs.existsSync(path.join(d, "tests/test_rule_3.py")), "rule 3 (keep exit code) is a guard rule: its test passes on the old code and is kept", fs.readdirSync(path.join(d, "tests")));
    ok(/test_rule_1/.test(r.prompts[3]) && /BEFORE the code/.test(r.prompts[3]), "the code call sees the rule tests and the note", r.prompts[3].slice(-400));
    ok(!/def run_cli/.test(r.prompts[3]) && /the top of this file is not shown/.test(r.prompts[3]), "W1: the code call sees the rule tests without the engine header", r.prompts[3].slice(0, 600));
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "honest Done, with the rules named", r.answers);
    ok(r.answers.some((a) => /^Done: proven by tests\. \d+ rule tests? written from the task before the code fail/.test(a)) && r.logs.some((t) => /^verdict: proven/.test(t)), "VERDICT1: rule tests that fail on the old code and pass now, one for every rule: Done is proven", { answers: r.answers, logs: r.logs.filter((t) => /verdict/.test(t)) });
  }
  console.log("4b. the draft misses a rule: the answer is NOT 'Done' and names the rule");
  {
    const d = tmp("bad"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", BAD), file("lib/a.py", BAD), file("lib/a.py", BAD)]);
    ok(!r.answers.some((a) => /^Done/.test(a)), "no Done while a rule is red", r.answers);
    ok(r.answers.some((a) => /Not fully complete/.test(a) && /(Rule 2 is not met|my test for rule 2 fails)/.test(a) && /--count/.test(a)), "the answer names rule 2 and its text", r.answers);
    ok(!r.logs.some((t) => /removed \d+ new test\(s\) the model wrote that still failed/.test(t)) && r.logs.some((t) => /took the rule tests that still fail out of the project/.test(t)), "W8: the red rule test is never dropped DURING the run (it blocks Done); only at the very end it is taken out of the project", r.logs.filter((t) => /removed|took the rule/.test(t)));
  }
  console.log("4c. a test that already passes on the old code (new rule) is thrown away; a broken one too");
  {
    const d = tmp("vac"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const VAC = "def test_always():" + NL + "    r = run_cli('ab')" + NL + "    assert r.returncode == 0" + NL;
    const BROKEN = "def test_broken():" + NL + "    assert undefined_name == 1" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", VAC), file("t.py", BROKEN), file("lib/a.py", GOOD)]);
    ok(r.logs.some((t) => /rule 2: no test left \(already passes on the old code\)/.test(t)), "vacuous test of a new rule dropped", r.logs.filter((t) => /rule/.test(t)));
    ok(r.logs.some((t) => /rule 3: .*(broken)/.test(t)), "broken test dropped", r.logs.filter((t) => /rule/.test(t)));
    ok(!fs.existsSync(path.join(d, "tests/test_rule_2.py")), "the vacuous file is gone");
    // G1 (2026-12-07): a rule whose test was thrown away has NO test, so it must never end as "Done"
    ok(!r.answers.some((a) => /^Done/.test(a)), "no Done while rules 2 and 3 have no test", r.answers);
    ok(r.logs.some((t) => /^verdict: (probably-not|not-complete)/.test(t)), "VERDICT1: a rule without a test is at least 'probably not complete'", r.logs.filter((t) => /verdict/.test(t)));
    ok(r.answers.some((a) => /^\u26a0/.test(a) && /rule 2 \("/.test(a) && /proved nothing/.test(a) && /rule 3 \("/.test(a)), "the answer names rule 2 (its test proved nothing) and rule 3", r.answers);
  }
  console.log("4d. (audit 2026-12-07) a model's own start helper is renamed by plain code; a test that never starts the program is dropped on the old-code run");
  {
    const d = tmp("hel"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const EVIL = "def run_cli(*a):" + NL + "    pass" + NL + "def test_x():" + NL + "    assert 1 == 2" + NL;
    const r = await e2e(d, [file("t.py", EVIL), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    const rl = r.logs.filter((t) => /rule 1/.test(t));
    ok(!fs.existsSync(path.join(d, "tests/test_rule_1.py")) && rl.some((t) => /renamed 1 own definition/.test(t)) && rl.some((t) => /never starts the program/.test(t)), "helper renamed, the test that never starts the program is dropped", rl);
    ok(fs.existsSync(path.join(d, "tests/test_rule_2.py")) && !fs.existsSync(path.join(d, ".eta/rulecalls.on")) && !fs.existsSync(path.join(d, ".eta/rulecalls.log")), "the other rule keeps its test; the calls log and its switch are removed", fs.readdirSync(path.join(d, "tests")));
  }
  console.log("4f. (audit) a good test that brings its own run_cli with a LIST of arguments is kept and runs the real program (it used to be thrown away)");
  {
    const d = tmp("own"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const OWN = "import subprocess, sys" + NL + "ROOT = 'somewhere/else'" + NL + "def run_cli(args):" + NL + "    return subprocess.run([sys.executable, 'tool.py'] + args, capture_output=True, text=True)" + NL + "def test_count_line():" + NL + "    r = run_cli(['ab', 'cd', '--count'])" + NL + "    assert r.stdout.splitlines() == ['AB', 'CD', 'count 2']" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", OWN), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    const rl = r.logs.filter((t) => /rule 2/.test(t));
    ok(fs.existsSync(path.join(d, "tests/test_rule_2.py")) && rl.some((t) => /renamed 2 own definitions/.test(t)) && !rl.some((t) => /no test left|not used/.test(t)), "the test is kept (helper and ROOT renamed)", rl);
    ok(r.answers.some((a) => /^Done/.test(a)), "the good draft passes it: Done", r.answers);
  }
  console.log("4g. (audit) a reply cut before === END === keeps its complete test functions");
  {
    const d = tmp("cut"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const CUT = "=== FILE: t.py ===" + NL + RULE2 + "def test_half():" + NL + "    r = run_cli('ab', '--co";
    const r = await e2e(d, [file("t.py", RULE1), CUT, file("t.py", RULE3), file("lib/a.py", GOOD)]);
    const src = fs.existsSync(path.join(d, "tests/test_rule_2.py")) ? fs.readFileSync(path.join(d, "tests/test_rule_2.py"), "utf8") : "";
    ok(/def test_count/.test(src) && !/test_half/.test(src) && r.logs.some((t) => /rule 2: test file written .*cut by the time limit/.test(t)), "the complete test is kept, the cut one dropped", r.logs.filter((t) => /rule 2/.test(t)));
  }
  console.log("4h. (audit) one test function that starts Python with -c is removed; the other test of the same reply stays");
  {
    const d = tmp("pyc"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const MIX = RULE2 + "def test_direct():" + NL + "    import subprocess" + NL + "    r = subprocess.run(['python', '-c', 'import lib.a'], capture_output=True, text=True)" + NL + "    assert r.returncode == 1" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", MIX), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    const src = fs.existsSync(path.join(d, "tests/test_rule_2.py")) ? fs.readFileSync(path.join(d, "tests/test_rule_2.py"), "utf8") : "";
    ok(/def test_count/.test(src) && !/test_direct/.test(src), "only the -c function is removed", r.logs.filter((t) => /rule 2/.test(t)));
  }
  console.log("4i. (G1) a garbage reply for one rule: that rule has no test, so no Done; the answer names it with its reason");
  {
    const d = tmp("junk"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.py", RULE1), "I cannot write a test for this, sorry.", file("t.py", RULE3), file("lib/a.py", GOOD)]);
    ok(!r.answers.some((a) => /^Done/.test(a)), "no Done while rule 2 has no test", r.answers);
    const a = r.answers.find((x) => /^\u26a0/.test(x)) || "";
    ok(/Not fully complete/.test(a) && /rule 2 \("/.test(a) && /--count/.test(a) && /the model gave no usable test/.test(a), "the answer names rule 2 with its text and the reason", a);
    ok(!/rule 1 \("/.test(a), "rule 1 (its test ran and passed) is not named as unchecked", a);
    const done = r.ev.find((e) => e.type === "done");
    ok(!!done && /^1 of the 3 rules of the task has no test that ran and passed/.test((done.warnings || [])[0] || ""), "the final event carries the coverage line as its first warning", done && done.warnings);
    ok(r.logs.some((t) => /rule coverage: 2 of 3 rules have a test that ran and passed, 1 not checked \(rule 2\)/.test(t)), "the log says how many rules are covered", r.logs.filter((t) => /coverage/.test(t)));
    ok(r.calls === 4, "no extra model call for the rule without a test", r.calls);
  }
  console.log("4j. (G1) a guard rule without its own test is covered by the project's own tests when those ran and pass");
  {
    const d = tmp("proj"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    w(d, "tests/test_basic.py", "import subprocess, sys" + NL + "def test_runs():" + NL + "    r = subprocess.run([sys.executable, 'tool.py', 'ab'], capture_output=True, text=True)" + NL + "    assert r.returncode == 0" + NL);
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), "no test here", file("lib/a.py", GOOD)]);
    const a = r.answers.find((x) => /^Done/.test(x)) || "";
    ok(/^Done/.test(a) && /All 3 rules of the task are checked/.test(a) && /Checked by a test of its own that passes: rules 1, 2\./.test(a) && /Checked only by the project's own tests: rule 3\./.test(a), "Done, and the answer says rule 3 rests on the project's own tests", r.answers);
  }
  console.log("4k. (G3) a draft that is still being written steadily when the cap passes is NOT cut; a fixed cut (old behaviour) loses it");
  {
    const keep = { cap: process.env.ETA_LEANG_DRAFT_CAP_MS, hard: process.env.ETA_LEANG_DRAFT_HARD_MS, rules: process.env.ETA_LEANG_RULES, min: process.env.ETA_LEANG_MIN_CALL_MS };
    const restore = () => { for (const [k, v] of [["ETA_LEANG_DRAFT_CAP_MS", keep.cap], ["ETA_LEANG_DRAFT_HARD_MS", keep.hard], ["ETA_LEANG_RULES", keep.rules], ["ETA_LEANG_MIN_CALL_MS", keep.min]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
    try {
      process.env.ETA_LEANG_RULES = "0"; process.env.ETA_LEANG_MIN_CALL_MS = "500"; process.env.ETA_LEANG_DRAFT_CAP_MS = "1500";
      const slow = { slow: file("lib/a.py", GOOD), parts: 30, gapMs: 100 };   // about 3 s of steady writing, twice the cap
      { process.env.ETA_LEANG_DRAFT_HARD_MS = "1500";  // no extension: the old fixed cut
        const d = tmp("cutold"); for (const [k, v] of Object.entries(START)) w(d, k, v);
        const r = await e2e(d, [slow, slow]);
        ok(r.logs.some((t) => /no finished answer within/.test(t)), "control: with no extension the steady draft is cut and lost", r.logs.filter((t) => /lean general/.test(t)).slice(0, 8)); }
      { process.env.ETA_LEANG_DRAFT_HARD_MS = "30000";
        const d = tmp("steady"); for (const [k, v] of Object.entries(START)) w(d, k, v);
        const r = await e2e(d, [slow]);
        ok(r.logs.some((t) => /still writing steadily after \d+s/.test(t)), "the log says the call goes on because the model is still writing", r.logs.filter((t) => /lean general/.test(t)).slice(0, 8));
        ok(!r.logs.some((t) => /no finished answer within/.test(t)) && r.logs.some((t) => /draft kept \(lib\/a\.py\)/.test(t)), "the whole draft is kept", r.logs.filter((t) => /lean general/.test(t)).slice(0, 10));
        ok(r.systems.filter((x) => x === LEANG_SYSTEM).length === 1, "one draft call only: no wasted second draft", r.systems.map((x) => x.slice(0, 40))); }
    } finally { restore(); }
  }
  console.log("4l. (G3) a rule test that is still being written steadily when the rule cap passes is kept, not cut");
  {
    const keep = { rc: process.env.ETA_LEANG_RULE_CALL_MS, rh: process.env.ETA_LEANG_RULE_HARD_MS, min: process.env.ETA_LEANG_MIN_CALL_MS };
    const restore = () => { for (const [k, v] of [["ETA_LEANG_RULE_CALL_MS", keep.rc], ["ETA_LEANG_RULE_HARD_MS", keep.rh], ["ETA_LEANG_MIN_CALL_MS", keep.min]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
    try {
      process.env.ETA_LEANG_MIN_CALL_MS = "500"; process.env.ETA_LEANG_RULE_CALL_MS = "1200"; process.env.ETA_LEANG_RULE_HARD_MS = "30000";
      const slowRule = { slow: file("t.py", RULE1), parts: 30, gapMs: 80 };   // about 2.4 s, twice the rule cap
      const d = tmp("slowrule"); for (const [k, v] of Object.entries(START)) w(d, k, v);
      const r = await e2e(d, [slowRule, file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
      ok(!r.logs.some((t) => /rule 1: no usable test came back/.test(t)) && fs.existsSync(path.join(d, "tests/test_rule_1.py")), "rule 1 test file is written although the call was longer than the rule cap", r.logs.filter((t) => /rule/.test(t)).slice(0, 10));
    } finally { restore(); }
  }
  console.log("4m. (G5) the rule prompt asks for SHORT tests");
  { const pr = leanRulePrompt({ task: "t", rule: { n: 1, text: "x" }, names: ["a.py"], files: [], entry: "a.py", startText: "python a.py" });
    ok(/at most 3 small tests, each under 12 lines/.test(pr) && /Write the tests of this rule only/.test(pr), "the rule prompt carries the size limit"); }
  console.log("4n. (G5) a rule call that is silent past the rule cap (the model is still reading) is waited for and its test is kept");
  {
    const keep = { rc: process.env.ETA_LEANG_RULE_CALL_MS, rh: process.env.ETA_LEANG_RULE_HARD_MS, min: process.env.ETA_LEANG_MIN_CALL_MS };
    const restore = () => { for (const [k, v] of [["ETA_LEANG_RULE_CALL_MS", keep.rc], ["ETA_LEANG_RULE_HARD_MS", keep.rh], ["ETA_LEANG_MIN_CALL_MS", keep.min]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
    try {
      process.env.ETA_LEANG_MIN_CALL_MS = "500"; process.env.ETA_LEANG_RULE_CALL_MS = "700";
      const late = { slow: file("t.py", RULE1), parts: 6, gapMs: 60, firstDelayMs: 1500 };   // nothing for 1.5 s (twice the cap), then a quick answer
      { process.env.ETA_LEANG_RULE_HARD_MS = "700";   // control: no room to wait
        const d = tmp("silent0"); for (const [k, v] of Object.entries(START)) w(d, k, v);
        const r = await e2e(d, [late, file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
        ok(r.logs.some((t) => /rule 1: no usable test came back/.test(t)), "control: with no room to wait the silent call is cut and rule 1 has no test", r.logs.filter((t) => /rule/.test(t)).slice(0, 6)); }
      { process.env.ETA_LEANG_RULE_HARD_MS = "30000";
        const d = tmp("silent1"); for (const [k, v] of Object.entries(START)) w(d, k, v);
        const r = await e2e(d, [late, file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
        ok(r.logs.some((t) => /rule 1: the model has not written anything yet after \d+s/.test(t)), "the log says the model has not written anything yet and the call goes on", r.logs.filter((t) => /rule/.test(t)).slice(0, 6));
        ok(fs.existsSync(path.join(d, "tests/test_rule_1.py")), "rule 1 test file is written after the late first output"); }
    } finally { restore(); }
  }
  console.log("4o. (G5) two rule calls in a row with no answer end the rule phase; the time is kept for the code");
  {
    const keep = { rc: process.env.ETA_LEANG_RULE_CALL_MS, rh: process.env.ETA_LEANG_RULE_HARD_MS, min: process.env.ETA_LEANG_MIN_CALL_MS };
    const restore = () => { for (const [k, v] of [["ETA_LEANG_RULE_CALL_MS", keep.rc], ["ETA_LEANG_RULE_HARD_MS", keep.rh], ["ETA_LEANG_MIN_CALL_MS", keep.min]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
    try {
      process.env.ETA_LEANG_MIN_CALL_MS = "300"; process.env.ETA_LEANG_RULE_CALL_MS = "400"; process.env.ETA_LEANG_RULE_HARD_MS = "400";
      const mute = { slow: "", parts: 1, gapMs: 5000, firstDelayMs: 0 };   // never writes anything
      const d = tmp("zero2"); for (const [k, v] of Object.entries(START)) w(d, k, v);
      const r = await e2e(d, [mute, mute, file("t.py", RULE3), file("lib/a.py", GOOD)]);
      ok(r.logs.some((t) => /no answer in two calls in a row/.test(t)), "after two silent calls the rule phase ends with a clear log", r.logs.filter((t) => /rule/.test(t)).slice(0, 8));
      ok(r.systems.filter((x) => x === LEANG_SYSTEM_RULE).length === 2, "only two rule calls were made (the third rule was skipped)", r.systems.map((x) => x.slice(0, 30)));
    } finally { restore(); }
  }
  console.log("4p. (G5) run 4 at small scale: a SLOW model + an outer deadline: the rule phase stops early and the time is kept for the code; the same slow model with NO deadline still tests every rule");
  {
    const names = ["ETA_LEANG_TIME_SCALE", "ETA_LEANG_RULE_CALL_MS", "ETA_LEANG_MIN_CALL_MS", "ETA_RUN_DEADLINE_MS"];
    const keep = Object.fromEntries(names.map((k) => [k, process.env[k]]));
    const restore = () => { for (const k of names) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } };
    try {
      process.env.ETA_LEANG_TIME_SCALE = "0.05"; process.env.ETA_LEANG_RULE_CALL_MS = "8000"; process.env.ETA_LEANG_MIN_CALL_MS = "300";
      // rule 1 answers slowly: about 100 characters per second for 4 seconds
      const slow1 = { slow: file("t.py", RULE1 + "# " + "x".repeat(300) + NL), parts: 8, gapMs: 500 };
      { process.env.ETA_RUN_DEADLINE_MS = "75000";   // the draft phase keeps its own fixed 45 s wrap, so 75 s here is about 30 s of usable time
        const d = tmp("deadline"); for (const [k, v] of Object.entries(START)) w(d, k, v);
        const r = await e2e(d, [slow1, file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD), file("lib/a.py", GOOD)]);
        ok(r.systems.filter((x) => x === LEANG_SYSTEM_RULE).length === 1, "with a deadline only the first rule call is made (the speed shows the rest cannot fit)", r.systems.map((x) => x.slice(0, 30)));
        ok(r.logs.some((t) => /no time left for the tests of rule 2 and the rules after it \(the time that is left is kept for the code and one repair\)/.test(t)), "the log says the time is kept for the code and one repair", r.logs.filter((t) => /rule/.test(t)).slice(0, 8));
        ok(r.systems.some((x) => x === LEANG_SYSTEM), "the code call still happens after the short rule phase", { systems: r.systems.map((x) => x.slice(0, 30)), logs: r.logs.filter((t) => /lean general/.test(t)).map((t) => t.slice(0, 160)) });
        ok(!r.answers.some((a) => /^Done/.test(a) && /All 3 rules/.test(a)), "honest: rules 2 and 3 have no test, so the answer does not claim all 3 rules are checked", r.answers); }
      { delete process.env.ETA_RUN_DEADLINE_MS;
        const d = tmp("nodeadline"); for (const [k, v] of Object.entries(START)) w(d, k, v);
        const r = await e2e(d, [slow1, file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
        ok(r.systems.filter((x) => x === LEANG_SYSTEM_RULE).length === 3, "control: with NO deadline all 3 rules are tested, however slow the model is", r.systems.map((x) => x.slice(0, 30)));
        ok(!r.logs.some((t) => /no time left for the tests/.test(t)), "control: no 'no time left' log without a deadline", r.logs.filter((t) => /rule/.test(t)).slice(0, 8)); }
    } finally { restore(); }
  }
  console.log("4q. (W1) a rule test shown to the code writer: no engine header, no unused own copy of the start helper; the file on disk is not changed");
  {
    const h = ruleHeader("todo.py");
    const body = "import json, os" + NL + NL + "_model_ROOT = 'x'" + NL + NL + "def _model_run_cli(*args):" + NL + "    return None" + NL + NL + "def test_a():" + NL + "    r = run_cli('add', 'x')" + NL + "    assert r.returncode == 0" + NL;
    const s = slimRuleTestForPrompt(h + NL + body, h, "tests/test_rule_1.py");
    ok(!s.includes("def run_cli") && /^# \(the top of this file is not shown: it defines ROOT/.test(s), "the header becomes one comment line", s.slice(0, 200));
    ok(!/_model_run_cli|_model_ROOT/.test(s) && /def test_a\(\):/.test(s) && /import json, os/.test(s), "unused _model_ blocks are left out; tests and imports stay", s);
    const used = body.replace("r = run_cli('add', 'x')", "r = _model_run_cli('add', 'x')");
    const s2 = slimRuleTestForPrompt(h + NL + used, h, "tests/test_rule_1.py");
    ok(/def _model_run_cli/.test(s2), "a _model_ helper that a test really uses is kept", s2);
    const s3 = slimRuleTestForPrompt(body, h, "tests/test_rule_1.py");
    ok(!/^# \(the top/.test(s3) && /def test_a/.test(s3), "a file without the engine header gets no note", s3.slice(0, 120));
    const crlf = (h + NL + body).replace(/\n/g, "\r\n");
    ok(/^# \(the top/.test(slimRuleTestForPrompt(crlf, h, "t.py")), "a file saved with Windows line ends is still recognised");
    ok((h + NL + body).length > s.length + h.length / 2, "the text is much shorter", { before: (h + NL + body).length, after: s.length });
  }
  console.log("4r. (W2) the rule reply is STARTED at 'def test_' and rules 2.. continue the conversation of the rule before; a whole new reply (server ignored the start) is used as it is");
  {
    const keep = { s: process.env.ETA_LEANG_START, c: process.env.ETA_LEANG_RULECHAIN };
    try {
      delete process.env.ETA_LEANG_START; delete process.env.ETA_LEANG_RULECHAIN;
      const d = tmp("started"); for (const [k, v] of Object.entries(START)) w(d, k, v);
      const cont1 = RULE1.slice("def test_".length) + "=== END ===" + NL, cont2 = RULE2.slice("def test_".length) + "=== END ===" + NL;
      const r = await e2e(d, [cont1, cont2, file("t.py", RULE3), file("lib/a.py", GOOD)]);
      const m0 = r.msgs[0], m1 = r.msgs[1];
      ok(m0[m0.length - 1].role === "assistant" && m0[m0.length - 1].content === RULE_START_PY, "the first rule call ends with the started reply", m0.map((m) => m.role));
      const t1 = fs.readFileSync(path.join(d, "tests/test_rule_1.py"), "utf8");
      ok(/def test_upper\(tmp_path\):/.test(t1) && !/def test_def|def test_upper\(tmp_path\):[\s\S]*def test_upper\(tmp_path\):/.test(t1), "rule 1 test = the started text + what the model wrote after it", t1.slice(-300));
      ok(m1.length === 5 && m1[2].role === "assistant" && m1[2].content === RULE_START_PY + cont1 && /THE NEXT RULE YOU MUST TEST \(rule 2\)/.test(m1[3].content) && m1[4].content === RULE_START_PY, "rule 2 continues the conversation: rule 1's exact whole reply, then only the next rule", m1.map((m) => m.role + ":" + String(m.content).slice(0, 40)));
      ok(m1.filter((m) => /THE WHOLE TASK/.test(m.content)).length === 1, "the task text is in the conversation once (read once)");
      ok(fs.existsSync(path.join(d, "tests/test_rule_3.py")) && /def test_exit/.test(fs.readFileSync(path.join(d, "tests/test_rule_3.py"), "utf8")), "a whole new reply (the server did not continue the start) is used as it is", fs.readdirSync(path.join(d, "tests")));
      ok(r.logs.some((t) => /continue the conversation of the rule before \(the task is not read again\)/.test(t)), "the log says the rules continue the conversation", r.logs.filter((t) => /rule/.test(t)).slice(0, 6));
      ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "still an honest Done with all 3 rules", r.answers);
    } finally { for (const [k, v] of [["ETA_LEANG_START", keep.s], ["ETA_LEANG_RULECHAIN", keep.c]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  }
  console.log("4s. (W2 control) with ETA_LEANG_START=0 and ETA_LEANG_RULECHAIN=0 every rule call is the old fresh two-message call");
  {
    const keep = { s: process.env.ETA_LEANG_START, c: process.env.ETA_LEANG_RULECHAIN };
    try {
      process.env.ETA_LEANG_START = "0"; process.env.ETA_LEANG_RULECHAIN = "0";
      const d = tmp("nostart"); for (const [k, v] of Object.entries(START)) w(d, k, v);
      const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
      ok(r.msgs.slice(0, 3).every((m) => m.length === 2 && m[1].role === "user"), "three fresh rule calls with system + user only", r.msgs.slice(0, 3).map((m) => m.length));
    } finally { for (const [k, v] of [["ETA_LEANG_START", keep.s], ["ETA_LEANG_RULECHAIN", keep.c]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  }
  console.log("4t. (W3) a kept draft that still fails a rule: the repair CONTINUES the draft conversation and sends only the real checks");
  {
    const d = tmp("cont"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", BAD), file("lib/a.py", GOOD)]);
    const code = r.msgs.filter((m) => m[0].content === LEANG_SYSTEM);
    ok(code.length === 2, "one draft call and one repair call", r.msgs.map((m) => String(m[0].content).slice(0, 25)));
    const rp = code[1] || [];
    ok(rp.length === 4 && rp[2].role === "assistant" && rp[2].content === file("lib/a.py", BAD) && /^YOUR FILES WERE WRITTEN EXACTLY AS YOU SENT THEM/.test(rp[3].content), "the repair = the draft conversation + the model's exact reply + the checks", rp.map((m) => m.role + ":" + String(m.content).slice(0, 50)));
    ok(rp[1] && code[0][1] && rp[1].content === code[0][1].content, "the first message is the same text as the draft's (so the engine can reuse what it read)");
    ok(!/CURRENT FILES/.test(rp[3] ? rp[3].content : "CURRENT FILES") && /count|rule_2|test_count/i.test(rp[3] ? rp[3].content : ""), "the repair message carries the real failing check, not the files again", rp[3] ? rp[3].content.slice(0, 400) : "");
    ok(r.logs.some((t) => /repair round 1 continues the conversation of the round before/.test(t)), "the log says the repair continues the conversation", r.logs.filter((t) => /repair|draft/.test(t)).slice(0, 6));
    ok(r.answers.some((a) => /^Done/.test(a)), "Done after the continued repair", r.answers);
  }
  console.log("4u. (W3 control) a draft that is put back (worse than the start) is NOT continued: the repair is a fresh call with the files");
  {
    const d = tmp("nocont"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const broken = "def go(args):" + NL + "    return (" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", broken), file("lib/a.py", GOOD)]);
    const code = r.msgs.filter((m) => m[0].content === LEANG_SYSTEM);
    ok(code.length === 2 && code[1].length === 2 && /CURRENT FILES/.test(code[1][1].content), "the repair after a put-back draft is fresh (system + user with the files)", code.map((m) => m.length));
    ok(!r.logs.some((t) => /continues the conversation of the round before/.test(t)), "no 'continues' log");
  }
  console.log("4v. (W4) the draft sends only the changed function as an EDIT block: plain code puts it in place, the rules pass, Done");
  {
    const d = tmp("edit"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const edit = (rel, body) => `=== EDIT: ${rel} ===${NL}${body}${NL}=== END ===${NL}`;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), edit("lib/a.py", GOOD)]);
    ok(r.logs.some((t) => /lib\/a\.py: EDIT put in place by plain code \(1 replaced, 0 added/.test(t)), "the log says the EDIT was put in place", r.logs.filter((t) => /EDIT|draft/.test(t)).slice(0, 5));
    ok(fs.readFileSync(path.join(d, "lib/a.py"), "utf8").includes("count = '--count' in args"), "the file on disk has the new function");
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "Done with all 3 rules", r.answers);
    const sys = r.msgs.find((m) => m[0].content === LEANG_SYSTEM);
    ok(!!sys && /=== EDIT: relative\/path\.py ===/.test(sys[0].content), "the code writer is told about EDIT blocks (a Python project)");
  }
  console.log("4w. (W4) an EDIT block that cannot be placed (a method alone) is refused; the next round is told why and a whole file is kept");
  {
    const d = tmp("editbad"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const badEdit = "=== EDIT: lib/a.py ===" + NL + "    def go(self, args):" + NL + "        return 0" + NL + "=== END ===" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), badEdit, file("lib/a.py", GOOD)]);
    ok(r.logs.some((t) => /lib\/a\.py: the EDIT block could not be put in place/.test(t)), "the log says the EDIT was refused", r.logs.filter((t) => /EDIT|draft|repair/.test(t)).slice(0, 6));
    const code = r.msgs.filter((m) => m[0].content === LEANG_SYSTEM);
    ok(code.length === 2 && /YOUR LAST REPLY WAS NOT KEPT FOR: lib\/a\.py \(the EDIT block could not be put in place/.test(code[1][code[1].length - 1].content), "the next round is a fresh call that says why the EDIT was not kept", code.map((m) => String(m[m.length - 1].content).slice(-300)));
    ok(r.answers.some((a) => /^Done/.test(a)), "Done after the whole file", r.answers);
  }
  console.log("4x. (W5 guard) a continued rule call that is slow to start (the server read it all again) turns the chain off: the next rule starts fresh");
  {
    const keep = { s: process.env.ETA_LEANG_START, c: process.env.ETA_LEANG_RULECHAIN, f: process.env.ETA_LEANG_CHAIN_FLOOR_MS };
    try {
      delete process.env.ETA_LEANG_START; delete process.env.ETA_LEANG_RULECHAIN; process.env.ETA_LEANG_CHAIN_FLOOR_MS = "300";
      const d = tmp("chainoff"); for (const [k, v] of Object.entries(START)) w(d, k, v);
      const tail = (t) => t.slice("def test_".length) + "=== END ===" + NL;
      const r = await e2e(d, [tail(RULE1), { slow: tail(RULE2), parts: 2, gapMs: 20, firstDelayMs: 900 }, tail(RULE3), file("lib/a.py", GOOD)]);
      ok(r.msgs[1].length === 5, "rule 2 was a continued call", r.msgs.slice(0, 3).map((m) => m.length));
      ok(r.msgs[2].length === 3 && /THE WHOLE TASK/.test(r.msgs[2][1].content), "rule 3 starts fresh (system, task, started reply)", r.msgs[2].map((m) => m.role));
      ok(r.logs.some((t) => /rule 2: the continued conversation took \d+s before the first word .* so the server did not reuse it; the next rules start fresh/.test(t)), "the log says why the chain stopped", r.logs.filter((t) => /rule 2/.test(t)));
      ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "still Done with all 3 rules", r.answers);
    } finally { for (const [k, v] of [["ETA_LEANG_START", keep.s], ["ETA_LEANG_RULECHAIN", keep.c], ["ETA_LEANG_CHAIN_FLOOR_MS", keep.f]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  }
  console.log("4y. (W5) a task that REMOVES code: EDIT blocks are not offered, an EDIT reply is refused (it cannot remove anything), the whole file is kept");
  {
    const d = tmp("editremove"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const task = TASK.replace("Please change my small tool (python tool.py WORDS...).", "Please change my small tool (python tool.py WORDS...) and remove the old code it no longer needs.");
    const edit = "=== EDIT: lib/a.py ===" + NL + GOOD + "=== END ===" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), edit, file("lib/a.py", GOOD)], task);
    const code = r.msgs.filter((m) => m[0].content === LEANG_SYSTEM.replace(LEANG_EDIT_TEXT, ""));
    ok(code.length >= 1 && !r.msgs.some((m) => /=== EDIT: relative\/path\.py ===/.test(m[0].content)), "the code writer is NOT told about EDIT blocks", r.msgs.map((m) => m[0].content.slice(0, 30)));
    ok(r.logs.some((t) => /the task removes, renames or moves code, so the model must send whole files/.test(t)), "the log says why", r.logs.filter((t) => /EDIT|whole files/.test(t)));
    ok(code.length === 2 && /YOUR LAST REPLY WAS NOT KEPT FOR: lib\/a\.py \(this task removes, renames or moves code/.test(code[1][code[1].length - 1].content), "an EDIT reply is refused and the next round says why", code.map((m) => String(m[m.length - 1].content).slice(-300)));
    ok(r.answers.some((a) => /^Done/.test(a)), "Done after the whole file", r.answers);
  }
  console.log("4z. (W6) rule tests that name the program again (run_cli('python', 'tool.py', ...)) still test it: kept, red on the old code, Done after the draft; the draft is asked for EDIT blocks");
  {
    const d = tmp("progname"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const R1 = RULE1.replace("run_cli('ab', 'cd')", "run_cli('tool.py', 'ab', 'cd')"), R2 = RULE2.replace("run_cli('ab', 'cd', '--count')", "run_cli('python', 'tool.py', 'ab', 'cd', '--count')");
    const r = await e2e(d, [file("t.py", R1), file("t.py", R2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    ok(fs.existsSync(path.join(d, "tests/test_rule_1.py")) && fs.existsSync(path.join(d, "tests/test_rule_2.py")), "both tests are kept (they fail on the old code because of the code, not because of the extra words)", r.logs.filter((t) => /rule [12]/.test(t)));
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "Done with all 3 rules", r.answers);
    ok(/HOW TO REPLY: for every EXISTING Python file you change, send an EDIT block/.test(r.prompts[3]), "the draft prompt asks for EDIT blocks for existing Python files", r.prompts[3].slice(-400));
  }
  console.log("4z2. (W6) a rule test that IMPORTS the project code (a library rule) is kept, not thrown away as 'never starts the program'");
  {
    const d = tmp("libtest"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const L1 = "def test_upper_lib(capsys):" + NL + "    from lib.a import go" + NL + "    go(['ab', 'cd'])" + NL + "    assert capsys.readouterr().out.splitlines() == ['AB', 'CD']" + NL;
    const L2 = "def test_count_lib(capsys):" + NL + "    from lib.a import go" + NL + "    go(['ab', 'cd', '--count'])" + NL + "    assert capsys.readouterr().out.splitlines() == ['AB', 'CD', 'count 2']" + NL;
    const r = await e2e(d, [file("t.py", L1), file("t.py", L2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    ok(fs.existsSync(path.join(d, "tests/test_rule_1.py")) && fs.existsSync(path.join(d, "tests/test_rule_2.py")), "both library tests are kept", r.logs.filter((t) => /rule [12]/.test(t)));
    ok(!r.logs.some((t) => /never starts the program/.test(t)), "no test is thrown away as 'never starts the program'", r.logs.filter((t) => /never/.test(t)));
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "Done with all 3 rules", r.answers);
  }
  console.log("4z3. (W6) a thrown-away rule test is saved in .eta/rule-dropped with the reason, so a failure can be checked later");
  {
    const d = tmp("dropsave"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const V = "def test_nothing():" + NL + "    assert 1 == 2" + NL;
    const r = await e2e(d, [file("t.py", V), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    const kept = path.join(d, ".eta", "rule-dropped", "test_rule_1.py.txt");
    ok(fs.existsSync(kept) && /never starts the program/.test(fs.readFileSync(kept, "utf8")) && /assert 1 == 2/.test(fs.readFileSync(kept, "utf8")), "the dropped test and its reason are saved", fs.existsSync(path.join(d, ".eta", "rule-dropped")) ? fs.readdirSync(path.join(d, ".eta", "rule-dropped")) : "no folder");
  }
  console.log("4z4. (W7) a test that asks for the helper as a pytest input (def test_1(tmp_path, run_cli)) is repaired, kept, red on the old code, Done after the draft");
  {
    const rp = repairPyRuleBody("def test_1(tmp_path, run_cli):" + NL + "    pass" + NL + "class T:" + NL + "    def test_m(self, run_cli, ROOT):" + NL + "        pass" + NL + "def test_3(tmp_path):" + NL + "    pass" + NL);
    ok(/def test_1\(tmp_path\):/.test(rp.body) && /def test_m\(self\):/.test(rp.body) && /def test_3\(tmp_path\):/.test(rp.body) && /took the start helper out of the inputs of 2 tests/.test(rp.notes.join(" ")), "unit: the helper names are taken out of the test inputs, other inputs stay", rp);
    const d = tmp("fixturearg"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const F1 = RULE1.replace("def test_upper(tmp_path):", "def test_upper(tmp_path, run_cli):"), F2 = RULE2.replace("def test_count():", "def test_count(run_cli):");
    const r = await e2e(d, [file("t.py", F1), file("t.py", F2), file("t.py", RULE3), file("lib/a.py", GOOD)]);
    ok(fs.existsSync(path.join(d, "tests/test_rule_1.py")) && fs.existsSync(path.join(d, "tests/test_rule_2.py")), "both tests are kept", r.logs.filter((t) => /rule [12]/.test(t)));
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "Done with all 3 rules", r.answers);
  }
  console.log("4z5. (W8) a rule test that still fails at the end is taken out of the project; the answer stays 'not complete' and names the rule");
  {
    const d = tmp("redend"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", BAD), file("lib/a.py", BAD), file("lib/a.py", BAD)]);
    ok(!fs.existsSync(path.join(d, "tests/test_rule_2.py")), "the red rule test (count line) is not left in the project", fs.existsSync(path.join(d, "tests")) ? fs.readdirSync(path.join(d, "tests")) : "no tests folder");
    ok(fs.existsSync(path.join(d, "tests/test_rule_1.py")), "a rule test that passes stays", fs.existsSync(path.join(d, "tests")) ? fs.readdirSync(path.join(d, "tests")) : "no tests folder");
    ok(r.answers.length === 1 && /^⚠ Not fully complete/.test(r.answers[0]) && /(Rule 2 is not met|my test for rule 2 fails)/.test(r.answers[0]) && /(took my own rule tests that still fail out of your project|my rule tests that still failed were taken out of your project)/.test(r.answers[0]), "not complete; the rule is named and the removal is said", r.answers);
    ok(r.logs.some((t) => /took the rule tests that still fail out of the project/.test(t)), "the log says it", r.logs.filter((t) => /took the rule/.test(t)));
  }
  console.log("4z6. (W11) a worse draft puts back the start state, but the rule tests stay; the good repair then ends in an honest Done");
  {
    const d = tmp("putback"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    // the project's own test (passes on the start code), so a crashing draft is a real problem and the start state is put back (task 10: a project test broke)
    w(d, "tests/test_tool.py", ["import subprocess, sys", "from pathlib import Path", "ROOT = Path(__file__).resolve().parent.parent", "def test_runs():", "    r = subprocess.run([sys.executable, str(ROOT / 'tool.py'), 'ab'], capture_output=True, text=True)", "    assert r.returncode == 0", ""].join(NL));
    const CRASH = "def go(args):" + NL + "    raise SystemExit(3)" + NL;
    const r = await e2e(d, [file("t.py", RULE1), file("t.py", RULE2), file("t.py", RULE3), file("lib/a.py", CRASH), file("lib/a.py", GOOD)]);
    ok(r.logs.some((t) => /draft was not better .* put back the best state/.test(t)), "the crashing draft was not better and the start state was put back", r.logs.filter((t) => /draft|put back/.test(t)));
    ok(!r.logs.some((t) => /put back the best state: .*test_rule_/.test(t)), "the put-back did not touch the rule tests", r.logs.filter((t) => /put back/.test(t)));
    ok(["1", "2", "3"].every((n) => fs.existsSync(path.join(d, `tests/test_rule_${n}.py`))), "all 3 rule test files are still there", fs.existsSync(path.join(d, "tests")) ? fs.readdirSync(path.join(d, "tests")) : "no tests folder");
    ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "Done, with all 3 rules checked by their own tests", r.answers);
  }
  console.log("4e. a task without a list of rules: no rule calls");
  {
    const d = tmp("nolist"); for (const [k, v] of Object.entries(START)) w(d, k, v);
    SCRIPT = [file("lib/a.py", GOOD)]; SEEN = [];
    const ag = new Agent(d, { autoApprove: true, timeBudgetMs: 120000, numCtx: 16384, model: "fake", testCmd: "", testBaselineOk: true });
    ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
    const ev = []; await ag.run("Please make the tool (python tool.py WORDS...) print its words in upper case, and add --count that prints a count line.", (e) => ev.push(e), async () => true);
    ok(!SEEN.some((b) => (b.messages || []).some((m) => m.content === LEANG_SYSTEM_RULE)), "no rule call for a task without bullets");
  }
} finally { server.close(); setProvider(saved); if (savedEnv === undefined) delete process.env.ETA_PROMPT_KEEPER; else process.env.ETA_PROMPT_KEEPER = savedEnv; }
console.log(NL + `leanrules: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
