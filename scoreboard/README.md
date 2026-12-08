# Eta IDE scoreboard

A public test of how often Eta IDE really solves small coding tasks with a local model.

## What it measures

- 30 small coding tasks, each in its own folder under `tasks/`.
- Each task is run 3 times (the model can give a different answer each time). That is 90 runs.
- A run **passes** only if a hidden check script exits with code 0 on the folder the agent worked in.
- The pass rate is the number of passed runs divided by the number of runs. Nothing else.

Task mix:

| Kind | Tasks |
|---|---|
| Bug fix | 10 |
| Add a feature | 8 |
| Small refactor | 4 |
| Write tests | 4 |
| Multi-file change | 4 |

Languages are Node.js (JavaScript) and Python 3 only. No packages need to be installed.
Difficulty (easy, medium, hard) is written in each `task.json`.

## What is in a task folder

- `task.json` : id, title, category, language, difficulty, the prompt for the agent, and the list of starting files.
- `start/` : the starting code. Only this folder is given to the agent.
- `check.mjs` or `check.py` : the hidden check. The agent never sees it.
- `solution/` : a known correct answer. It is used only to prove the task can be passed. The agent never sees it.

"Write tests" tasks are checked in a stricter way: the agent's tests must pass on the correct code and must FAIL on several deliberately broken copies of it.

## Prove the tasks are fair (no model needed)

```
node verify-tasks.mjs
```

For every task this checks that the hidden check FAILS on the starting code and PASSES with the solution applied.
Expected last line: `30 of 30 tasks verified`.

## How to run the scoreboard

You need a free PC, a local model, and the Eta engine already running. The runner does not start the engine or any model.

1. Start the Eta engine yourself and make sure the model works.
2. Look at the plan first (starts nothing):
   ```
   node run-scoreboard.mjs --dry-run
   ```
3. Run it:
   ```
   node run-scoreboard.mjs
   ```
   Options:
   - `--runs 3` runs per task (default 3)
   - `--only bug-,feat-01` run only tasks whose id contains one of these words
   - `--timeout-min 15` maximum minutes per run (default 15)
   - `--out folder` where to write results (default `results/<time>/`)
   - Environment variable `ETA_ENGINE_URL` sets the engine address (default `http://127.0.0.1:8710`).

For each run the runner copies `start/` to a new temp folder, sends the prompt to the engine (`POST /api/message`, falling back to `POST /api/spawn`), waits until the run is finished (`GET /api/run`), then runs the hidden check. Runs go one after another, never in parallel.
If the agent asks a question or asks for approval, the runner approves and tells it to use its best judgment, so no run waits for a human.

## What you get

In the results folder:

- `results.json` : every single run (task, run number, engine status, pass or fail, seconds, check output), plus totals.
- `results.md` : a readable table with overall rate, rate by category, one line per task, and a list of ALL failures.
- `workspaces/` : the final files of every run, so anyone can look at what the agent really did.

The files are rewritten after every run, so a crash or a stop still leaves honest partial results (marked "NOT FINISHED").

## Honest-claims rules

1. Report only what ran. A number in a public claim must come from a `results.json` that exists and is published.
2. Show the failures. Publish `results.md` as it is, including the failures list. Do not remove or re-run bad tasks quietly.
3. No estimates as results. Do not write "about 80%" from a guess, from a smaller sample, or from a different model. A partial run is reported as partial ("41 of 90 runs finished").
4. Always say which model, which engine version, which computer, and the date.
5. Time-outs and engine errors count as not passed, and are listed. They are never dropped.
6. Do not change a task, its check, or the prompt after seeing results, unless you publish the change and re-run everything.
7. Do not tune the model or the engine on these 30 tasks and then claim the score as general. If you do tune on them, say so.
8. The tasks are small and the sample is small (30 tasks). The score shows how Eta does on this set. It is not a general quality score. Say that next to the number.
9. A task that no run can pass is a result too. Report it as a failure. Fix it only by the rule 6 process.
