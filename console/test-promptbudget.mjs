// test-promptbudget.mjs: the fixed tool text sent with every step must not GROW (weak PCs have 8k windows).
// Baseline measured 2026-12-04 (estimate = characters / 3.5): all 41 tools ~5138 tokens, TOOLS_TEXT ~1332, a narrowed step 1739-2319 (docx step is the largest).
// Rule (from Mingbird): a new tool or longer description must be paid for by shortening something else. Lower a ceiling when you shrink.
import { TOOLS, TOOLS_TEXT, narrowToolsForStep } from "./agent.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
const tok = (s) => Math.ceil(String(s).length / 3.5);
const CEIL_ALL = 5300, CEIL_TEXT = 1400, CEIL_STEP = 2400;

ok(tok(JSON.stringify(TOOLS)) <= CEIL_ALL, `all tools ${tok(JSON.stringify(TOOLS))} tokens > ${CEIL_ALL}`);
ok(tok(TOOLS_TEXT) <= CEIL_TEXT, `TOOLS_TEXT ${tok(TOOLS_TEXT)} tokens > ${CEIL_TEXT}`);
const steps = ["Add a verbose flag to cli.py", "rename function foo to bar everywhere", "research how to use requests retries", "run the tests and fix failures", "create a new module utils.py", "debug the failing import and check diagnostics", "write a docx report of the results"];
for (const s of steps) {
  const names = narrowToolsForStep(s);
  const sub = TOOLS.filter((t) => names.includes(t.name || t.function?.name));
  const t = tok(JSON.stringify(sub));
  ok(t <= CEIL_STEP, `step "${s}": ${t} tokens > ${CEIL_STEP}`);
  ok(names.length < TOOLS.length, `step "${s}": narrowing did not reduce the tool list`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
