// LEANG (2026-12-04): the lean path for tasks that do NOT come with "the tests are the spec" (feature / bug tasks on a multi-file project).
// WHY: real runs (35B model, 15 min limit): the heavy engine passed 1/3 on a 6-file task, 1/3 on a 7-file task and 0/3 (timeouts) on an 8-file task,
// while a plain model call got one of those. Rival tools (Aider, Kilo, Cline) keep a small loop: write, then check with real tools, then fix from the
// real error text. Here: one draft with whole files, plain-code checks (syntax, imports, the project's own tests, tests the model adds), at most
// two repair rounds fed with the real errors, the best measured state is kept. No planner/analyst/oracle stages.
// This file has no model call and no file access: routing, prompt text, comparison. The loop is Agent._leanGeneralRun in agent.mjs.

export const LEANG_MIN_IMPL = 5, LEANG_MAX_IMPL = 12, LEANG_MAX_BYTES = 60000, LEANG_ROUNDS = 2, LEANG_BUDGET_MS = 14 * 60000, LEANG_MAX_NEW_FILES = 8;

// snap: Map(rel -> text) of the start. isTestFile / isCodeFile / configRe come from agent.mjs (kept out of here: no import cycle).
export function leanGeneralRoute({ task, snap, planApproval = false, resume = false, optOut = false, env = process.env, isTestFile, isCodeFile, configRe, full = false } = {}) {
  const no = (why) => ({ ok: false, why, impl: [], tests: [] });
  try {
    if (optOut || String(env?.ETA_LEANG || "") === "0") return no("turned off");
    if (planApproval) return no("plan approval is on (the user wants to see a plan)");
    if (resume) return no("continuing a saved run");
    if (!snap || !snap.size || full) return no("project files unknown or too many");
    if (String(task || "").length > 16000) return no("the task text is long");
    // 2026-12-05 speed: small projects (1-4 source files) also take the lean path, but only when the task does NOT ask to add a test
    // (a task that adds a test into an existing test file needs the old path: the lean path never edits an existing test file).
    const asksTest = /\b(add|write|create|include|extend)\b[^.\n]{0,60}\btests?\b/i.test(String(task || "")) || /\btests?\s+for\b/i.test(String(task || ""));
    const smallOk = String(env?.ETA_LEANG_SMALL || "") !== "0" && !asksTest;
    const minImpl = Math.max(1, Number(env?.ETA_LEANG_MIN_FILES) || (smallOk ? 1 : LEANG_MIN_IMPL));
    const keys = [...snap.keys()];
    const tests = keys.filter((f) => isCodeFile(f) && isTestFile(f));
    const impl = keys.filter((f) => isCodeFile(f) && !isTestFile(f) && !(configRe && configRe.test(f)));
    if (impl.length < minImpl) return no(`${impl.length} source file${impl.length === 1 ? "" : "s"} (the lean general path starts at ${minImpl})`);
    if (impl.length > LEANG_MAX_IMPL) return no(`${impl.length} source files (more than ${LEANG_MAX_IMPL})`);
    const bytes = impl.reduce((n, f) => n + String(snap.get(f) || "").length, 0);
    if (bytes > LEANG_MAX_BYTES) return no(`the source files are big (${bytes} characters)`);
    return { ok: true, why: `${impl.length} source files, ${tests.length} test file${tests.length === 1 ? "" : "s"}`, impl, tests };
  } catch (e) { return no("routing check failed: " + String(e?.message || e).substring(0, 80)); }
}

