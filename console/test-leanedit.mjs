// W4 (2026-12-07): EDIT blocks for Python files. Plain code puts the changed top-level pieces in place; anything unsure is refused.
// Run: node test-leanedit.mjs
import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import { spawnSync } from "node:child_process";
import { pyTopSegments, spliceTopLevelPy, parseLeanEdits } from "./agent.mjs";
import { LEANG_EDIT_TEXT, LEANG_SYSTEM, LEANG_SYSTEM_CODE, leangSystemFor, leanGeneralRepairMsg, leanGeneralPrompt } from "./leangeneral.mjs";
let pass = 0, fail = 0;
const ok = (c, name, detail) => { if (c) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); } };

const OLD = [
  '"""A tiny tool.',
  '',
  'Usage: python tool.py',
  '"""',
  'import os',
  'import sys',
  '',
  'LIMIT = 3',
  'NAMES = [',
  '    "a",',
  ']',
  '',
  '',
  'def load(path):',
  '    return []',
  '',
  '',
  'class Store:',
  '    def get(self):',
  '        return 1',
  '',
  '',
  'def main():',
  '    print(load("x"))',
  '',
  '',
  'if __name__ == "__main__":',
  '    main()',
  ''].join("\n");

console.log("1. segments");
{
  const s = pyTopSegments(OLD).filter((x) => x.kind !== "gap");
  ok(s.map((x) => x.kind + ":" + x.key).join(",") === "doc:__doc__,import:import os,import:import sys,assign:LIMIT,assign:NAMES,def:load,def:Store,def:main,main:__main__", "doc, imports, constants (one over several lines), functions, class and main are found", s.map((x) => x.kind + ":" + x.key));
}
console.log("2. replace one function: every other line stays the same");
{
  const r = spliceTopLevelPy(OLD, "def load(path):\n    with open(path) as f:\n        return f.read().split()\n");
  ok(!r.error && r.replaced.join() === "def:load" && r.added.length === 0, "one function replaced", r);
  ok(r.text === OLD.replace("def load(path):\n    return []", "def load(path):\n    with open(path) as f:\n        return f.read().split()"), "the rest of the file is byte for byte the same", r.text);
}
console.log("3. a new function, a new import and a changed constant");
{
  const r = spliceTopLevelPy(OLD, "import json\n\nLIMIT = 5\n\ndef save(path, items):\n    json.dump(items, open(path, 'w'))\n");
  ok(!r.error, "accepted", r.error);
  const t = r.text || "";
  ok(/^import sys\nimport json$/m.test(t), "the new import goes after the last import", t.slice(0, 200));
  ok(/^LIMIT = 5$/m.test(t) && !/^LIMIT = 3$/m.test(t), "the constant is replaced in place");
  ok(t.indexOf("def save(") > t.indexOf("def main(") && t.indexOf("def save(") < t.indexOf('if __name__'), "a new function goes before the main block", t.slice(t.indexOf("def main(")));
}
console.log("4. a changed class, a changed main block, a new docstring");
{
  const r = spliceTopLevelPy(OLD, '"""A better tool."""\n\nclass Store:\n    def get(self):\n        return 2\n\nif __name__ == "__main__":\n    sys.exit(main())\n');
  ok(!r.error && /class Store:\n    def get\(self\):\n        return 2/.test(r.text) && /sys\.exit\(main\(\)\)/.test(r.text) && /^"""A better tool\."""/.test(r.text) && !/Usage: python tool\.py/.test(r.text), "class, main block and docstring replaced", r.error || r.text.slice(0, 120));
}
console.log("5. refused: a method alone, a bare statement, an empty block");
{
  const a = spliceTopLevelPy(OLD, "    def get(self):\n        return 2\n");
  ok(!!a.error && /inside its complete class/.test(a.error), "a method alone is refused (it must come inside its class)", a);
  const b = spliceTopLevelPy(OLD, "print('hi')\n");
  ok(!!b.error, "a bare top-level call is refused", b);
  ok(!!spliceTopLevelPy(OLD, "\n\n").error, "an empty EDIT block is refused");
}
console.log("6. Windows line ends in the old file");
{
  const r = spliceTopLevelPy(OLD.replace(/\n/g, "\r\n"), "def load(path):\n    return [1]\n");
  ok(!r.error && /def load\(path\):\r\n    return \[1\]/.test(r.text) && /class Store/.test(r.text) && !/[^\r]\n/.test(r.text), "an old file with \\r\\n is read, spliced, and keeps its \\r\\n line ends", r.error || r.text.slice(0, 80));
}
console.log("7. parse EDIT blocks from a reply");
{
  const e = parseLeanEdits("=== EDIT: lib/a.py ===\ndef go():\n    return 1\n=== END ===\n=== FILE: b.py ===\nX=1\n=== END ===\n=== EDIT: ../x.py ===\ndef y():\n    pass\n=== END ===\n");
  ok(e.length === 1 && e[0].rel === "lib/a.py" && e[0].edit === "def go():\n    return 1\n", "one EDIT block read; a FILE block and an unsafe path are not EDIT blocks", e);
  const f = parseLeanEdits("=== EDIT: a.py ===\ndef a():\n    return 1\n=== EDIT: b.py ===\ndef b():\n    return 2\n=== END ===\n");
  ok(f.length === 2 && /return 1\n$/.test(f[0].edit), "a block without END stops at the next block header", f);
}
console.log("8. the prompts offer EDIT only for Python");
{
  ok(LEANG_SYSTEM.includes(LEANG_EDIT_TEXT) && LEANG_SYSTEM_CODE.includes(LEANG_EDIT_TEXT), "the Python system prompts describe EDIT blocks");
  ok(!leangSystemFor("javascript").includes("=== EDIT:") && !leangSystemFor("go").includes("=== EDIT:"), "other languages get no EDIT text");
  ok(leangSystemFor("python") === LEANG_SYSTEM, "Python (and unknown) keep the full text");
  ok(/EDIT block/.test(leanGeneralRepairMsg({ report: { problems: ["x"] }, edit: true })) && !/EDIT/.test(leanGeneralRepairMsg({ report: { problems: ["x"] } })), "the repair message mentions EDIT only when it is allowed");
  ok(/EDIT block/.test(leanGeneralPrompt({ task: "t", files: [], report: { problems: ["x"] }, edit: true })) && !/EDIT/.test(leanGeneralPrompt({ task: "t", files: [], report: { problems: ["x"] } })), "the fresh repair prompt too");
}
console.log("9. real tasks: the reference change sent as EDIT blocks gives the same functions as the reference (skipped when the tasks are not here)");
{
  const T = "D:/eta-ide/dev-scratch/reality/tasks/10-feature-5files";
  if (!fs.existsSync(T)) console.log("SKIP task folder not found");
  else {
    let all = true; const bad = [];
    for (const rel of ["main.py", "notes/commands.py", "notes/formatting.py", "notes/model.py", "notes/storage.py"]) {
      const ot = fs.readFileSync(path.join(T, "start", rel), "utf8"), nt = fs.readFileSync(path.join(T, "ref", rel), "utf8");
      const oldText = new Map(pyTopSegments(ot).map((x) => [x.kind + ":" + x.key, x.text]));
      const N = pyTopSegments(nt);
      const edit = N.filter((x) => x.kind !== "gap" && oldText.get(x.kind + ":" + x.key) !== x.text).map((x) => x.text).join("\n\n\n") + "\n";
      const r = spliceTopLevelPy(ot, edit); if (r.error) { all = false; bad.push(rel + ": " + r.error); continue; }
      const got = new Map(pyTopSegments(r.text).filter((x) => x.kind !== "gap").map((x) => [x.kind + ":" + x.key, x.text]));
      for (const x of N.filter((x) => x.kind !== "gap")) if (got.get(x.kind + ":" + x.key) !== x.text) { all = false; bad.push(rel + ": " + x.kind + ":" + x.key); }
    }
    ok(all, "task 10: all 5 files rebuilt from EDIT blocks have exactly the reference's pieces", bad);
  }
}
console.log(`\nleanedit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
