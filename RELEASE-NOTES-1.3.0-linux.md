# Eta IDE 1.3.0 for Linux

A safety update with an Agent panel that is easier to read and lighter for slow PCs. Please update. Built from the same code
as Eta IDE 1.3.0 for Windows. It was tested on Ubuntu 24.04 (inside Windows WSL). Please report problems as GitHub issues.

## Downloads

| File | For |
|---|---|
| `eta-ide_1.3.0_amd64.deb` | Ubuntu, Debian, Linux Mint (installs Eta IDE in the menu) |
| `eta-ide-1.3.0-linux-x64.tar.gz` | other Linux systems (unpack and run `bin/eta-ide`) |
| `SHA256SUMS.txt` | check that the download is complete |

Install the .deb: `sudo apt install ./eta-ide_1.3.0_amd64.deb`

## Needs

- A 64-bit Intel or AMD processor (x86-64). ARM is not supported yet.
- Ubuntu 22.04 or newer, or another Linux with glibc 2.35 or newer.
- `python3` (Ubuntu has it already; the .deb asks for it).
- For the graphics card: a Vulkan driver (`libvulkan1` and your card's driver).

## What is fixed

- **Links in a downloaded project:** a project could contain a link to a file or folder outside itself. Eta read that
  text as project text and could send it to the model you use, also to a cloud model. The Project, Skills, Agents and Tools
  screens could also change or delete files behind such a link. Now Eta refuses that. If the project's own `.eta` folder
  leads out of the project, the agent does not start there and tells you why.
- **Exact test values for the agent:** when a failing test printed a lot of text, Eta cut the text first and read the
  expected value after that. So the agent could get a value with its end missing. Now it gets whole values from the full
  text. We did not measure how many more tasks this solves.
- **Text in other languages:** letters in Tamil, Chinese and other languages, and emoji, could break when Eta saved a file
  or showed the output of a program. They stay whole now.
- **Saving:** while Eta was busy without a pause, your chats and runs were not saved. Now they are saved at the latest
  15 seconds after a change.
- **Outside packages:** we updated the picture reader, because one of its parts had a published fault (zod,
  GHSA-mrhx-c7xc-m3w5).
- **Agent panel:** it follows new output until you scroll up, code changes have no empty lines between them, and cards do
  not look busy after a run ended.

## What is new in the Agent panel

- **Easier to read:** larger text, even gaps between letters, more room between lines, stronger contrast, and no text under
  12 pixels.
- **Small motion that tells you what Eta is doing:** one sign each for thinking, writing, working and waiting for you. If
  your system is set to less motion, nothing moves.
- **Lighter on slow PCs:** showing an answer while it is written needed 1.9 seconds of processor work instead of 8.5 in our
  test (on Windows, 300 pieces of text, processor slowed 4 times). This is the panel only. The model itself is not faster.

## How it was checked

- The fast test suite on Linux: 91 test files, 4,530 checks, all pass. Two more test files were skipped, because they need a
  browser that this test system does not have. They passed on Windows with the same code.
- A separate AI reviewer, which did not write the changes, checked them and found more faults. Those faults are fixed in
  this version. No outside company has checked Eta IDE.
- The .deb package was unpacked and started, and 8 checks in the real window passed. Installing it with apt was not tested
  for this version.
- No test with the graphics card was run for this version.

## Known limits

- We did not measure the agent again for this version. We do not claim that it solves more tasks than 1.2.0.
- If you keep rules or skills outside a project and link them into it, Eta no longer reads them there. Put skills for all
  your projects in the `.eta/skills` folder in your home folder.
- Running a project's tests runs that project's code. Only run projects you are willing to run on your PC.
- Tested inside WSL, not yet on a real Linux PC.
