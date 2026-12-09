// RULES1, language plug-ins (2026-12-07).
// The rule tests only talk to the program through its command line, like a user. So two small pieces plug in, and they are independent:
//   1. the LANGUAGE of the project: how to start the program (go run ., cargo run -q --, node x.js, java X.java ...), which file is the entry,
//      and a "probe" that proves the program can start at all before any test is written;
//   2. the RUNNER that runs the rule tests: "py" (pytest) or "node" (the built-in node:test, nothing to install). A Go, Rust or Java project
//      is tested by whichever runner the machine has, because a rule test only needs to start a process and compare its output.
// Adding a language = one entry in LANGS. Adding a runner = one entry in RUNNERS. Nothing else in the engine knows about languages.
import { execFileSync } from "node:child_process";
import {
  LEANG_SYSTEM_RULE, ruleEntry, ruleHeader, testFuncNames, brokenRuleTests, pyHelperLines, repairPyRuleBody, salvagePyRuleReply,
} from "./leanrules.mjs";
import { failedTestNames, dropTestFunctions } from "./leangeneral.mjs";
import { EXTRA_LANGS, jvmPlan, customPlan } from "./leanbuild.mjs";

const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92);

// ---------- what is installed on this machine (cached; injected in tests) ----------
const _tv = new Map();
export function toolVersion(bin) {
  if (_tv.has(bin)) return _tv.get(bin);
  const arg = bin === "go" || bin === "zig" ? ["version"] : bin === "java" ? ["-version"] : bin === "lua" || bin === "luajit" ? ["-v"] : ["--version"];
  let v = null;
  try {
    const out = execFileSync(bin, arg, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 8000, windowsHide: true });
    v = String(out || "").trim().split(/\r?\n/)[0] || "yes";
  } catch (e) {
    const t = String((e && (e.stderr || e.stdout)) || "").trim();
    // java prints its version on stderr and some builds return a non-zero code
    v = e && e.code !== "ENOENT" && /\d/.test(t) ? t.split(/\r?\n/)[0] : null;
  }
  _tv.set(bin, v);
  return v;
}
export function majorOf(v) { const m = /(\d+)(?:\.(\d+))?/.exec(String(v || "")); return m ? { major: +m[1], minor: +(m[2] || 0) } : { major: 0, minor: 0 }; }

