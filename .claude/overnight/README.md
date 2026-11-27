# Overnight runs

Use these when nobody will be there to answer a permission question. On 2026-09-24 a night run
waited more than four hours on one ([#312](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/312)).

With either file loaded, Claude Code runs in **"don't ask" mode**: anything not allowed in
advance is **refused at once** and the run carries on. Nothing waits for you. That includes
pushing, opening or commenting on a pull request or issue, and deleting. You do those in the
morning.

Rules load only when you name the file at launch. Everyday chats are unchanged.

## The two levels

| Level | File | For | May do |
|---|---|---|---|
| Look | `look.json` | reviews, reading, planning | read the project and plan files, read GitHub, `git fetch`, run the review skill's checks (its handoff file cannot be written), save a report |
| Work | `work.json` | carrying out a plan | the same, plus edit files in a night folder, build, test and commit there |

Both may read the BSF folders, `%USERPROFILE%\Code\bsf-refs` and
`%USERPROFILE%\.claude\plans`, except any `.env` file. The plain forms of `git status`,
`git log` and `git diff` need no rule.

## Start a run

Every command below is for **your own PowerShell window on this PC**. None touches a game
database.

**Look**

```powershell
cd $env:USERPROFILE\Code\BSF; claude --settings .claude/overnight/look.json
```

**Work** needs its own folder, named `BSF-night-<topic>`. Prepare it before bed (replace
`my-topic` and `my-branch`), because installing packages is refused at night:

```powershell
cd $env:USERPROFILE\Code\BSF; git fetch; git worktree add --no-track -b my-branch ..\BSF-night-my-topic origin/main

cd $env:USERPROFILE\Code\BSF-night-my-topic\bsf-server; yarn install

cd $env:USERPROFILE\Code\BSF-night-my-topic; claude --settings .claude/overnight/work.json
```

Start the run **inside** the night folder. `git` aimed at another folder (`git -C`) is refused.

**Check it is on:** the line under the prompt says `don't ask on`. If it does not, stop.

## What to tell the run

- Do not use plan mode or ask questions: nobody can answer.
- Save the report in `%USERPROFILE%\Code\BSF-night-reports\`. Writing under any `.claude`
  folder, including `%USERPROFILE%\.claude\plans\`, is refused.
- Run `git` from the folder it is about, with no `-C`.
- Commit with `./scripts/verify-and-commit.ps1` from `bsf-server`, in PowerShell.

## What this does not protect against

- **The work level is not a sandbox** (a sealed-off space). A run that can edit code and run
  tests can run any program from inside a build, test or commit, including a push. The refusal only catches
  commands Claude itself types.
- A look run started in the main folder also gets this PC's private allow list
  (`.claude/settings.local.json`). A night folder does not get it.
- Make a night folder from `origin/main` or your own branch: a branch's own `.claude`
  settings add to these rules.
- It does not stop the PC going to sleep.

## Undo

- **One step:** start `claude` without `--settings`. The rules are then not loaded.
- **Check it:** in a plain chat that is not in auto mode, ask Claude to run `gh issue view 312` **with PowerShell**. It
  should ask you first. (The Bash form is already allowed on this PC, so it proves nothing.)
- **Remove for good:** revert the commit that added this folder.

## Changing the rules

- Add the exact command, in both the `Bash(...)` and `PowerShell(...)` forms if both are used.
- Never put `*` in the middle of a command, and never allow `git fetch *`, `gh api`, or a script that passes
  its argument to `git` followed by `*`: a flag on them can run a program or write.
- The two files do not include each other. A rule for both levels goes in both.
- Test it with a run that cannot hurt anything, such as `git push --dry-run`, which must be
  refused.
