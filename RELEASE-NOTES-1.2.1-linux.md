# Eta IDE 1.2.1 for Linux

A security update. Please update. Built from the same code as Eta IDE 1.2.1 for Windows. It was tested on Ubuntu 24.04
(inside Windows WSL). Please report problems as GitHub issues.

## Downloads

| File | For |
|---|---|
| `eta-ide_1.2.1_amd64.deb` | Ubuntu, Debian, Linux Mint (installs Eta IDE in the menu) |
| `eta-ide-1.2.1-linux-x64.tar.gz` | other Linux systems (unpack and run `bin/eta-ide`) |
| `SHA256SUMS.txt` | check that the download is complete |

Install the .deb: `sudo apt install ./eta-ide_1.2.1_amd64.deb`

## Needs

- A 64-bit Intel or AMD processor (x86-64). ARM is not supported yet.
- Ubuntu 22.04 or newer, or another Linux with glibc 2.35 or newer.
- `python3` (Ubuntu has it already; the .deb asks for it).
- For the graphics card: a Vulkan driver (`libvulkan1` and your card's driver).

## What is fixed

We attacked Eta IDE ourselves on 2026-12-13 and closed the holes the attacks found:

- **Asking before programs start:** a command that keeps running (a server, or the agent's `start_process`) started
  without asking, even when Eta was set to ask before commands. Now Eta asks first.
- **A secret for each session:** Eta's agent server accepted commands from any other program on the PC, and from other
  users of the same PC. Now every start of the IDE makes a new random secret, and the server refuses calls without it.
- **The "/" menu in the agent panel:** names of skills and workflows were shown as HTML. On Linux a file name can contain
  `<` and `>`, so a project with a crafted file name could run script in the panel. Names are now shown as plain text,
  and the panel page runs only Eta's own scripts. Checked on Linux: with 1.2.0 such a name ran its script, with 1.2.1
  it is shown as text and runs nothing.
- **The language bridge (port 8714):** a website open in a browser could ask it to rename code and save files. It now
  refuses browsers and any caller without the secret.
- **The pull request button:** a branch name chosen by a project could run a command. Names are now checked, and git
  runs without a command shell.
- **Git settings inside a downloaded project:** a project's git settings could start a program when Eta looked at the
  project (the Changes view, the undo point before each agent run, file history). Eta's own git calls now switch those
  settings off. Git LFS keeps working. In a folder you trust, git works as usual.
- **Published pages (`publish_artifact`):** each page link now carries its own key. Without it, other programs on the PC
  cannot read the page. A link made with 1.2.0 needs a new publish.
- **Browser panel:** only web addresses (http and https) are passed to your system browser.
- Also fixed: memory notes with normal names (for example `notes.md`) were not listed.

## How it was checked

- The full fast test suite passes on Ubuntu 24.04 (88 test files; one window test skips itself without a browser),
  including 85 security checks.
- The window opens from the unpacked .deb, the agent panel loads and works with its secret, injected script does not
  run, and nothing is left running after the window is closed.

## Known limits

- Running a project's tests runs that project's code. Only run projects you are willing to run on your PC.
- Tested inside WSL, not yet on a real Linux PC.
