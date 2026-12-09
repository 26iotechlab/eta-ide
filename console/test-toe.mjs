// TOE1 test: no model, no GPU. Run: node test-toe.mjs
import { testsOfExistingRoute, topLevelNames, missingNames, looksLikePython, makeMutants, trimCutTail } from "./testsofexisting.mjs";
import fs from "fs"; import os from "os"; import path from "path"; import { spawnSync } from "child_process";
import "./pyshim.mjs"; // Linux: "python" works when only python3 exists, as in Eta itself (2026-12-09)
let pass = 0, fail = 0;
const check = (n, c, x = "") => { if (c) { pass++; console.log("  PASS  " + n); } else { fail++; console.log("  FAIL  " + n + (x ? " - " + x : "")); } };
const T = (process.env.ETA_REALITY || (process.platform === "win32" ? "D:/eta-ide/dev-scratch/reality" : "/mnt/d/eta-ide/dev-scratch/reality")) + "/tasks/07-write-tests-textutils"; // WSL sees D: as /mnt/d
const src = fs.readFileSync(T + "/start/textutils.py", "utf8");
const snap = new Map([["textutils.py", src]]);
const task = fs.readFileSync(T + "/task.txt", "utf8");
let r = testsOfExistingRoute(task, snap);
check("task 07 routes", r.ok && r.src === "textutils.py" && r.testRel === "tests/test_textutils.py" && r.module === "textutils", JSON.stringify(r));
check("fix-bug task is not routed", !testsOfExistingRoute("Fix the bug in textutils.py and add tests", snap).ok);
check("plain build task is not routed", !testsOfExistingRoute("Build a calculator in calc.py", snap).ok);
check("existing test file blocks route", !testsOfExistingRoute("Write tests for textutils.py in tests/test_textutils.py", new Map([["textutils.py", src], ["tests/test_textutils.py", "x"]])).ok);
check("two sources are not routed", !testsOfExistingRoute("Write tests for textutils.py and other.py", new Map([["textutils.py", src], ["other.py", "x=1"]])).ok);
const names = topLevelNames(src);
check("names found", names.has("slugify") && names.has("truncate") && names.has("parse_duration") && !names.has("wrap"), [...names].join(","));
check("invented import is caught", missingNames("from textutils import slugify, wrap\n", "textutils", src).join() === "wrap");
check("good import passes", missingNames("from textutils import (slugify,\n  truncate)\n", "textutils", src).length === 0);
check("module.attr invention caught", missingNames("import textutils\ntextutils.wrap('x')\ntextutils.slugify('a')\n", "textutils", src).join() === "wrap");
check("prose is not python", !looksLikePython("The file `tests/__init__.py` does not exist in the project."));
check("test file is python", looksLikePython("import pytest\nfrom textutils import slugify\n"));
const mut = makeMutants(src, 14);
check("mutants made, none in docstrings", mut.length >= 6 && mut.every((m) => !/Hello, World|exactly `width`/.test(src.split("\n")[m.line - 1] || "")), String(mut.length));
check("boundary mutant present", mut.some((m) => /<= -> </.test(m.what)) || makeMutants(src, 99).some((m) => /<= -> </.test(m.what)));
check("unit-size mutant present", makeMutants(src, 99).some((m) => m.what === "60 -> 61"));
// real run: reference tests must kill most mutants
const refT = T + "/ref/tests/test_textutils.py";
if (fs.existsSync(refT)) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "toe-")); fs.mkdirSync(tmp + "/tests");
  fs.copyFileSync(refT, tmp + "/tests/test_textutils.py");
  const runIt = (code) => { fs.writeFileSync(tmp + "/textutils.py", code); return spawnSync("python", ["-B", "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_textutils.py"], { cwd: tmp, encoding: "utf8" }).status; };
  check("reference tests pass on real source", runIt(src) === 0);
  const all = makeMutants(src, 99); let killed = 0; for (const m of all) if (runIt(m.text) !== 0) killed++;
  console.log(`  info  reference tests killed ${killed} of ${all.length} mutants`);
  check("reference tests kill most mutants", killed / all.length >= 0.6);
} else console.log("  skip  no reference tests");
// cut-off reply: keep the complete tests, drop the unfinished last one
{
  const full = "import pytest\nfrom textutils import slugify\n\ndef test_a():\n    assert slugify('A b') == 'a-b'\n\n@pytest.mark.parametrize('x', [1, 2])\ndef test_b(x):\n    assert x\n\ndef test_c():\n    assert slugify('Hel";
  const t = trimCutTail(full);
  check("trimCutTail drops the unfinished last test", t.includes("def test_b") && !t.includes("def test_c") && !t.includes("Hel"));
  const r = spawnSync("python", ["-c", "import ast,sys; ast.parse(sys.stdin.read())"], { input: t });
  check("trimCutTail result is valid python", r.status === 0, String(r.stderr || ""));
  const dec = trimCutTail("def test_a():\n    pass\n@pytest.mark.skip\ndef test_b():\n    assert (1,");
  check("trimCutTail keeps a decorator with its dropped function", dec.includes("def test_a") && !dec.includes("skip"));
  check("trimCutTail gives empty when no complete test is left", trimCutTail("import x\ndef test_only():\n    assert (") === "");
  check("trimCutTail gives empty on empty input", trimCutTail("") === "");
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