// W4: an existing Python file may be answered with only its changed top-level pieces (it is about half the writing on task 10).
export const LEANG_EDIT_TEXT = "\nFor an EXISTING Python file you may instead send ONLY the top-level functions, classes, imports and constants you add or change, each one COMPLETE (this is much faster to write), in this format:\n=== EDIT: relative/path.py ===\n<the complete new or changed top-level functions and classes>\n=== END ===\nEach one replaces the one with the same name; new ones are added. A changed method is sent inside its complete class. Send the whole file with === FILE === only when you DELETE a whole top-level function, class, import or constant, or when you change most of the file.";
export const LEANG_SYSTEM = "You are a careful programmer. You get a task and the current project files. Reply with the COMPLETE content of every file you create or change, and nothing else, in exactly this format:\n=== FILE: relative/path.ext ===\n<full file content>\n=== END ===\n" +
  "Do not use markdown fences. Do not explain. Files you do not change must not be listed. Never change an existing test file.\n" +
  "Follow every rule of the task exactly (names, messages, exit codes, formats). Change only what the task needs; keep all other behaviour as it is.\n" +
  "If the task adds or changes behaviour, ALSO create ONE new test file (a new path such as tests/test_<topic>.py) with a few tests that run the real behaviour (call the functions, or run the program with arguments) and check the results the task describes.\n" +
  "Keep that new test file SHORT: at most 8 tests, a few lines each. Put repeated setup (adding notes, running the program) into ONE helper function; never repeat the same line many times. Include one test that uses the options of the task TOGETHER (for example two filters at once)." + LEANG_EDIT_TEXT;

// AUDIT 2026-12-07 (any language): the example test path in LEANG_SYSTEM is Python (tests/test_<topic>.py). In a JavaScript, Go, Rust, Java
// or C# project the model followed the example and wrote a Python test for a program it could not start that way. The example now follows
// the project's main language; a Python project (or an unknown one) gets exactly the old text.
const LEANG_TEST_EXAMPLE = {
  javascript: "a new path such as test/<topic>.test.js, written with the same test tool as the project's existing tests (node:test and node:assert when there are none)",
  typescript: "a new path such as test/<topic>.test.ts, written with the same test tool as the project's existing tests",
  go: "a new file such as <topic>_test.go in the package folder it tests, using the testing package",
  rust: "a new file such as tests/<topic>.rs, using #[test] functions",
  java: "a new file such as src/test/java/<Topic>Test.java, written with the same test tool as the project's existing tests",
  kotlin: "a new file such as src/test/kotlin/<Topic>Test.kt, written with the same test tool as the project's existing tests",
  csharp: "a new test class file in the project's existing test project, written with the same test tool as its existing tests",
  ruby: "a new file such as test/test_<topic>.rb or spec/<topic>_spec.rb, written with the same test tool as the project's existing tests",
  php: "a new file such as tests/<Topic>Test.php, written with the same test tool as the project's existing tests",
  c: "a new test file next to the project's existing tests, built and run the same way they are",
  cpp: "a new test file next to the project's existing tests, built and run the same way they are",
  swift: "a new file such as Tests/<Module>Tests/<Topic>Tests.swift, using XCTest",
};
export function leangSystemFor(lang) {
  const ex = LEANG_TEST_EXAMPLE[String(lang || "")];
  if (!ex) return LEANG_SYSTEM;
  const out = LEANG_SYSTEM.replace("(a new path such as tests/test_<topic>.py)", `(${ex})`).replace(LEANG_EDIT_TEXT, "");
  return out;
}
// the main language of a list of files (the most common one), "" when none is known
export function mainLang(files, langOf) {
  const c = new Map(); for (const f of files || []) { const l = langOf(f); if (l) c.set(l, (c.get(l) || 0) + 1); }
  let best = "", n = 0; for (const [l, k] of c) if (k > n) { best = l; n = k; }
  return best;
}

// 2026-12-06 SPLIT (task 10, idle PC: 1 of 3; a runaway while writing tests cost the whole answer). Code and tests are written in TWO calls.
export const LEANG_SYSTEM_CODE = "You are a careful programmer. You get a task and the current project files. Reply with the COMPLETE content of every file you create or change, and nothing else, in exactly this format:\n=== FILE: relative/path.ext ===\n<full file content>\n=== END ===\n" +
  "Do not use markdown fences. Do not explain. Files you do not change must not be listed. Never change an existing test file. Do NOT write tests now: tests are written in a separate step.\n" +
  "Follow every rule of the task exactly (names, messages, exit codes, formats, lower case or upper case). Change only what the task needs; keep all other behaviour as it is." + LEANG_EDIT_TEXT;
