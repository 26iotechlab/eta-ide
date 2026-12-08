// RULES1, more languages (2026-12-07): compiled languages with a build step (C, C++, Java with Maven / Gradle / plain javac), interpreted
// languages, and a general fallback for any other language that has a way to build and run a program.
//
// A plan's `start` can now carry two more things:
//   build: { cmds: ["make", ...], timeoutMs }   run by the engine BEFORE every test run (the code changes between rounds)
//   exe:   ["bin/tool", ...]                    where the built program may be; the first one that exists becomes argv[0]
//
// General fallback, in this order (first one that gives a run command wins):
//   1. the project's own file  .eta/run.json  {"build": "make", "run": "./app"}   (the user says exactly how)
//   2. the task text:  "build it with `make`", "run it with `./app`", "run `deno run -A main.ts`"
// Only known build tools and known launchers are accepted, so a command pasted into a task cannot run anything else.

const NL = String.fromCharCode(10);
const clean = (p) => String(p || "").split(String.fromCharCode(92)).join("/").replace(/^\.\//, "");
const firstOf = (names, cands) => cands.find((c) => names.includes(c)) || null;
const isTestPath = (f) => /(^|\/)(?:tests?|__tests__|spec)\//i.test(f) || /(^|\/)test_|[._]test\.|\.spec\./i.test(f);
export const BUILD_DIR = ".eta/rulebuild";

// ---------- commands ----------
export function splitCommand(str) {
  const out = []; let cur = "", q = null, has = false;
  for (const ch of String(str || "")) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ""; has = false; continue; }
    cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}
