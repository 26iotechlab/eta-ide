// U6 test: the user edits a file while the agent works. NO model, NO GPU. Run: node test-userEdit.mjs [--baseline]
import fs from "fs"; import os from "os"; import path from "path";
import { Agent } from "./agent.mjs";
let pass = 0, fail = 0;
const check = (n, c, x = "") => { if (c) { pass++; console.log("  PASS  " + n); } else { fail++; console.log("  FAIL  " + n + (x ? " — " + x : "")); } };
const root = fs.mkdtempSync(path.join(os.tmpdir(), "eta-ue-"));
const f = path.join(root, "app.py");
fs.writeFileSync(f, "def a():\n    return 1\n");
// the agent object: _writeFile is stubbed to do what the real one ends with: replace the whole file
const fake = { root, _writeFile: async (args) => { fs.writeFileSync(path.join(root, args.path), "def a():\n    return 2\n"); return "Wrote app.py"; }, _landGate: Agent.prototype._landGate };
const W = (a) => Agent.prototype.writeFile.call(fake, { path: "app.py" }, [], () => {}, {}, "");
// the agent reads the file (what the main loop records)
Agent.prototype._noteSeen?.call(fake, "app.py", fs.readFileSync(f, "utf8"));
// the user adds a line meanwhile
fs.writeFileSync(f, "def a():\n    return 1\n\n# USER NOTE: keep me\n");
const r1 = await W();
const after1 = fs.readFileSync(f, "utf8");
check("rewrite over a user edit is refused the first time", /NOT WRITTEN/.test(String(r1)), String(r1).slice(0, 120));
check("the user's text is still on disk after the refusal", after1.includes("USER NOTE: keep me"));
const kept = fs.existsSync(path.join(root, ".eta", "user-edits")) ? fs.readdirSync(path.join(root, ".eta", "user-edits")) : [];
check("a copy of the user's version is saved", kept.length === 1 && fs.readFileSync(path.join(root, ".eta", "user-edits", kept[0]), "utf8").includes("USER NOTE"));
// after the model reads again, the write goes through
Agent.prototype._noteSeen?.call(fake, "app.py", fs.readFileSync(f, "utf8"));
const r2 = await W();
check("after a fresh read the write is allowed", !/NOT WRITTEN/.test(String(r2)) && fs.readFileSync(f, "utf8").includes("return 2"), String(r2).slice(0, 100));
// no false alarm: file the agent wrote itself, then writes again with no user edit
const r3 = await W();
check("no false alarm when nobody touched the file", !/NOT WRITTEN/.test(String(r3)), String(r3).slice(0, 100));
// a file the agent never read is not blocked
fs.writeFileSync(path.join(root, "other.py"), "x=1\n");
const r4 = await Agent.prototype.writeFile.call({ ...fake, _seen: new Map() }, { path: "other.py" }, [], () => {}, {}, "");
check("a file never read is not blocked", !/NOT WRITTEN/.test(String(r4)));
// after the refusal was shown once and the model does not re-read, the second try is allowed (no endless loop)
Agent.prototype._noteSeen?.call(fake, "app.py", fs.readFileSync(f, "utf8"));
fs.writeFileSync(f, "def a():\n    return 2\n# edit two\n");
const r5 = await W(); const r6 = await W();
check("refused once, then allowed (no loop)", /NOT WRITTEN/.test(String(r5)) && !/NOT WRITTEN/.test(String(r6)), String(r5).slice(0, 40) + " | " + String(r6).slice(0, 40));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