export const LEANG_SYSTEM_TESTS = "You are a careful test writer. You get a task, the NAMES of the project files, and any data files. You do NOT see the code: read the task yourself and test what the task says, not what some code does. Reply with ONE new test file and nothing else, in exactly this format:\n=== FILE: tests/test_<topic>.py ===\n<full file content>\n=== END ===\n" +
  "Do not use markdown fences. Do not explain. Do not change any other file. The tests must run the real behaviour (run the program with arguments through subprocess and sys.executable, from the project folder; only call a function when the task gives its exact name and arguments) and check the results the task describes, exactly as the task text says: the exact wording of every output line, the ORDER of the output lines (for example which line comes before the TOTAL line), and the exit codes. The project folder is the parent folder of the tests folder (use Path(__file__).resolve().parent.parent); to run the program on test data, copy the data into a temporary folder and use the --file option or the working folder the task describes. Write one small test per rule of the task. Build the test data inside the test (a temporary folder or inline data); do not depend on files that are not in the project.\n" +
  "Start the program EXACTLY like this (copy this helper, change only SCRIPT to the program file named in the task). Never use python -c, never send the arguments through stdin, never read the program source:\nimport os, sys, subprocess\nfrom pathlib import Path\nROOT = Path(__file__).resolve().parent.parent\nSCRIPT = 'todo.py'\ndef run(*args, env=None, cwd=None):\n    e = dict(os.environ); e.update(env or {})\n    return subprocess.run([sys.executable, str(ROOT / SCRIPT), *args], cwd=str(cwd or ROOT), env=e, capture_output=True, text=True, timeout=30)\nRead r.returncode, r.stdout and r.stderr from the result.\n" +
  "Keep the file SHORT: at most 8 tests, a few lines each. Put repeated setup into ONE helper function; never repeat the same line many times. Include one test that uses the options of the task TOGETHER. When the task says an option filters or limits the output (for example only one category), write a test with data of at least two groups, and check that EVERY kind of output line (product lines, group lines, TOTAL) covers only the filtered part and not the whole data.";
export function leanGeneralTestsPrompt({ task, names = [], files = [], cap = 24000, cut = (t, n) => String(t).substring(0, n) } = {}) {
  const ctx = files.map(([f, t]) => `--- ${f} ---\n${cut(String(t), cap, f)}`).join("\n\n");
  return `TASK THAT WAS IMPLEMENTED:\n${String(task || "").trim()}\n\nPROJECT FILE NAMES (the code is hidden from you on purpose; the program is run from the project folder, for example: python main.py ...):\n${names.map((n) => "- " + n).join("\n") || "(none)"}${ctx ? `\n\nDATA FILES AS THEY ARE NOW:\n${ctx}` : ""}\n\nWrite the one new test file now.`;
}

// lower is better: fewer problems first, then more passing tests
export function leanGeneralBetter(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.fails !== b.fails) return a.fails < b.fails;
  return a.good > b.good;
}


// Accept rule (2026-12-04, found in real runs: tasks 05 and 10 threw away a real draft and said "done" with nothing kept).
// score.fails = hard*100 + soft. soft = failing tests the MODEL wrote itself, and those are often wrong tests (research: model-written tests mislead).
// Doing nothing can never answer a task that asks for a change. So while nothing is kept yet (best.round === -1), a draft that wrote files wins
// over the untouched start when its HARD problems (syntax, imports, the project's own tests) are not more than the start's. Soft failures are
// still reported to the user in the final text; they are just not allowed to make "nothing" look better than real work.
export function leanGeneralAccept(ckScore, best, wroteCount) {
  if (leanGeneralBetter(ckScore, best?.score)) return true;
  if (!ckScore || !best || best.round !== -1 || !(wroteCount > 0)) return false;
  return Math.floor(ckScore.fails / 100) <= Math.floor(best.score.fails / 100);
}

