// U5 test: big-file read shows a map of the part not shown. NO model. Run: node test-unseenmap.mjs
import fs from "fs"; import os from "os"; import path from "path";
import { unseenMap, Agent } from "./agent.mjs";
let pass = 0, fail = 0;
const check = (n, c, x = "") => { if (c) { pass++; console.log("  PASS  " + n); } else { fail++; console.log("  FAIL  " + n + (x ? " — " + x : "")); } };
// a 900-line python file with a def every 30 lines
const L = []; for (let i = 1; i <= 900; i++) L.push(i % 30 === 1 ? `def fn_${i}(x):` : `    y = x + ${i}`);
const m = unseenMap(L, 350, "big.py");
check("lists a definition after the shown part", /\n  361: def fn_361/.test(m), m.slice(0, 160));
check("does not list definitions already shown", !/fn_331\b/.test(m));
check("caps the list", (unseenMap(L, 0, "big.py", 5).match(/\n  \d+: /g) || []).length === 5 && /more\]/.test(unseenMap(L, 0, "big.py", 5)));
check("nothing added when the whole file was shown", unseenMap(L, 900, "big.py") === "");
check("empty when no definitions follow", unseenMap(Array(500).fill("x = 1"), 350, "d.txt") === "");
// end to end through the real read_file tool
const root = fs.mkdtempSync(path.join(os.tmpdir(), "eta-um-")); fs.writeFileSync(path.join(root, "big.py"), L.join("\n"));
const { runTool } = await import("./agent.mjs").then((x) => ({ runTool: x.runTool || x.execTool || null }));
if (runTool) {
  const out = await runTool("read_file", { path: "big.py" }, { root, log() {} });
  check("read_file result carries the map", /Not shown yet in big\.py/.test(String(out)), String(out).slice(-120));
  const out2 = await runTool("read_file", { path: "big.py", start_line: 351, end_line: 400 }, { root, log() {} });
  check("a later ranged read does not repeat the map", !/Not shown yet/.test(String(out2)));
} else console.log("  (end-to-end tool entry not exported; unit checks only)");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
