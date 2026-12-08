// "Write tests for code that already exists" flow (2026-12-03). Own design.
// WHY: the normal path treats every task as "make code satisfy tests". When the task is the reverse
// ("write pytest tests for textutils.py, do not change textutils.py") the old path locked the model's own
// new tests as the spec and the debugger then edited the source to satisfy tests that invented a function.
// Here the source is the truth, the tests are the product, and plain code (not the model) checks:
//   1. every name the tests import really exists in the source,
//   2. the tests pass on the real source,
//   3. the tests FAIL on small automatic changes of the source (mutants), so they really check something.
// No model call in this file. Python only for now.

const WRITE_TESTS_RE = /\b(write|add|create|generate)\b[^.\n]{0,50}\b(unit ?tests?|pytest tests?|tests?)\b/i;
const OTHER_WORK_RE = /\b(fix|bug|implement|refactor|rename|feature|migrate|convert)\b/i;

export function testsOfExistingRoute(task, snap) {
  const no = (why) => ({ ok: false, why });
  try {
    const t = String(task || "");
    if (!snap || !snap.size) return no("project files unknown");
    if (!WRITE_TESTS_RE.test(t)) return no("task is not 'write tests'");
    if (OTHER_WORK_RE.test(t)) return no("task asks for other work too");
    const named = [...t.matchAll(/\b([\w./-]+\.py)\b/g)].map((m) => m[1].replace(/^\.\//, ""));
    const isTest = (f) => /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(f) || /(^|\/)tests?\//.test(f);
    const srcs = [...new Set(named.filter((f) => snap.has(f) && !isTest(f)))];
    if (srcs.length !== 1) return no(srcs.length ? "more than one source file named" : "no existing source file named");
    const src = srcs[0];
    const base = src.replace(/^.*\//, "").replace(/\.py$/, "");
    let testRel = named.find((f) => isTest(f) && !snap.has(f)) || `tests/test_${base}.py`;
    if (snap.has(testRel)) return no("the test file already exists");
    const module = src.replace(/\.py$/, "").replace(/\//g, ".");
    return { ok: true, src, testRel, module, base };
  } catch (e) { return no("route error " + e?.message); }
}

// names defined at the top level of a python source
export function topLevelNames(src) {
  const names = new Set();
  for (const m of String(src).matchAll(/^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/gm)) names.add(m[1]);
  for (const m of String(src).matchAll(/^([A-Za-z_]\w*)\s*(?::[^=\n]+)?=[^=]/gm)) names.add(m[1]);
  for (const m of String(src).matchAll(/^import\s+([\w, ]+)/gm)) for (const n of m[1].split(",")) names.add(n.trim().split(/\s+as\s+/).pop());
  for (const m of String(src).matchAll(/^from\s+[\w.]+\s+import\s+([^\n(]+)/gm)) for (const n of m[1].split(",")) names.add(n.trim().split(/\s+as\s+/).pop());
  return names;
}

// names the test file takes from the module that do not exist there
export function missingNames(testSrc, moduleName, srcText) {
  const have = topLevelNames(srcText);
  const bad = new Set();
  const esc = moduleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const m of String(testSrc).matchAll(new RegExp(`^\\s*from\\s+${esc}\\s+import\\s+(\\([^)]*\\)|[^\\n]+)`, "gm"))) {
    const list = m[1].replace(/[()]/g, "").split(",").map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    for (const n of list) if (n !== "*" && !have.has(n)) bad.add(n);
  }
  const alias = [...String(testSrc).matchAll(new RegExp(`^\\s*import\\s+${esc}(?:\\s+as\\s+(\\w+))?\\s*$`, "gm"))].map((m) => m[1] || moduleName);
  for (const a of alias) for (const m of String(testSrc).matchAll(new RegExp(`\\b${a.replace(/\./g, "\\.")}\\.([A-Za-z_]\\w*)`, "g"))) if (!have.has(m[1])) bad.add(m[1]);
  return [...bad];
}

// does the reply look like code, not talk? ("The file does not exist" was once written into tests/__init__.py)
export function looksLikePython(text) {
  const s = String(text || "").trim();
  if (!s) return false;
  return /^(import |from |def |class |@|#|"""|'''|[A-Za-z_]\w*\s*=)/m.test(s) && !/^(the |i |here|sure|this )/i.test(s);
}

// is position idx of one code line inside a string literal? Quotes are counted; an escaped quote does not count. Pure function.
export function inStringAt(code, idx) {
  let q = "";
  for (let i = 0; i < idx && i < code.length; i++) {
    const c = code[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = ""; }
    else if (c === '"' || c === "'") q = c;
  }
  return !!q;
}

// automatic small changes of the source ("mutants"). Docstrings, comments and text strings are left alone.
export function makeMutants(src, max = 14) {
  const lines = String(src).split("\n");
  const out = [];
  let inDoc = false;
  const ops = [[" <= ", " < "], [" >= ", " > "], [" < ", " <= "], [" > ", " >= "], [" == ", " != "], [" != ", " == "], [" + ", " - "], [" - ", " + "], [" and ", " or "], [" or ", " and "]];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    const q = (L.match(/"""|'''/g) || []).length;
    const wasDoc = inDoc;
    if (q % 2 === 1) inDoc = !inDoc;
    if (wasDoc || q > 0 || /^\s*#/.test(L) || /^\s*(async\s+)?(def|class|import|from)\b/.test(L)) continue;
    // AUDIT 2026-12-07: the old "inside a string" test (/["'][^"']*$/) was true for ANY code after a string (x = "a" + 1 lost its "+" mutant),
    // and numbers were never checked at all: "[^a-z0-9]" in a regex became "[^a-z0-10]", a change no reasonable test is asked to notice
    // (task 07: the correct reference tests missed it). Quotes are now counted, for operators and for numbers.
    let hashAt = -1; for (let k = 0; k < L.length; k++) if (L[k] === "#" && !inStringAt(L, k)) { hashAt = k; break; }
    const code = hashAt >= 0 ? L.slice(0, hashAt) : L;
    for (const [a, b] of ops) {
      let k = code.indexOf(a);
      while (k >= 0 && inStringAt(code, k)) k = code.indexOf(a, k + 1);
      if (k >= 0) out.push({ line: i + 1, what: `${a.trim()} -> ${b.trim()}`, text: [...lines.slice(0, i), L.slice(0, k) + b + L.slice(k + a.length), ...lines.slice(i + 1)].join("\n") });
    }
    for (const m of code.matchAll(/(?<![\w."'])(\d+)(?![\w"'])/g)) {
      if (inStringAt(code, m.index)) continue;
      const n = Number(m[1]);
      const rep = String(n + 1);
      out.push({ line: i + 1, what: `${m[1]} -> ${rep}`, text: [...lines.slice(0, i), L.slice(0, m.index) + rep + L.slice(m.index + m[1].length), ...lines.slice(i + 1)].join("\n") });
    }
  }
  if (out.length <= max) return out;
  const step = out.length / max, pick = [];
  for (let i = 0; i < max; i++) pick.push(out[Math.floor(i * step)]);
  return pick;
}

// AUDIT 2026-12-07: without pytest installed, every round failed ("import pytest" is not a real import, then "No module named pytest" was
// blamed on the tests). Then the tests are written as unittest.TestCase classes: Python runs them without pytest, and pytest runs them too.
export function testsOfExistingRules(style = "pytest") {
  const ut = style === "unittest";
  return (ut ? "You write a unittest test file (pytest is not installed; pytest can still run these tests later) for a Python module that ALREADY EXISTS. Reply with ONLY the raw test file: no markdown fences, no explanation. Start with the imports.\n"
    : "You write a pytest test file for a Python module that ALREADY EXISTS. Reply with ONLY the raw test file: no markdown fences, no explanation. Start with the imports.\n") +
  "Rules:\n- The source code is CORRECT. A test that fails on it is a wrong test. Never ask for the source to change.\n" +
  "- Import ONLY names from the list 'REAL NAMES' you are given. Never invent a function, class or argument.\n" +
  (ut ? "- Use import unittest and test methods inside unittest.TestCase classes, with self.assertEqual and self.assertRaises. Never import pytest.\n" : "") +
  (ut ? "- Test each public function: normal cases, then the edge cases its docstring describes (empty input, errors with self.assertRaises, limits).\n"
    : "- Test each public function: normal cases, then the edge cases its docstring describes (empty input, errors with pytest.raises, limits).\n") +
  "- BOUNDARIES: for every comparison in the code (<, <=, >, >=, ==) write one test exactly ON the boundary and one just either side. For every number in the code (a limit, a factor, a unit size) write a test whose result would change if that number were off by one.\n" +
  "- Write each expected value by working it out by hand from the docstring and the code. No loops, no re-using the function under test to compute the answer.\n" +
  "- One simple assert per idea. Keep tests independent.";
}
export const TESTS_OF_EXISTING_RULES = testsOfExistingRules("pytest");

export function testsOfExistingPrompt({ task, src, srcText, module, names, testRel, prevTest = "", problems = "" }) {
  let u = `Task: ${task}\n\nSource file ${src} (import it as module "${module}"):\n${srcText}\n\nREAL NAMES you may import: ${[...names].join(", ")}\n\nWrite ${testRel}.`;
  if (prevTest && problems) u += `\n\nYour previous version of ${testRel}:\n${prevTest}\n\nProblems found by running it (fix ALL of them; keep everything that already works):\n${problems}`;
  // TOE3 (2026-12-08 real run, task 07): with no earlier test file, the note about a bad reply was never sent, so the model got the SAME request 4 times
  // and gave the same short non-test reply 4 times. The note is now always sent.
  else if (problems) u += `\n\nYOUR LAST REPLY WAS NOT USABLE: ${problems}\nReply with the complete raw test file ${testRel} only. The first line must be an import line.`;
  return u;
}

// CUT-OFF REPLY (2026-12-04, real run: task 07 asked 4 times, every reply hit the 4096-token limit, the syntax gate failed 4 times, 10 minutes, no file).
// When the model call ended because of the length limit, the last test function is unfinished. Drop it and keep the complete ones, so the next check
// has a valid file to run. Returns the shortened text, or "" when fewer than 1 complete test is left. Pure function.
// AUDIT 2026-12-07: tests written as METHODS of one class lost everything (the last top-level block is the class itself: 4 runs ended
// "no complete test was left" / "reply was not Python"). Now the last function or method that was started (at any indentation) is dropped.
export function trimCutTail(text) {
  const lines = String(text || "").split("\n");
  let last = -1;
  for (let i = lines.length - 1; i >= 0; i--) { if (/^\s*(async\s+def|def|class)\s/.test(lines[i])) { last = i; break; } }
  if (last < 0) return "";
  let start = last;
  while (start > 0 && /^\s*@/.test(lines[start - 1])) start--; // keep a decorator with its function
  let kept = lines.slice(0, start).join("\n").replace(/\s+$/, "") + "\n";
  // a class whose last line is now its own header (no method left) is dropped too
  if (/^class\s[^\n]*:\s*\n?$/m.test(kept.split("\n").filter((l) => l.trim()).slice(-1)[0] || "")) kept = kept.replace(/\n?class\s[^\n]*:\s*\n?$/, "\n");
  return /^\s*(async\s+)?def\s+test_/m.test(kept) ? kept : "";
}

// AUDIT 2026-12-07: remove test functions or test METHODS by name (any indentation), with their decorators and body. Pure function.
export function dropTestsByName(src, names) {
  const want = names instanceof Set ? names : new Set(names || []);
  const lines = String(src || "").split("\n"); const out = []; const dropped = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:async\s+)?def\s+(test\w*)\s*\(/.exec(lines[i]);
    if (m && want.has(m[2])) {
      const ind = m[1].length;
      while (out.length && /^\s*@/.test(out[out.length - 1]) && (out[out.length - 1].match(/^\s*/)[0].length === ind)) out.pop();
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || lines[j].match(/^\s*/)[0].length > ind)) j++;
      dropped.push(m[2]); i = j - 1; continue;
    }
    out.push(lines[i]);
  }
  return { src: out.join("\n"), dropped };
}

// the test function or method that holds a given line (1-based), "" if none
// AUDIT 2026-12-07: the nearest test ABOVE the line is not enough (an error in a helper or a top-level line after a test named that test).
// The nearest def or class above must be a test, and every line between must be inside its body.
export function testNameAtLine(src, line) {
  const lines = String(src || "").split("\n");
  if (!(line >= 1)) return "";
  const at = Math.min(lines.length, line) - 1;
  const ind = (s) => s.match(/^\s*/)[0].length;
  for (let i = at; i >= 0; i--) {
    const m = /^(\s*)(?:async\s+)?(def|class)\s+(\w+)/.exec(lines[i]);
    if (!m) continue;
    if (m[2] !== "def" || !/^test/.test(m[3])) return "";
    for (let j = i + 1; j <= at; j++) if (lines[j].trim() && ind(lines[j]) <= m[1].length) return "";
    return m[3];
  }
  return "";
}
// the line number in a py_compile / SyntaxError message, 0 if none
export function syntaxErrorLine(msg) {
  const all = [...String(msg || "").matchAll(/line (\d+)/g)];
  return all.length ? Number(all[all.length - 1][1]) : 0;
}

// names of the tests that FAILED or had an ERROR in a pytest (-q) or unittest run ("FAILED tests/t.py::Cls::test_a - ...",
// "ERROR tests/t.py::test_b - fixture ...", "FAIL: test_c (tests.t.Cls.test_c)"). A collection error names no test. Pure function.
export function failingTests(out) {
  const s = String(out || ""); const names = new Set();
  for (const m of s.matchAll(/^(?:FAILED|ERROR)\s+[^\s:]+(?:::\w+)*?::(test\w*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/^(?:FAIL|ERROR):\s+(test\w*)\s+\(/gm)) names.add(m[1]);
  return names;
}

// ADD MODE (audit 2026-12-07, task 07 runs): after round 1 the model had to write the WHOLE file again plus its new tests. The reply hit the
// length limit, and the new tests (written last) were the part that was cut off, every round. Now later rounds ask only for the NEW tests and
// this adds them to the kept file: new import lines go after the last import, a test whose name is taken gets a new name (an exact copy is
// skipped), a helper or fixture whose name exists is skipped, prose and main blocks are dropped. When the reply is really a whole file (half
// or more of the kept tests appear again) it returns { full: true, src: reply }. Returns { src, added, skipped, full }. Pure function.
export function mergeNewTests(base, add) {
  const B = String(base || "").replace(/\r/g, "").replace(/\s+$/, ""); const A = String(add || "").replace(/\r/g, "");
  const isImp = (l) => /^(import\s+\S|from\s+\S+\s+import\s)/.test(l);
  const paren = (l) => (l.match(/\(/g) || []).length - (l.match(/\)/g) || []).length;
  const split = (lines) => { const imps = []; const rest = []; let lastEnd = -1;
    for (let i = 0; i < lines.length; i++) {
      if (!isImp(lines[i])) { rest.push(lines[i]); continue; }
      let st = lines[i], d = paren(lines[i]);
      while ((d > 0 || /\\$/.test(st)) && i + 1 < lines.length) { i++; st += "\n" + lines[i]; d += paren(lines[i]); }
      imps.push(st); lastEnd = i;
    }
    return { imps, rest, lastEnd }; };
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const baseLines = B.split("\n"); const bS = split(baseLines); const aS = split(A.split("\n"));
  const baseTests = new Map(); // name -> its text (top-level functions only; methods only by name)
  const used = new Set();
  for (const l of baseLines) { const m = /^\s*(?:async\s+)?def\s+(\w+)\s*\(|^class\s+(\w+)|^([A-Za-z_]\w*)\s*(?::[^=\n]+)?=[^=]/.exec(l); if (m) used.add(m[1] || m[2] || m[3]); }
  { let cur = null, buf = []; const flush = () => { if (cur) baseTests.set(cur, norm(buf.join("\n"))); cur = null; buf = []; };
    for (const l of baseLines) { const m = /^(?:async\s+)?def\s+(test\w*)\s*\(/.exec(l); if (m) { flush(); cur = m[1]; buf = [l]; } else if (cur && (/^\s/.test(l) || !l.trim())) buf.push(l); else flush(); } flush(); }
  const baseTestNames = new Set(); for (const l of baseLines) { const m = /^\s*(?:async\s+)?def\s+(test\w*)\s*\(/.exec(l); if (m) baseTestNames.add(m[1]); }
  // the reply as top-level blocks; decorators and comments stay with the block that follows them
  const blocks = []; let cur = null;
  for (const l of aS.rest) {
    const top = /^\S/.test(l) && !/^[)\]}]/.test(l);
    if (!top) { if (cur) cur.lines.push(l); continue; }
    const pre = /^[@#]/.test(l);
    if (cur && cur.head) { cur.lines.push(l); if (!pre) cur.head = false; }
    else { cur = { lines: [l], head: pre }; blocks.push(cur); }
  }
  const CODE = /^(?:async\s+def\s|def\s|class\s|[A-Za-z_][\w.]*\s*(?::[^=\n]+)?=[^=]|[A-Za-z_][\w.]*\()/;
  let seen = 0, dup = 0; const keep = []; const added = []; const skipped = [];
  const fresh = (n) => { let k = 2; while (used.has(`${n}_${k}`)) k++; used.add(`${n}_${k}`); return `${n}_${k}`; };
  for (const b of blocks) {
    let text = b.lines.join("\n").replace(/\s+$/, "");
    // the block's own first line: its def or class, else its first top-level line that is not a decorator, comment or closing bracket
    const tl = text.split("\n");
    const first = tl.find((x) => /^(?:async\s+)?def\s|^class\s/.test(x)) || tl.find((x) => x.trim() && /^\S/.test(x) && !/^[@#)\]}]/.test(x)) || "";
    if (!CODE.test(first) || /^if\s/.test(first)) continue; // prose, a main block, a stray line
    const dm = /^(?:async\s+)?def\s+(\w+)\s*\(/.exec(first), cm = /^class\s+(\w+)/.exec(first), am = /^([A-Za-z_]\w*)\s*(?::[^=\n]+)?=[^=]/.exec(first);
    if (dm && /^test/.test(dm[1])) {
      seen++;
      if (baseTestNames.has(dm[1])) { dup++; if (baseTests.get(dm[1]) === norm(text.slice(Math.max(0, text.search(/^(?:async\s+)?def\s/m))))) { skipped.push(dm[1]); continue; }
        const nn = fresh(dm[1]); text = text.replace(new RegExp(`^((?:async\\s+)?def\\s+)${dm[1]}\\b`, "m"), `$1${nn}`); added.push(nn); }
      else { used.add(dm[1]); added.push(dm[1]); }
      keep.push(text); continue;
    }
    if (cm) {
      if (used.has(cm[1])) text = text.replace(new RegExp(`^class\\s+${cm[1]}\\b`, "m"), `class ${fresh(cm[1])}`); else used.add(cm[1]);
      const meths = [...text.matchAll(/^(\s+(?:async\s+)?def\s+)(test\w*)(\s*\()/gm)];
      if (!meths.length) { skipped.push(cm[1]); continue; }
      for (const mm of meths) { seen++; let n = mm[2]; if (baseTestNames.has(n) || added.includes(n)) { if (baseTestNames.has(n)) dup++; n = fresh(n); text = text.replace(mm[0], mm[1] + n + mm[3]); } else used.add(n); added.push(n); }
      keep.push(text); continue;
    }
    const nm = dm ? dm[1] : am ? am[1] : "";
    if (nm && used.has(nm)) { skipped.push(nm); continue; }
    if (nm) used.add(nm);
    keep.push(text);
  }
  if (seen >= 2 && dup >= Math.max(2, Math.ceil(baseTestNames.size / 2))) return { src: A, added: [], skipped: [], full: true };
  const newImps = []; const have = new Set(bS.imps.map(norm));
  for (const st of aS.imps) if (!have.has(norm(st))) { have.add(norm(st)); newImps.push(st); }
  let lines = baseLines.slice();
  if (newImps.length) lines = bS.lastEnd >= 0 ? [...lines.slice(0, bS.lastEnd + 1), ...newImps, ...lines.slice(bS.lastEnd + 1)] : [...newImps, "", ...lines];
  const src = lines.join("\n").replace(/\s+$/, "") + (keep.length ? "\n\n\n" + keep.join("\n\n\n") : "") + "\n";
  return { src, added, skipped, full: false };
}

export function testsToAddRules(style = "pytest") {
  const ut = style === "unittest";
  return `You ADD tests to a ${ut ? "unittest" : "pytest"} test file that already passes on the real code. Reply with ONLY the NEW tests as raw Python: no markdown fences, no explanation, do NOT repeat the existing tests. Put any import line a new test needs at the top of your reply.\n` +
    "Rules:\n- The source code is CORRECT. Never ask for the source to change.\n- Import ONLY names from the list 'REAL NAMES'.\n" +
    (ut ? "- Put the new test methods in ONE new unittest.TestCase class with a new name. Never import pytest.\n" : "") +
    "- Each new test must PASS on the real code and FAIL when one listed change is made: test exactly ON the changed boundary, or with a value whose result depends on the changed number.\n" +
    "- Work out each expected value by hand from the docstring and the code. One simple assert per idea. Give every new test a new name.";
}
export function testsToAddPrompt({ task, src, srcText, module, names, testRel, current, survivors = [], removed = [], note = "" }) {
  const srcLines = String(srcText || "").split("\n");
  let u = `Task: ${task}\n\nSource file ${src} (import it as module "${module}"):\n${srcText}\n\nREAL NAMES you may import: ${[...names].join(", ")}\n\n` +
    `The current ${testRel} PASSES on the real code:\n${current}\n\n`;
  if (survivors.length) u += `But it does NOT notice these small changes to ${src}:\n` + survivors.slice(0, 6).map((m) => `- line ${m.line}: "${String(srcLines[m.line - 1] || "").trim()}" changed (${m.what})`).join("\n") + "\n\n";
  if (removed.length) u += `These tests were removed because they failed on the real code (their expected value was wrong): ${removed.join(", ")}. If you write one again, work out the value by hand.\n\n`;
  if (note) u += note + "\n\n";
  u += `Write ONLY the new tests to add to ${testRel}: at least one for each change above. Do not repeat the existing tests.`;
  return u;
}