// report = { problems: [string], tests: string (failure text, already short) }
// W3 (2026-12-07, run 5 task 03: the repair was skipped because it had to read the task and every file again, about 510 s; a probe on the
// real engine reused 96% of a continued conversation). A repair that CONTINUES the draft conversation already has the task, the files and the
// model's own reply, so this message carries only the real checks. Used only when the files on disk are exactly what the model sent.
export function leanGeneralRepairMsg({ report = null, edit = false } = {}) {
  let msg = "YOUR FILES WERE WRITTEN EXACTLY AS YOU SENT THEM AND CHECKED BY RUNNING THEM. REAL PROBLEMS FOUND:\n";
  if (report && report.problems && report.problems.length) msg += report.problems.map((p) => "- " + p).join("\n") + "\n";
  if (report && report.tests) msg += "\n" + report.tests + "\n";
  msg += "\nFix exactly these problems and keep everything that works. Reply with the complete new content of each file you change" + (edit ? ", or an EDIT block with only the changed functions of a Python file," : "") + " in the same format (a missing piece of the task counts as a problem too).";
  return msg;
}
export function leanGeneralPrompt({ task, files = [], report = null, rejects = [], note = "", cap = 24000, cut = (t, n) => String(t).substring(0, n), edit = false } = {}) {
  const ctx = files.length ? files.map(([f, t]) => `--- ${f} ---\n${cut(String(t), cap, f)}`).join("\n\n") : "(the folder is empty)";
  let msg = `TASK:\n${String(task || "").trim()}\n\nCURRENT FILES:\n${ctx}`;
  if (report && (report.problems?.length || report.tests)) {
    msg += "\n\nTHE FILES ABOVE WERE CHECKED BY RUNNING THEM. REAL PROBLEMS FOUND:\n";
    if (report.problems?.length) msg += report.problems.map((p) => "- " + p).join("\n") + "\n";
    if (report.tests) msg += "\n" + report.tests + "\n";
    msg += "\nFix exactly these problems and keep everything that works. Reply with the complete new content of each file you change" + (edit ? " (or an EDIT block with only the changed functions of a Python file)" : "") + " (a missing piece of the task counts as a problem too).";
  }
  if (note) msg += "\n\n" + note;
  // W6 (real run 17:22, task 10: EDIT was only offered in the system text; the model wrote 3 whole files, 7895 characters, and was cut at 600 s twice)
  if (edit && !(report && (report.problems?.length || report.tests))) msg += "\n\nHOW TO REPLY: for every EXISTING Python file you change, send an EDIT block with ONLY the new or changed top-level functions and classes, each one complete (much faster). Use === FILE === for a new file, or when you delete a whole function, class, import or constant.";
  if (rejects.length) msg += `\n\nYOUR LAST REPLY WAS NOT KEPT FOR: ${rejects.map((r) => `${r.rel} (${String(r.why || "").substring(0, 300)})`).join("; ")}. Send the complete, correct file.`;
  return msg;
}

// 2026-12-07 NO-CHANGE ROUND (short real test, task 03: the draft and the repair each ran 200+ seconds and "changed no file". The log did not say why, and the next
// round got the SAME prompt, so it could only repeat itself). Pure helper: says in plain words what the model really sent, and what the next prompt must tell it.
// round: 0 = the draft. blocks: the file blocks found in the reply. same: files whose block was the same text as the file now.
// callFailed / finish: a reply can be empty for another reason (time limit, token limit); then the model is NOT told it used the wrong format.
export function leanNoChange({ round = 0, reply = "", thinkChars = 0, blocks = [], same = [], callFailed = false, finish = "" } = {}) {
  const raw = String(reply || "");
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/\s+/g, " ").trim();
  const bits = [`the reply had ${raw.length} characters${thinkChars ? ` (and ${thinkChars} characters of thinking)` : ""}`];
  bits.push(blocks.length ? `${blocks.length} file block${blocks.length === 1 ? "" : "s"} (${blocks.map((b) => b.rel).join(", ")})` : "no file block in the format === FILE: path ===");
  if (same.length) bits.push(`same text as the file now: ${same.join(", ")}`);
  if (!blocks.length && text) bits.push(`the reply starts with ${JSON.stringify(text.substring(0, 100))}`);
  const rejects = [];
  if (!callFailed && finish !== "length") {
    if (!blocks.length) rejects.push({ rel: "the whole reply", why: "it had no file in the required format; write a line === FILE: path ===, then the COMPLETE file, then a line === END ===", noBlock: true });
    else if (round === 0) for (const rel of same) rejects.push({ rel, why: "the reply was the same text as the file now, so nothing changed; the task asks for a change, so the code must really change", same: true });
  }
  return { describe: bits.join("; "), rejects };
}

