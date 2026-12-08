// U7 test: proof card says what is still open. NO model. Run: node test-proofcard-open.mjs
import { buildProofCard } from "./proofcard.mjs";
let pass = 0, fail = 0; const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${c ? "" : " (got " + JSON.stringify(g) + ")"}`); };
const LOCAL = ["http://127.0.0.1:8080"];
let c = buildProofCard({ events: [{ type: "done", files: [], warnings: ["command still failing: pytest -q", "2 steps skipped"] }], bases: LOCAL });
ok(c.open.items.length === 2 && /Still open: command still failing: pytest -q; 2 steps skipped\./.test(c.open.text), "warnings become open items", c.open);
c = buildProofCard({ events: [{ type: "done", files: [], warnings: [] }], bases: LOCAL });
ok(c.open.items.length === 0 && /Nothing left open/.test(c.open.text), "clean run says nothing is open", c.open);
c = buildProofCard({ events: [], bases: LOCAL });
ok(c.open && c.open.items.length === 0, "run without a done event does not crash", c.open);
c = buildProofCard({ events: [{ type: "done", files: [], warnings: ["a", "b", "c", "d", "e"] }], bases: LOCAL });
ok(/\(\+2 more\)/.test(c.open.text), "long list is shortened in the text", c.open.text);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