// ---------- reading the task: does it describe a program with output? ----------
// A task about a library (functions only) gives no command line to test; then no rule tests are made (the old checks stay in charge).
export function taskDescribesProgram(task, entry = "") {
  const s = String(task || ""); const base = String(entry || "").split("/").pop();
  if (base && s.includes(base)) return true;
  if (/\b(python3?|node(?:js)?|tsx|ts-node|go run|cargo run|dotnet run|java|ruby|php|perl|lua|Rscript|julia|bash|deno run|dart run|swift run|zig build run|stack run|cabal run|mvn|gradle|make|cmake)\s+[\w./-]+/i.test(s) || /(?:^|[\s(`])\.\/\w[\w./-]*/.test(s)) return true;
  return /\b(prints?|printed|output|stdout|stderr|exit(?:s|ing)?\s+(?:code|with)|command[- ]line|cli|usage|--[a-z][\w-]*)\b/i.test(s);
}

const clean = (p) => String(p || "").split(BS).join("/").replace(/^\.\//, "");
const byExt = (names, re) => names.filter((f) => re.test(f));
const firstOf = (names, cands) => cands.find((c) => names.includes(c)) || null;
function jsonOf(text) { try { return JSON.parse(String(text || "")); } catch { return null; } }

// ---------- LANGUAGES ----------
// Each: id, label, ext (for guessing the language from the code files), cmd (a pattern for "how do I run it" in the task text),
//       plan({task, names, manifests, have}) -> { ok, entry?, start?, why? }
//       start = { argv: [launcher words], entry: "file the launcher gets, or null", display: "what the prompt shows", timeoutMs, python?: true }
export const LANGS = [
  {
    id: "python", label: "Python", ext: /\.py$/i, cmd: /\bpython3?\s+(?:-B\s+)?([\w./-]+\.py)\b/i, needs: ["python"],
    plan({ task, names }) {
      const entry = ruleEntry(task, names);
      return { ok: true, entry, start: { argv: null, python: true, entry, display: `python ${entry}`, timeoutMs: 30000 } };
    },
  },
  {
    id: "javascript", label: "JavaScript", ext: /\.(?:js|mjs|cjs)$/i, cmd: /\bnode(?:js)?\s+(?:--[\w-]+\s+)*([\w./-]+\.(?:c|m)?js)\b/i, needs: ["node"],
    plan({ task, names, manifests, have, hint }) {
      const pkg = jsonOf(manifests["package.json"]);
      let entry = hint || null;
      if (!entry && pkg) {
        const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin && typeof pkg.bin === "object" ? Object.values(pkg.bin)[0] : null;
        for (const c of [bin, pkg.main, /node\s+([\w./-]+\.(?:c|m)?js)/.exec(String(pkg.scripts && pkg.scripts.start || ""))?.[1]]) { if (c && names.includes(clean(c))) { entry = clean(c); break; } }
      }
      if (!entry) entry = firstOf(names, ["index.js", "main.js", "cli.js", "app.js", "src/index.js", "src/main.js", "src/cli.js", "index.mjs", "main.mjs", "cli.mjs"]);
      if (!entry) { const top = byExt(names, /^[^/]+\.(?:c|m)?js$/); if (top.length === 1) entry = top[0]; }
      if (!entry) return { ok: false, why: "cannot tell which JavaScript file starts the program" };
      return { ok: true, entry, start: { argv: ["node"], entry, display: `node ${entry}`, timeoutMs: 30000 } };
    },
  },
  {
    id: "typescript", label: "TypeScript", ext: /\.(?:ts|mts|cts)$/i, cmd: /\b(?:tsx|ts-node|npx tsx|node(?:\s+--[\w-]+)*)\s+([\w./-]+\.(?:m|c)?ts)\b/i, needs: ["node"],
    plan({ task, names, manifests, have, hint }) {
      const pkg = jsonOf(manifests["package.json"]);
      let entry = hint || null;
      if (!entry && pkg) {
        const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin && typeof pkg.bin === "object" ? Object.values(pkg.bin)[0] : null;
        for (const c of [bin, pkg.main, /(?:tsx|ts-node)\s+([\w./-]+\.(?:m|c)?ts)/.exec(String(pkg.scripts && pkg.scripts.start || ""))?.[1]]) { if (c && names.includes(clean(c))) { entry = clean(c); break; } }
      }
      if (!entry) entry = firstOf(names, ["index.ts", "main.ts", "cli.ts", "app.ts", "src/index.ts", "src/main.ts", "src/cli.ts"]);
      if (!entry) { const top = byExt(names, /^[^/]+\.(?:m|c)?ts$/).filter((f) => !/\.d\.ts$/.test(f)); if (top.length === 1) entry = top[0]; }
      if (!entry) return { ok: false, why: "cannot tell which TypeScript file starts the program" };
      const nv = majorOf(have("node"));
      let argv = null;
      if (nv.major > 22 || (nv.major === 22 && nv.minor >= 6)) argv = ["node", "--experimental-strip-types"];
      else if (have("tsx")) argv = ["tsx"];
      if (!argv) return { ok: false, why: "TypeScript needs Node 22.6 or newer (or tsx) to start the program without a build step" };
      return { ok: true, entry, start: { argv, entry, display: `${argv.join(" ")} ${entry}`, timeoutMs: 40000 } };
    },
  },
  {
    id: "go", label: "Go", ext: /\.go$/i, cmd: /\bgo run\s+([\w./-]+)/i, needs: ["go"],
    plan({ task, names, manifests }) {
      const m = /\bgo run\s+([\w./-]+)/i.exec(String(task || ""));
      let target = m ? m[1] : null;
      if (!target) {
        if (names.includes("main.go") || manifests["go.mod"]) target = names.includes("main.go") ? "." : null;
        if (!target) { const cmds = names.filter((f) => /^cmd\/[^/]+\/main\.go$/.test(f)); if (cmds.length === 1) target = "./" + cmds[0].replace(/\/main\.go$/, ""); }
      }
      if (!target) return { ok: false, why: "cannot tell which Go package is the program (no main.go at the top and no 'go run ...' in the task)" };
      return { ok: true, entry: target, start: { argv: ["go", "run", target], entry: null, display: `go run ${target}`, timeoutMs: 120000 } };
    },
  },
  {
    id: "rust", label: "Rust", ext: /\.rs$/i, cmd: /\bcargo run\b/i, needs: ["cargo"],
    plan({ manifests }) {
      if (!manifests["Cargo.toml"]) return { ok: false, why: "no Cargo.toml" };
      return { ok: true, entry: "Cargo.toml", start: { argv: ["cargo", "run", "-q", "--"], entry: null, display: "cargo run -q --", timeoutMs: 180000 } };
    },
  },
  {
    id: "java", label: "Java", ext: /\.java$/i, cmd: /\bjava\s+(?:-[\w.=:-]+\s+)*([\w./-]+\.java)\b/i, needs: ["java"],
    plan: (ctx) => jvmPlan(ctx),
  },
  {
    id: "csharp", label: "C#", ext: /\.cs$/i, cmd: /\bdotnet run\b/i, needs: ["dotnet"],
    plan({ manifests }) {
      const cs = Object.keys(manifests).filter((f) => /\.csproj$/i.test(f)).sort((a, b) => a.length - b.length);
      if (!cs.length) return { ok: false, why: "no .csproj file" };
      const dir = cs[0].includes("/") ? cs[0].replace(/\/[^/]+$/, "") : ".";
      return { ok: true, entry: cs[0], start: { argv: ["dotnet", "run", "--project", dir, "--nologo", "--"], entry: null, display: `dotnet run --project ${dir} --`, timeoutMs: 180000 } };
    },
  },
  {
    id: "ruby", label: "Ruby", ext: /\.rb$/i, cmd: /\bruby\s+([\w./-]+\.rb)\b/i, needs: ["ruby"],
    plan({ names, hint }) {
      let entry = hint || firstOf(names, ["main.rb", "app.rb", "cli.rb", "bin/main.rb"]);
      if (!entry) { const top = byExt(names, /^[^/]+\.rb$/); if (top.length === 1) entry = top[0]; }
      if (!entry) return { ok: false, why: "cannot tell which Ruby file starts the program" };
      return { ok: true, entry, start: { argv: ["ruby"], entry, display: `ruby ${entry}`, timeoutMs: 30000 } };
    },
  },
  {
    id: "php", label: "PHP", ext: /\.php$/i, cmd: /\bphp\s+([\w./-]+\.php)\b/i, needs: ["php"],
    plan({ names, hint }) {
      let entry = hint || firstOf(names, ["index.php", "main.php", "cli.php", "app.php"]);
      if (!entry) { const top = byExt(names, /^[^/]+\.php$/); if (top.length === 1) entry = top[0]; }
      if (!entry) return { ok: false, why: "cannot tell which PHP file starts the program" };
      return { ok: true, entry, start: { argv: ["php"], entry, display: `php ${entry}`, timeoutMs: 30000 } };
    },
  },
];
LANGS.push(...EXTRA_LANGS);

// which language is this project? The task's own "how to run" line wins; else the most code files by extension.
export function guessLanguage(task, names) {
  const t = String(task || "");
  for (const L of LANGS) { const m = L.cmd.exec(t); if (m) return { lang: L, hint: m[1] && /\.\w+$/.test(m[1]) ? clean(m[1]) : null, from: "task" }; }
  const code = names.filter((f) => !/(^|\/)(?:tests?|__tests__)\//.test(f) && !/(^|\/)test_|[._]test\.|\.spec\./.test(f));
  let best = null, bn = 0;
  for (const L of LANGS) { const n = code.filter((f) => L.ext.test(f)).length; if (n > bn) { bn = n; best = L; } }
  return best ? { lang: best, hint: null, from: "files" } : null;
}

// ---------- RUNNERS: who runs the rule tests ----------
const PY_FORBID = /def\s+run_cli|python3?\s+-c\b|["']-c["']/;
const JS_FORBID = new RegExp([
  "^(?:function|const|let|var)\\s+runCli\\b", "^const\\s*\\{\\s*test\\s*\\}", "^const\\s+(?:assert|fs|os|path|ROOT|START|ENTRY|spawnSync)\\b",
  "require\\(\\s*['\"](?:node:)?child_process['\"]", "^\\s*import\\s", "require\\(\\s*['\"]\\.\\.?/", "\\bnode\\s+-e\\b",
].join("|"), "m");

function pyStartHeader(start) {
  const t = Math.round((start.timeoutMs || 30000) / 1000);
  const lines = [
    "import os, sys, subprocess", "from pathlib import Path", "ROOT = Path(__file__).resolve().parent.parent",
    "START = [str(t).replace('{ROOT}', str(ROOT)) for t in " + JSON.stringify(start.argv) + "]", "ENTRY = " + JSON.stringify(start.entry),
    ...pyHelperLines("    cmd = list(START) + ([str(ROOT / ENTRY)] if ENTRY else []) + _eta_cmd(args)" + NL +
      `    return subprocess.run(cmd, cwd=str(cwd or _eta_cwd()), env=e, input=data, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout or ${t})`, "ENTRY or (START[-1] if START else '')"),
    "", "",
  ];
  return lines.join(NL);
}

// AUDIT 2026-12-07: runCli is tolerant (runCli('a', 'b'), runCli(['a', 'b']), runCli(['a'], { env })), and while the engine checks the tests on the
// old code (.eta/rulecalls.on exists) it notes which test started the program (test() is wrapped to know the current test's name).
function nodeHeader(start) {
  return [
    "const { test: _etaTest } = require('node:test');",
    "const assert = require('node:assert/strict');",
    "const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');",
    "const { spawnSync } = require('node:child_process');",
    "const ROOT = path.resolve(__dirname, '..');",
    "const START = " + JSON.stringify(start.argv) + ".map((t) => t.split('{ROOT}').join(ROOT)); const ENTRY = " + JSON.stringify(start.entry) + ";",
    "const _ETA_ON = fs.existsSync(path.join(ROOT, '.eta', 'rulecalls.on'));",
    "function _etaNote(w) { if (_ETA_ON) { try { fs.appendFileSync(path.join(ROOT, '.eta', 'rulecalls.log'), w + '\\n'); } catch {} } }",
    "_etaNote('LOADED ' + path.basename(__filename));",
    "let _etaCur = '';",
    "function test(name, ...rest) { const fn = rest.pop(); if (typeof fn !== 'function') return _etaTest(name, ...rest, fn); return _etaTest(name, ...rest, function (...a) { _etaCur = String(name); return fn.apply(this, a); }); }",
    "test.skip = _etaTest.skip; test.todo = _etaTest.todo; const it = test;",
    "function runCli(...a) {",
    "  let opts = {}; const last = a[a.length - 1]; if (a.length && last && typeof last === 'object' && !Array.isArray(last)) opts = a.pop();",
    "  _etaNote('CALL ' + _etaCur);",
    "  const cmd = [...START, ...(ENTRY ? [path.join(ROOT, ENTRY)] : []), ...a.flat(Infinity).map(String)];",
    `  const r = spawnSync(cmd[0], cmd.slice(1), { cwd: opts.cwd || ROOT, env: { ...process.env, NODE_NO_WARNINGS: '1', ...(opts.env || {}) }, input: opts.stdin !== undefined ? opts.stdin : opts.input, encoding: 'utf8', timeout: ${start.timeoutMs || 30000} });`,
    "  const stdout = r.stdout || '', stderr = r.stderr || '';",
    "  const lines = stdout.split(/\\r?\\n/); if (lines.length && lines[lines.length - 1] === '') lines.pop();",
    "  return { code: r.status, stdout, stderr, lines, error: r.error };",
    "}",
    "", "",
  ].join(NL);
}

// AUDIT 2026-12-07: plain-code repair of a model's node rule test (it used to be thrown away whole):
// its own runCli is renamed, and top-level lines that re-declare a header name, use ESM import, or require child_process or project code are removed.
// Whatever then still breaks shows up in the old-code run (ReferenceError = broken test, never started the program = dropped).
export function repairNodeRuleBody(body) {
  const notes = []; let renamed = 0; const removed = [];
  const out = [];
  for (const l of String(body || "").split(/\r?\n/)) {
    if (/^(?:async\s+)?function\s+runCli\b/.test(l)) { renamed++; out.push(l.replace(/function\s+runCli\b/, "function _modelRunCli")); continue; }
    if (/^(?:const|let|var)\s+runCli\b/.test(l)) { renamed++; out.push(l.replace(/^(const|let|var)\s+runCli\b/, "$1 _modelRunCli")); continue; }
    if (/^(?:const|let|var)\s+(?:\{[^}]*\}|assert|fs|os|path|ROOT|START|ENTRY|spawnSync|test|it)\s*=/.test(l) && /;\s*$|\)\s*$/.test(l) && (/require\(|^\S+\s+(?:ROOT|START|ENTRY)\s*=/.test(l))) { removed.push(l.trim().substring(0, 60)); continue; }
    if (/^import\s/.test(l)) { removed.push(l.trim().substring(0, 60)); continue; }
    if (/^\S.*require\(\s*['"](?:(?:node:)?child_process|\.\.?\/)/.test(l)) { removed.push(l.trim().substring(0, 60)); continue; }
    out.push(l);
  }
  if (renamed) notes.push(`renamed ${renamed} own definition${renamed === 1 ? "" : "s"} of runCli (the engine's helper is used)`);
  if (removed.length) notes.push(`removed ${removed.length} top-level line${removed.length === 1 ? "" : "s"} the header already has or that the rules forbid (${removed.join(" | ")})`);
  return { body: out.join(NL), notes };
}
// a cut reply: keep the complete top-level test blocks (up to the last line that closes one)
export function salvageNodeRuleReply(partial) {
  const s = String(partial || "");
  const m = /^=== FILE:[^\n]*===[ \t]*\r?$/m.exec(s); if (!m) return "";
  let body = s.slice(m.index + m[0].length).replace(/^\r?\n/, "");
  const end = body.indexOf("=== END ==="); if (end >= 0) return body.slice(0, end);
  const lines = body.split(/\r?\n/); let last = -1;
  for (let i = 0; i < lines.length; i++) if (/^\}\s*\)\s*;?\s*$/.test(lines[i])) last = i;
  if (last < 0) return "";
  const kept = lines.slice(0, last + 1).join(NL) + NL;
  return nodeTestNames(kept).length ? kept : "";
}

export const LEANG_SYSTEM_RULE_NODE = "You are a careful test writer. You get a task with several rules and ONE rule that you must test. You do NOT see the code and you must not guess it: test only through the command line, like a user. Reply with ONE new test file and nothing else, in exactly this format:" + NL +
  "=== FILE: tests/test_rule.test.cjs ===" + NL + "<test blocks>" + NL + "=== END ===" + NL +
  "No markdown fences, no explanation. The top of your file is added for you. It already holds: test (from node:test), assert (node:assert/strict), fs, os, path, ROOT (the project folder) and runCli(args = [], { env, cwd, stdin } = {}), which starts the program and returns { code, stdout, stderr, lines } where lines is the output split into lines. Use runCli. Do not define it, do not import anything, do not require project code, no ESM import. Write plain CommonJS." + NL +
  "Write at most 3 short blocks of the form test('what it checks', () => { ... }) for THIS rule only, at top level (no describe). Compare the WHOLE output only with lines you KNOW exactly: a line is known when the task shows it word for word, or when the old program prints it (you get real runs of the old program: what the task does not change must stay exactly as the old program prints it, same words, capital letters and punctuation). Build the complete array of expected lines and call assert.deepEqual(r.lines, expected), and always check r.code. The new program follows ALL rules of the task at once, so the whole output also holds the lines the OTHER rules add (for example a summary line, a total or a header another rule asks for): put those in the expected array too. When you cannot know every line of the output, do not compare the whole output: check each line of THIS rule with its exact text (assert.ok(r.lines.includes('line'))) and their order. NEVER invent the wording of a message: when the task describes a message but does not show its words, check only r.code, whether it goes to r.stdout or r.stderr, and the words the task itself gives for it. Never ask for more than the task says. Build test data inside the test in a folder made with fs.mkdtempSync(path.join(os.tmpdir(), 't-')) (pass it with the option the task names, or with the environment variable the task names); the data files of the project are shown only so you know their format. Use the exact wording of the task, and of the old program, for messages. Include data with at least two different groups when the rule is about a filter, a sort or a total.";

export const RUNNERS = {
  py: {
    id: "py", label: "pytest",
    system: LEANG_SYSTEM_RULE,
    rel: (n) => `tests/test_rule_${n}.py`,
    header: (plan) => (plan.start.python ? ruleHeader(plan.entry) : pyStartHeader(plan.start)),
    reject: (body) => PY_FORBID.test(body),
    repair: (body) => repairPyRuleBody(body),
    salvage: (partial) => salvagePyRuleReply(partial),
    testNames: testFuncNames,
    dropTests: (src, names) => dropTestFunctions(src, names),
    failedNames: (out) => failedTestNames(out),
    broken: brokenRuleTests,
    perFile: false,
    cmd: (root, rels, hooks) => hooks.derivedTestCmd(root, rels),
  },
  node: {
    id: "node", label: "node:test",
    system: LEANG_SYSTEM_RULE_NODE,
    rel: (n) => `tests/test_rule_${n}.test.cjs`,
    header: (plan) => nodeHeader(plan.start),
    reject: (body) => JS_FORBID.test(body),
    repair: (body) => repairNodeRuleBody(body),
    salvage: (partial) => salvageNodeRuleReply(partial),
    testNames: nodeTestNames,
    dropTests: nodeDropTests,
    failedNames: nodeFailedNames,
    broken: nodeBroken,
    perFile: true,
    failureText: (out, max = 1800) => nodeFailureText(out, max),
    cmd: (root, rels) => `node --test --test-reporter=tap ${rels.map((f) => String(f).split(BS).join("/")).join(" ")}`,
  },
};

const NODE_TEST_RE = /(?:^|[^\w.$])(?:test|it)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
export function nodeTestNames(src) { return [...String(src || "").matchAll(NODE_TEST_RE)].map((m) => m[2]); }
// a dropped test is switched off with test.skip (safe, no code is cut out)
export function nodeDropTests(src, names) {
  let out = String(src || ""); const dropped = [];
  for (const name of names) {
    let done = false;
    out = out.replace(NODE_TEST_RE, (all, q, nm) => {
      if (done || nm !== name) return all;
      done = true; dropped.push(name);
      return all.replace(/(test|it)(\s*\()/, "$1.skip$2");
    });
  }
  return { src: out, dropped };
}
function tapSegments(out) {
  const parts = String(out || "").split(/^(not ok|ok)\s+\d+\s+-\s+(.*?)(?:\s+#\s+.*)?$/m);
  const segs = [];
  for (let i = 1; i + 2 < parts.length; i += 3) segs.push({ ok: parts[i] === "ok", name: parts[i + 1], body: parts[i + 2] || "" });
  return segs;
}
// failed names for ONE test file run alone; the file is the key
export function nodeFailedNames(out, rel) {
  const res = new Map(); const set = new Set();
  for (const s of tapSegments(out)) if (!s.ok && !/\.test\.cjs$/.test(s.name)) set.add(s.name);
  if (set.size && rel) res.set(String(rel).split(BS).join("/"), set);
  return res;
}
// a short readable text of the failed tests (name, the error lines, no stack)
export function nodeFailureText(out, max = 1800) {
  const res = [];
  for (const sg of tapSegments(out)) {
    if (sg.ok) continue;
    const keep = []; let inErr = false;
    for (const ln of String(sg.body).split(/\r?\n/)) {
      if (/^\s{2}error:/.test(ln)) { inErr = true; keep.push(ln.trim()); continue; }
      if (/^\s{2}(?:code|name|stack|expected|actual|operator|duration_ms|type|location|failureType):/.test(ln)) { inErr = false; continue; }
      if (inErr && ln.trim()) keep.push(ln.trim());
    }
    res.push(`FAILED ${sg.name}${NL}${keep.slice(0, 14).join(NL)}`);
  }
  return res.join(NL).slice(0, max);
}
// The program runs in its own process, so an error thrown inside the TEST (ReferenceError, "is not a function") is the test's fault.
// Only an assertion that does not hold (AssertionError) says the program is wrong.
export function nodeBroken(out) {
  const s = String(out || ""); const res = { whole: false, names: new Set() };
  if (/^#\s.*(?:SyntaxError|Cannot find module|MODULE_NOT_FOUND|ReferenceError)/m.test(s) && !tapSegments(s).some((x) => !/\.c?js$/.test(x.name))) res.whole = true;
  for (const seg of tapSegments(s)) {
    if (seg.ok) continue;
    if (/name:\s*'ReferenceError'/.test(seg.body) || (/name:\s*'TypeError'/.test(seg.body) && /(?:is not a function|is not iterable|Cannot destructure|is not a constructor)/.test(seg.body))) res.names.add(seg.name);
  }
  return res;
}

// ---------- the plan: language + runner ----------
// have(name) -> version text or null. Names used: node, python, pytest, go, cargo, java, dotnet, ruby, php, tsx.
export function detectRulePlan({ task, names = [], manifests = {}, have = toolVersion, read = () => "" } = {}) {
  const files = names.map(clean);
  const finish = (p, L) => {
    const nodeOk = majorOf(have("node")).major >= 18;
    const pyOk = !!have("python") && !!have("pytest");
    // AUDIT 2026-12-07: a Python project on a PC without pytest (most student PCs) got NO rule tests; node:test (always there) can drive the Python program
    const order = L.id === "python" ? ["py", "node"] : L.id === "javascript" || L.id === "typescript" ? ["node"] : ["node", "py"];
    const pick = order.find((r) => (r === "node" ? nodeOk : pyOk));
    if (pick === "node" && p.start && p.start.python && !p.start.argv) p = { ...p, start: { ...p.start, argv: ["python", "-B"] } };
    if (!pick) return { ok: false, lang: L.id, why: `${L.label}: the rule tests need ${order.includes("node") ? "Node 18+" : ""}${order.length > 1 ? " or " : ""}${order.includes("py") ? "Python with pytest" : ""} on this machine` };
    return { ok: true, lang: L.id, label: L.label, entry: p.entry, start: p.start, runner: RUNNERS[pick], runnerId: pick };
  };
  const noProgram = "the task does not describe a program with output (library task), so there is no command line to test";
  const asCustom = (c) => {
    if (!c) return null;
    if (!c.ok) return { ok: false, lang: "custom", why: c.why };
    if (!taskDescribesProgram(task, "")) return { ok: false, lang: "custom", why: noProgram };
    return finish({ entry: c.entry, start: c.start }, { id: "custom", label: c.label });
  };
  // 1. the project's own .eta/run.json always wins
  if (manifests[".eta/run.json"]) { const r = asCustom(customPlan({ task, manifests, have })); if (r) return r; }
  const g = guessLanguage(task, files);
  let failure = null;
  if (!g) failure = { ok: false, why: "no code file in a language with a rule-test adapter" };
  else {
    const L = g.lang;
    const miss = L.needs.find((bin) => !have(bin));
    if (miss) failure = { ok: false, lang: L.id, why: `${L.label}: "${miss}" is not installed or not on the PATH` };
    else {
      const p = L.plan({ task, names: files, manifests, have, hint: g.hint, read });
      if (!p.ok) failure = { ok: false, lang: L.id, why: taskDescribesProgram(task, "") ? `${L.label}: ${p.why}` : noProgram };
      else if (!taskDescribesProgram(task, p.start.entry || "")) failure = { ok: false, lang: L.id, why: noProgram };
      else return finish(p, L);
    }
  }
  // 2. general fallback: the task itself says how to build and run it
  const r2 = manifests[".eta/run.json"] ? null : asCustom(customPlan({ task, manifests, have }));
  if (r2 && r2.ok) return r2;
  if (r2 && r2.why && !/library task/.test(r2.why)) return { ok: false, lang: failure.lang || "custom", why: `${failure.why}; the commands in the task cannot be used either: ${r2.why}` };
  return failure;
}

// ---------- probe: can the program start at all? ----------
// Run the program once with no arguments and no input BEFORE any test is written. If the launcher itself is broken (missing tool, build or module error),
// every test would be red forever and block "Done" for a reason the code change cannot fix, so rule tests are skipped (the old checks stay in charge).
export function classifyProbe({ status, stdout = "", stderr = "", error = null, timedOut = false } = {}) {
  const e = String(stderr || "") + NL + String(stdout || "");
  if (error && error.code === "ENOENT") return { ok: false, why: `the start command was not found (${error.path || "launcher"})` };
  if (status === 127) return { ok: false, why: "the start command was not found" };
  if (timedOut) return { ok: true, note: "the program kept waiting (probably for input); the launcher works" };
  const bad = [
    /ERR_UNKNOWN_FILE_EXTENSION|ERR_MODULE_NOT_FOUND|Cannot find module|MODULE_NOT_FOUND|ERR_REQUIRE_ESM/,
    /error\[E\d+\]|error: could not compile|could not compile `/,
    /\bbuild failed\b|cannot find package|no required module provides package|package \S+ is not in std|undefined: \w+|imported and not used/,
    /error CS\d{4}|MSBUILD : error|Unable to find a project|MSB1003/,
    /error: (?:class|cannot find symbol|source file|package \S+ does not exist)|Unrecognized option|Error: Could not find or load main class|NoClassDefFoundError|ClassNotFoundException/,
    /No rule to make target|make: \*\*\*|undefined reference to|fatal error: [\w./-]+: No such file/,
    /LoadError|cannot load such file|Parse error:|PHP Fatal error:.*(?:Class|Failed opening)|Could not open input file/,
    /ModuleNotFoundError|ImportError|SyntaxError|IndentationError|can't open file/,
    /is not recognized as an internal or external command|command not found|sh: \d+: [^\n:]+: not found/,
  ];
  for (const re of bad) { const m = re.exec(e); if (m) return { ok: false, why: `the program cannot start: ${e.split(/\r?\n/).filter((l) => re.test(l))[0]?.trim().slice(0, 200) || m[0]}` }; }
  return { ok: true };
}
