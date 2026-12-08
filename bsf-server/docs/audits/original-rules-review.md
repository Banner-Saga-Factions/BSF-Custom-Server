# Reading the 2013 server's rules beneath each route

## Co-Authored-By: Claude <noreply@anthropic.com>

**What this is.** A route can match the original server's address and reply and still be missing
a rule the original ran one call further down. Issue #409 was that: promotion's address and reply
matched for six months while ours never corrected the unit's numbers, because every earlier comparison stopped
at the route handler. This review reads the original's rules below each route we ship, one area at
a time. It finds and files; it changes no server code. The parent issue is
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415).

**What "shipped" in [`protocol-cross-reference.md`](../protocol-cross-reference.md) does and does
not mean.** It means the route exists and its reply has the right shape. It says nothing about the
rules beneath, unless the area is listed under *Areas read* below.

## The method

Each area gets four comparisons in one pass: the original's rules, what the game expects, our own
closed bugs, and the docs.

1. **List the rules before judging any.** Start at the area's Java handlers and follow every call
   down. A *rule* is any line in the original that refuses a request, changes saved data, sends a
   player a message, or reads a number from a game data file. One row per rule.
   - Cite Java line numbers from the raw file (`grep -n`), never from a copy with lines removed.
   - Read the unit at every timer: `Thread.sleep`, `TimeUnit`, milliseconds or seconds.
   - Say "by default" when a setting can change a number, and give a range when the rule is one.
   - Before writing that only one thing does something, find every caller.
   - Say exactly what the original did on bad input, not that it was "safe".
   - Name whose state each condition tests (this player's, or every player's).
   - Check the original's code could actually run before writing that it did something.
   - Read every setting or list of types the area's code consults, even in another area's file.
   - For each of our tables the area writes, check that some code gives every column a real value;
     one that never gets one points at a rule never built.
   - Before writing who gets a message, or who is heard from, check every subscription dropped
     before it: a message sent to a queue nobody holds goes nowhere.
2. **Give each row one verdict:** same; different, and a document or issue already says why;
   different, and nothing says why (a candidate); or part of something we never built (one line).
   - Before calling a row "same", read every early refusal and special case in our handler.
   - Count rows mechanically (`grep -c '^| '` on the rule table's lines counts its header too, so
     take one off), and say which label a two-label row is counted by.
   - Before calling a number "the same", check the order of the writes: a loop that updates one
     player and then reads that value for the next differs from one that reads both first.
   - Check each of our refusals against what the real game sends, including nulls and zeros: a
     safety check can drop a case the original handled.
   - A branch in the game that sends a value proves nothing: follow where the value comes from
     before writing that the game sends it.
   - Before writing who a difference hits, work it out for our own default data.
   - Before calling a row different, follow both servers to the end, including what the game sends
     next; the two can arrive at the same result by different paths.
3. **Read the game's side.** Every reply field and pushed message the game reads, and every check
   it runs on them. Include messages the original sent that we never send.
   - Check that a field name found in the game belongs to the message in question, not another.
4. **Re-check our closed bugs for the area.** A test that names the bug means *guarded*. With no
   test, re-read the fix on `main`: it *holds*, or it was *undone* (a candidate).
5. **Check the docs that describe the area** and correct wrong statements in the same pull
   request, deleting where a rewrite is not needed.
   - When a correction lands, search the whole record and the handoff for the old wording.
   - When an untrue sentence is deleted from one doc, search every doc for it.
   - Add a dated "rules read" note under every table of `protocol-cross-reference.md` the area read.
6. **Label each candidate.** History from `git log -S`: *never built*, or *built, then undone*
   with the commit. Then search issues in both repositories, the idea list, the changelog and the
   plans for anything that already knows about it, and record the search terms.
   - Read each matching issue's comments too: a later comment can hold the settled decision.
   - Treat what an issue says about the original server as a lead to check, not a fact.
7. **Try to disprove.** One reviewer briefed to refute each candidate. Then check each of its
   answers at the source, and show one table, one row per claim.
   - Where a claim is about behaviour, ask the reviewer for a scratch test, and delete the dev
     database it leaves (`bsf-server/data/bsf.db`, `-shm`, `-wal`) before committing.
   - Before handing over, give the committed record one second pass of your own; send the reviewer
     the corrected commit, not the first.
8. **Count the damage.** For each finding that writes saved data, one read-only count, tried on a
   local database first, then run on the live one by the operator. The count goes on the issue.
9. **Route everything.** Each accepted gap becomes its own issue with acceptance criteria and the
   first step to measure it. Ideas not accepted go to [`idea-triage.md`](../idea-triage.md) with
   their evidence. Errors in the client's docs go into one BSF-Client issue per area; first search
   that repository's issues for each wrong line, since step 6's search covers candidates only and
   missed two of the sign-in area's six ([record](2026-12-original-rules-session.md#client-docs)).
   - Read the tests that pin today's behaviour, and say which ones a fix must change.
   - Check every citation in a draft issue at its source.
   - Make each issue's title match everything in it.
   - Before committing, ask whether any sentence tells a reader how to abuse a weakness that is not
     fixed: this repository is public. Such a finding goes to the operator privately; if the
     sentence is already committed, squash it away with a new message before pushing.

**Evidence bar.** A finding is *reasoned*: both sides were read and a second reviewer tried to
knock it down. Nothing here was watched in the running game unless its row says so.

