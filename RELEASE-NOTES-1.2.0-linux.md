# Eta IDE 1.2.0 for Linux

The first Linux build of Eta IDE. It has the same features as Eta IDE 1.2.0 for Windows. It was
tested on Ubuntu 24.04 (running inside Windows WSL), not yet on a real Linux PC. Please report problems as GitHub issues.

## Downloads

| File | For |
|---|---|
| `eta-ide_1.2.0_amd64.deb` | Ubuntu, Debian, Linux Mint (installs Eta IDE in the menu) |
| `eta-ide-1.2.0-linux-x64.tar.gz` | other Linux systems (unpack and run `bin/eta-ide`) |
| `SHA256SUMS.txt` | check that the download is complete |

Install the .deb: `sudo apt install ./eta-ide_1.2.0_amd64.deb`

## Needs

- A 64-bit Intel or AMD processor (x86-64). ARM is not supported yet.
- Ubuntu 22.04 or newer, or another Linux with glibc 2.35 or newer.
- `python3` (Ubuntu has it already; the .deb asks for it).
- For the graphics card: a Vulkan driver (`libvulkan1` and your card's driver).

## What was tested

- The full fast test suite passes on Ubuntu 24.04 (85 of 85 test files; one window test skips itself without a browser),
  with no programs left running afterwards.
- The window opens, the agent panel loads, the agent server answers in 4 to 7 seconds, and nothing is left running after
  the window is closed. Eta's Linux hardware check found the graphics card.
- The bundled model engine was built by us for Linux and gave **exactly the same answer** as on Windows for the same
  question and model (same 247 characters).
- The engine for processors without AVX2 starts on an emulated old processor, where the normal engine refuses.

## Not tested yet

- A normal install of the .deb on a real Linux PC, and the menu entry there.
- Speed on a real Linux PC with its graphics card. The test system had only 5 GB of memory and no graphics access, so
  its speed (0.11 tokens per second) says nothing about a real PC.

## What is different on Linux

- Eta uses the system `python3` (Windows ships its own Python).
- Saved API keys are encrypted with a random key in `~/.eta-ide/.secretkey` that only your user can read. This is
  weaker than Windows' protection when someone copies your whole home folder.
- The model engine (Colibri v2.1.0, with Eta's one fix) is built by us against Ubuntu 22.04's C library, because the
  official v2.1.0 Linux build does not start on Ubuntu 24.04. Only the Qwen engine that Eta uses is included.
- The .tar.gz: Chromium's sandbox helper needs root. Either run once
  `sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox`, or start with `bin/eta-ide --no-sandbox`.
  The .deb does this for you.

## Also in this source update (both systems)

- An engine build for processors without AVX2 (older laptops and PCs). Eta picks it only when AVX2 is missing. It is
  slower (measured about 40% slower with the graphics card, about 4 times slower on the processor alone), but it runs
  where the normal engine cannot start. The Windows installer 1.2.0 does not have it yet; it comes with the next
  Windows release.
- Graphics card memory is now read in GiB (an 8 GB AMD card was shown as 9 GB).
