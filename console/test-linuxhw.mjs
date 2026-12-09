// Test: Linux graphics card detection without nvidia-smi (pickLinuxGpu) and the panel's "stop the running command"
// on Linux (killChildren). No model needed. 2026-12-09.
import { spawn } from "child_process";
import { pickLinuxGpu } from "./agent.mjs";
import { killChildren } from "./terminal.mjs";
let pass = 0, fail = 0;
const ok = (c, n, g = "") => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : `  (got ${JSON.stringify(g)})`}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("== graphics card from /sys/class/drm");
let g = pickLinuxGpu([{ vendor: "0x8086", vramBytes: "" }, { vendor: "0x1002", vramBytes: "8573157376" }]);
ok(g && g.vendor === "amd" && g.vramGB === 8, "laptop with Intel + AMD: the AMD card with its real memory wins", g);
g = pickLinuxGpu([{ vendor: "0x1002", vramBytes: "4278190080" }], { amd: "Advanced Micro Devices, Inc. [AMD/ATI] Lexa PRO [Radeon 540/540X/550/550X]" });
ok(g && /Radeon 540/.test(g.name) && g.vramGB === 4, "the real name from lspci is used when there is one", g);
g = pickLinuxGpu([{ vendor: "0x8086", vramBytes: "" }]);
ok(g && g.vendor === "intel" && g.vramGB === 0, "Intel only: shares the main memory, so 0 own memory", g);
ok(pickLinuxGpu([{ vendor: "0x1234", vramBytes: "1" }]) === null && pickLinuxGpu([]) === null && pickLinuxGpu(null) === null, "unknown or no card: none");

if (process.platform !== "win32") {
  console.log("== stop the running command, keep the shell (Linux)");
  const sh = spawn("bash", [], { stdio: ["pipe", "ignore", "ignore"], detached: true });
  sh.stdin.write("sleep 300 & sleep 301\n"); await sleep(800);
  const n = killChildren(sh.pid);
  await sleep(300);
  ok(n >= 2, "both running commands are stopped", n);
  ok(sh.exitCode === null && !sh.killed, "the shell itself keeps running");
  try { process.kill(-sh.pid, "SIGKILL"); } catch {}
} else console.log("  (skip: the Linux process part runs on Linux only)");
console.log(`\n========== ${pass} passed, ${fail} failed ==========`);
process.exit(fail ? 1 : 0);
