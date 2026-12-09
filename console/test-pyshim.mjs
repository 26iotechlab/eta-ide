// Test: on Linux/macOS, "python" works when the system only has python3 (pyshim.mjs). No model needed. 2026-12-09.
import fs from "fs"; import os from "os"; import path from "path"; import { spawnSync } from "child_process";
import { ensurePython } from "./pyshim.mjs";
let pass = 0, fail = 0;
const ok = (c, n, g = "") => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : `  (got ${JSON.stringify(g)})`}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eta-pyshim-"));
const mk = (dir, name) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f, "#!/bin/sh\n", { mode: 0o755 }); return f; };

let env = { PATH: path.join(tmp, "none") };
ok(ensurePython(env, tmp, "win32").changed === false && env.PATH === path.join(tmp, "none"), "Windows: nothing changes");

const both = path.join(tmp, "both"); mk(both, "python"); mk(both, "python3"); env = { PATH: both };
ok(ensurePython(env, path.join(tmp, "h1"), "linux").changed === false && env.PATH === both, "a system with \"python\" is left alone");

const only3 = path.join(tmp, "only3"); mk(only3, "python3"); env = { PATH: only3 };
const r = ensurePython(env, path.join(tmp, "h2"), "linux");
const shim = path.join(tmp, "h2", ".eta-ide", "bin", "python");
ok(r.changed && fs.existsSync(shim), "only python3: a \"python\" script is made in ~/.eta-ide/bin", r);
ok(env.PATH.split(path.delimiter)[0] === path.dirname(shim), "and its folder is put first on PATH", env.PATH);
ok(fs.readFileSync(shim, "utf8").includes(path.join(only3, "python3")), "the script runs the real python3");
const again = { PATH: only3 }; ensurePython(again, path.join(tmp, "h2"), "linux");
ok(again.PATH.split(path.delimiter).filter((d) => d === path.dirname(shim)).length === 1, "running it twice puts the folder on PATH once");

env = { PATH: path.join(tmp, "empty") };
ok(ensurePython(env, path.join(tmp, "h3"), "linux").changed === false, "no python3 either: nothing is made");

if (process.platform !== "win32") { // the real thing: this process imported pyshim, so a child can run "python"
  const p = spawnSync("sh", ["-c", "python -c 'import sys; print(sys.version_info[0])'"], { encoding: "utf8" });
  ok(p.status === 0 && p.stdout.trim() === "3", "live: a child process can run \"python\"", (p.stderr || "") + p.stdout);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n========== ${pass} passed, ${fail} failed ==========`);
process.exit(fail ? 1 : 0);