const PLACEHOLDER = /^[[<{]|\.\.\.$|^[A-Z][A-Z0-9_]{2,}$/;
export const BUILD_TOOLS = new Set(["make", "mingw32-make", "gmake", "cmake", "ninja", "cargo", "go", "dotnet", "mvn", "gradle", "gradlew", "gradlew.bat", "mvnw", "mvnw.cmd", "javac", "gcc", "g++", "cc", "c++", "clang", "clang++", "zig", "swift", "dart", "stack", "cabal", "ghc", "dune", "nim", "sbt", "msbuild", "kotlinc", "scalac", "crystal", "odin", "rustc", "tsc", "npm", "pnpm", "yarn", "nasm", "ocamlfind", "ocamlopt", "fpc", "gfortran", "dmd", "ldc2", "v"]);
export const RUN_LAUNCHERS = new Set(["node", "nodejs", "python", "python3", "py", "ruby", "php", "perl", "lua", "luajit", "Rscript", "julia", "racket", "elixir", "deno", "bun", "go", "cargo", "dotnet", "java", "dart", "swift", "zig", "stack", "cabal", "mix", "bash", "sh", "pwsh", "nim", "tsx", "ts-node", "npx", "gradle", "mvn", "dune", "sbt", "crystal", "ocaml", "runghc", "groovy", "kotlin", "scala", "escript", "clojure", "bb"]);
const toolName = (tok) => String(tok || "").split("/").pop().replace(/\.(?:exe|cmd|bat)$/i, "");
const looksLikePath = (tok) => /^\.{0,2}\//.test(tok) || (tok.includes("/") && !/^[a-z]+:/i.test(tok)) || /^\.[\\/]/.test(tok);

// "deno run -A main.ts WORDS..." -> ["deno","run","-A","main.ts"]; "./calc add TEXT" -> ["./calc"] (a program path is never followed by guessed words)
export function runArgvFromText(cmd) {
  const toks = splitCommand(cmd);
  if (!toks.length) return [];
  if (looksLikePath(toks[0]) || !RUN_LAUNCHERS.has(toolName(toks[0]))) return [toks[0]];
  const out = [toks[0]];
  for (const t of toks.slice(1)) {
    if (PLACEHOLDER.test(t)) break;
    out.push(t);
    if (/\.\w{1,6}$/.test(t) && !t.startsWith("-") || t === ".") break;
  }
  return out;
}
function listOf(v) { return Array.isArray(v) ? v.map(String) : v ? [String(v)] : []; }
function jsonOf(text) { try { return JSON.parse(String(text || "")); } catch { return null; } }

// the commands a task states in backticks
export function commandsFromTask(task) {
  const s = String(task || ""); let build = null, run = null, m;
  if ((m = /\bbuil(?:d|ds|t|ding)\b[^`\n]{0,50}?`([^`\n]+)`/i.exec(s))) build = m[1].trim();
  if ((m = /\b(?:run|runs|running|start|starts|started|launch|launched|execute|executed|invoke|invoked)\b[^`\n]{0,50}?`([^`\n]+)`/i.exec(s))) run = m[1].trim();
  if (run && build && run === build) run = null;
  if (!run && (m = /(?:^|[\s(`])(\.\/[\w][\w./-]*)/m.exec(s))) run = m[1];
  return { build, run };
}

// -> { ok:true, start, entry, label } | { ok:false, why } | null (nothing stated)
export function customPlan({ task, manifests = {}, have }) {
  const cfg = jsonOf(manifests[".eta/run.json"]);
  const t = commandsFromTask(task);
  const runStr = (cfg && cfg.run) ? String(Array.isArray(cfg.run) ? cfg.run.join(" ") : cfg.run) : t.run;
  const builds = cfg && cfg.build ? listOf(cfg.build) : (t.build ? [t.build] : []);
  const from = cfg && (cfg.run || cfg.build) ? ".eta/run.json" : "the task";
  if (!runStr) return null;
  const SHELLY = /[;&|<>`$(){}\r\n]/;
  for (const c of [runStr, ...builds]) if (SHELLY.test(c)) return { ok: false, why: `the command "${String(c).slice(0, 60)}" (from ${from}) holds shell characters (; & | < > $ backtick brackets), so it is not run` };
  const argv = runArgvFromText(runStr);
  if (!argv.length) return null;
  const first = argv[0];
  const pathLike = looksLikePath(first);
  if (!pathLike && !RUN_LAUNCHERS.has(toolName(first))) return { ok: false, why: `the run command "${first}" (from ${from}) is not a known launcher or a program inside the project` };
  for (const b of builds) {
    const bt = toolName(splitCommand(b)[0]);
    if (!BUILD_TOOLS.has(bt)) return { ok: false, why: `the build command "${b}" (from ${from}) does not start with a known build tool` };
    if (!have(bt === "gradlew" || bt === "mvnw" ? "java" : bt) && !looksLikePath(splitCommand(b)[0])) return { ok: false, why: `the build tool "${bt}" (from ${from}) is not installed or not on the PATH` };
  }
  if (!pathLike && !have(toolName(first))) return { ok: false, why: `"${first}" (from ${from}) is not installed or not on the PATH` };
  if (from === "the task" && pathLike && !builds.length) return { ok: false, why: `the task names the program ${first} but gives no build command, so the program could be an old build (add .eta/run.json with "build" and "run")` };
  const start = { argv: [...argv], entry: null, display: argv.join(" "), timeoutMs: builds.length ? 120000 : 40000 };
  if (builds.length) start.build = { cmds: builds, timeoutMs: 300000 };
  if (pathLike) start.exe = [clean(first)];
  return { ok: true, entry: runStr, start, label: "custom (" + from + ")" };
}

// ---------- source reading helpers ----------
const MAIN_C = /\bint\s+main\s*\(|\bvoid\s+main\s*\(|\bmain\s*\(\s*(?:void|int\s+\w+\s*,)/;
function nativeSources(names, exts) { return names.filter((f) => exts.test(f) && !isTestPath(f)); }
const q = (f) => (/[\s"]/.test(f) ? `"${f}"` : f);

// parse names out of build files
export function makeTargets(text, task = "") {
  const out = [];
  const t = String(task || ""); let m;
  const mm = /(?:^|[\s(`])\.\/([\w][\w.-]*)/.exec(t); if (mm) out.push(mm[1]);
  const body = String(text || "");
  for (const re of [/^\s*(?:TARGET|BIN|PROG|PROGRAM|EXE|NAME|OUT|OUTPUT|APP)\s*[:?+]?=\s*([\w./-]+)/gim, /-o\s+(?!\$)([\w./-]+)/g]) { re.lastIndex = 0; while ((m = re.exec(body))) out.push(m[1].replace(/^\.\//, "")); }
  const skip = /^(?:all|clean|test|tests|check|install|run|debug|release|dist|distclean|help|format|lint|\.PHONY|default)$/i;
  const re2 = /^([A-Za-z_][\w.-]*)\s*:(?!=)/gm;
  while ((m = re2.exec(body))) if (!skip.test(m[1]) && !/\.(?:o|a|so|h|c|cpp)$/.test(m[1])) out.push(m[1]);
  return [...new Set(out)].filter((x) => !/[$%*]/.test(x));
}
export function cmakeTargets(text) {
  const out = []; let m; const re = /add_executable\s*\(\s*([\w.-]+)/gi;
  while ((m = re.exec(String(text || "")))) out.push(m[1]);
  return [...new Set(out)].sort((a, b) => Number(/test/i.test(a)) - Number(/test/i.test(b)));
}
const exeCands = (dirs, names) => dirs.flatMap((d) => names.map((n) => (d ? d.replace(/\/$/, "") + "/" : "") + n));

function nativePlan(kind, { task, names, manifests, have, read }) {
  const isC = kind === "c";
  const exts = isC ? /\.c$/i : /\.(?:cpp|cc|cxx)$/i;
  const srcs = nativeSources(names, exts);
  const label = isC ? "C" : "C++";
  // 1. CMake
  if (manifests["CMakeLists.txt"] && have("cmake")) {
    const targets = cmakeTargets(manifests["CMakeLists.txt"]);
    if (!targets.length) return { ok: false, why: "CMakeLists.txt has no add_executable(...)" };
    const bd = BUILD_DIR + "/cmake";
    return { ok: true, entry: "CMakeLists.txt", start: {
      argv: [bd + "/" + targets[0]], entry: null, display: `${bd}/${targets[0]} (built with cmake)`, timeoutMs: 40000,
      build: { cmds: [`cmake -S . -B ${bd} -DCMAKE_BUILD_TYPE=Release`, `cmake --build ${bd} --config Release`], timeoutMs: 600000 },
      exe: exeCands([bd, bd + "/Release", bd + "/Debug", bd + "/bin"], targets.slice(0, 3).flatMap((n) => [n])).flatMap((p) => [p, p + ".exe"]),
    } };
  }
  // 2. Makefile
  const mk = firstOf(Object.keys(manifests), ["Makefile", "makefile", "GNUmakefile"]);
  if (mk) {
    const mkTool = have("make") ? "make" : have("mingw32-make") ? "mingw32-make" : null;
    if (!mkTool) return { ok: false, why: `there is a Makefile but "make" is not installed or not on the PATH` };
    const tg = makeTargets(manifests[mk], task);
    if (!tg.length) return { ok: false, why: `cannot tell which program the Makefile builds (add .eta/run.json with "build" and "run")` };
    return { ok: true, entry: mk, start: {
      argv: ["./" + tg[0]], entry: null, display: `./${tg[0]} (built with ${mkTool})`, timeoutMs: 40000,
      build: { cmds: [mkTool], timeoutMs: 600000 },
      exe: exeCands(["", "bin", "build", "out"], tg.slice(0, 4)).flatMap((p) => [p, p + ".exe"]),
    } };
  }
  // 3. plain compiler on every source file
  if (!srcs.length) return { ok: false, why: `no source files` };
  const cc = (isC ? ["gcc", "cc", "clang"] : ["g++", "c++", "clang++"]).find((c) => have(c));
  if (!cc) return { ok: false, why: `no compiler found (looked for ${(isC ? "gcc, cc, clang" : "g++, c++, clang++")}) and the project has no Makefile or CMakeLists.txt` };
  const mains = srcs.filter((f) => { try { return MAIN_C.test(read(f)); } catch { return true; } });
  if (mains.length > 1) return { ok: false, why: `${mains.length} files define main(), so one compiler call cannot build it (add a Makefile, or .eta/run.json)` };
  const out = BUILD_DIR + "/prog";
  const flags = isC ? "-O1 -I. -Iinclude -Isrc" : "-O1 -std=c++17 -I. -Iinclude -Isrc";
  return { ok: true, entry: mains[0] || srcs[0], start: {
    argv: [out], entry: null, display: `${out} (built with ${cc})`, timeoutMs: 40000,
    build: { cmds: [`${cc} ${flags} -o ${out} ${srcs.map(q).join(" ")}${isC ? " -lm" : ""}`], timeoutMs: 300000 },
    exe: [out, out + ".exe"],
  } };
}

// ---------- JVM ----------
export function jvmMainClass({ srcs, read, task, extRe = /\.java$/i, mainRe = /\bpublic\s+static\s+void\s+main\s*\(/ }) {
  const found = [];
  for (const f of srcs.filter((x) => extRe.test(x))) {
    let t = ""; try { t = read(f); } catch {}
    if (!mainRe.test(t)) continue;
    const pkg = /^\s*package\s+([\w.]+)\s*;?/m.exec(t);
    const base = f.split("/").pop().replace(extRe, "");
    found.push({ f, base, fq: (pkg ? pkg[1] + "." : "") + base });
  }
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    const s = String(task || "");
    const named = found.find((x) => new RegExp("\\b" + x.base + "\\b").test(s));
    return named || found.find((x) => /^(?:Main|App|Application|Program)$/.test(x.base)) || null;
  }
  return null;
}
function mainFromBuildFile(manifests) {
  const g = manifests["build.gradle"] || manifests["build.gradle.kts"] || "";
  let m = /mainClass(?:Name)?\s*(?:\.set\()?\s*[=(]?\s*['"]([\w.$]+)['"]/.exec(g) || /<mainClass>([\w.$]+)<\/mainClass>/.exec(manifests["pom.xml"] || "");
  return m ? m[1] : null;
}
function javaPlan({ task, names, manifests, have, read }) {
  const srcs = names.filter((f) => /\.java$/i.test(f) && !isTestPath(f));
  const ver = (() => { const m = /(\d+)(?:\.(\d+))?/.exec(String(have("java") || "")); return m ? +m[1] : 0; })();
  const hasMaven = !!manifests["pom.xml"], hasGradle = !!(manifests["build.gradle"] || manifests["build.gradle.kts"]);
  const jm = jvmMainClass({ srcs, read, task });
  const mainClass = mainFromBuildFile(manifests) || (jm && jm.fq);
  const taskFile = /\bjava\s+(?:-[\w.=:-]+\s+)*([\w./-]+\.java)\b/i.exec(String(task || ""));
  if (hasMaven || hasGradle) {
    if (!mainClass) return { ok: false, why: "cannot tell the main class (no single class with main(), no mainClass in the build file)" };
    if (hasMaven) {
      const mvn = have("mvn") ? "mvn" : null;
      if (!mvn) return { ok: false, why: 'Maven project but "mvn" is not installed or not on the PATH' };
      return { ok: true, entry: mainClass, start: { argv: ["java", "-cp", "{ROOT}/target/classes", mainClass], entry: null, display: `java -cp target/classes ${mainClass} (built with Maven)`, timeoutMs: 40000, build: { cmds: ["mvn -q -B -DskipTests compile"], timeoutMs: 600000 } } };
    }
    const gw = manifests["gradlew"] !== undefined || manifests["gradlew.bat"] !== undefined ? (process.platform === "win32" ? "gradlew.bat" : "./gradlew") : (have("gradle") ? "gradle" : null);
    if (!gw) return { ok: false, why: 'Gradle project but neither a Gradle wrapper nor "gradle" was found' };
    return { ok: true, entry: mainClass, start: { argv: ["java", "-cp", "{ROOT}/build/classes/java/main", mainClass], entry: null, display: `java -cp build/classes/java/main ${mainClass} (built with Gradle)`, timeoutMs: 40000, build: { cmds: [`${gw} -q --console=plain classes`], timeoutMs: 600000 } } };
  }
  // no build tool: one file runs directly, several files go through javac
  if (srcs.length === 1 || taskFile) {
    if (ver && ver < 11) return { ok: false, why: "Java 11 or newer is needed to start a source file directly" };
    const entry = taskFile ? clean(taskFile[1]) : srcs[0];
    if (srcs.length > 1) { /* the task names the file; the other files must be reachable by the source launcher, which only works for one file */ }
    if (srcs.length <= 1) return { ok: true, entry, start: { argv: ["java"], entry, display: `java ${entry}`, timeoutMs: 90000 } };
  }
  if (!srcs.length) return { ok: false, why: "no Java files" };
  if (!have("javac")) return { ok: false, why: '"javac" (a JDK) is not installed or not on the PATH' };
  if (!mainClass) return { ok: false, why: "cannot tell which class has main()" };
  const out = BUILD_DIR + "/java";
  return { ok: true, entry: mainClass, start: { argv: ["java", "-cp", "{ROOT}/" + out, mainClass], entry: null, display: `java -cp ${out} ${mainClass} (built with javac)`, timeoutMs: 40000, build: { cmds: [`javac -d ${out} ${srcs.map(q).join(" ")}`], timeoutMs: 300000 } } };
}

// ---------- interpreted languages and project-file launchers ----------
function scriptLang(id, label, ext, bin, pre = [], entries = [], needs = [bin]) {
  return {
    id, label, ext, needs, cmd: new RegExp("\\b" + bin.replace(/[.+*?^$()[\]{}|\\]/g, "\\$&") + "\\s+(?:-[\\w=.:-]+\\s+)*([\\w./-]+" + ext.source.replace(/^\\\./, "\\.").replace(/\$$/, "") + ")", "i"),
    plan({ names, hint }) {
      let entry = hint || firstOf(names, entries);
      if (!entry) { const top = names.filter((f) => ext.test(f) && !f.includes("/") && !isTestPath(f)); if (top.length === 1) entry = top[0]; }
      if (!entry) return { ok: false, why: `cannot tell which ${label} file starts the program` };
      return { ok: true, entry, start: { argv: [bin, ...pre], entry, display: [bin, ...pre, entry].join(" "), timeoutMs: 30000 } };
    },
  };
}

export const EXTRA_LANGS = [
  { id: "cpp", label: "C++", ext: /\.(?:cpp|cc|cxx)$/i, cmd: /\bg\+\+|\bclang\+\+|`\s*c\+\+/i, needs: [], plan: (ctx) => nativePlan("cpp", ctx) },
  { id: "c", label: "C", ext: /\.c$/i, cmd: /\bgcc\b|\bclang\b(?!\+)|\bcmake\b|`\s*(?:make|cc|mingw32-make)\b/i, needs: [], plan: (ctx) => nativePlan("c", ctx) },
  scriptLang("perl", "Perl", /\.pl$/i, "perl", [], ["main.pl", "app.pl", "cli.pl", "script.pl"]),
  scriptLang("lua", "Lua", /\.lua$/i, "lua", [], ["main.lua", "app.lua", "cli.lua"]),
  scriptLang("r", "R", /\.r$/i, "Rscript", [], ["main.R", "main.r", "app.R", "script.R"]),
  scriptLang("bash", "shell", /\.sh$/i, "bash", [], ["main.sh", "run.sh", "app.sh", "cli.sh"]),
  scriptLang("julia", "Julia", /\.jl$/i, "julia", [], ["main.jl", "app.jl"]),
  scriptLang("elixir", "Elixir", /\.exs$/i, "elixir", [], ["main.exs", "app.exs"]),
  scriptLang("racket", "Racket", /\.rkt$/i, "racket", [], ["main.rkt"]),
  scriptLang("nim", "Nim", /\.nim$/i, "nim", ["c", "-r", "--hints:off", "--verbosity:0"], ["main.nim", "app.nim"]),
  scriptLang("dart", "Dart", /\.dart$/i, "dart", ["run"], ["bin/main.dart", "main.dart", "bin/app.dart"]),
  {
    id: "swift", label: "Swift", ext: /\.swift$/i, cmd: /\bswift run\b/i, needs: ["swift"],
    plan({ manifests }) {
      if (!("Package.swift" in manifests)) return { ok: false, why: "no Package.swift" };
      return { ok: true, entry: "Package.swift", start: { argv: ["swift", "run", "-q"], entry: null, display: "swift run -q", timeoutMs: 300000 } };
    },
  },
  {
    id: "zig", label: "Zig", ext: /\.zig$/i, cmd: /\bzig build run\b/i, needs: ["zig"],
    plan({ manifests }) {
      if (!("build.zig" in manifests)) return { ok: false, why: "no build.zig" };
      return { ok: true, entry: "build.zig", start: { argv: ["zig", "build", "run", "--"], entry: null, display: "zig build run --", timeoutMs: 300000 } };
    },
  },
  {
    id: "haskell", label: "Haskell", ext: /\.hs$/i, cmd: /\b(?:stack|cabal) run\b/i, needs: [],
    plan({ manifests, have }) {
      const cabal = Object.keys(manifests).find((f) => /\.cabal$/i.test(f));
      if (("stack.yaml" in manifests) && have("stack")) return { ok: true, entry: "stack.yaml", start: { argv: ["stack", "run", "--"], entry: null, display: "stack run --", timeoutMs: 600000 } };
      if (cabal && have("cabal")) return { ok: true, entry: cabal, start: { argv: ["cabal", "run", "-v0", "--"], entry: null, display: "cabal run -v0 --", timeoutMs: 600000 } };
      return { ok: false, why: "no stack.yaml or .cabal file with stack or cabal installed" };
    },
  },
  {
    id: "deno", label: "Deno", ext: /^$/, cmd: /\bdeno run\b/i, needs: ["deno"],
    plan({ names, manifests, task }) {
      if (!("deno.json" in manifests) && !("deno.jsonc" in manifests)) return { ok: false, why: "no deno.json" };
      const entry = firstOf(names, ["main.ts", "mod.ts", "main.js", "src/main.ts", "cli.ts"]);
      if (!entry) return { ok: false, why: "cannot tell which Deno file starts the program" };
      return { ok: true, entry, start: { argv: ["deno", "run", "-A"], entry, display: `deno run -A ${entry}`, timeoutMs: 40000 } };
    },
  },
];

// Java replaces the older single-file adapter in leanlangs.mjs
export function jvmPlan(ctx) { return javaPlan(ctx); }

// pick the first built program that exists (a candidate may or may not have .exe)
export const fillRoot = (argv, root) => (argv || []).map((t) => String(t).split("{ROOT}").join(root));
export function resolveExe(cands, exists) {
  for (const c of cands || []) { if (exists(c)) return c; if (exists(c + ".exe")) return c + ".exe"; }
  return null;
}
