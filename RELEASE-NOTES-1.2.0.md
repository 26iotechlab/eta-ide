# Eta IDE 1.2.0

Previous version: 1.1.0.

## Download

**`EtaIDE-Setup-1.2.0-x64.exe`** below. Windows 10 and 11, 64-bit. Installs for your user only (no administrator rights).
It updates an older Eta IDE in place.

The installer is not signed yet. If Windows SmartScreen says "Windows protected your PC", click **More info**, then
**Run anyway**. Only download Eta IDE from this page or from [26io.com](https://26io.com).

## What is new
- Honest final answers in four kinds: "Done (proven)", "Done, but NOT proven", "Probably not complete" and "Not complete".
  Only plain-code facts (syntax, project tests, builds, missing names) can say "Not complete".
  "Done (proven)" needs tests that fail on the old code and pass now.
- Missing-name check: a changed Python file that uses a name nothing defines or imports is caught before "Done".
- Crash check: if a command Eta ran crashed inside code Eta changed, the answer is "Probably not complete" with the line.
- Same-behaviour check for refactors: when the task says the results must stay the same, Eta runs the old and the new
  code with 300 generated inputs and gives the model the exact cases that differ. Replay on 31 saved runs: all 6 broken
  refactors caught, no false alarms.
- Test writer: when the model's reply is not a test file, Eta now tells it so (before, the same request was sent again).
- Rule tests, a general lean path for multi-file tasks, and many fixes from the 2026-12-07 audit.
- Engine fix: with a browser open, the engine's fast graphics card mode used to switch off (a browser fills a small
  graphics memory window on cards without Resizable BAR), and the model ran about 6 to 7 times slower. The engine now uses
  normal memory for that small buffer instead. Measured on an RTX 3060, same answers in all starts:
  Chrome open: 14.4 tokens per second (3 of 3 starts) instead of 1.9 to 2.7 (3 of 3 starts slow);
  window filled on purpose, Chrome closed: 25.0 instead of 3.3; window free: 23.2 and 25.3 against 25.1 and 25.5.
  This is our own change to the Colibri engine (Apache 2.0); see ETA-CHANGES.txt in the engine folder.

## How much better than 1.1.0
- Tasks solved: about 20% more. Same 11 tasks from Eta's own test set, same PC and model: the early-December engine
  (1.1.0 with small additions) passed 20 of 33 runs (61%); the 1.2.0 engine passed 24 of 33 runs (73%) in three full
  runs on 2026-12-08. The model alone, without Eta, passed 5 of 11 (45%).
- False "Done" answers: 6 in 33 runs before, 4 in 33 runs, then 0 in the 6 runs after the last fixes.
- Speed with a browser open: about 6 times faster (14.4 instead of 1.9 to 2.7 tokens per second).
- Honest limits: the "before" engine is not exactly the 1.1.0 installer; runs of the same tasks have differed by
  2 tasks; the three 1.2.0 runs used the engine as it was during that day, and only 3 tasks were run again on the final code.

## Measured (real runs on an RTX 3060 PC, 8 GB RAM, local model, 2026-12-08)
- 11 tasks from Eta's own test set: 7 of 11 passed the hidden check; wrong "not done" answers fell from 9 to 2.
  An earlier run the same day passed 9 of 11; runs have differed by 2 tasks before, so this is not proven to be a drop.
- Tasks 01, 06 and 07, twice each, after the last fixes: 6 of 6 passed, no false "Done".

## Known limits
- Measured on one PC only (RTX 3060 12 GB, 8 GB RAM). Other graphics cards and smaller PCs were not measured for this version.
- With a browser open the model is still slower than with it closed (about 14 against 25 tokens per second on that PC).
- 4 of the 11 tasks failed in the 2026-12-08 run (3 of them were fixed and passed 6 of 6 retests). Hard tasks can still fail; Eta then says so instead of "Done".
