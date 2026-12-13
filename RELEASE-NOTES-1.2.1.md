# Eta IDE 1.2.1

A security update. Please update. Previous version: 1.2.0.

**Linux:** the Linux version has its own page: [Eta IDE 1.2.1 for Linux](https://github.com/26iotechlab/eta-ide/releases/tag/v1.2.1-linux).

## Download

**`EtaIDE-Setup-1.2.1-x64.exe`** below. Windows 10 and 11, 64-bit. Installs for your user only (no administrator rights).
It updates an older Eta IDE in place.

The installer is not signed yet. If Windows SmartScreen says "Windows protected your PC", click **More info**, then
**Run anyway**. Only download Eta IDE from this page or from [26io.com](https://26io.com).

SHA-256 of the installer: `2b625ec765951c4ac4c9a22efdf4b972e4d463262f310cbc3a8e70b5f1d4091d`

## What is fixed

We attacked Eta IDE ourselves on 2026-12-13 and closed the holes the attacks found:

- **Asking before programs start:** a command that keeps running (a server, or the agent's `start_process`) started
  without asking, even when Eta was set to ask before commands. Now Eta asks first.
- **A secret for each session:** Eta's agent server accepted commands from any other program on the PC, and from other
  Windows users of the same PC. Now every start of the IDE makes a new random secret, and the server refuses calls
  without it.
- **The "/" menu in the agent panel:** names of skills and workflows were shown as HTML, so a project with a crafted file
  name could run script in the panel. Names are now shown as plain text, and the panel page runs only Eta's own scripts.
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

## Also new on Windows

- An engine build for processors without AVX2 (older laptops and PCs). Eta picks it only when AVX2 is missing. It is
  slower (measured about 40% slower with the graphics card, about 4 times slower on the processor alone), but it runs
  where the normal engine cannot start.
- Graphics card memory is now read in GiB (an 8 GB AMD card was shown as 9 GB).

## How it was checked

- The same attacks were run again on the built app: all were blocked.
- 85 security checks, and the full fast test suite: 89 test files pass.
- The installer was installed on a test folder. In the real IDE window the agent panel loaded, worked with its secret,
  and did not run injected script. It uninstalled cleanly.

## Known limits

- Running a project's tests runs that project's code. Only run projects you are willing to run on your PC.
- The installer is not code-signed yet.
- Tested on one PC.
