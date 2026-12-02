---
paths:
  - "deploy/**"
  - "scripts/**"
  - "docs/Deployment.md"
  - "Dockerfile"
  - "docker-compose.yml"
  - "*.ps1"
  - "*.bat"
  - "*.sh"
---

# Traps when deploying, or writing a command someone else will paste

> Code-level traps live in [`gotchas.md`](gotchas.md). Keep the instruction here and the reasoning in the guide each entry links to, and add a one-line title to the *Deep traps* index in [`docs/FAQ.md`](../../docs/FAQ.md) when you add one.

- **Say which shell a command block expects, and quote every value that contains a comma.** Pasted into the other shell it fails in a way that accuses the wrong thing, and no error message mentions quoting. A trailing `\` also joins two lines in Bash and does nothing in PowerShell. [`docs/Deployment.md`](../../docs/Deployment.md#know-which-shell-you-are-in) → *Know which shell you are in*.
- **In a PowerShell script that runs a check, reset `$global:LASTEXITCODE` (never plain `$LASTEXITCODE`), put back any `$env:` value in `finally`, and keep the file plain ASCII.** Each broke a check in the #279 review. **In 5.1 with `$ErrorActionPreference = 'Stop'`, run each native program as `& { $ErrorActionPreference = 'Continue'; & prog.exe ... 2>&1 | Out-Null }`**, or its first line on the error stream stops it part-way, `try`/`catch` or not. [`docs/Development.md`](../../docs/Development.md#writing-a-powershell-script-that-runs-a-check) → *Writing a PowerShell script that runs a check*.
- **Name the account, project and zone on any cloud command that changes something.** A command that names none of them acts on whichever project your tools are currently pointed at, so with more than one, a command meant for a test machine can quietly succeed against the live one. This failure does not announce itself. [`docs/Deployment.md`](../../docs/Deployment.md#know-which-project-you-are-aimed-at) → *Know which project you are aimed at*.
- **Run two game clients on one machine with `launch-game-2p.ps1`, never a hand-typed command.** Two faults in the game stop the battle starting; only the script works around both. [`docs/Development.md`](../../docs/Development.md#two-player-local-test-same-machine) → *Two-Player Local Test*.
- **`xxd in out` writes the file `out`.** Two filenames mean “dump the first into the second”, so a command that reads like an inspection truncates whatever the second name points at. Give it one filename and let the bytes come back to you.
- **`git fetch` and `git ls-remote` are reads only until someone adds `--upload-pack=`, which makes either one run an arbitrary program.** So neither is safe to put on a permission allowlist with a trailing wildcard: the pattern `git fetch *` permits the flag as well as the fetch. Allowlist the exact forms you use, not the verb.
- **While another session is working, start a test server with `yarn build`, then `node build/index.js`, never `start-server.bat`.** The script stops every program named `node` on the PC first, other sessions' servers and test runs included. The server always takes port 8082: beside another session's server, a second one only prints `EADDRINUSE`, and anything sent to localhost:8082 reaches the other session's server. With no `.env` in a worktree, set the one required value on the same line: `$env:JWT_SECRET = "local-test-only"; node build/index.js`. [`docs/FAQ.md`](../../docs/FAQ.md#build--dev-loop) → *Build & dev loop*.
- **Publish a client release as a draft, check it, then publish — a published release cannot be fixed.** GitHub refuses to replace or delete its files, so one wrong sentence in the zip's README costs a new tag and a second 800 MB upload. [`docs/Development.md`](../../docs/Development.md#creating-the-github-release-zip) → *Creating the GitHub Release Zip*.
- **After a production deploy, cut the changelog heading and draft the Community Update in the same session.** [`docs/retrospectives.md`](../../docs/retrospectives.md#a-deploy-nobody-announced-2026-11-18).
- **Wipe a restored production backup as soon as you are done with it, on any machine.** It holds every player's data, the privacy page promises it is deleted straight afterwards, and nothing deletes it for you. [`docs/Deployment.md`](../../docs/Deployment.md#step-7-back-up-off-the-machine) → *Wipe the copies when you are done*.
