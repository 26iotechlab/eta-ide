// SECTION1 test: per-file contract section works for "path: text" lines (live-caught task 10). No model.
import { contractSectionFor } from "./agent.mjs";
let p = 0, f = 0; const ck = (n, c) => { c ? p++ : f++; console.log((c ? "  PASS  " : "  FAIL  ") + n); };
const c = "notes/model.py: add tags field; add add_tag(self, tag)\nnotes/storage.py: save tags\nnotes/commands.py: add cmd_tag(args)\nmain.py: add tag command";
ck("model.py section has no cmd_tag", !contractSectionFor(c, "notes/model.py").includes("cmd_tag"));
ck("commands.py section has cmd_tag", contractSectionFor(c, "notes/commands.py").includes("cmd_tag"));
ck("### headings still work", contractSectionFor("### notes/model.py\nadd x\n### main.py\nadd y", "notes/model.py") === "add x");
ck("no section found: whole contract (safe)", contractSectionFor("free text only", "a.py") === "free text only");
console.log(`\n${p} passed, ${f} failed`); process.exit(f ? 1 : 0);
