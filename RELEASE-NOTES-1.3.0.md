# Eta IDE 1.3.0

A safety update with an Agent panel that is easier to read and lighter for slow PCs. Please update. Previous version: 1.2.2.

**Linux:** the Linux version has its own page: [Eta IDE 1.3.0 for Linux](https://github.com/26iotechlab/eta-ide/releases/tag/v1.3.0-linux).

## Download

**`EtaIDE-Setup-1.3.0-x64.exe`** below. Windows 10 and 11, 64-bit. Installs for your user only (no administrator rights).
It updates an older Eta IDE in place.

The installer is not signed yet. If Windows SmartScreen says "Windows protected your PC", click **More info**, then
**Run anyway**. Only download Eta IDE from this page or from [26io.com](https://26io.com).

SHA-256 of the installer: `27b7c1c588d504f2b4b48009c0b95ef3d351a2aeda230ee7c0fc25573a048cd8`

## What is fixed

- **Links in a downloaded project:** a project could contain a link to a file or folder outside itself. Eta read that
  text as project text and could send it to the model you use, also to a cloud model. The Project, Skills, Agents and Tools
  screens could also change or delete files behind such a link. Now Eta refuses that. If the project's own `.eta` folder
  leads out of the project, the agent does not start there and tells you why.
- **Undo and folder links on Windows:** if your project had a folder link to a place outside, Undo could also change or
  delete files in that outside folder. Now Undo leaves everything behind such a link alone.
- **Exact test values for the agent:** when a failing test printed a lot of text, Eta cut the text first and read the
  expected value after that. So the agent could get a value with its end missing. Now it gets whole values from the full
  text. We did not measure how many more tasks this solves.
- **Text in other languages:** letters in Tamil, Chinese and other languages, and emoji, could break when Eta saved a file
  or showed the output of a program. They stay whole now.
- **Saving:** while Eta was busy without a pause, your chats and runs were not saved. Now they are saved at the latest
  15 seconds after a change.
- **Outside packages:** we updated the picture reader, because one of its parts had a published fault (zod,
  GHSA-mrhx-c7xc-m3w5).
- **After the end:** a code card could look busy after you stopped a run, and two answers at the same time could mix in one
  bubble. Both are fixed.
- **Following the output:** the panel stopped following new output after a tall block. Now it stops only when you scroll up.
- **Code changes** were shown with an empty line between all lines. That is gone.

## What is new in the Agent panel

- **Easier to read:** larger text, even gaps between letters, more room between lines, stronger contrast, and no text under
  12 pixels.
- **Small motion that tells you what Eta is doing:** one sign each for thinking, writing, working and waiting for you. If
  your system is set to less motion, nothing moves.
- **Lighter on slow PCs:** showing an answer while it is written needed 1.9 seconds of processor work instead of 8.5 in our
  test (300 pieces of text, processor slowed 4 times). This is the panel only. The model itself is not faster.
- **Honest speed text:** the speed is now called "tokens per second". A token is a short piece of a word. Before, we wrote
  "words per second", and that promised a little too much.

## How it was checked

- The fast test suite on Windows: 93 test files, 4,833 checks, all pass. Three of these files are new and cover the fixes above.
- A separate AI reviewer, which did not write the changes, checked them and found more faults, among them the one in Undo.
  Those faults are fixed in this version. No outside company has checked Eta IDE.
- The installer was run on one PC, in a separate test folder. 11 checks in the real window passed three times. Then it was
  uninstalled.
- No test with the graphics card was run for this version.

## Known limits

- We did not measure the agent again for this version. We do not claim that it solves more tasks than 1.2.0.
- If you keep rules or skills outside a project and link them into it, Eta no longer reads them there. Put skills for all
  your projects in the `.eta/skills` folder in your home folder.
- Running a project's tests runs that project's code. Only run projects you are willing to run on your PC.
- The installer is not code-signed yet.
- Tested on one PC.
