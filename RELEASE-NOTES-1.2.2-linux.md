# Eta IDE 1.2.2 for Linux

A small safety update. Please update. Built from the same code as Eta IDE 1.2.2 for Windows. It was tested on Ubuntu 24.04
(inside Windows WSL). Please report problems as GitHub issues.

## Downloads

| File | For |
|---|---|
| `eta-ide_1.2.2_amd64.deb` | Ubuntu, Debian, Linux Mint (installs Eta IDE in the menu) |
| `eta-ide-1.2.2-linux-x64.tar.gz` | other Linux systems (unpack and run `bin/eta-ide`) |
| `SHA256SUMS.txt` | check that the download is complete |

Install the .deb: `sudo apt install ./eta-ide_1.2.2_amd64.deb`

## Needs

- A 64-bit Intel or AMD processor (x86-64). ARM is not supported yet.
- Ubuntu 22.04 or newer, or another Linux with glibc 2.35 or newer.
- `python3` (Ubuntu has it already; the .deb asks for it).
- For the graphics card: a Vulkan driver (`libvulkan1` and your card's driver).

## What is fixed

- **Blocked commands:** a command on your own block list (`.eta/commands.json`) could still start when the agent ran it as
  a program that keeps running. Eta still asked first, unless "Edit automatically" was on. Now your list covers both ways.
- **A damaged list:** a typing mistake in that file switched your whole list off, and Eta did not say so. Now Eta tells
  you, in the run and in the Project tab.
- **The "fewer checks" list:** a project can list commands that skip some of Eta's safety checks. In a folder you trusted,
  that list could change later, for example through a git pull, and Eta used the new entries. Now the list is off until you
  confirm it. Any new entry switches it off again. If you use such a list, confirm it once in the Project tab.

## What is new

- **Project tab** in the Agent panel (cube button): write the commands Eta must not run in this project, and read, change or
  delete the notes Eta keeps about it.
- **Expected speed before the download:** the first screen shows the expected speed of the recommended model before you
  download it, and says plainly when it will be slow on your PC.

## How it was checked

- The fast test suite on Linux: 89 test files, 4,488 checks, all pass. One more test file was skipped, because it needs a
  browser that this test system does not have.
- The .deb package was unpacked and started, and 8 checks in the real window passed, including the new Project tab.
  Installing it with apt was not tested for this version.

## Known limits

- The agent does not solve more tasks than in 1.2.0. This version changes safety and the panel only.
- While the block list file is damaged, your own blocked commands are not active. Eta warns you, and its built-in checks
  still work. Saving the list in the Project tab repairs the file.
- Running a project's tests runs that project's code. Only run projects you are willing to run on your PC.
- Tested inside WSL, not yet on a real Linux PC.
