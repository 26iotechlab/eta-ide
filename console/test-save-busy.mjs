// Test: while something changes all the time, the chats and runs are still saved at the latest 15 s after the first change (BUG-034).
// NO model, NO GPU, NO internet. Own engine on port 8896 with a temp home folder. Takes about 18 seconds.
import fs from "fs"; import os from "os"; import path from "path"; import { spawn } from "child_process"; import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url)), T = fs.mkdtempSync(path.join(os.tmpdir(), "eta-save-")), PORT = "8896", B = "http://127.0.0.1:" + PORT, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : " (got " + JSON.stringify(g) + ")"}`); };
const child = spawn(process.execPath, ["server.mjs"], { cwd: here, env: { ...process.env, PORT, USERPROFILE: T, HOME: T, ETA_TOKEN: "" }, stdio: "ignore", windowsHide: true });
try {
  let up = false; for (let i = 0; i < 80 && !up; i++) { await sleep(250); up = await fetch(B + "/api/health").then((r) => r.ok, () => false); } ok(up, "the engine started without a model");
  const dir = path.join(T, ".eta-ide"), saved = () => { try { return fs.readdirSync(dir).some((f) => /^state.*\.json$/.test(f)); } catch { return false; } };
  const t0 = Date.now(); let at = 0, n = 0; while (Date.now() - t0 < 18000 && !at) { await fetch(B + "/api/clear-chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ws: path.join(T, "w" + (n++ % 2)) }) }); await sleep(250); if (saved()) at = Date.now() - t0; }
  ok(at > 0 && at <= 16500, "a change every quarter second does not stop the saving", { savedAfterMs: at, changes: n });
} finally { child.kill(); await sleep(300); try { fs.rmSync(T, { recursive: true, force: true }); } catch {} }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
