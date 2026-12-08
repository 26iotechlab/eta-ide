# Eta IDE benchmarks

Eta IDE makes an open-source model finish coding tasks it fails on its own. Same model, same PC, same tasks:
the agent turns **20 % into about 65 %** of tasks solved.

## What was tested

- **Model:** Qwen3.8 35B-A3B (open weights, 3 B active), 3-bit quant, running fully on a normal home PC
  (RTX 3060 12 GB, 8 GB RAM). No cloud, no API key.
- **Tasks:** small coding exercises in Python and JavaScript, in the style of the Aider polyglot benchmark.
  Each task has a task text and a hidden test suite. A task counts only when the hidden tests pass.
- **Three setups, same tasks:**
  1. **Plain model:** one call, the model's answer is written to the file, nothing else.
  2. **Eta 0.1.1 agent (before):** the earlier full engine with plan, steps and checks.
  3. **Eta 1.1.0 agent (now):** the new "lean path" (first draft, run the tests, up to 2 targeted repairs,
     never end worse than the first draft), with a write gate on every file write.

## Results

| Setup | Tasks passed |
|---|---|
| Eta 0.1.1 agent (before), 10 tasks | 2 of 10 (**20 %**) |
| Plain model, no agent, 50 task runs | 25 of 50 (50 %) |
| **Eta 1.1.0 agent**, same 10 tasks | 13 of 20 (**65 %**) |
| **Eta 1.1.0 agent**, all 50 task runs | **34 of 50 (68 %)** |

- Agent against its own earlier version: **20 % to 65 %**, about 3 times more tasks solved.
- Agent against the plain model: **68 % against 50 %** on the same runs.
- Four runs on two task sets: 9/10 and 13/20 on set A, 5/10 and 7/10 on set B for the agent.

### Example: one full run, 10 tasks (seed 4, second run)

| Task | Plain model | Eta 1.1.0 |
|---|---|---|
| js-list-ops | pass | pass |
| js-parallel-letter-frequency | fail | **pass** |
| js-twelve-days | fail | **pass** |
| js-variable-length-quantity | fail | **pass** |
| py-affine-cipher | pass | pass |
| py-beer-song | pass | pass |
| py-bottle-song | pass | pass |
| js-connect | fail | fail |
| py-connect | fail | fail |
| py-scale-generator | fail | fail |
| **Total** | **4 of 10** | **7 of 10** |

In this run the agent solved every task the plain model solved, and three more. It never lost a task the plain
model won.

## Eta 1.2.0 (11 tasks on small real projects, 2026-12-03 to 2026-12-08)

Same PC and model. 11 tasks from Eta's own test set of small real projects. A task counts only when its hidden
check passes.

| Run | Passed | False "Done" |
|---|---|---|
| Early-December engine (1.1.0 with small additions), 3 rounds of 11 tasks, 2026-12-03 | 20 of 33 (61 %) | 6 |
| 1.2.0 engine, 3 full runs of 11 tasks, 2026-12-08 (rows below) | 24 of 33 (73 %) | 4 |
| Model alone, no Eta, 11 tasks, 2026-12-07 | 5 of 11 (45 %) | - |
| All 11 tasks, morning run | 8 of 11 | 1 |
| All 11 tasks, afternoon run | 9 of 11 | 1 |
| All 11 tasks, with the new honest answers, before the last fixes | 7 of 11 | 2 (tasks 01 and 06) |
| Tasks 01, 06 and 07, twice each, after the fixes | 6 of 6 | 0 |

- The last fixes: a crash check, a same-behaviour check for refactors (300 generated inputs, old code against new),
  and a test writer that tells the model when its reply was not a test file.
- Against the early-December engine: about 20 % more tasks solved (73 % against 61 %).
- In the 11-task run, wrong "not done" answers (the work was fine, the agent said it was not) fell from 9 to 2.
- Honest limit: runs of the same tasks have differed by 2 tasks before, so 9 against 7 is not proven to be a real drop.
  The 6 of 6 retest covers only 3 tasks; the other 8 were not run again after the fixes.

Engine speed with a browser open (same PC, short answer, 64 tokens):

| Engine | Chrome open | Chrome closed |
|---|---|---|
| 1.1.0 engine | 1.9 to 2.7 tokens/s (graphics card mode off) | 25.1 and 25.5 tokens/s |
| 1.2.0 engine | 14.4 tokens/s (3 of 3 starts) | 23.2 and 25.3 tokens/s |

## Why it works

- The agent keeps the model's first answer as a floor. A repair can only replace it when it scores better.
- Failed tests are shown to the model as an exact "expected / received" difference, so a repair is targeted.
- If the first draft is weak, the next round starts fresh instead of patching a bad base.
- A write gate refuses copied, cut-off or broken files before they reach disk.

## Honest scope

- These are small tasks with tests. Hard algorithm tasks (connect, pov, scale-generator) still fail for both setups.
- Runs are noisy: the plain model alone scored between 4/10 and 9/10 on different days. Treat the gap to the plain
  model as "clearly not worse, probably better", and the gain over 0.1.1 as the main result.
- Not measured yet: big projects, tasks without tests, many-file changes, languages other than Python and JavaScript.
- A model call can take several minutes on a weak PC. Speed work continues.

Reproduce: `dev-scratch` harness scripts are not published; the engine tests are in `console/test-*.mjs`
(`node console/test-all.mjs`, 3,700+ checks).