## Areas read

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`. The
2013 server has 175 Java files, counting two developer tools above that folder and two tests under
`src\test\java`. Each row counts only what that area adds to the total, so it can be smaller than
the record's own list.

| Area | Date | Record | Added to files read whole | Change to files read in part |
|---|---|---|---|---|
| Roster and account | 2026-11-16 | [`2026-11-original-rules-roster.md`](2026-11-original-rules-roster.md) | 31 | +5 |
| Sign-in, session and the poll | 2026-12-07 | [`2026-12-original-rules-session.md`](2026-12-original-rules-session.md) | 21 (one of them, `LoginSvc`, was in part) | +3 (4 added, `LoginSvc` moved to whole) |
| Battle | 2026-12-07 | [`2026-12-original-rules-battle.md`](2026-12-original-rules-battle.md) | 28 (`BattleSystem` and `BattleMonitor` were in part) | +2 (4 added, 2 moved to whole) |
| Matchmaking | 2026-12-07 | [`2026-12-original-rules-matchmaking.md`](2026-12-original-rules-matchmaking.md) | 8 (`VsWorker` and `VsType` were in part) | 0 (2 added, 2 moved to whole) |
| Lobby, chat, friends, leaderboards, achievements | 2026-12-07 | [`2026-12-original-rules-social.md`](2026-12-original-rules-social.md) | 31 (`LobbySystem`, `ChatSystem` and `AchievementWorker` were in part) | -3 (3 moved to whole) |
| Renown | 2026-12-07 | [`2026-12-original-rules-renown.md`](2026-12-original-rules-renown.md) | 5 | 0 |

Before adding a row, check the earlier records' lists so no file is counted twice; a file read
whole now that an earlier area read in part moves from one column to the other, and a file newly
read in part is counted once in the second.

When areas run at the same time, each adds its row at the end of the table and leaves the total
line alone; the last area to land adds the total up again from every record's lists. Resolve a
conflict in this table on your own machine, not in GitHub's editor, and after each merge read the
table on `main` again: merging two areas on 2026-12-07 left a row below the total and two totals.

**Total, added up from every record's lists (2026-12-08): 124 of 175 files read whole, 7 more in
part.** The other 44 were not read: 41 are listed below, and the
[renown record](2026-12-original-rules-renown.md) has a line for `IapUtil`, `SteamDlc` and
`TourneyJoinSvc`.

## Files no area read

No area's record named these by class name when the total was added up (2026-12-08). Each was
looked at only far enough to say what it did; its rules were not compared, so none counts as read.

**Starting up and shared plumbing**

| File | What it did |
|---|---|
| `WebMain` | Starts the web server, and the background workers too when asked |
| `WorkerMain` | Starts the background workers |
| `WorkerConfig` | The workers' settings; when the game is marked as restarting, clears the saved system message |
| `BaseConfig` | Reads settings from the environment |
| `RabbitConfig` | Connects to the message queue; by default stops the program if the connection drops |
| `DbHelper` | Closes database connections |
| `Zip` | Compresses and unpacks queued messages |
| `JsonExpMapper` | Turns an unexpected error into a `500` reply with its message |
| `MessageExpMapper` | The same for one kind of error, with the code's trace added |
| `WebApplicationExpMapper` | Turns a refusal into a reply with its status and reason |

**Accounts, roster, rooms and battle**

| File | What it did |
|---|---|
| `AuthDataVbb` | Checked a forum sign-in's password against the forum's database |
| `UsernameData` | An empty shell; nothing calls it |
| `CharacterListDef` | A shape for the roster; nothing uses it |
| `ICharacterClassProvider` | How the code for units looks up a unit class by name |
| `GameLocationData` | The queued note that a player changed room, read by the friends worker |
| `BattleSceneListItemDef` | One battle map: its name, how often to pick it, and whether it is for testing |
| `BattleTxnTurnInitSend` | Reads a turn's opening message; nothing calls it |
| `SteamPlayerSummary` | A Steam profile, as fetched for the friends list |

**The store and paid add-ons (never built)**

| File | What it did |
|---|---|
| `IapInitSvc` | Started a purchase: refused an unknown item or too little barracks room, recorded the cart and asked Steam |
| `IapInfoSvc` | Logged the request and answered `200` |
| `IapFinalizeSvc` | Asked Steam to complete the purchase, then granted it |
| `IapCartItem` | One line of a cart |
| `InAppPurchaseCurrencyDef` | One currency and its conversion rate |
| `InAppPurchaseItemDef` | One store item: its price and what it granted |
| `InAppPurchaseItemListDef` | The store's list of items, currencies and paid add-ons |
| `CurrencyData` | The message telling the game which currency the player pays in |
| `SteamDlcDef` | A list of paid add-ons; nothing calls it |
| `SteamDlcWorker` | At sign-in, granted each owned add-on not yet granted |

**Tournaments (never built, #201)**

| File | What it did |
|---|---|
| `TourneyWorker` | Started and ended tournaments on schedule |
| `TourneyDefList` | The list of tournament definitions |
| `TourneyProgressData` | One player's progress in a tournament |
| `TourneySendToUserMsg` | Asked for a tournament's state to be sent to a player |
| `TourneyWinnerData` | A finished tournament's winners |

**Operating the server, developer tools and tests**

| File | What it did |
|---|---|
| `AdminSvc` | For an admin: read or set the system message, read battle figures, empty a message queue and return what was in it |
| `MonitorSvc` | Reported the server's memory and cache use |
| `MetricsWorker` | Woke every six hours; all its work is commented out |
| `MetricsSessionStartedData` | A sign-in record for monitoring; nothing calls it |
| `Dang` | A scratch program testing how objects become JSON |
| `MsgPeek` | Unpacks a queued message and prints it |
| `BattleRankingTest` | Tests the rating sums |
| `BattleServiceTest` | Its one test is commented out |
