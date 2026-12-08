// RULES1, more languages: C, C++, Java (Maven / Gradle / javac), scripting languages, and the general fallback (.eta/run.json or the task text).
// No GPU. Real runs where the tool exists on this machine (perl, node, cargo); plan and command-text tests for toolchains that are not installed here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { detectRulePlan, guessLanguage, classifyProbe, RUNNERS, toolVersion, LANGS, LEANG_SYSTEM_RULE_NODE } from "./leanlangs.mjs";
import { splitCommand, runArgvFromText, commandsFromTask, customPlan, makeTargets, cmakeTargets, resolveExe, fillRoot, jvmMainClass, BUILD_DIR } from "./leanbuild.mjs";
import { LEANG_SYSTEM, LEANG_SYSTEM_CODE, LEANG_SYSTEM_TESTS, leangSystemFor } from "./leangeneral.mjs";
import { LEANG_SYSTEM_RULE } from "./leanrules.mjs";
import { Agent, setProvider, provider } from "./agent.mjs";

const NL = String.fromCharCode(10);
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log("PASS " + m); } else { fail++; console.log("FAIL " + m + (x !== undefined ? " " + JSON.stringify(x).slice(0, 600) : "")); } };
const HAVE_ALL = { node: "v24.1.0", python: "Python 3.11", pytest: "yes", make: "GNU Make 4.3", cmake: "cmake 3.28", gcc: "gcc 13", "g++": "g++ 13", javac: "javac 17", java: "openjdk 17.0.1", mvn: "Apache Maven 3.9", gradle: "Gradle 8.5", perl: "perl 5.38", lua: "Lua 5.4", deno: "deno 1.40" };
const haveOf = (o = {}) => (b) => (b in o ? o[b] : HAVE_ALL[b] || null);
const TASK = (cmd) => `Please change my small tool (${cmd} WORDS...).` + NL + NL + "- The tool prints its words in UPPER case, one per line." + NL + "- With the option --count it prints one more line, 'count N', after the words.";
const MAIN_C = "#include <stdio.h>" + NL + "int main(int argc, char **argv) { return 0; }" + NL;

console.log("1. helpers");
ok(JSON.stringify(splitCommand('make -j4 "my target" x')) === JSON.stringify(["make", "-j4", "my target", "x"]), "splitCommand keeps quoted words together");
ok(JSON.stringify(runArgvFromText("deno run -A main.ts WORDS...")) === JSON.stringify(["deno", "run", "-A", "main.ts"]), "run command: placeholder words after the file are cut");
ok(JSON.stringify(runArgvFromText("./calc add TEXT")) === JSON.stringify(["./calc"]), "run command: a program path is never followed by guessed words");
ok(JSON.stringify(runArgvFromText("go run .")) === JSON.stringify(["go", "run", "."]), "run command: go run .");
const ct = commandsFromTask("Build it with `make` and run it with `./app`.");
ok(ct.build === "make" && ct.run === "./app", "commands in backticks are read from the task", ct);
ok(JSON.stringify(makeTargets("TARGET = calc\nall: $(TARGET)\nclean:\n\trm -f calc\n")) === JSON.stringify(["calc"]), "make target from TARGET =, clean and all are ignored");
ok(makeTargets("app: main.o util.o\n\tcc -o app main.o util.o\n").includes("app"), "make target from a rule line");
ok(cmakeTargets("project(x)\nadd_executable(tests t.c)\nadd_executable(calc main.c)\n")[0] === "calc", "cmake: the test program is listed last");
ok(resolveExe(["bin/x", "out/x"], (p) => p === "out/x.exe") === "out/x.exe", "resolveExe finds a .exe on Windows");
ok(fillRoot(["java", "-cp", "{ROOT}/t", "A"], "/p")[2] === "/p/t", "fillRoot puts the project folder in");

