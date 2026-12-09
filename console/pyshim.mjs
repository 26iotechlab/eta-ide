// Linux/macOS: make "python" work when the system only has "python3" (Ubuntu, Debian, Fedora ship no "python").
// 2026-12-09 LIVE-CAUGHT in WSL Ubuntu 24.04: Eta itself runs "python -m py_compile", "python -B -m unittest" (33 places in
// agent.mjs alone) and the model writes "python …" commands; every one failed with "python: not found" (exit 127), so the
// syntax gate and the test gate reported false failures. One mechanism instead of rewriting each command: a tiny
// "python" script that runs python3, in ~/.eta-ide/bin, put first on PATH for this process; every child inherits it.
// Windows: does nothing (Eta ships its own Python there). Importing this module is enough; ensurePython() is exported
// for tests.
import fs from "fs"; import os from "os"; import path from "path";

const onPath = (name, env) => (env.PATH || "").split(path.delimiter).filter(Boolean).find((d) => {
  try { const f = path.join(d, name); fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } });

export function ensurePython(env = process.env, home = os.homedir(), platform = process.platform) {
  if (platform === "win32") return { changed: false, why: "windows" };
  if (onPath("python", env)) return { changed: false, why: "python already on PATH" };
  const py3dir = onPath("python3", env); if (!py3dir) return { changed: false, why: "no python3 either" };
  const bin = path.join(home, ".eta-ide", "bin"), shim = path.join(bin, "python");
  const body = `#!/bin/sh\n# made by Eta IDE: this system has python3 but no "python"\nexec "${path.join(py3dir, "python3")}" "$@"\n`;
  try {
    fs.mkdirSync(bin, { recursive: true });
    let cur = null; try { cur = fs.readFileSync(shim, "utf8"); } catch {}
    if (cur !== body) fs.writeFileSync(shim, body, { mode: 0o755 });
    fs.chmodSync(shim, 0o755);
  } catch (e) { return { changed: false, why: "could not write " + shim + ": " + e.message }; }
  env.PATH = bin + path.delimiter + (env.PATH || "");
  return { changed: true, shim };
}

ensurePython();
