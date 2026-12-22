# Eta IDE 1.2.2

A small safety update. Please update. Previous version: 1.2.1.

**Linux:** the Linux version has its own page: [Eta IDE 1.2.2 for Linux](https://github.com/26iotechlab/eta-ide/releases/tag/v1.2.2-linux).

## Download

**`EtaIDE-Setup-1.2.2-x64.exe`** below. Windows 10 and 11, 64-bit. Installs for your user only (no administrator rights).
It updates an older Eta IDE in place.

The installer is not signed yet. If Windows SmartScreen says "Windows protected your PC", click **More info**, then
**Run anyway**. Only download Eta IDE from this page or from [26io.com](https://26io.com).

SHA-256 of the installer: `373ef072d1381948d06d54f5084331cba3b4a7f307cb319044d5ba31c4f8e6c9`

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

- The fast test suite on Windows: 90 test files, 4,760 checks, all pass.
- This installer was installed on one Windows 11 PC and opened five times. The same 10 checks in the real window passed each
  time, including the new Project tab. It was then removed again.

## Known limits

- The agent does not solve more tasks than in 1.2.0. This version changes safety and the panel only.
- While the block list file is damaged, your own blocked commands are not active. Eta warns you, and its built-in checks
  still work. Saving the list in the Project tab repairs the file.
- Running a project's tests runs that project's code. Only run projects you are willing to run on your PC.
- The installer is not code-signed yet.
- Tested on one PC.