console.log("2. C and C++");
let p;
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c", "util.c"], manifests: { Makefile: "TARGET = calc\nall: $(TARGET)\n" }, have: haveOf() });
ok(p.ok && p.lang === "c" && p.start.build.cmds[0] === "make" && p.start.exe.includes("calc") && p.runnerId === "node", "C with a Makefile: make, then the program named in the Makefile", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c"], manifests: { Makefile: "TARGET = calc\n" }, have: haveOf({ make: null, "mingw32-make": "GNU Make 4.4" }) });
ok(p.ok && p.start.build.cmds[0] === "mingw32-make", "C: mingw32-make is used when make is missing", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c"], manifests: { Makefile: "TARGET = calc\n" }, have: haveOf({ make: null }) });
ok(!p.ok && /make/.test(p.why) && /not installed/.test(p.why), "C: Makefile but no make: skipped with the reason", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c", "util.c"], manifests: { "CMakeLists.txt": "project(x)\nadd_executable(calc main.c util.c)\n" }, have: haveOf() });
ok(p.ok && p.start.build.cmds.length === 2 && /cmake -S \. -B/.test(p.start.build.cmds[0]) && /--build/.test(p.start.build.cmds[1]) && p.start.exe.some((e) => /calc/.test(e)), "C with CMake: configure, build, program named in add_executable", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c", "util.c"], manifests: { "CMakeLists.txt": "project(x)\n" }, have: haveOf() });
ok(!p.ok && /add_executable/.test(p.why), "CMake without add_executable: skipped with the reason", p);
const rd = (m) => (f) => m[f] || "";
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c", "util.c"], have: haveOf(), read: rd({ "main.c": MAIN_C, "util.c": "int f(void){return 1;}" }) });
ok(p.ok && /^gcc /.test(p.start.build.cmds[0]) && /-o \.eta\/rulebuild\/prog main\.c util\.c -lm/.test(p.start.build.cmds[0]) && p.start.exe[0] === BUILD_DIR + "/prog", "C without a build file: one gcc call on all .c files", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["a.c", "b.c"], have: haveOf(), read: rd({ "a.c": MAIN_C, "b.c": MAIN_C }) });
ok(!p.ok && /2 files define main/.test(p.why), "C: two files with main() and no build file: skipped with the reason", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c"], have: haveOf({ gcc: null, cc: null, clang: null }), read: rd({ "main.c": MAIN_C }) });
ok(!p.ok && /no compiler/.test(p.why), "C: no compiler: skipped with the reason", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.c"], have: haveOf({ gcc: null, cc: null, clang: "clang 17" }), read: rd({ "main.c": MAIN_C }) });
ok(p.ok && /^clang /.test(p.start.build.cmds[0]), "C: clang is used when gcc is missing", p);
p = detectRulePlan({ task: TASK("./calc"), names: ["main.cpp", "util.cpp", "util.hpp"], have: haveOf(), read: rd({ "main.cpp": "int main(){return 0;}" }) });
ok(p.ok && p.lang === "cpp" && /^g\+\+ .*-std=c\+\+17 .*main\.cpp util\.cpp/.test(p.start.build.cmds[0]) && !/-lm/.test(p.start.build.cmds[0]), "C++: g++ with C++17 on the .cpp files", p);
ok(guessLanguage("Build it with `make` then run ./calc", ["a.c", "b.c"]).lang.id === "c", "language guess: `make` in backticks points to C");
ok(guessLanguage("Please make sure it works", ["a.py"]).lang.id === "python", "language guess: the English word make does not mean C");
ok(guessLanguage("compile with clang++ main.cpp", ["a.cpp"]).lang.id === "cpp", "language guess: clang++ is C++, not C");

console.log("3. Java: Maven, Gradle, javac");
const JMAIN = "package app;" + NL + "public class Main { public static void main(String[] a) {} }" + NL;
p = detectRulePlan({ task: TASK("java -cp target/classes app.Main"), names: ["src/main/java/app/Main.java", "src/main/java/app/Util.java"], manifests: { "pom.xml": "<project/>" }, have: haveOf(), read: rd({ "src/main/java/app/Main.java": JMAIN }) });
ok(p.ok && p.lang === "java" && p.start.build.cmds[0].startsWith("mvn ") && p.start.argv.includes("app.Main") && p.start.argv.some((x) => /target\/classes/.test(x)), "Maven: mvn compile, then java -cp target/classes <main class>", p);
p = detectRulePlan({ task: TASK("java -cp target/classes app.Main"), names: ["src/main/java/app/Main.java"], manifests: { "pom.xml": "<project/>" }, have: haveOf({ mvn: null }), read: rd({ "src/main/java/app/Main.java": JMAIN }) });
ok(!p.ok && /mvn/.test(p.why), "Maven without mvn: skipped with the reason", p);
p = detectRulePlan({ task: TASK("java app.Main"), names: ["src/main/java/app/Main.java", "src/main/java/app/B.java"], manifests: { "pom.xml": "<project><mainClass>app.Other</mainClass></project>" }, have: haveOf(), read: rd({}) });
ok(p.ok && p.start.argv.includes("app.Other"), "Maven: the mainClass of the pom wins", p);
p = detectRulePlan({ task: TASK("gradle run"), names: ["src/main/java/app/Main.java", "src/main/java/app/B.java"], manifests: { "build.gradle": "plugins { id 'java' }" }, have: haveOf(), read: rd({ "src/main/java/app/Main.java": JMAIN }) });
ok(p.ok && /gradle/.test(p.start.build.cmds[0]) && p.start.argv.some((x) => /build\/classes\/java\/main/.test(x)), "Gradle: gradle classes, then java -cp build/classes/java/main", p);
p = detectRulePlan({ task: TASK("gradle run"), names: ["src/main/java/app/Main.java"], manifests: { "build.gradle.kts": "plugins { java }", "gradlew": "", "gradlew.bat": "" }, have: haveOf({ gradle: null }), read: rd({ "src/main/java/app/Main.java": JMAIN }) });
ok(p.ok && /gradlew/.test(p.start.build.cmds[0]), "Gradle: the project's own wrapper is used when gradle is not installed", p);
p = detectRulePlan({ task: TASK("java Main"), names: ["Main.java", "Util.java"], have: haveOf(), read: rd({ "Main.java": "public class Main { public static void main(String[] a) {} }" }) });
ok(p.ok && /^javac -d \.eta\/rulebuild\/java Main\.java Util\.java/.test(p.start.build.cmds[0]) && p.start.argv.includes("Main"), "Java with several files and no build tool: javac on all of them", p);
p = detectRulePlan({ task: TASK("java Main"), names: ["Main.java", "Util.java"], have: haveOf({ javac: null }), read: rd({ "Main.java": "public class Main { public static void main(String[] a) {} }" }) });
ok(!p.ok && /javac/.test(p.why), "Java: no JDK: skipped with the reason", p);
ok(jvmMainClass({ srcs: ["A.java", "B.java"], read: rd({ "A.java": "public static void main(String[] x)", "B.java": "public static void main(String[] x)" }), task: "run B" })?.base === "B", "Java: with several mains, the task names the class");

console.log("4. scripting languages");
p = detectRulePlan({ task: TASK("perl tool.pl"), names: ["tool.pl", "lib/A.pm"], have: haveOf() });
ok(p.ok && p.lang === "perl" && p.start.argv[0] === "perl" && p.start.entry === "tool.pl", "Perl", p);
p = detectRulePlan({ task: TASK("lua main.lua"), names: ["main.lua", "a.lua"], have: haveOf() });
ok(p.ok && p.lang === "lua" && p.start.display === "lua main.lua", "Lua", p);
p = detectRulePlan({ task: TASK("lua main.lua"), names: ["main.lua"], have: haveOf({ lua: null }) });
ok(!p.ok && /lua/.test(p.why) && /not installed/.test(p.why), "Lua missing: skipped with the reason", p);
p = detectRulePlan({ task: TASK("Rscript run.R"), names: ["run.R", "f.R"], have: haveOf({ Rscript: "R 4.3" }) });
ok(p.ok && p.lang === "r" && p.start.argv[0] === "Rscript", "R", p);
p = detectRulePlan({ task: TASK("deno run -A main.ts"), names: ["main.ts", "a.ts"], manifests: { "deno.json": "{}" }, have: haveOf() });
ok(p.ok && p.start.argv[0] === "deno" && p.start.entry === "main.ts", "Deno project", p);
p = detectRulePlan({ task: TASK("swift run"), names: ["Sources/main.swift"], manifests: { "Package.swift": "" }, have: haveOf({ swift: "Swift 5.9" }) });
ok(p.ok && p.start.display === "swift run -q", "Swift package", p);
p = detectRulePlan({ task: TASK("zig build run"), names: ["src/main.zig"], manifests: { "build.zig": "" }, have: haveOf({ zig: "0.12" }) });
ok(p.ok && /zig build run/.test(p.start.display), "Zig", p);
p = detectRulePlan({ task: TASK("stack run"), names: ["app/Main.hs"], manifests: { "stack.yaml": "" }, have: haveOf({ stack: "2.15" }) });
ok(p.ok && p.start.argv[0] === "stack", "Haskell (stack)", p);
ok(LANGS.length >= 24, "adapters listed: " + LANGS.map((l) => l.id).join(","), LANGS.length);

console.log("5. the general fallback: any language with a way to build and run a program");
p = detectRulePlan({ task: TASK("the program"), names: ["a.zz", "b.zz"], manifests: { ".eta/run.json": JSON.stringify({ build: "make", run: "./app" }) }, have: haveOf() });
ok(p.ok && p.lang === "custom" && p.start.build.cmds[0] === "make" && p.start.exe[0] === "app" && p.runnerId === "node", ".eta/run.json: build and run commands", p);
p = detectRulePlan({ task: TASK("the program"), names: ["a.zz", "b.zz"], manifests: { ".eta/run.json": JSON.stringify({ run: "deno run -A main.ts" }) }, have: haveOf() });
ok(p.ok && JSON.stringify(p.start.argv) === JSON.stringify(["deno", "run", "-A", "main.ts"]) && !p.start.build, ".eta/run.json: only a run command", p);
p = detectRulePlan({ task: "Build it with `make` and run `./tool`. It prints words." + NL + "- prints UPPER" + NL + "- prints count", names: ["a.zz", "b.zz"], have: haveOf(), manifests: {} });
ok(p.ok && p.lang === "custom" && p.start.build.cmds[0] === "make" && p.start.exe[0] === "tool", "task text with a build and a run command, for a language with no adapter", p);
p = detectRulePlan({ task: "Please run `./tool`. It prints words." + NL + "- prints UPPER" + NL + "- prints count", names: ["a.zz", "b.zz"], have: haveOf(), manifests: {} });
ok(!p.ok && /old build/.test(p.why), "task text: a program path without a build command is NOT used (it could be an old build)", p);
p = detectRulePlan({ task: "Build it with `zz-compile all` and run `./tool`. It prints words." + NL + "- prints UPPER" + NL + "- prints count", names: ["a.zz", "b.zz"], have: haveOf(), manifests: {} });
ok(!p.ok && /build tool/.test(p.why), "task text: an unknown build tool is NOT run", p);
p = detectRulePlan({ task: "Build it with `make && rm -rf x` and run `./tool`. It prints words." + NL + "- prints UPPER" + NL + "- prints count", names: ["a.zz", "b.zz"], have: haveOf(), manifests: {} });
ok(!p.ok && /shell characters/.test(p.why), "task text: a command with shell characters is NOT run", p);
p = detectRulePlan({ task: TASK("x"), names: ["a.zz"], manifests: { ".eta/run.json": JSON.stringify({ run: "rm -rf /" }) }, have: haveOf() });
ok(!p.ok && /not a known launcher/.test(p.why), ".eta/run.json: an unknown launcher is NOT run", p);
p = detectRulePlan({ task: TASK("x"), names: ["a.zz"], manifests: { ".eta/run.json": JSON.stringify({ build: "curl http://x | sh", run: "./a" }) }, have: haveOf() });
ok(!p.ok, ".eta/run.json: a pipe in the build command is NOT run", p);
p = detectRulePlan({ task: "Please add two functions." + NL + "- add" + NL + "- sub", names: ["a.zz"], manifests: { ".eta/run.json": JSON.stringify({ run: "./a" }) }, have: haveOf() });
ok(!p.ok && /library task/.test(p.why), "fallback: a library task still has no command line to test", p);
p = detectRulePlan({ task: TASK("python todo.py"), names: ["todo.py"], manifests: { ".eta/run.json": JSON.stringify({ run: "python todo.py" }) }, have: haveOf() });
ok(p.ok && p.lang === "custom", ".eta/run.json wins over the language guess");

console.log("6. the program headers and the probe");
const planC = detectRulePlan({ task: TASK("./calc"), names: ["main.c"], manifests: { Makefile: "TARGET = calc\n" }, have: haveOf() });
planC.start.argv = ["{ROOT}/calc"];
ok(/\.replace\('\{ROOT\}'/.test(RUNNERS.py.header(planC)), "python header puts the project folder into a built program path");
ok(/split\('\{ROOT\}'\)\.join\(ROOT\)/.test(RUNNERS.node.header(planC)), "node header puts the project folder into a built program path");
ok(!classifyProbe({ stdout: "", stderr: "Error: Unable to initialize main class app.Main" + NL + "Caused by: java.lang.NoClassDefFoundError: app/Util", status: 1 }).ok, "probe: a Java class that is missing is a broken start");
ok(!classifyProbe({ stdout: "", stderr: "make: *** No rule to make target 'x'.  Stop.", status: 2 }).ok, "probe: a make error is a broken start");
ok(classifyProbe({ stdout: "usage: calc WORDS", stderr: "", status: 1 }).ok, "probe: a usage message is a working program");

console.log("7. real run: a Perl program, rule tests run by node");
if (toolVersion("perl") && toolVersion("node")) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "perl-"));
  fs.writeFileSync(path.join(d, "tool.pl"), "my @w = grep { $_ ne '--count' } @ARGV; print uc($_), \"\\n\" for @w; print 'count ' . scalar(@w) . \"\\n\" if grep { $_ eq '--count' } @ARGV;" + NL);
  const pp = detectRulePlan({ task: TASK("perl tool.pl"), names: ["tool.pl", "a.pl"], have: toolVersion });
  ok(pp.ok && pp.lang === "perl" && pp.runnerId === "node", "real perl: plan on this machine", pp);
  const pr = spawnSync("perl", ["tool.pl"], { cwd: d, input: "", encoding: "utf8" });
  ok(classifyProbe({ status: pr.status, stdout: pr.stdout, stderr: pr.stderr, error: pr.error }).ok, "real perl: the probe says the program starts");
  fs.mkdirSync(path.join(d, "tests"), { recursive: true });
  const body = "test('upper', () => { const r = runCli(['ab', 'cd']); assert.deepEqual(r.lines, ['AB', 'CD']); });" + NL +
    "test('count', () => { const r = runCli(['ab', '--count']); assert.deepEqual(r.lines, ['AB', 'count 1']); });" + NL +
    "test('wrong', () => { const r = runCli(['ab']); assert.deepEqual(r.lines, ['ab']); });" + NL;
  fs.writeFileSync(path.join(d, "tests", "test_rule_1.test.cjs"), RUNNERS.node.header(pp) + body);
  const o = spawnSync(process.execPath, ["--test", "--test-reporter=tap", path.join(d, "tests", "test_rule_1.test.cjs")], { cwd: d, encoding: "utf8" });
  const f = RUNNERS.node.failedNames((o.stdout || "") + (o.stderr || ""), "tests/test_rule_1.test.cjs").get("tests/test_rule_1.test.cjs");
  ok(f && f.has("wrong") && !f.has("upper") && !f.has("count"), "real perl: the rule tests start the real program; only the wrong test is red", ((o.stdout || "") + (o.stderr || "")).slice(-400));
} else console.log("SKIP real Perl run");

console.log("8. real build: a Rust project built by .eta/run.json (cargo), fake model, rule tests, rebuild before every check");
// AUDIT 2026-12-07: the code call's system text follows the project's language (leangSystemFor)
const LANG_SYSTEMS = ["javascript", "typescript", "go", "rust", "java", "kotlin", "csharp", "ruby", "php", "c", "cpp", "swift"].map((l) => leangSystemFor(l));
const IS_MINE = (c) => [LEANG_SYSTEM, LEANG_SYSTEM_CODE, LEANG_SYSTEM_TESTS, LEANG_SYSTEM_RULE, LEANG_SYSTEM_RULE_NODE, ...LANG_SYSTEMS].includes(c);
let SCRIPT = [], SEEN = [];
const server = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "fake" }] })); }
    if (!req.url.endsWith("/chat/completions")) { res.statusCode = 404; return res.end("{}"); }
    let bd = {}; try { bd = JSON.parse(b); } catch {}
    SEEN.push(bd);
    const mine = (bd.messages || []).some((m) => m.role === "system" && IS_MINE(m.content));
    const out = mine ? (SCRIPT.length ? SCRIPT.shift() : "") : "OK";
    if (bd.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\n`); res.write("data: [DONE]\n\n"); return res.end(); }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: out }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const saved = { ...provider }; const savedEnv = process.env.ETA_PROMPT_KEEPER; process.env.ETA_PROMPT_KEEPER = "0"; process.env.ETA_LEANG_SPLIT = "0";
setProvider({ base: `http://127.0.0.1:${server.address().port}`, kind: "openai", model: "fake", key: "", noGrammar: true });
const file = (rel, body) => `=== FILE: ${rel} ===${NL}${body}${NL}=== END ===${NL}`;
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), "build-" + n + "-"));
const w = (d, rel, body) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), body); };
const RS = {
  "Cargo.toml": '[package]' + NL + 'name = "tool"' + NL + 'version = "0.1.0"' + NL + 'edition = "2021"' + NL,
  ".eta/run.json": JSON.stringify({ build: "cargo build -q", run: "./target/debug/tool" }),
  "src/main.rs": "mod a; mod b; mod c; mod d; mod e;" + NL + "fn main() { let args: Vec<String> = std::env::args().skip(1).collect(); std::process::exit(a::go(&args)); }" + NL,
  "src/a.rs": "pub fn go(args: &[String]) -> i32 { for x in args { println!(\"{}\", x); } 0 }" + NL,
  "src/b.rs": "#[allow(dead_code)] pub fn f() -> i32 { 1 }" + NL, "src/c.rs": "#[allow(dead_code)] pub fn f() -> i32 { 2 }" + NL,
  "src/d.rs": "#[allow(dead_code)] pub fn f() -> i32 { 3 }" + NL, "src/e.rs": "#[allow(dead_code)] pub fn f() -> i32 { 4 }" + NL,
};
const RTASK = ["Please change my small tool (run `./target/debug/tool WORDS...` after `cargo build`).", "", "- The tool prints its words in UPPER case, one per line.", "- With the option --count it prints one more line, 'count N', after the words.", "- Keep the exit code at 0 for a normal run, as it is now."].join(NL);
const GOODRS = "pub fn go(args: &[String]) -> i32 {" + NL + "  let count = args.iter().any(|a| a == \"--count\");" + NL + "  let words: Vec<&String> = args.iter().filter(|a| a.as_str() != \"--count\").collect();" + NL + "  for x in &words { println!(\"{}\", x.to_uppercase()); }" + NL + "  if count { println!(\"count {}\", words.len()); }" + NL + "  0" + NL + "}" + NL;
const BROKENRS = "pub fn go(args: &[String]) -> i32 { for x in args { println!(\"{}\", x.to_uppercase() ); } 0 " + NL;
const R1 = "test('upper', () => { const r = runCli(['ab', 'cd']); assert.deepEqual(r.lines, ['AB', 'CD']); assert.equal(r.code, 0); });" + NL;
const R2 = "test('count', () => { const r = runCli(['ab', 'cd', '--count']); assert.deepEqual(r.lines, ['AB', 'CD', 'count 2']); });" + NL;
const R3 = "test('exit', () => { const r = runCli(['ab']); assert.equal(r.code, 0); });" + NL;
async function e2e(root, script, task = RTASK) {
  SCRIPT = [...script]; SEEN = [];
  const ag = new Agent(root, { autoApprove: true, timeBudgetMs: 240000, numCtx: 16384, model: "fake", testCmd: "", testBaselineOk: true });
  ag.resolveHelperModel = async function () { this._helperBase = null; this._helperKind = null; this._helperModel = this.memModel; return this.memModel; };
  const ev = []; await ag.run(task, (e) => ev.push(e), async () => true);
  const mine = SEEN.filter((b) => (b.messages || []).some((m) => IS_MINE(m.content)));
  return { ev, systems: mine.map((b) => b.messages[0].content), prompts: mine.map((b) => b.messages[1].content), logs: ev.filter((e) => e.type === "log").map((e) => e.text), answers: ev.filter((e) => e.type === "answer").map((e) => e.text) };
}
try {
  if (toolVersion("cargo") && toolVersion("node") && process.env.LANGS_SKIP_CARGO !== "1") {
    console.log("8a. the draft is right: the program is built, three rule tests are green, honest Done");
    {
      const d = tmp("rs-good"); for (const [k, v] of Object.entries(RS)) w(d, k, v);
      const r = await e2e(d, [file("t.cjs", R1), file("t.cjs", R2), file("t.cjs", R3), file("src/a.rs", GOODRS)]);
      ok(r.logs.some((t) => /language custom/.test(t) && /target\/debug\/tool/.test(t)), "the log names the custom plan and the program", r.logs.filter((t) => /rule|lean general/.test(t)).slice(0, 10));
      ok(r.systems.slice(0, 3).every((s) => s === LEANG_SYSTEM_RULE_NODE), "three node-style rule calls for a Rust program", r.systems.map((x) => x.slice(0, 20)));
      ok(r.answers.some((a) => /^Done/.test(a) && /All 3 rules of the task are checked/.test(a)), "honest Done after a real build", r.answers);
    }
    console.log("8b. the draft does not compile: not Done, the build error is reported");
    {
      const d = tmp("rs-broken"); for (const [k, v] of Object.entries(RS)) w(d, k, v);
      const r = await e2e(d, [file("t.cjs", R1), file("t.cjs", R2), file("t.cjs", R3), file("src/a.rs", BROKENRS), file("src/a.rs", BROKENRS), file("src/a.rs", BROKENRS)]);
      ok(!r.answers.some((a) => /^Done/.test(a)), "no Done while the program does not build", r.answers);
      ok(r.prompts.some((x) => /does not build any more|BUILD FAILS/.test(x)) || r.answers.some((a) => /does not build/.test(a)), "the build failure is named", r.answers);
    }
    console.log("8c. the program does not build at the start: no rule tests, the reason is logged");
    {
      const d = tmp("rs-nobuild"); for (const [k, v] of Object.entries(RS)) w(d, k, v);
      w(d, "src/b.rs", "pub fn f() -> i32 { oops }" + NL);
      const r = await e2e(d, [file("src/a.rs", GOODRS)]);
      ok(!r.systems.some((s) => s === LEANG_SYSTEM_RULE_NODE) && r.logs.some((t) => /no rule tests - the build command .*cargo build.* failed/.test(t)), "build failure on the old code stops the rule step", r.logs.filter((t) => /rule/.test(t)));
    }
  } else console.log("SKIP real Rust build run");
} finally { server.close(); setProvider(saved); if (savedEnv === undefined) delete process.env.ETA_PROMPT_KEEPER; else process.env.ETA_PROMPT_KEEPER = savedEnv; }
console.log(NL + `leanbuild: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
