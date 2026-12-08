// U1 test: typo-tolerant edit tier. NO model, NO GPU. Run: node test-editfuzzy.mjs
import { applyOneEdit } from "./agent.mjs";
let pass = 0, fail = 0;
const check = (n, c, x = "") => { if (c) { pass++; console.log("  PASS  " + n); } else { fail++; console.log("  FAIL  " + n + (x ? " — " + x : "")); } };

const src = [
  "def load(path):",
  "    with open(path, 'r') as fh:",
  "        data = json.load(fh)",
  "    return data",
  "",
  "def save(path, data):",
  "    with open(path, 'w') as fh:",
  "        json.dump(data, fh, indent=2)",
  "    return True",
].join("\n");

// 1. model dropped a quote / changed a word: should apply in the right place
let r = applyOneEdit(src, "    with open(path, 'r) as fh:\n        data = json.loads(fh)", "    with open(path, 'r', encoding='utf-8') as fh:\n        data = json.load(fh)");
check("typo in two lines is applied", r.ok && r.fuzzy && r.text.includes("encoding='utf-8'"), JSON.stringify(r).slice(0, 160));
check("typo edit touched only the load() block", r.ok && r.text.includes("json.dump(data, fh, indent=2)") && r.text.includes("def save"));

// 2. wrong indentation + typo
r = applyOneEdit(src, "with open(path, 'w) as fh:\n    json.dump(data, fh, indent=2)", "with open(path, 'w', encoding='utf-8') as fh:\n    json.dump(data, fh, indent=2)");
check("indent drift + typo is applied and re-indented", r.ok && r.text.includes("    with open(path, 'w', encoding='utf-8') as fh:"), JSON.stringify(r).slice(0, 160));

// 3. unrelated text must NOT apply
r = applyOneEdit(src, "class Foo:\n    def bar(self):\n        return 42", "x");
check("unrelated search is rejected", !r.ok);

// 4. single line is never fuzzy-applied
r = applyOneEdit(src, "    retrun True", "    return False");
check("single-line fuzzy is rejected", !r.ok);

// 5. two equally good places: refuse
const twin = "def a():\n    x = compute(one)\n    return x\n\ndef b():\n    x = compute(one)\n    return x\n";
r = applyOneEdit(twin, "    x = compute(on)\n    return x", "    x = 0\n    return x");
check("two equal places are refused (no wrong-place edit)", !r.ok);

// 6. a changed number must not be accepted
r = applyOneEdit(src, "        json.dump(data, fh, indent=4)\n    return True", "x\ny");
check("different number is refused", !r.ok);

// 7. exact path unchanged
r = applyOneEdit(src, "    return data", "    return data or {}");
check("exact match still exact (not marked fuzzy)", r.ok && !r.fuzzy);

// 8. 'did you mean' hint still given on failure
r = applyOneEdit(src, "def zzz(path):\n    pass", "y");
check("failure still returns a clear reason", !r.ok && /not found/i.test(r.reason));

// 9. unchanged context line keeps the FILE's real text, not the model's slip
{
  const f9 = ["def total(self):", "    disc = pricing.bulk_discount(sub, self.units())", "    after = round(sub - disc, 2)", "    return after", ""].join("\n");
  const r9 = applyOneEdit(f9, ["    disc = pricing.bulk_discount(sub, self.units)", "    after = round(sub - disc, 2)"].join("\n"), ["    disc = pricing.bulk_discount(sub, self.units)", "    after = round(sub - disc, 4)"].join("\n"));
  check("unchanged line keeps real text (no copy slip written)", r9.ok && r9.text.includes("self.units())") && r9.text.includes("round(sub - disc, 4)"), JSON.stringify(r9).slice(0, 200));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
