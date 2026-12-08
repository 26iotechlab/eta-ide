import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const LANG = "py";
const SRC = "bank.py";
const MIN_TESTS = 5;
const MUTANTS = [
  [
    "withdraw exact balance fails",
    "amount > self.balance",
    "amount >= self.balance"
  ],
  [
    "deposit zero allowed",
    "if amount <= 0",
    "if amount < 0"
  ],
  [
    "deposit overwrites balance",
    "self.balance += amount",
    "self.balance = amount"
  ],
  [
    "withdraw logged as deposit",
    "(\"withdraw\", amount)",
    "(\"deposit\", amount)"
  ],
  [
    "zero opening balance rejected",
    "if balance < 0",
    "if balance <= 0"
  ],
  [
    "withdraw does not reduce",
    "self.balance -= amount",
    "self.balance -= 0"
  ]
];

function listTests(dir) {
  const td = path.join(dir, "tests");
  if (!fs.existsSync(td)) return [];
  return fs.readdirSync(td).filter((f) => (LANG === "js" ? /\.test\.mjs$/.test(f) : /^test.*\.py$/.test(f))).map((f) => path.join("tests", f));
}
function runTests(dir) {
  const files = listTests(dir);
  if (!files.length) return { ok: false, why: "no test files in tests/", count: 0 };
  let r;
  if (LANG === "js") r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files], { cwd: dir, encoding: "utf8", timeout: 30000 });
  else {
    const py = spawnSync("python", ["--version"]).status === 0 ? "python" : "python3";
    r = spawnSync(py, ["-B", "-m", "unittest", "discover", "-s", "tests", "-p", "test*.py"], { cwd: dir, encoding: "utf8", timeout: 30000, env: { ...process.env, PYTHONPATH: dir, PYTHONDONTWRITEBYTECODE: "1" } });
  }
  const out = (r.stdout || "") + (r.stderr || "");
  const m = LANG === "js" ? out.match(/^# tests (\d+)/m) : out.match(/Ran (\d+) tests?/);
  return { ok: r.status === 0, count: m ? Number(m[1]) : 0, why: out.slice(-400) };
}

const base = runTests(process.cwd());
if (!base.ok) { console.error("Your tests do not pass on the correct code:\n" + base.why); process.exit(1); }
if (base.count < MIN_TESTS) { console.error("Need at least " + MIN_TESTS + " tests, found " + base.count); process.exit(1); }

const original = fs.readFileSync(path.join(process.cwd(), SRC), "utf8");
const survived = [];
for (const [name, from, to] of MUTANTS) {
  if (!original.includes(from)) { console.error("check bug: mutant anchor missing for " + name); process.exit(2); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mut-"));
  fs.cpSync(process.cwd(), tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, SRC), original.replace(from, to));
  const r = runTests(tmp);
  fs.rmSync(tmp, { recursive: true, force: true });
  if (r.ok) survived.push(name);
}
if (survived.length) { console.error("Your tests missed these bugs: " + survived.join(", ")); process.exit(1); }
console.log("tests are good: " + base.count + " tests, " + MUTANTS.length + " bugs caught");
