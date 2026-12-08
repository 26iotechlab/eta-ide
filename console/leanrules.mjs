// RULES1 (2026-12-07): rule-by-rule checks for the lean general path.
// Root cause found in 54 failed runs: 44% said "Done" while wrong, because the only checks were tests the SAME model wrote in one go,
// and those tests only looked for "this line is in the output". Here plain code splits the task into its rules, one small blind call
// writes the tests of ONE rule (whole output compared), plain code throws away tests that prove nothing (they already pass on the
// old code) or are broken (NameError, ImportError ...), and a rule that is still red at the end blocks "Done" by name.

const NL = String.fromCharCode(10);
const BULLET = new RegExp("^\\s*(?:[-*\\u2022]|\\d+[.)])\\s+(.*\\S)\\s*$");

// rules that only say "keep it as it is": a test of them passes on the old code on purpose
export function ruleIsGuard(text) {
  return /\b(keep|still\s+work|must\s+still|unchanged|as it is|as it was|do not (?:change|break)|don't (?:change|break)|nothing else)\b/i.test(String(text || ""));
}

// plain code: bullet lines are the rules. Fewer than 2 bullets = no rules (the old checks stay in charge).
export function splitTaskRules(task, { max = 6 } = {}) {
  const lines = String(task || "").split(/\r?\n/);
  const intro = [], closing = []; let rules = [];
  for (const raw of lines) {
    const m = BULLET.exec(raw);
    if (m) { rules.push({ text: m[1].trim() }); continue; }
    if (!raw.trim()) continue;
    if (rules.length && /^\s+\S/.test(raw) && !closing.length) { rules[rules.length - 1].text += " " + raw.trim(); continue; }
    if (!rules.length) intro.push(raw.trim()); else closing.push(raw.trim());
  }
  const merged = [];
  for (const r of rules) {
    if (merged.length && r.text.length < 30) merged[merged.length - 1].text += "; " + r.text;
    else merged.push({ text: r.text });
  }
  rules = merged;
  if (rules.length < 2) return { intro: intro.join(NL), closing: closing.join(NL), rules: [] };
  while (rules.length > max) { const last = rules.pop(); rules[rules.length - 1].text += "; " + last.text; }
  return { intro: intro.join(NL), closing: closing.join(NL), rules: rules.map((r, i) => ({ n: i + 1, text: r.text, guard: ruleIsGuard(r.text) })) };
}

// the program the tests start: "python todo.py add ..." in the task, else main.py, else the only top-level .py file
export function ruleEntry(task, names = []) {
  const m = /\bpython3?\s+(?:-B\s+)?([\w./-]+\.py)\b/i.exec(String(task || ""));
  if (m) return m[1];
  const top = names.filter((f) => /\.py$/i.test(f) && !f.includes("/") && !/(^|\/)test_/.test(f));
  if (top.includes("main.py")) return "main.py";
  if (top.length === 1) return top[0];
  return "main.py";
}

// AUDIT 2026-12-07: the helper part every Python rule header shares.
//  - tolerant: run_cli("a", "b"), run_cli(["a", "b"]) and run_cli("a", ["b"]) all pass the same arguments; input= works like stdin=; env values may be Paths
//    (before, run_cli(["a", "b"]) silently passed the text "['a', 'b']" as ONE argument: the test failed on old AND new code, a rule red forever)
//  - it notes which test really started the program, but only while the engine checks the tests on the old code (.eta/rulecalls.on exists).
//    A test that fails there without ever starting the program tests nothing (assert 1 == 2, a crash in its own setup): plain code drops it.
export function pyHelperLines(runLine, markExpr = "SCRIPT") {
  return [
    "_ETA_ON = (ROOT / '.eta' / 'rulecalls.on').exists()",
    "def _eta_note(what):",
    "    if _ETA_ON:",
    "        try:",
    "            with open(ROOT / '.eta' / 'rulecalls.log', 'a', encoding='utf-8') as fh:",
    "                fh.write(what + '\\n')",
    "        except Exception:",
    "            pass",
    "_eta_note('LOADED ' + Path(__file__).name)",
    // W6 (real run 17:22, task 03: every test called run_cli("todo.py", "add", ...); run_cli adds the program itself, so the program got its own
    // name as the command and even the CORRECT solution failed all 3 tests). The words that name the program again are dropped by plain code.
    "_ETA_MARK = Path(str(" + markExpr + ")).name.lower()",
    "def _eta_cmd(args):",
    "    a = _eta_args(args)",
    "    words = {'python', 'python3', 'py', 'python.exe', 'python3.exe', Path(sys.executable).name.lower()}",
    "    while a and (a[0].lower() in words or a[0].replace('\\\\', '/').lower() == sys.executable.replace('\\\\', '/').lower() or (_ETA_MARK and Path(a[0]).name.lower() == _ETA_MARK)):",
    "        a = a[1:]",
    "    return a",
    // W6: a test that starts the program with its OWN subprocess call (not run_cli) still starts the program: it is noted too, so it is not thrown away as
    // "never starts the program" (real run 17:22: 4 of 6 rule tests of task 03 were thrown away for that reason; their text was not kept, so the cause is a guess).
    "if _ETA_ON and _ETA_MARK:",
    "    _eta_Popen = subprocess.Popen",
    "    class _EtaPopen(_eta_Popen):",
    "        def __init__(self, args, *a, **k):",
    "            try:",
    "                s = ' '.join(str(x) for x in args) if isinstance(args, (list, tuple)) else str(args)",
    "                if _ETA_MARK in s.lower():",
    "                    _eta_note('CALL ' + os.environ.get('PYTEST_CURRENT_TEST', '?').split(' ')[0])",
    "            except Exception:",
    "                pass",
    "            super().__init__(args, *a, **k)",
    "    subprocess.Popen = _EtaPopen",
    "def _eta_args(args):",
    "    out = []",
    "    for a in args:",
    "        if isinstance(a, (list, tuple)):",
    "            out.extend(_eta_args(a))",
    "        else:",
    "            out.append(str(a))",
    "    return out",
    // W13 (GPU measurement 2026-12-08, task 03: the rule tests ran the program in the project folder one after the other, so each test saw the data
    // the tests before it had written, and right tests failed on the correct solution). Each test now runs the program in its OWN fresh copy of the
    // project folder (the tests folder and tool folders are left out); a test that moved into a folder of its own (os.chdir) is honoured.
    // Re-scoring all 286 saved rule tests on the correct solutions: 7 wrong tests became right, 0 right tests became wrong.
    "_ETA_START_CWD = os.getcwd()",
    "_ETA_RUNDIRS = {}",
    "def _eta_cwd():",
    "    here = os.getcwd()",
    "    if os.path.normcase(here) != os.path.normcase(_ETA_START_CWD):",
    "        return here",
    "    t = os.environ.get('PYTEST_CURRENT_TEST', '').split(' ')[0]",
    "    if not t:",
    "        return str(ROOT)",
    "    d = _ETA_RUNDIRS.get(t)",
    "    if d is None:",
    "        import tempfile, shutil",
    "        d = tempfile.mkdtemp(prefix='eta_run_')",
    "        for p in Path(ROOT).iterdir():",
    "            if p.name in ('tests', 'test', '.eta', '.git', 'node_modules', '__pycache__', '.pytest_cache', '.venv', 'venv', 'target', 'bin', 'obj', 'dist'):",
    "                continue",
    "            try:",
    "                if p.is_dir():",
    "                    shutil.copytree(str(p), os.path.join(d, p.name), ignore=shutil.ignore_patterns('__pycache__', '.git', 'node_modules'))",
    "                elif p.stat().st_size < 5000000:",
    "                    shutil.copy2(str(p), os.path.join(d, p.name))",
    "            except Exception:",
    "                pass",
    "        _ETA_RUNDIRS[t] = d",
    "    return d",
    "def run_cli(*args, env=None, cwd=None, stdin=None, input=None, timeout=None):",
    "    _eta_note('CALL ' + os.environ.get('PYTEST_CURRENT_TEST', '?').split(' ')[0])",
    "    e = dict(os.environ); e.update({str(k): str(v) for k, v in (env or {}).items()})",
    "    data = stdin if stdin is not None else input",
    runLine,
  ];
}

// the fixed start helper the engine puts at the top of every rule test file (the model never writes it, so it cannot start the program wrongly)
export function ruleHeader(entry) {
  return [
    "import os, sys, subprocess",
    "from pathlib import Path",
    "ROOT = Path(__file__).resolve().parent.parent",
    "SCRIPT = " + JSON.stringify(entry),
    ...pyHelperLines("    return subprocess.run([sys.executable, str(ROOT / SCRIPT), *_eta_cmd(args)], cwd=str(cwd or _eta_cwd()), env=e, input=data, capture_output=True, text=True, timeout=timeout or 30)"),
    "",
    "",
  ].join(NL);
}

// AUDIT 2026-12-07 (short real run: 7 of 15 rule tests were thrown away WHOLE because the model also wrote its own run_cli, 0 of 15 rules got a test).
// Plain code fixes the text instead: the model's own definitions of the helper names are renamed (the engine's helper wins), and only the
// top-level blocks that start the program by themselves (python -c) are removed. What is left is then judged by running it on the old code.
export function repairPyRuleBody(body) {
  const notes = [];
  const lines = String(body || "").split(/\r?\n/);
  let renamed = 0, params = 0;
  const out1 = lines.map((l) => {
    // W7 (real run 00:10, tasks 03 and 10: every rule test was "def test_1(tmp_path, run_cli):", so pytest looked for an input named run_cli,
    // the test crashed before it started the program and was thrown away). The helper names are taken out of the test's inputs.
    const dm = /^(\s*(?:async\s+)?def\s+test\w*\s*\()([^)]*)(\).*)$/.exec(l);
    if (dm) { const ps = dm[2].split(",").map((x) => x.trim()).filter(Boolean); const keep = ps.filter((x) => !/^(run_cli|ROOT|SCRIPT|START|ENTRY)\b/.test(x)); if (keep.length !== ps.length) { params++; return dm[1] + keep.join(", ") + dm[3]; } }
    if (/^def\s+run_cli\b/.test(l)) { renamed++; return l.replace(/^def\s+run_cli\b/, "def _model_run_cli"); }
    const m = /^(run_cli|ROOT|SCRIPT|START|ENTRY)(\s*=)/.exec(l);
    if (m) { renamed++; return "_model_" + l; }
    return l;
  });
  if (params) notes.push(`took the start helper out of the inputs of ${params} test${params === 1 ? "" : "s"} (it is not a pytest input, it is defined at the top of the file)`);
  if (renamed) notes.push(`renamed ${renamed} own definition${renamed === 1 ? "" : "s"} of the start helper (the engine's helper is used)`);
  // top-level blocks: a block starts at a line with no indentation (decorators stay with their def)
  const blocks = []; let cur = null;
  for (const l of out1) {
    const top = /^\S/.test(l) && !/^#/.test(l);
    if (top && !(cur && cur.deco && /^(?:async\s+)?def\s|^class\s|^@/.test(l))) { cur = { lines: [l], deco: /^@/.test(l) }; blocks.push(cur); }
    else if (top) { cur.lines.push(l); cur.deco = /^@/.test(l); }
    else { if (!cur) { cur = { lines: [], deco: false }; blocks.push(cur); } cur.lines.push(l); }
  }
  const bad = /python3?\s+-c\b|["']-c["']/;
  const kept = []; const dropped = [];
  for (const b of blocks) {
    const text = b.lines.join(NL);
    if (bad.test(text)) { const nm = (/^(?:@.*\n)*(?:async\s+)?def\s+(\w+)/m.exec(text) || [])[1] || "a top-level line"; dropped.push(nm); continue; }
    kept.push(text);
  }
  if (dropped.length) notes.push(`removed ${dropped.join(", ")} (it starts Python by itself with -c instead of the program)`);
  return { body: kept.join(NL), notes };
}

// AUDIT 2026-12-07: a reply cut by the time limit (6 of 15 rule calls) kept nothing unless "=== END ===" was reached.
// Keep the complete test functions: the text after the FILE line, without its last top-level block (the cut is inside it).
export function salvagePyRuleReply(partial) {
  const s = String(partial || "");
  const m = /^=== FILE:[^\n]*===[ \t]*\r?$/m.exec(s); if (!m) return "";
  let body = s.slice(m.index + m[0].length).replace(/^\r?\n/, "");
  const end = body.indexOf("=== END ==="); if (end >= 0) return body.slice(0, end);
  const lines = body.split(/\r?\n/);
  let lastTop = -1;
  for (let i = 0; i < lines.length; i++) if (/^(?:@|(?:async\s+)?def\s|class\s)/.test(lines[i])) { lastTop = i; while (lastTop > 0 && /^@/.test(lines[lastTop - 1])) lastTop--; }
  if (lastTop <= 0) return "";
  const kept = lines.slice(0, lastTop).join(NL).replace(/\s+$/, "") + NL;
  return /^(?:async\s+)?def\s+test\w*\s*\(/m.test(kept) ? kept : "";
}

export const LEANG_SYSTEM_RULE = "You are a careful test writer. You get a task with several rules and ONE rule that you must test. You do NOT see the code and you must not guess it: test only through the command line, like a user. Reply with ONE new test file and nothing else, in exactly this format:" + NL +
  "=== FILE: tests/test_rule.py ===" + NL + "<test functions>" + NL + "=== END ===" + NL +
  "No markdown fences, no explanation. The top of your file is added for you: it defines ROOT (the project folder) and run_cli(*args, env=None, cwd=None, stdin=None), which starts the program and returns the result (r.returncode, r.stdout, r.stderr). Use run_cli. Do not define it, do not import project code, never use python -c." + NL +
  "Write 1 or 2 short test functions for THIS rule only. Compare the WHOLE output only with lines you KNOW exactly: a line is known when the task shows it word for word, or when the old program prints it (you get real runs of the old program: what the task does not change must stay exactly as the old program prints it, same words, capital letters and punctuation). Build the complete list of expected lines and assert r.stdout.splitlines() == expected, and always check r.returncode. The new program follows ALL rules of the task at once, so the whole output also holds the lines the OTHER rules add (for example a summary line, a total or a header another rule asks for): put those in the expected list too. When you cannot know every line of the output, do not compare the whole output: check each line of THIS rule with its exact text (assert 'line' in r.stdout.splitlines()) and their order. NEVER invent the wording of a message: when the task describes a message but does not show its words, check only r.returncode, whether it goes to r.stdout or r.stderr, and the words the task itself gives for it. Never ask for more than the task says. Build the test data inside the test in tmp_path (pass it with the option the task names, or with the environment variable the task names); the data files of the project are shown only so you know their format. Use the exact wording of the task, and of the old program, for messages. Include data with at least two different groups when the rule is about a filter, a sort or a total.";

// W12 (rule test audit 2026-12-08: 27 of 82 saved rule tests were WRONG on the reference solution; about 8 invented the wording of a message the
// program already prints, e.g. "No tasks." for "no tasks", "Added task 1: ..." for "added 1: ..."). The test writer still does not see the code,
// but it now sees REAL runs of the OLD program (a fact, not the answer): the usage line, each command the task names, and the task's own example
// command lines, run one after the other in a scratch copy of the project. Pure: which runs to make, and how to show them.
export function oldRunArgs(task, entry, max = 12) {
  const t = String(task || ""); const base = String(entry || "").split(/[\\/]/).pop();
  const runs = []; const seen = new Set();
  const add = (a, again = false) => { const k = JSON.stringify(a); if (runs.length >= max || (!again && seen.has(k))) return; seen.add(k); runs.push(a); };
  const split = (s) => [...String(s).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  const fill = (a) => a.map((w) => /^[A-Z][A-Z0-9_]{1,}$/.test(w) && !/^-/.test(w) ? (/ID$|NUM|^N$|NUMBER|COUNT/.test(w) ? "1" : "x") : w);
  const subs = [], examples = [];
  if (base) {
    const esc = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b(?:python3?|py|node|ruby|php|deno run|bun)\\s+(?:\\S*[\\\\/])?${esc}([^\\n]*)`, "gi");
    for (const m of t.matchAll(re)) {
      const rest = String(m[1]).split(/\s{2,}|\s+or\s+|\s+\(|[.;](?:\s|$)/)[0].trim();
      const a = fill(split(rest)).filter((w) => w !== "..." && !/^WORDS?$/.test(w));
      if (a.length) examples.push(a);
      if (a[0] && /^[a-z][a-z-]{1,15}$/.test(a[0])) subs.push(a[0]);
    }
  }
  for (const m of t.matchAll(/\bthe\s+([a-z][a-z-]{1,15})\s+command\b/gi)) subs.push(m[1].toLowerCase());
  for (const m of t.matchAll(/\b(?:keep|existing)\b[^\n(]*\(([^)]*)\)/gi)) for (const it of m[1].split(",")) { const w = it.trim(); if (/^[a-z][a-z-]{1,15}$/.test(w)) subs.push(w); }
  const uniq = [...new Set(subs)].slice(0, 5);
  add([]);
  for (const s of uniq) add([s]);
  for (const a of examples.slice(0, 4)) add(a);
  for (const s of uniq) add([s, "1"]);
  for (const s of uniq) add([s], true);
  return runs;
}
// runs = [{ args, stdout, stderr, code }]; one block of real old-program output for the rule writer
export function oldRunsText(runs, display = "", { max = 2600, per = 360 } = {}) {
  const q = (w) => (/^[\w.\/:=@%+-]+$/.test(w) ? w : JSON.stringify(w));
  const cutL = (s) => { const x = String(s || "").replace(/\r\n/g, "\n").replace(/\s+$/, ""); return x.length > per ? x.slice(0, per) + " ..." : x; };
  let out = "";
  for (const r of runs || []) {
    let b = `$ ${display}${r.args.length ? " " + r.args.map(q).join(" ") : ""}${NL}`;
    if (cutL(r.stdout)) b += cutL(r.stdout) + NL;
    if (cutL(r.stderr)) b += cutL(r.stderr).split("\n").map((l) => "[stderr] " + l).join(NL) + NL;
    b += `(exit code ${r.code === null || r.code === undefined ? "none: it was stopped" : r.code})${NL}`;
    if (out.length + b.length > max) break;
    out += b;
  }
  return out.trim();
}

export function leanRulePrompt({ task, intro = "", closing = "", rule, names = [], files = [], entry = "main.py", startText = "", cap = 6000, cut = (t, n) => String(t).substring(0, n), oldRuns = "" } = {}) {
  let msg = `THE WHOLE TASK:${NL}${String(task || "").trim()}${NL}${NL}THE PROGRAM IS STARTED WITH: ${startText || "python " + entry}${NL}PROJECT FILE NAMES (the code is hidden from you on purpose): ${names.join(", ") || "(none)"}`;
  if (files.length) msg += `${NL}${NL}DATA FILES AS THEY ARE NOW:${NL}` + files.map(([f, t]) => `--- ${f} ---${NL}${cut(String(t), cap, f)}`).join(NL + NL);
  if (oldRuns) msg += `${NL}${NL}WHAT THE OLD PROGRAM PRINTS NOW (real runs of the current code, one after the other, in a scratch copy of the project; the task may change some of this output, everything else must stay exactly the same):${NL}${oldRuns}`;
  msg += `${NL}${NL}THE RULE YOU MUST TEST (rule ${rule.n}):${NL}${rule.text}${NL}${NL}Write the tests of this rule only. Keep them SHORT: at most 3 small tests, each under 12 lines, no comments, no docstrings.`;
  return msg;
}

// W1 (2026-12-07, run 5 task 03): the draft and repair prompts carried every rule test file whole: the same engine header (about 1300
// characters) once per rule, and the model's own unused copy of the start helper (renamed _model_* by repairPyRuleBody). That was 9526
// of about 14000 characters of the draft prompt, about 130 s of reading at the measured 22 tokens per second. The file on disk is not
// changed; only the text the code writer READS is shorter: the header becomes one comment line and unused _model_* blocks are left out.
export function slimRuleTestForPrompt(text, header = "", rel = "") {
  let t = String(text || "").replace(/\r\n/g, "\n");
  const h = String(header || "").replace(/\r\n/g, "\n");
  const py = !rel || /\.py$/i.test(rel);
  let cutHead = false;
  if (h && t.startsWith(h)) { t = t.slice(h.length); cutHead = true; }
  if (py) {
    const blocks = []; let cur = null;
    for (const l of t.split("\n")) {
      const top = /^\S/.test(l) && !/^#/.test(l);
      if (top && !(cur && cur.deco && /^(?:async\s+)?def\s|^class\s|^@/.test(l))) { cur = { lines: [l], deco: /^@/.test(l) }; blocks.push(cur); }
      else if (top) { cur.lines.push(l); cur.deco = /^@/.test(l); }
      else { if (!cur) { cur = { lines: [], deco: false }; blocks.push(cur); } cur.lines.push(l); }
    }
    const nameOf = (b) => { const m = /^(?:(?:async\s+)?def\s+)?(_model_\w+)/.exec(b.lines[0] || ""); return m ? m[1] : ""; };
    const all = blocks.map((b) => b.lines.join("\n"));
    const keep = blocks.filter((b, i) => {
      const nm = nameOf(b); if (!nm) return true;
      const re = new RegExp("\\b" + nm + "\\b");
      return all.some((x, j) => j !== i && re.test(x));
    });
    t = keep.map((b) => b.lines.join("\n")).join("\n");
  }
  t = t.replace(/^\s+/, "").replace(/\n{3,}/g, "\n\n");
  if (!cutHead) return t;
  const note = py ? "# (the top of this file is not shown: it defines ROOT, the project folder, and run_cli(*args, env=None, cwd=None, stdin=None), which starts the program and returns r.returncode, r.stdout, r.stderr)"
    : "// (the top of this file is not shown: it is the standard helper that starts the program)";
  return note + "\n" + t;
}

// W2 (2026-12-07, run 5: every rule call re-read the whole task, about 30 s each, and the model wrote its own copy of the start helper
// before its tests although the prompt says it is given; a probe on the real engine showed both can be avoided):
//  - rules 2..N CONTINUE the conversation of the rule before, so the engine reads only this short text (it reused 96% of the prompt in the probe);
//  - the reply is STARTED for the model at "def test_", so it begins with a test and not with imports and a helper.
export const RULE_START_PY = "=== FILE: tests/test_rule.py ===" + NL + "def test_";
export function leanRuleNextPrompt(rule) {
  return `THE NEXT RULE YOU MUST TEST (rule ${rule.n}):${NL}${rule.text}${NL}${NL}Write the tests of this rule only, as a NEW file in the same format. Do not repeat the tests of the rules before. Keep them SHORT: at most 3 small tests, each under 12 lines, no comments, no docstrings.`;
}
// The whole reply: the started text plus what the model wrote after it. A server that does not continue a started reply makes the model
// write a whole new reply instead; that one is used as it is (never glued to the started text).
export function joinStarted(started, text) {
  const t = String(text || "");
  if (!started) return t;
  if (/^\s*(?:=== |def |async def |import |from |class |@|```)/.test(t)) return t;
  return started + t;
}

export function testFuncNames(src) {
  return [...String(src || "").matchAll(/^\s*(?:async\s+)?def\s+(test\w*)\s*\(/gm)].map((m) => m[1]);
}

// pytest output of ONE test file run: which tests failed because the TEST itself is broken (not because the code is wrong)
export function brokenRuleTests(out) {
  const s = String(out || "");
  const res = { whole: false, names: new Set() };
  if (/ERROR collecting|^ERROR\s+\S+\.py/m.test(s) && /\b(NameError|ImportError|ModuleNotFoundError|SyntaxError|IndentationError)\b/.test(s)) res.whole = true;
  const parts = s.split(/^_{3,}\s+(\S+)\s+_{3,}\s*$/m);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const b = parts[i + 1];
    if (/^E\s+(NameError|ImportError|ModuleNotFoundError|SyntaxError|IndentationError|UnboundLocalError)\b/m.test(b)) res.names.add(parts[i]);
    // AUDIT 2026-12-07: errors that can only come from the TEST's own code (a wrong call, a wrong attribute of the run result), never from the program's output
    else if (/^E\s+TypeError: .*(?:positional argument|unexpected keyword argument|required (?:positional|keyword)(?:-only)? argument)/m.test(b) || /^E\s+AttributeError: 'CompletedProcess' object has no attribute/m.test(b) || /^E\s+fixture '\w+' not found/m.test(b)) res.names.add(parts[i]);
  }
  return res;
}

// W9 (final run 2026-12-08, task 03: the only false "Done"). A blind rule test guessed the wording of a message the program ALREADY prints
// ("No tasks." while the old code prints "no tasks", and the task said to keep that message). The repair then changed the working old code to
// match the wrong guess, all tests passed, and the hidden check failed. Plain-code rule: when a rule test fails on the OLD code only because its
// expected text differs from the old output in capital letters, spaces or punctuation, and the task text does not contain the test's version,
// the old code is right: the literal in the test is changed to the old output. Python (pytest output) only. Pure: no files, no model.
const nearNorm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "");
function pyQuoted(line) { const r = []; for (const m of String(line).matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) r.push(m[1] !== undefined ? m[1] : m[2]); return r; }
export function fixNearMissLiterals({ src, out, task = "" }) {
  const res = { src: String(src || ""), fixed: new Set(), notes: [] };
  const parts = String(out || "").split(/^_{3,}\s+(\S+)\s+_{3,}\s*$/m);
  const lines = res.src.split(/\r?\n/); const NL = /\r\n/.test(res.src) ? "\r\n" : "\n";
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const name = parts[i].replace(/\[.*$/, ""); const pairs = [];
    for (const ln of parts[i + 1].split(/\r?\n/)) {
      if (!/^E\s+(?:AssertionError: assert |assert |At index \d+ diff: )/.test(ln)) continue;
      const q = pyQuoted(ln); if (q.length === 2) pairs.push(q);
    }
    if (!pairs.length) continue;
    const start = lines.findIndex((l) => new RegExp(`^(?:async\\s+)?def\\s+${name}\\s*\\(`).test(l)); if (start < 0) continue;
    let end = start + 1; while (end < lines.length && !/^\S/.test(lines[end])) end++;
    let body = lines.slice(start, end).join(NL); const before = body;
    for (const [a, b] of pairs) {
      if (a === b || !nearNorm(a) || nearNorm(a) !== nearNorm(b) || /["'\\]/.test(a + b)) continue;
      const lit = (s) => body.includes(`"${s}"`) || body.includes(`'${s}'`);
      const want = lit(b) && !lit(a) ? b : lit(a) && !lit(b) ? a : null; if (want === null) continue;
      const old = want === b ? a : b;
      if (String(task).includes(want)) continue;
      body = body.split(`"${want}"`).join(`"${old}"`).split(`'${want}'`).join(`'${old}'`);
      res.notes.push(`${name}: expected "${want}", the old code prints "${old}"`);
    }
    if (body !== before) { lines.splice(start, end - start, ...body.split(NL)); res.fixed.add(name); }
  }
  res.src = lines.join(NL);
  return res;
}

// which test functions of a rule file to throw away
//   broken: the test itself is wrong (always dropped)
//   vacuous: a test of a NEW rule that already passes on the old code proves nothing (dropped unless the rule is a "keep it as it is" rule)
//   AUDIT 2026-12-07 never started: called = the names of the tests that started the program during the old-code run (null = not known).
//   A test that never starts the program tests nothing about it (assert 1 == 2, a crash in its own setup); dropped whether it passed or failed.
export function ruleTestsToDrop({ src, out, failed = new Set(), guard = false, runner = null, called = null }) {
  const all = (runner ? runner.testNames : testFuncNames)(src); const br = (runner ? runner.broken : brokenRuleTests)(out);
  if (br.whole) return { whole: true, drop: new Set(all), why: new Map(all.map((n) => [n, "broken"])) };
  const drop = new Set(); const why = new Map();
  for (const n of all) {
    if (br.names.has(n)) { drop.add(n); why.set(n, "broken"); continue; }
    if (called && !called.has(n)) { drop.add(n); why.set(n, "it never starts the program"); continue; }
    if (!guard && !failed.has(n)) { drop.add(n); why.set(n, "already passes on the old code"); }
  }
  return { whole: false, drop, why };
}

// AUDIT 2026-12-07: read the calls log the start helper wrote during ONE old-code run of ONE rule test file.
// null when the helper did not even load with logging on (the signal is unknown, nothing is dropped for it).
export function ruleCallsFrom(logText) {
  const t = String(logText || "");
  if (!/^LOADED /m.test(t)) return null;
  const s = new Set();
  for (const m of t.matchAll(/^CALL (.+)$/gm)) { const id = m[1].replace(/\r$/, ""); const nm = id.includes("::") ? id.split("::").pop().replace(/\[.*$/, "").trim() : id; s.add(nm); }
  return s;
}

// RULES1 coverage gate (2026-12-07). Real run 06:28, task 03: the answer said "Done" while only 1 of the 6 rules had a test (the model was too slow for the other 5 test calls),
// and the rule without a test was the one the code got wrong. Over the 7 real runs that had a rule plan, only 8 of 36 rules ever got a test; the one real "already passes on the old
// code" case (task 10, rule 1) was a weak test of a rule that was NOT already true. So "no test" never counts as "fine".
// A rule is CHECKED when its own test RAN at the end and passed (the caller lists only the rule numbers whose test file really ran), or when it is a guard rule
// ("keep ... working") and the project's own tests ran and pass. Every other rule is named, with the reason, and blocks "Done". Pure: no files, no model.
export function ruleCoverage({ rules = [], tested = [], testsRun = false, why = null } = {}) {
  const ran = new Set([...tested].map((x) => Number(x)));
  const out = { total: rules.length, tested: [], projectOnly: [], unchecked: [] };
  for (const r of rules) {
    const n = Number(r && r.n); const guard = !!(r && r.guard);
    if (ran.has(n)) out.tested.push(n);
    else if (guard && testsRun) out.projectOnly.push(n);
    else out.unchecked.push({ n, text: String((r && r.text) || ""), guard, why: String((why && (typeof why.get === "function" ? why.get(n) : why[n])) || (guard ? "noproject" : "")) });
  }
  return out;
}

// the reason codes the engine records when a rule ends without a test (agent.mjs writeRuleTests), in plain words
const RULE_WHY_TEXT = {
  time: "no time was left to write its test",
  cut: "the model's test reply was cut by the time limit",
  ran: "the model's test reply kept repeating itself and was stopped",
  none: "the model gave no usable test",
  vacuous: "its test already passed on the old code, so it proved nothing",
  nostart: "its test never started the program",
  broken: "its test was broken",
  reject: "its test did not keep to the fixed test header",
  refused: "its test file could not be written",
  exists: "a file with the name of its test was already there",
  notrun: "its test did not run at the end",
  noproject: "it only says to keep things working, and no test of the project could run",
};

// the reasons ruleTestsToDrop gives for the tests of ONE rule -> one code ("vacuous" first: it is the one that hides a missing feature)
export function ruleWhyFrom(values) {
  const v = [...(values || [])].map((x) => String(x));
  if (v.some((x) => /already passes/.test(x))) return "vacuous";
  if (v.some((x) => /never starts/.test(x))) return "nostart";
  return "broken";
}

function oneLine(t, n) { const s = String(t || "").replace(/\s+/g, " ").replace(/"/g, "'").trim(); return s.length > n ? s.slice(0, Math.max(1, n - 3)).trimEnd() + "..." : s; }

// the first bullet of the "not complete" answer: which rules nothing checked, and why. "" when every rule is checked.
export function uncheckedRulesText(cov, { max = 90 } = {}) {
  const u = cov && cov.unchecked ? cov.unchecked : [];
  if (!u.length) return "";
  const one = u.length === 1;
  const parts = u.map((x) => `rule ${x.n} ("${oneLine(x.text, max)}")${RULE_WHY_TEXT[x.why] ? ": " + RULE_WHY_TEXT[x.why] : ""}`);
  return `${u.length} of the ${cov.total} rules of the task ${one ? "has" : "have"} no test that ran and passed, so I could not check ${one ? "it" : "them"}: ${parts.join("; ")}. Please try ${one ? "it" : "them"} by hand.`;
}

// the sentence of the "Done" answer. "" when a rule is not checked (then there is no "Done").
export function checkedRulesText(cov) {
  if (!cov || !cov.total || cov.unchecked.length) return "";
  const own = cov.tested, proj = cov.projectOnly; const w = (a) => (a.length === 1 ? "rule" : "rules");
  return `All ${cov.total} rule${cov.total === 1 ? "" : "s"} of the task ${cov.total === 1 ? "is" : "are"} checked.${own.length ? ` Checked by a test of its own that passes: ${w(own)} ${own.join(", ")}.` : ""}${proj.length ? ` Checked only by the project's own tests: ${w(proj)} ${proj.join(", ")}.` : ""}`;
}
