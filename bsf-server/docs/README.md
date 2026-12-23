# The server's documentation

## Co-Authored-By: Claude <noreply@anthropic.com>

**Start here rather than searching.** There are 32 documents under `docs/` — about a megabyte of reading. This page says which one answers which question, so you can open one instead of searching through all of them.

Four files **inside this server folder** are read **automatically**, without anyone asking for them, and only one of them is unconditional: [`../CLAUDE.md`](../CLAUDE.md), how we work here, which arrives as soon as a session opens anything in this folder. (The repository's own guide one level up, about 12,000 bytes, is read for every session in the whole project and is not counted below.) The other three narrow themselves, in their own opening lines, to the work they apply to — [`../.claude/rules/gotchas.md`](../.claude/rules/gotchas.md) (deep protocol, security and persistence traps) to `src/`, `test/`, `data/` and the settings files; [`../.claude/rules/ops.md`](../.claude/rules/ops.md) (deployment and command-block traps) to `deploy/` and `scripts/`, to the deployment guide and container files it names, and to any PowerShell or batch script anywhere in this folder; [`../.claude/rules/db.md`](../.claude/rules/db.md) to work touching `src/db/`. That is why they are meant to be short, and why a fact belongs in a document below rather than in one of them — moving something *into* an automatically-read file costs every future session, whether or not it needed to know.

**What that used to cost, and why it changed.** Until 2026-09-10 the traps file narrowed itself to nothing, so it was charged to every session that opened **anything** here — a plan, the deployment guide, a Dockerfile, the batch file that starts the server — not only code. Measured that day: `CLAUDE.md` was 23,130 bytes and the traps file 32,889, so about 56,000 bytes arrived before any work began, roughly three fifths of it traps. Of the 32 recorded sessions that opened a file here and were handed it, **15 never opened `src/` at all**, and paid in full for traps about code they did not touch. That measurement is why the traps file now names the paths it applies to, why the operational traps moved to their own smaller file, and why the largest entry left: its instruction stayed behind and its reasoning went to [`client-contract.md`](client-contract.md) → R10, where a reader can find it on purpose. A session that opens only documentation is now handed the two guides and none of the code traps; the deployment guide is the deliberate exception, and opening it brings the operational traps along on purpose. The narrowing on `db.md` was the evidence that this would work: every session handed it had opened a file under `src/db/`, and no session opened one without being handed it.

**What it costs now — measured 2026-09-20.** The same count, over the 82 sessions on record: this folder's guide was handed to **35** of them, the code traps to **34**, the database rules to **9**, and the operational traps to **8**. The narrowing held — fewer than half of all sessions pay for the guide, and three fifths are never handed the code traps at all. The count also corrected something our own planning documents had assumed: this folder's guide is **not** read at the start of every session; it is read by a little under half. And [`../../REFERENCE.md`](../../REFERENCE.md), which one plan counted as part of the automatic load, is handed over **never** — 0 of 82, by either of the two routes a file can arrive on.

**What that count does and does not cover.** The record it reads is a rolling window of roughly the last thirty days, not the project's whole history, so "82 sessions" means 82 recent ones. It counts whole sessions and not the helper sessions a review spawns, of which there are another 148 on disk — in a project that then ran four-reviewer passes as a matter of routine, that is a real share of the cost this paragraph is trying to put a number on. And it can only see what this repository stores. One thing arriving before any work begins is not in this repository at all: the memory index, loaded for every session in this project. So treat the numbers above as a floor, and keep the repository's own guide short on the strength of the mechanism — every session in the project reads it — rather than on the strength of this count, which cannot see it either.

**Which forms of path that list accepts — settled 2026-09-11.** A fresh session opened one file per form and watched the record; a review then found the rule the tool itself applies, which explains every result and answers more than the openings could alone. It is the rule a `.gitignore` file uses, applied to the opened file's path relative to this folder:

- **A pattern with no folder in it** — `Dockerfile`, `*.bat`, `.env*` — matches on the file's **name**, wherever that file sits. So `*.ps1` reaches a script in `deploy/`, in `misc/`, anywhere below here, and `Dockerfile` would match one in a sub-folder too.
- **A pattern with a folder in it** — `docs/Deployment.md`, `src/db/**` — is pinned to the top of this folder, and a single `*` inside it stops at the next folder along. `**` is what crosses one: `docs/**` reaches everything under `docs/`, but `docs/*.md` would not reach `docs/sub/x.md`.

The four openings that day all agree with it: `Dockerfile`, `start-server.bat` and `deploy/duckdns-update.sh` each brought the file whose pattern matched, and `src/db/connection.ts` brought the code traps and the database rules but **not** `ops.md`.

**Two traps if you check this yourself.** A rules file is handed over once per run of the program — resuming starts a new one — so a second check in the same sitting quietly produces nothing, which looks exactly like a pattern that failed. Worse, **a file you have opened yourself is never handed to you at all**, and nothing in the record says why, so reading a rules file to look at its settings spends that file's one chance. Open them with a shell command instead. Method and evidence: issue #260.

**Check that yourself rather than trusting this page.** Which files a session was handed is recorded by the tool, not by us: every session keeps a log under `%USERPROFILE%\.claude\projects\`, one folder per project, and each automatically-loaded file appears there as its own entry — distinct from the files that session went on to open for itself. Read those entries. **Asking a session what it was given is a report, not a measurement, and can be wrong**: two reviewers reasoned their way to opposite answers about this very file, and searching this repository for the mechanism finds nothing at all, because the mechanism lives in the tool rather than here. The same caution applies to a file that describes its own loading — that is a claim like any other, and this one happened to be true.

## What Antigravity loads

Antigravity is another coding tool used on this project. It reads files named `AGENTS.md`, not `CLAUDE.md` or `.claude/rules/`, so an `AGENTS.md` sits beside a guide and pulls it in. What follows is from the guide that ships inside the app, read on 2026-12-23. The first point was also tried that day: a chat opened in this folder could quote both guides, and listed the `bsf-review` skill.

- It walks up from the folder the chat opened in to the top of the repository, and loads each `AGENTS.md` on the way. So a chat opened at the top is not given [`../AGENTS.md`](../AGENTS.md), and the root one has to name the guides and rules files in here. Its first wording did, and a chat asked about the deployment guide opened none of them; the table now at its top replaced that wording.
- Each file, with what it pulls in, is cut at 24,000 bytes. That is why this folder's guide has the limit it has in [`../../.github/workflows/context-budget.yml`](../../.github/workflows/context-budget.yml).
- Everything it always loads shares 20,000 tokens (the units a model reads text in); past that, a file is replaced by a pointer to it. The traps file alone is over 24,000 bytes, so `AGENTS.md` names the rules files and says when to read each.
- It finds skills through `.agents/skills.json`.

It does not enforce our settings files either, which is why [`../../AGENTS.md`](../../AGENTS.md) says in words what they make Claude Code ask about.

---

## Working on the server

| If you want to… | Read |
|---|---|
| Set up a local server, run the tests, use the debug routes | [`Development.md`](Development.md) |
| Turn your own Steam copy of the game into readable source | [`extracting-the-game-client-source.md`](extracting-the-game-client-source.md) |
| Look up a symptom somebody has already hit | [`FAQ.md`](FAQ.md) — problem → cause → fix, and an index of the deep traps |

## How the system works

| If you want to… | Read |
|---|---|
| Understand the whole server: how a request travels, how players stay signed in, how they get paired, what the server remembers about a battle in progress, and what it stores | [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| Follow one battle from login to result, message by message | [`gameFlow.md`](gameFlow.md) |
| Know what the server decides during a battle and what it leaves to the game | [`battle-simulation.md`](battle-simulation.md) |

## The line between the game and this server

| If you want to… | Read |
|---|---|
| Look up a route — its address, what you send, what comes back, and what the server sends on afterwards without being asked | [`serverEndpoints.md`](serverEndpoints.md) |
| Look up the exact fields in a message the game and the server send each other | [`dataStructures.md`](dataStructures.md) |
| Choose a status code, or find out what the game does with the one you sent | [`error-handling.md`](error-handling.md) |
| Check what the game *requires* of us, and where we currently fall short | [`client-contract.md`](client-contract.md) |
| Find the original Java handler a route was ported from | [`protocol-cross-reference.md`](protocol-cross-reference.md) |

## Data that outlives a restart

| If you want to… | Read |
|---|---|
| Look up a table or a column | [`database-schema.md`](database-schema.md) |
| Change the schema without breaking everyone's startup | [`database-migrations.md`](database-migrations.md) |

## Running it for real

| If you want to… | Read |
|---|---|
| Deploy, back up, restore, or move the server machine | [`Deployment.md`](Deployment.md) |
| Read the logs or the weekly player numbers, or unstick a battle, a queue, or a player who stopped receiving updates | [`observability.md`](observability.md) |
| Know what the server protects against, and — honestly — what it does not | [`security.md`](security.md) |
| Check that the privacy policy still matches what the server keeps, shows and sends, before adding a stored field, a log line that names a player, or an outside call | [`privacy-data-map.md`](privacy-data-map.md) |

## Decisions, history, and what is missing

| If you want to… | Read |
|---|---|
| Find out whether an idea has been looked at already, and why it was or was not taken | [`idea-triage.md`](idea-triage.md) |
| Read what past work taught us about how we work, when no other guide owns the lesson, and the cases behind the rules in this folder's guide | [`retrospectives.md`](retrospectives.md) |
| Read what shipped in a release before the 19 June 2026 update | [`changelog-archive/CHANGELOG-2026-H1.md`](changelog-archive/CHANGELOG-2026-H1.md) — the newer half is in [`../CHANGELOG.md`](../CHANGELOG.md) |
| Understand where this project came from and what the original stack was | [`HISTORY.md`](HISTORY.md) |
| Read what the 2022 revival discussion established | [`Community-Insights.md`](Community-Insights.md) |
| See which documents are known to be missing, and which issue tracks each one | [`doc-gaps.md`](doc-gaps.md) |

## Investigations we have already run

| If you want to… | Read |
|---|---|
| Read the 2026-05-11 performance and memory audit of the 1 GB instance | [`audits/2026-05-11-perf-audit.md`](audits/2026-05-11-perf-audit.md) |
| See the plan written to fix that audit's high-severity findings | [`audits/2026-05-11-perf-audit-high-severity-plan.md`](audits/2026-05-11-perf-audit-high-severity-plan.md) |
| Find out whether an area's rules have been compared with the 2013 server's, and how that comparison is done | [`audits/original-rules-review.md`](audits/original-rules-review.md) |
| Read what the 2013 server did beneath the roster and account routes, rule by rule, and where ours differs | [`audits/2026-11-original-rules-roster.md`](audits/2026-11-original-rules-roster.md) |
| Read what the 2013 server did in a battle, from the match to the ladder, and where ours differs | [`audits/2026-12-original-rules-battle.md`](audits/2026-12-original-rules-battle.md) |
| Read what the 2013 server did when a player signed in, signed out, went quiet or asked for messages, and where ours differs | [`audits/2026-12-original-rules-session.md`](audits/2026-12-original-rules-session.md) |
| Read how the 2013 server paired players for a match, from the search to the battle, and where ours differs | [`audits/2026-12-original-rules-matchmaking.md`](audits/2026-12-original-rules-matchmaking.md) |
| Read what the 2013 server did in the friend lobby, chat, the friends list, the leaderboards and achievements, and where ours differs | [`audits/2026-12-original-rules-social.md`](audits/2026-12-original-rules-social.md) |
| Read what the 2013 server paid and charged in renown, the game's spending money, and where ours differs | [`audits/2026-12-original-rules-renown.md`](audits/2026-12-original-rules-renown.md) |

---

## Elsewhere

- **The game program this server talks to** has its own suite. Start at `bsf-client/docs/client-overview.md` ([local](../../bsf-client/docs/client-overview.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/client-overview.md)) — it explains the whole client in one read. A good deal of what looks like server behaviour is actually decided over there.
- **The original 2013 Stoic server and client** are read-only reference material. [`../../REFERENCE.md`](../../REFERENCE.md) has the pinned commit and the highest-value paths.
- **The scripts that keep the live server running** — the nightly backup and the address updater — have their own notes at [`../deploy/README.md`](../deploy/README.md).
- **What is being worked on, and in what order,** is on the public [BSF Roadmap board](https://github.com/orgs/Banner-Saga-Factions/projects/3). **Live plans** are at [`../misc/`](../misc/); superseded plans are archived outside the public repository.

## Adding a document

Add a row above, in the group that matches the question it answers. If it fills a gap listed in [`doc-gaps.md`](doc-gaps.md), remove that entry and close its issue — do not strike it through.

The number of documents is written in three places: the first line of this page, the table in the repository's own [`README.md`](../README.md), and the *Where durable knowledge lives* note in [`CLAUDE.md`](../CLAUDE.md). Update all three, or take the number out of all three — one page saying 22 while another says 23 is worse than neither saying a number at all.
