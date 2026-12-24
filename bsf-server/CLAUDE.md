# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

A custom server reimplementing the backend for **The Banner Saga Factions** (a defunct multiplayer turn-based strategy game). The game client is an Adobe AIR/Flash app that communicates with this Express server over HTTP long-polling. All client protocol details were reverse-engineered from recordings of the original servers made in 2022. Those recordings are a **download**, not part of a copy of this repository — get them from the [`reference-captures` release](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/releases/tag/reference-captures) and unpack **each into its own folder** under `data/game_captures/extracted/`, as [`docs/Development.md`](docs/Development.md#official-fiddler-captures) explains.

## Working Style

**Every action falls in one of three buckets, by how far its effects reach.** *Does its effect leave this machine?* That is **REACH**, and any `gcloud` or live-server `curl` counts. *If not, does it change anything, inside the repository or outside it?* That is **CHANGE**. Neither is **LOOK**: a read changes nothing, so `gh issue view` is a look even though it asks GitHub.

| Bucket | Examples | What happens |
|---|---|---|
| **LOOK** | `git log`, `grep`, `wc`, `Read`, `gh issue view` | Runs immediately with its one-line description |
| **CHANGE** | `git commit`, a `sqlite3` write | One-line gloss — what it does / what it changes / how to undo — then `y` |
| **REACH** | `git push`, `gh pr create`, `curl` at the live server, any `gcloud` | Gloss **plus what it makes public**, then `y` |

**Gloss every command that changes something, not only the ones that edit files.**

**For file edits, a third question sets how much explanation comes first: *does it touch `src/`, or anything else that runs?*** Edits under `docs/`, `misc/` and `.claude/rules/` are the one kind of CHANGE with no `y`: they are explained inline as they are made. Edits to anything that runs — `src/`, `test/`, `deploy/`, scripts, `package.json`, the `Dockerfile`, `docker-compose.yml`, any `.env*` file — and **any `.claude/` settings file, hook script or command file** get the full treatment before the `y`: **what it does**, **why we need it**, **any tradeoff or risk**, in plain English a non-programmer can follow. Why those `.claude/` files count as code, and why every changing command is glossed: [the cases](docs/retrospectives.md#the-server-guide-cases-behind-its-rules). The user replies **y** to approve and **n** to decline, and each new batch of changes needs its own `y`, even after an earlier "go ahead".

**This section steers what a session tries; the `ask` rules in the settings files are what Claude Code enforces.** They make the common REACH commands prompt even in auto mode, so do not trim them to save a prompt. **[`AGENTS.md`](../AGENTS.md) says the same in words for Antigravity, a coding tool that enforces neither file: change both together.**

**Write shorter, in the same plain voice.** CI fails a new `CHANGELOG.md` entry over **120 words** (its `*Technical:*` line does not count) and a pull-request body over **250**; anything longer goes on the issue. Existing entries and bodies are not rewritten to fit. **Never write a *because* you have not traced into the code, and fix a wrong explanation by deleting it rather than rewriting it.**

## The backlog, and how work moves

**The live backlog is the public [BSF Roadmap board](https://github.com/orgs/Banner-Saga-Factions/projects/3).** Pick from its [Now](https://github.com/orgs/Banner-Saga-Factions/projects/3/views/4) view, top first. Priority stays as the `P0`–`P3` labels, which say how bad a thing is if nobody fixes it, not when it will be done. [`misc/Plan-Master-Roadmap.md`](misc/Plan-Master-Roadmap.md) only explains the order and where its old table went.

- **One item in progress at a time** — one wave, one chat, one pull request.
- **Process work waits while a v1.0 issue is open and unstarted.** Process work is tidying documents, rules and tooling ([why it needs a rule](docs/retrospectives.md#the-server-guide-cases-behind-its-rules)).
- **A card moves to Ready only when its issue stands on its own.** If you had to read a plan file to understand it, the issue is not finished. A new issue carries an "Acceptance criteria" section: statements somebody could check, which the review is held to.
- **A new issue is filed complete, in either repository.** In the same step that creates it: its Effort on the board, one `P0`–`P3` label, one of `bug`, `enhancement`, `documentation` or `question` (tests and developer tools are `enhancement`, "check whether X" is `question`), `security` where it crosses a security boundary, and a blocked-by link or parent for any dependency it names. A client issue must first be added to the board by hand (see the trap below).
- **Verify in game is a real step.** Some claims are settled only by starting the client and looking; those items are not Done until somebody has. Before asking a person to play, offer to drive the game yourself: both sides if possible, otherwise one. The client's `run-bsf-client` skill says how.
- **Nothing outside the board records status.** A document may link to an issue; it may not say the issue is ready, blocked, postponed or done. Dated history ("shipped 2026-08-27, #91") is fine, and a plan's status line says what the document *is*, not where its work stands.
- **Once a month:** empty the Inbox, re-read Parked, and check that anything whose confidence is marked Measured still is.

**Where a relationship goes.** GitHub has two built-in links between issues: a **blocked-by link** says one issue waits on another, and **sub-issues** group several issues under a parent issue.

| Relationship | Where |
|---|---|
| One issue cannot sensibly start before another lands | a blocked-by link on the issue |
| A family of issues | sub-issues under a parent issue |
| Waiting on something outside the backlog — a rebuilt client, two players, a look at the running game, a decision | the board's **Blocked by** field |
| "Better to do this one first" | the order of the **Now** view |

Link only a dependency somebody has **observed**, not a theory.

**Each field answers one question.** Status is where the work stands (*Parked* means looked at and set aside); Track is how soon it is planned, so a parked card has none; Milestone is which release it belongs to; Effort is how big the work is: *XS* under an hour, *S* one small pull request, *M* one full wave (one chat, one pull request), *L* several waves. The `P0`–`P3` labels answer a different question again — how bad it is if left alone — so a `P3` inside v1.0 is normal rather than a mistake, and the four labels carry their own one-line definitions on GitHub; read them there instead of keeping a second copy here. Do not add an option that repeats another field.

**One trap:** the board's setting that adds new issues automatically covers `BSF-Custom-Server` only, and a free GitHub organisation gets one such setting, so add an issue from any other repository by hand. The exception is a sub-issue of a card already on the board, which a separate setting adds.

*Technical:* `gh` 2.91.0 has no flag for issue links; use the `addBlockedBy` and `addSubIssue` GraphQL mutations. `gh issue view N --comments` prints nothing in Git Bash, and putting `GH_PAGER=cat` in front stops the pre-approval matching, so read comments with `gh issue view N --json comments --jq '.comments[].body'`.

## Commands

The `yarn` commands are in [`docs/Development.md`](docs/Development.md#run-server): *Run Server* and *Automated Tests*.

**start-server.bat** — builds, kills any running node process, then starts fresh. Always use this instead of `node build/index.js` directly, except beside another session (see `.claude/rules/ops.md`) — running the old build after code changes is the most common cause of "my change isn't working" during testing.  
**test-2p-match.bat** — headless 2-player API smoke test (login → queue → match creation).  
**launch-game-2p.ps1** — launches two players side by side in one window, in versus mode against localhost. Do not type the command by hand instead: the script works around two faults that otherwise stop the battle starting ([`docs/Development.md`](docs/Development.md#two-player-local-test-same-machine)).  
**deploy-test.ps1 / deploy-production.ps1** — run *Deploying Code Changes* from the workstation: any pushed branch to the test machine, `main` only to production. Machines and accounts come from the git-ignored `deploy-targets.local.psd1`. Both change a real server, so they count as REACH, and the user runs them.  
**launch-game-test-server.ps1** — `-Mode TwoPlayer|Queue|VsAI` against the test machine, after looking up its current address. The lookup is a `gcloud` call, so it counts as REACH too.

A pre-commit hook runs `yarn build && yarn test` automatically — commits are blocked if either fails. Use `scripts/verify-and-commit.ps1 -Message "..."` to commit instead of a plain `git commit` — it runs that same check once, keeps the full output in `logs/` instead of printing it, and skips the hook's own redundant second run. It needs PowerShell 7.3 or newer (`pwsh`), and it checks the working folder, so unstaged edits are built and tested too. See #279.

## After Completing Changes

After finishing any bug fix, stream, or feature, follow this order — do not skip steps:
1. If only a hand check, such as launching the game, can settle something, offer to drive the game yourself; otherwise ask the user to run it and wait.
2. Then ask: "Do you want me to update the documentation to reflect these changes?"
3. Only after docs are updated (or skipped), ask: "Do you want me to create a commit?" If yes, stage the intended files by name and run `scripts/verify-and-commit.ps1 -Message "..."` — it builds and tests once and then commits, instead of a separate `yarn test` round-trip followed by a commit that silently re-runs the same check. If it reports a build or test failure, fix the regression and try again before committing. Give that call a 10-minute timeout (`timeout: 600000`, the most the command tool allows) instead of the default 2 minutes. This helper is the exception to the root guide's "ask the user to run `yarn build`/`yarn test`" rule.

Do not update docs or commit automatically. Always prompt first.

## Commit Messages

Write commit messages in plain English that a non-programmer could read and understand:
- The subject line should say **what changed and why**, not which files or functions were touched
- Avoid technical shorthand, function names, or file paths in the subject line
- Add a short body note with the technical detail (affected files, function names) for AI agents and future developers

Good:
```
Fix crash when exiting a battle after the opponent disconnects

Battle exit route was not guarded against a null opponent reference.
Affected: src/services/battle/battleRouter.ts
```

Bad: `feat: fix null ref in battleRouter.ts exit handler`

Use a conventional prefix (`fix:`, `chore:`, `docs:`) only when it genuinely adds clarity, but never at the expense of plain-English meaning.

## Changelog Entries

When adding to `CHANGELOG.md`, write each entry so a non-coder can understand it. For every fix or change, the prose body must cover:

- **What was wrong** — in plain English, with no function names, file paths, or library terms (don't say `crypto.randomBytes`, `startsWith`, `Promise.all`, etc., in the body)
- **Why it mattered** — the real-world impact: what could an attacker do, what could a player see, what was at risk
- **What the fix does** — described in the same plain-English register

End each entry with a single italicised `*Technical:*` line (or short paragraph) that names the actual files, functions, dependencies, or settings, so future developers and AI agents can still grep for them.

The goal is the same as for commit messages: a non-programmer reads the changelog and understands what changed; an engineer can still find the file in 15 seconds via `grep`. Trivial one-line fixes can collapse the prose to a single sentence plus the technical line. Security or behaviour-changing items typically need 3–6 sentences before the `*Technical:*` line.

**Swapping a technical unit for a plain one makes the number attached to it wrong.** Replacing a unit is a fresh measurement, not a translation ([the case](docs/retrospectives.md#replacing-a-unit-is-a-fresh-measurement-2026-09-09)). Convert the number honestly, or **drop it and describe the size instead** — *"the guide is now half of what it was"* is plainer and cannot go stale. And **re-take any measurement of a file the same change is still editing**.

## Code Review

**Offer a review before the pull request opens, not after the push** — by then any mistake is public, and fixing it costs an extra commit plus a second review pass. Run it with the [`bsf-review` skill](../.claude/skills/bsf-review/SKILL.md): a checker, plus a refuter when the change touches risky files, in a new chat started from a handoff file.

**Ask the third question: what did this teach us that is not a code change?** A review — or a planning pass — produces three kinds of finding, and only two of them have somewhere to go. Defects get fixed. Wrong statements get corrected. The third, **what the session worked out about work nobody has started**, has no diff to live in and no claim to correct, so it evaporates unless it is deliberately routed ([the case](docs/retrospectives.md#ideas-keep-their-reasoning-only-when-they-have-an-issue-149)). **Parking an idea produces no artifact, and that is precisely when the reasoning is most expensive to rebuild.** So before closing a review, ask what it taught that is not a code change, and route each piece:

| What the finding is about | Where it goes |
|---|---|
| An item that already has an issue | A comment on that issue — plus its board fields, or a blocked-by link, if it changes order or readiness |
| An item we accepted but have not filed | **File the issue.** That is the vehicle that demonstrably works |
| An idea we are not building, or not building yet | [`docs/idea-triage.md`](docs/idea-triage.md) — the verdict **and** the evidence for it |
| A trap for anyone editing `src/` or `test/` — **the instruction itself**, in a sentence or two | [`.claude/rules/gotchas.md`](.claude/rules/gotchas.md) |
| **The evidence behind that trap** — the trace, the counts, the carve-outs, the history of the fix | the matching `docs/` page, linked from the trap |
| A trap for anyone deploying, or writing a command block anyone will paste | [`.claude/rules/ops.md`](.claude/rules/ops.md) — same split: the instruction here, the evidence in the guide that owns the subject |
| A reusable concept or mental model | the docs suite — see *Documentation conventions* below |
| How we work, the instruction only | this file, which has a size limit |
| A lesson from past work that no guide owns, or the case behind a rule here | [`docs/retrospectives.md`](docs/retrospectives.md) |

**A trap has two halves, and they go to different places.** Each rules file is read before the work it applies to begins, so every word is paid for by that work whether or not it needed it. The rule of thumb: **keep what a session must *do*; move why we know it** ([how that played out](docs/retrospectives.md#narrowing-the-traps-file-258)). Its sharper form, "the because goes to `docs/`", is not a general test.

**Route it before the session ends, not after.** The plan files under `%USERPROFILE%\.claude\plans\` are outside the repo and git-ignored, so anything left in one is invisible to every future search — including this project's own.

## Documentation conventions

- **Durable concepts vs issue-specifics — cross-link, never duplicate.** Put reusable knowledge — a mental model, a parity/verification method, a recurring gotcha — in the durable docs suite (`docs/`), or a rules file under `.claude/rules/` for a short trap — `gotchas.md` for code, `ops.md` for deployment — **not** in an issue plan. Keep `misc/Plan-*.md` for issue-specific findings, decisions, and milestone/wave breakdowns, and have them *link* to the concept in `docs/`. Burying a reusable finding inside one issue's plan means the next session re-derives it.
- **Where durable knowledge lives:** [`docs/README.md`](docs/README.md) says which of the 32 documents answers which question — open that rather than searching across all of them. Tracked missing docs are inventoried in [`docs/doc-gaps.md`](docs/doc-gaps.md) — fill the linked issue, don't expand the plan.
- **"Did Stoic do it, or did we?"** When a behavior, formula, or wire shape is reverse-engineered or ported, cross-check it against the read-only Java reference (`%USERPROFILE%\Code\bsf-refs\server-2013-java\`; see [`../REFERENCE.md`](../REFERENCE.md) for the pinned commit and the highest-value paths, and [`docs/protocol-cross-reference.md`](docs/protocol-cross-reference.md) for the route-by-route map) and the recorded traffic from the original servers. The reference is the source of truth when they conflict — record divergences (and *why* we diverge) in `docs/`, not only in a plan.
- **Where scratch and dead plans go — keep the tracked tree lean.** Private or throwaway working notes → `misc/local/`; superseded plans and old reviews → `misc/archive/`. Both folders are git-ignored, so their files stay on your disk but never get tracked, published to the public repo, shipped in the Docker build, or pulled into an AI session's search context. Only *live* plans stay tracked at the top of `misc/`. (Heavy binaries — `misc/*.docx`, `misc/*.bin`, `misc/discord-chatexport/` — are ignored separately in `.gitignore`.)
- **Moving a plan is checked for you — attempt it.** The `path-rot` check fails a pull request that deletes or moves a file some other document still points at, and it now looks for all three ways we cite files: the full path, the same path with Windows slashes, and the bare file name on its own (only when no tracked file has that name any more). So archiving a finished plan is safe to try: if a link would break, the check names the document and the line. When the target lands somewhere a reader cannot follow — `misc/archive/` is git-ignored, so it does not exist on github.com — **reword the sentence rather than relinking it**.
- **But the check only sees whole files — moving a *section* is invisible to it.** It passes green having checked nothing ([the case](docs/retrospectives.md#a-moved-section-the-link-check-could-not-see-2026-09-09)). So when you move a section, do the search yourself — `git grep -n -F "<file>#<anchor>"` for links and `git grep -n -F "<section name>"` for prose, across every file type, code comments included. Nothing else in CI resolves a Markdown link or a heading anchor either. Tracked as **#255**.
- **Re-read moved text where it now sits, as though you had never seen the original.** Broken links are the visible half of a move; the invisible half is a sentence that was precise only because of what surrounded it. Reading the two versions side by side — the obvious way to review a move — cannot catch this, because **both copies say the same thing** ([two cases](docs/retrospectives.md#sentences-that-were-precise-only-where-they-stood-2026-09-09)). So after moving a section, open it where it landed and check it against `src/`, not against where it came from.
- **The one place a removed file name belongs is a record that it was removed.** In the roadmap's *Archived plans* table, write the names **without their `.md` ending** — `Plan-Foo`, not `Plan-Foo.md` — so the check does not take them for broken links; please do not "fix" the names back. **Outside that table, prefer the other way out: don't name the file at all.** **But do not take it as far as hiding a name the reader genuinely needs** ([the case](docs/retrospectives.md#hiding-a-file-name-the-reader-needed-2026-09-08)). Drop the name when it is decoration; when a reader must have it, write it **without its extension**.

## Architecture

The system is described in the docs suite, not here — [`docs/README.md`](docs/README.md) indexes all of it. These are the six questions this section used to answer:

- **How a request is authenticated, and what each refusal means** → [`docs/error-handling.md`](docs/error-handling.md)
- **Every route, its transport, and how the lobby behaves** → [`docs/serverEndpoints.md`](docs/serverEndpoints.md)
- **Long-polling, matchmaking, the battle object, the database layer, the static data files** → [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **What the server enforces during a battle, and endgame bookkeeping** → [`docs/battle-simulation.md`](docs/battle-simulation.md)
- **The shape of every message on the wire** → [`docs/dataStructures.md`](docs/dataStructures.md); tables and columns → [`docs/database-schema.md`](docs/database-schema.md)
- **What the original Stoic server did** → [`../REFERENCE.md`](../REFERENCE.md) for the pinned commit and the highest-value Java paths, [`docs/protocol-cross-reference.md`](docs/protocol-cross-reference.md) for the route-by-route map

**Do NOT port** from the Java reference: vBulletin auth (`AuthDataVbb`, `auth_vbb`), the RabbitMQ-coupled workers and `MsgSystem`, MySQL `DbHelper` pooling, EhCache, NewRelic, the Heroku Procfile. `VsSystem` and `WorkerMain` are RabbitMQ wrappers — port the `VsWorker` maths instead. And do not vendor or submodule the reference into this repo; it stays a sibling under `%USERPROFILE%\Code\bsf-refs\`.