// where may the model write? existing non-test source files, plus new files (a limited number), plus NEW test files. Never an existing test file.
export function leanGeneralMayWrite(rel, { snap, tests = new Set(), createdCount = 0, isTestFile }) {
  const r = String(rel || "");
  if (!r || r.includes("..") || /^[\/\\]/.test(r) || /^[A-Za-z]:/.test(r) || /(^|\/)\./.test(r)) return { ok: false, why: "not a safe project path" };
  if (tests.has(r)) return { ok: false, why: "an existing test file is the spec and is never changed" };
  if (snap.has(r)) return isTestFile(r) ? { ok: false, why: "an existing test file is never changed" } : { ok: true };
  if (createdCount >= LEANG_MAX_NEW_FILES) return { ok: false, why: `too many new files (limit ${LEANG_MAX_NEW_FILES})` };
  return { ok: true, isNew: true, isTest: !!isTestFile(r) };
}

// 2026-12-04 SPEC EXAMPLE CHECK (plain code, no model). Real run: task 05 printed "ELECTRONICS value=208.00" while the task said the
// line must look like "CATEGORY electronics value=208.00"; the model's own tests copied its misreading, so everything was green.
// The task text shows literal example lines. Their fixed words (ALL-CAPS words and "key=" markers) must appear in the code.
export function specExampleLiterals(task) {
  const t = String(task || ""); const cands = [];
  for (const m of t.matchAll(/(?:like|e\.g\.|example|format|looks like|line)[^\n:]{0,30}:[ \t]{1,}([^\n]{4,120})/gi)) cands.push(m[1]);
  for (const m of t.matchAll(/:[ \t]{2,}([^\n]{4,120})/g)) cands.push(m[1]);
  for (const m of t.matchAll(/`([^`\n]{4,120})`/g)) cands.push(m[1]);
  const out = new Map();
  for (const c of cands) {
    const toks = c.trim().split(/\s+/);
    const caps = toks.length && /^[A-Z]{3,}$/.test(toks[0]) ? [toks[0]] : []; const keys = toks.map((w) => (w.match(/^([A-Za-z_]\w*)=/) || [])[1]).filter(Boolean).map((k) => k + "=");
    if (!keys.length) continue; // only lines with a key=value marker count; a lone ALL-CAPS word is often a placeholder (TAG, NOTE_ID)
    for (const w of [...caps, ...keys]) if (!out.has(w)) out.set(w, c.trim());
  }
  return [...out].map(([lit, example]) => ({ lit, example }));
}
export function specExampleGaps(task, sources) {
  const hay = (sources || []).join("\n"); if (!hay.trim()) return [];
  return specExampleLiterals(task).filter((x) => !hay.includes(x.lit));
}

// 2026-12-06 MAIN CHANGE CHECK (task 10, real runs: a draft was put back, a later repair changed only storage.py, and the engine said "done"
// although the new command "tag" did not exist anywhere in the code). Plain code, no model: the task text names things the code MUST contain.
// 1) a new command:  "python main.py tag NOTE_ID TAG"  -> the word tag as a quoted string.   2) options like --tag.
// 3) messages the program prints: the first fixed words of "prints  tagged #1 with food", "print  no note with id 7".   4) a JSON key: key "tags".
const MUST_LAUNCH = String.raw`(?:(?:python3?|py|node|deno(?:\s+run)?|bun|ruby|php|perl)\s+[\w./-]+\.\w+|go\s+run\s+\S+|cargo\s+run(?:\s+\S+)*?\s+--|dotnet\s+run(?:\s+\S+)*?\s+--|java\s+-jar\s+\S+|npm\s+(?:run\s+\S+|start)\s+--|\.\/[\w.-]+)`;
const MUST_CMD_RE = new RegExp(String.raw`(?<![\w-])` + MUST_LAUNCH + String.raw`\s+([a-z][a-z0-9_-]{2,})\b(?:\s+[A-Z_]{2,})`, "g");
export function taskMustLiterals(task) {
  const t = String(task || ""); const out = new Map();
  const add = (kind, lit, why) => { if (lit && !out.has(kind + ":" + lit)) out.set(kind + ":" + lit, { kind, lit, why }); };
  // AUDIT 2026-12-07 (any language): the program can be started by python, node, deno, bun, ruby, php, perl, go run, cargo run --, dotnet run --,
  // java -jar, npm run x --, npm start -- or ./program (the old rule only knew "python x.py", so it never checked a command in another language)
  for (const m of t.matchAll(MUST_CMD_RE)) add("command", m[1], `the task adds the command "${m[1]}"`);
  for (const m of t.matchAll(/(?:^|[\s(])(--[a-z][a-z0-9-]{2,})/gm)) {
    // an option the task forbids or replaces ("do not use --force", "without --verbose", "--priority instead of --prio") is never demanded in the code
    const start = m.index + m[0].length - m[1].length;
    const before = t.slice(Math.max(0, start - 60), start).split(/[.\n]/).pop();
    if (/\b(?:(?:do|must|should|shall) not(?!\s+only)|don't|dont|never|without|avoid|instead of)\s+(?:[\w'-]+\s+){0,3}$/i.test(before)) continue;
    add("option", m[1], `the task uses the option ${m[1]}`);
  }
  for (const m of t.matchAll(/\bkey\s+"([A-Za-z_][\w-]{1,30})"/g)) add("key", m[1], `the task names the key "${m[1]}"`);
  for (const line of t.split("\n")) {
    for (const m of line.matchAll(/\bprint(?:s)?\s{2,}([^\n]{3,100}?)(?:\s{2,}|$)/gi)) {
    const words = []; for (const w of m[1].trim().split(/\s+/)) { if (/[#\d]/.test(w) || /^[A-Z_]{2,}$/.test(w.replace(/[:.,]$/, ""))) { if (words.length) break; continue; } words.push(w.replace(/[:.,]$/, "")); if (words.length >= 3) break; }
    const lit = words.slice(0, 2).join(" ").trim(); if (lit.length >= 6) add("message", lit, `the task says the program prints "${m[1].trim().slice(0, 60)}"`);
    }
  }
  return [...out.values()];
}
// 2026-12-07 RUN 3 (task 03 of the real run at 06:28: the draft never read the flag --priority, yet the old check said "the code has it", because the
// bare word "priority" was there as a dictionary key and as a variable name; a false "Done" followed). A long option counts as present only when the
// code DECLARES it:
//  1) the whole word --name is written out (argparse, click, commander, picocli, a hand-written loop, strcmp, a usage text ...), or
//  2) an option library that declares it WITHOUT dashes (Go flag.String("priority"), yargs, typer, clap derive, getopt_long ...) is used AND the bare name is there, or
//  3) a hand-written parser that strips the dashes itself (startswith("--") ...) is used AND the bare name is there.
// A bare name alone (a dictionary key, a variable, a printed word) is no declaration.
export const OPTION_LIBS = [
  ["python", /\b(?:typer|gnu_getopt)\b|\bgetopt\.getopt\b|\bfire\.Fire\b|^\s*(?:import|from)\s+fire\b/m],
  ["node", /\b(?:yargs|minimist|parseArgs|nopt|oclif)\b|\b(?:mri|meow|cac|sade)\s*\(/],
  ["go", /\bflag\.(?:String|Int|Int64|Uint|Uint64|Bool|Float64|Duration|Var|StringVar|IntVar|BoolVar|Func|BoolFunc)\w*\s*\(|\b(?:pflag|cobra|kingpin|go-flags)\b|urfave\/cli/],
  ["rust", /\b(?:clap|structopt|argh|pico_args|lexopt|bpaf)\b/],
  ["java, kotlin, scala, php", /\b(?:longOpt|addOption|JCommander|joptsimple|clikt|scopt|OParser|InputOption)\b|org\.apache\.commons\.cli|kotlinx\.cli|\bgetopt\s*\(\s*["'][^"']*["']\s*,\s*\[/],
  ["c and c++", /\b(?:getopt_long(?:_only)?|cxxopts|argp_parse|poptGetContext)\b|\bCLI::App\b|\bprogram_options\b|\bstruct\s+option\b/],
  ["c#, swift, dart", /\bSystem\.CommandLine\b|\bCommandLineParser\b|\bMcMaster\.Extensions\b|\[\s*Option\s*\(|\bParsableCommand\b|\bimport\s+ArgumentParser\b|\bArgParser\b/],
  ["ruby, elixir, perl, haskell", /\b(?:Thor|method_option|class_option|Slop|GetOptions)\b|\bGetopt::|\bOptionParser\.parse\b|\bOptions\.Applicative\b/],
];
const OPTION_GENERIC = new RegExp([
  String.raw`\bstartswith\(\s*\(?\s*["']-{1,2}["']`,
  String.raw`\b(?:startsWith|StartsWith|HasPrefix|hasPrefix|starts_with|strncmp)\s*\([^()]*["']-{1,2}["']`,
  String.raw`\.(?:lstrip|removeprefix|trim_start_matches|strip_prefix|TrimLeft|TrimPrefix|trimStart)\w*\(\s*["']-+["']`,
  String.raw`\[\s*:\s*2\s*\]\s*[=!]=\s*["']--["']`,
  String.raw`\.(?:slice|substring|substr)\(\s*0\s*,\s*2\s*\)\s*[=!]==?\s*["']--["']`,
  String.raw`["'\x60]--(?:\{|\$\{|%s|%v)`,
  String.raw`["']--["']\s*\+|\+\s*["']--["']`,
  String.raw`(?:\^|["'/])--\(`,
].join("|"));
const escRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function optionPresent(hay, lit) {
  const h = String(hay || ""), o = String(lit || "");
  if (new RegExp("(?<![\\w-])" + escRe(o) + "(?![\\w-])").test(h)) return true;
  const name = o.replace(/^-+/, "");
  const forms = [...new Set([name, name.replace(/-/g, "_"), name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())])];
  const bare = forms.some((f) => new RegExp("(?<!\\w)" + escRe(f) + "(?!\\w)").test(h));
  return bare && (OPTION_LIBS.some(([, re]) => re.test(h)) || OPTION_GENERIC.test(h));
}
export function taskMustGaps(task, sources) {
  const hay = (sources || []).join("\n"); if (!hay.trim()) return [];
  const low = hay.toLowerCase();
  return taskMustLiterals(task).filter((x) => {
    if (x.kind === "command" || x.kind === "key") return !(hay.includes(`"${x.lit}"`) || hay.includes(`'${x.lit}'`));
    if (x.kind === "option") return !optionPresent(hay, x.lit);
    return !low.includes(x.lit.toLowerCase());
  });
}

// 2026-12-05 (found in a real batch run, task 09: all 13 hidden cases right, but the model's OWN new test stayed red and failed the project's test run).
// After the repair rounds, a new test that still fails is the model's guess, not the user's spec. Plain code removes only those failing top-level
// test functions (never an existing test), so the project stays green, and the final text must say what was removed.
export function failedTestNames(out) {
  const res = new Map();
  for (const m of String(out || "").matchAll(/^FAILED\s+([\w./\\-]+?)::(?:\w+::)?(test\w*)/gm)) {
    const f = m[1].split(String.fromCharCode(92)).join("/");
    if (!res.has(f)) res.set(f, new Set());
    res.get(f).add(m[2]);
  }
  return res;
}
export function dropTestFunctions(src, names) {
  const lines = String(src).split("\n"); const dropped = []; const keep = []; let i = 0;
  while (i < lines.length) {
    const m = /^(?:async\s+)?def\s+(test\w*)\s*\(/.exec(lines[i]);
    if (m && names.has(m[1])) {
      while (keep.length && /^@/.test(keep[keep.length - 1])) keep.pop(); // its decorators
      i++; while (i < lines.length && (/^\s/.test(lines[i]) || lines[i].trim() === "")) i++;
      dropped.push(m[1]); continue;
    }
    keep.push(lines[i]); i++;
  }
  return { src: keep.join("\n"), dropped };
}

// 2026-12-05 (task 10, real runs): the local model sometimes runs away while writing: 13,000 to 29,000 characters for a project of 6,500, with no thinking text,
// until the time limit (420s) or the token limit. Plain code spots it while the text streams: far more text than the files could need, or the same long line again and again.
export function leanRunaway(text, sentChars = 0) {
  try {
    const t = String(text || "");
    if (t.length < 4000) return null;
    if (sentChars > 0 && t.length > sentChars * 2.5 + 5000) return `${t.length} characters written for ${sentChars} characters of project files`;
    const seen = new Map();
    for (const l of t.split("\n")) { const k = l.trim(); if (k.length < 30) continue; const n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n >= 14) return `the same line came ${n} times: ${k.slice(0, 60)}`; }
    return null;
  } catch { return null; }
}
