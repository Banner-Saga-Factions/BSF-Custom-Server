# The 2013 server's battle rules, compared with ours (2026-12-07)

## Co-Authored-By: Claude <noreply@anthropic.com>

The third area read with the method in [`original-rules-review.md`](original-rules-review.md), for
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415). It covers a battle
from the moment two players are matched to the moment it is cleared away: the battle routes, what
the server keeps about a battle while it runs, how it decides a battle is over and who won, what it
saves afterwards, and how the ladder (rating, wins and losses) moves. Everything here was **read
from code**, on `main` at `0c60215`, and nothing was watched in the running game.

Left out, as the plan says: the renown a battle pays (Wave 6). A difference that only changes renown
is mentioned and not judged. How players are paired belongs to the matchmaking area.

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`.
"Decompile" is `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`. "Ready" below means the
message each game sends once the battle screen has loaded, before units are placed (#408).

## In short

This record counts **lines of the rule table**, as the sign-in record did. A line with two labels is
counted by its first.

| | |
|---|---|
| Rule lines | 52 |
| Same as ours, or the same in effect | 17 |
| Different, and an issue or document already said why | 15 |
| Different, small, written down here for the first time and not filed | 7 |
| Part of something we never built, or another area's | 10 |
| Candidate lines | 3, which make two findings (C1, C3) |
| Findings from the game's side, the docs and the issues | 2 more (C2, C4) |
| Refuted by the second reviewer | statements inside C1, C2 and C3, and two "same" rows (below) |

## Findings

| # | What differs | Evidence | History | Where it goes |
|---|---|---|---|---|
| C1 | **A player who leaves before their own game has loaded the battle takes a loss, and the other player a win.** The original called such a battle off: a surrender from a player whose own game had not yet said ready, or the end of that player's session, was turned into an abort, and once one side was left it told the player left behind "battle aborted" and saved the battle as aborted, with no winner, no rating change, no win or loss and no renown. (A player whose game had said ready was scored as surrendering, even if the other game was still loading.) Ours has no abort at all: a surrender, a second sign-in, a sign-out or a timed-out session before the leaver's ready finishes the battle as the leaver's surrender, so the leaver loses rating and records a loss, and the other player is rated for a win nobody played (and, except in a friend match, paid for it). Ways in: the game is closed or crashes while loading, which in ours ends when the player signs in again or the session times out, up to 35 minutes later; the game freezes while loading but keeps asking the server for messages (BSF-Client #49 is a freeze of this kind), and then nothing ends the battle until somebody leaves (ours differs only if the frozen player is the one who leaves); and, in a friend match only, the cancel button on the matched screen, which sends a surrender (read from the screen's art file, not run). What the other game shows when it gets a surrender while still loading was not traced. | `battle/BattleMonitor.java:475-479` (surrender before ready → abort), `:698-732` (abort: before ready, called off), `:1097`, `:1478`, `:1600`, `:839` (an aborted battle pays and rates nobody), `db/models/SessionData.java:296` (a session that ends sends an abort); ours `finalizeSurrender` in `src/services/battle/Battle.ts:914-940`, `finishBattleForLeaver` in `src/services/auth/auth.ts:185-215`; decompile `game/session/states/VersusCancelState.as:28-42` (cancel sends a surrender), `VersusMatchedState.as:55-78` and `engine/battle/fsm/BattleFsm.as:265-271` (how the game takes "battle aborted") | Never built: nothing on `main` sends the "battle aborted" message, and the `battle_aborted` column added with the battle table (`e613e3b`, 2026-05-18) has never been written | New issue |
| C2 | **#165 says the original server ended a battle whose two games fell out of step. It did not.** It only marked the battle "diverged", kept its turn records for study and left the battle and unit counts alone; nothing stopped the battle changing ratings. | `battle/BattleMonitor.java:238-274`, `:436-462`, `:809`, `:1897-1905` | A wrong statement, in #165's body and a comment | Comment on [#165](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/165) |
| C3 | **Ours rates a battle the original would not have: one where a party's power is under 6.** Outside tournaments, the original changed nobody's rating, wins or losses in such a battle. Ours checks that floor only for the win-streak renown. Power is the sum of each unit's rank less one, the same in both servers. Our starting party is power 6, so it clears the floor; a party goes under it by, for example, swapping in a rank-1 unit. In the original the floor only ever mattered for ranked battles, because quick and friend battles were never rated; ours rates every battle, which #198 decided to keep. | `battle/BattleMonitor.java:1454-1470`, used at `:1483` and `:1642`; `data/EntityDef.java:413-416`, `worker/VsWorker.java:204`; ours `src/services/battle/renownAwards.ts:16,83-89`, `calculateLevel` in `src/services/queue.ts:271-285` | Never built for rating: the floor was ported with the renown awards only (M1.5, 2026-05-20) | Comment on [#198](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/198), for its first wave to decide |
| C4 | **Four lines of the client's `wire-protocol.md` battle table are wrong:** where `query`, `killed`, `exit` and `surrender` are sent from. | BSF-Client `docs/wire-protocol.md` → *Battle*; the table under *Client docs* below | Never checked | One BSF-Client issue |

## Smaller differences, written down and not filed

- **The original told the other player "X has left the battlefield."** It passed each game's
  `/exit` on to the other game, which prints that line in the battle chat
  (`BattleChatHelper.as:93-96`). Ours sends no such message.
- **The two ratings were worked out one after the other.** The original rated one player, then rated
  the other against the first one's new rating (`BattleMonitor.java:1488-1505`, `:1525-1546`,
  `:1588`). Ours works both out from the ratings before the battle, so one player's new rating can
  differ by a point (two cases worked by hand: 984 for 985, 1173 for 1174).
- **A death with no killer is dropped.** The original counted it and only withheld the kill credit
  (`BattleMonitor.java:629-638`); ours ignores the whole report (a check added in `ed6fee1`). Not
  filed: the stock game cannot send one, because every ability must have a caster
  (`BattleAbility.as:73`).
- **A turn query after the battle has ended** got the original's "battle finished" message again
  (`BattleMonitor.java:531-533`). Ours sends it once, after the database writes.
- **The turn count is never saved.** `battle.turnNum` is never raised, so `battle_turns` is empty on
  every battle row. The original saved the highest turn either game had reported
  (`BattleMonitor.java:444`, `:1763`). Nothing reads the column; `database-schema.md` is corrected.
- **A player not in a battle** who sent a battle message was not refused by the original (it left
  that as a to-do, `BattleSystem.java:265`). Ours answers `403` (tested,
  `test/routes/battle.test.ts:210-244`).
- **The account's own battle count** (`account_info.battle_count`, raised beside each unit's) was
  never built. Nothing in the game reads the copy sent in each battle.
- **A surrender's turn number** was saved on the player's battle record; ours saves only that the
  battle ended in a surrender.

## Rule rows

| Original | Rule | Ours |
|---|---|---|
| `BattleSvc.process` | Unreadable body: `400` | same (`express.json`) |
| | A required number missing from the body: an error, so `500` | recorded: ours does not fail this way (#164, [`client-contract.md`](../client-contract.md) R10) |
| | The sender is taken from the session, never the body | same |
| | Passed to the battle without checking the sender is in it | different, small (above) |
| | Answer: the player's waiting messages, as the poll does | recorded: #356 |
| `BattleSvc.replay` | Answer a stored battle's messages | never built; the original's always failed, because its query never names the battle (`BattleReplay.java:28`). The game never asks |
| `BattleSvc.delta` | Pass a stat change on | never built; the original's failed on every call, reading the caster's name as a number (`BattleDeltaData.java:49`). The game never sends it |
| `BattleSystem` | Battles are kept in the database; a restart reloads the open ones, or calls them off when the server is rebooting | recorded: in memory, lost on restart ([`ARCHITECTURE.md`](../ARCHITECTURE.md)) |
| | No map chosen: a weighted random one from the game's list | recorded: a random one from five watched to load (#200) |
| | A chat room for the battle's players | same |
| | Each player's messages go to the other players | same |
| | Each unit's class numbers are applied again | read in the roster record |
| `BattleMonitor` (start) | A party with no session is aborted at once | same in effect: ours builds a battle from live sessions only |
| `handleBattleReady` | Leave the global chat, unless a setting keeps it (on by default) | same, by default |
| `handleBattleSync` | Compare both games' checksums each turn; on a mismatch mark the battle diverged and save it | recorded: ours logs both and compares neither (#165) |
| | A diverged battle keeps its turn records and counts nothing for the battle and unit counts | recorded: #165 (ours keeps no turn records); the counts are #416. See **C2** |
| `handleBattleKilled` | A death counts only once every party has reported it | same, by default (#18) |
| | A death with no killer still counts | different, small (above) |
| | The kill goes to the killer unit, against another team, not in a friend battle | recorded: ours also needs both games to name the same killer (#99) |
| | The time of the first kill is saved | never built (statistics) |
| `handleBattleMove`, `handleBattleAction` | Each move and action is saved | same in effect: held in memory for the turn query; replays are #273 |
| `handleQuery` | Send that turn's move and action again | same |
| | ... and the "battle finished" message, if over | different, small (above) |
| `handleBattleSurrender` | Before the player's own game is ready: an abort instead | **missing, C1** |
| | A second surrender is ignored | same (`endgameStarted`) |
| | The surrender's turn is saved | different, small (above) |
| `handleBattleExit` | Stop passing messages to that player, and stop hearing from them; the battle goes on | recorded: ours treats it as a surrender ([`serverEndpoints.md`](../serverEndpoints.md#battle-exit-route)) |
| | The other game is told the player left | different, small (above) |
| `handleBattleAbort` | An abort for an older search is ignored | never built (no abort) |
| | After the player is ready: a surrender | same: a session that ends surrenders (#224) |
| | Before: if one side is left, "battle aborted" to the player left behind, saved as aborted | **missing, C1** |
| `checkBattleFinished` | Over when one side or none is left standing or has not given up | same |
| `constructBattleFinishedData` | The winner is the side that has not surrendered and has a unit left | same (#19) |
| | Renown awards | not compared (Wave 6) |
| `saveFinish` | The battle row: end, surrender, winner, rating and power gaps, turns, renown | same in effect, but the turn count is never saved (above) |
| | Each party's row and its units' numbers, moved to a history table | same in effect (`parties_json`) |
| | The account's battle count +1, unless aborted, diverged or surrendered (friend battles too) | different, small (above) |
| | Each unit's Battles number +1, on the same terms | missing: #416 |
| `cacheFriendBattleRecord`, `saveFriendBattleRecord` | Wins between two friends, kept per pair | never built; its renown half is Wave 6 |
| `constructAchievementData` | Battles, wins, streak, rating and unit-kill achievements | the achievements area (Wave 5); ours sends progress with nothing in it |
| `updateRankings` | Only match types that allow it are rated: ranked and tournament, not quick or friend | recorded: #198 (comment of 2026-09-26) and the FRIEND row of [`protocol-cross-reference.md`](../protocol-cross-reference.md) |
| | Not when any party's power is under 6, outside tournaments | **different, C3** |
| `updateRanking` | A friend battle changes nothing on the ladder: it is not a rated type, so the line that adds to `friend_battles` is never reached | recorded: decided 2026-08-27 ([`serverEndpoints.md`](../serverEndpoints.md)) |
| | Wins and losses; the streak flips sign | same (`applyBattleRankingUpdate`) |
| | The best streak is kept | recorded: #209 |
| `BattleRanking` | Rating: start 1000, floor 100, step 32 falling to 16 between 2100 and 2400, against the opponents' average | different, small (above): the same numbers, in a different order (`src/services/battle/ranking.ts`) |
| | Opponent's type not rated: ±2 only | never reached: ours rates every battle (#198) |
| `saveRankings` | A tournament battle also moves the main ladder; none before a tournament starts or after it ends | recorded: #198, #201 |
| `sendLeaderboardsToSteam` | Push wins, losses and rating to Steam | never built; #84 found the same |
| `handleBattleFinished` | Mark the leaderboard for refreshing | the leaderboards area (Wave 5) |
| `checkCleanup`, `cleanupDb` | Clear the battle once it is over and everyone has left; keep a diverged one's turns | same in effect: cleared 30 s after the end (#41) |
| (none) | No turn limit or idle limit of its own: a stalled battle ended when a session did, 45 to 90 s after the last request by default (sign-in record, C2) | recorded: ours has a turn deadline and a no-clock check (#213, #224) |

**Files read whole (29):** `web/svc/battle/BattleSvc`; `battle/BattleMonitor`, `BattleRanking`,
`BattleReplay`, `BattleSystem`; `battle/data/BattleCreateData`, `BattleNotification`,
`BattlePartyData`, `BattleQueryData`, `BattleReplayData`, `Tile`; `battle/data/base/BaseBattleData`,
`BaseBattleEntityData`, `BaseBattleTurnData`; `battle/data/client/BattleAbortData`,
`BattleAbortedData`, `BattleActionData`, `BattleDeltaData`, `BattleDeployData`, `BattleExitData`,
`BattleFinishedData`, `BattleKilledData`, `BattleMoveData`, `BattleReadyData`,
`BattleRenownAwardType`, `BattleRewardData`, `BattleSurrenderData`, `BattleSyncData`;
`data/BattleFinishedReport`.
**Read in part (5 more; 4 once the sign-in record, which reads `SessionData` whole, is counted):** `util/VsType` (which types are rated), `worker/VsWorker` (the abort on a
cancel, and how a battle's parties are built), `db/models/SessionData` (`notifyExpiry`),
`worker/AchievementWorker` (it answers the battle), `util/BattleSceneListDef` (the random map).
`data/EntityDef` and `db/models/UserData` were read again in part; the roster record already counts
them.

`BattleFinishedReport` has no callers, and `BattleNotification` appears only in code that is
switched off.

## The game's side

- **Battle messages** (`engine/battle/fsm/BattleFsm.as:213-300`): a message for another battle is
  dropped. "Battle aborted" ends it as aborted; a surrender makes the receiving player the winner;
  an exit prints "X has left the battlefield."
- **On the matched screen** (`game/session/states/VersusMatchedState.as:55-78`) "battle aborted"
  sends the player back to the friend lobby or the versus screen. That is the message C1 says ours
  never sends.
- **Cancel** (`VersusCancelState.as:28-42`): once the match has arrived, cancelling sends a
  surrender, not a cancel.
- **Leaving a battle that is not finished** (`BattleFsm.as:181-199`) sends a surrender, then
  `/exit`.
- **The game never calls** `/battle/delta` or `/battle/replay`, and never reads the
  `battle_count` sent in a battle's parties.

## Our closed bugs, re-checked

| Issue | Result |
|---|---|
| #18, #19, #20, #33, #41, #43, #52, #99, #164, #205, #213, #222, #224, #307, #311, #408 | Guarded: a test names it |
| #22, #40, #49, #59, #61 | Guarded by tests named for other things: the players' battle mark cleared (`battle.test.ts:655-665`), the turn deadline (#213, #224), a second surrender ignored (`battle.test.ts:290`), the surrender route (`battle.test.ts:246-320`) |
| #2, #50, #84, #120, #145 | Holds, re-read 2026-12-07: the checksum is passed on; the "you won" message waits for the writes; #84 closed finding the original never showed the rating; the fast timer is off in production; the old table is gone |
| #24, #32, #36, #51 | Holds, re-read 2026-12-07: renown is written by the account's text id; each player's session key is blanked in the battle sent out; the message field has its plain text type; the failure chat line is typed |

## Client docs

Four lines of BSF-Client `docs/wire-protocol.md` → *Battle* (at `origin/master`, 2026-12-07), for
one BSF-Client issue:

| Line | What it says | What is so |
|---|---|---|
| `services/battle/query` | Sent from "various", a read-only probe | Sent only by `BattleStateTurnRemote.as:119`, when the opponent's turn clock has run out |
| `services/battle/killed` | Sent from `BattleStateTurnLocal` | Sent by `BattleFsm` (`BattleFsm.as:155-176`) whenever a unit dies, in both games |
| `services/battle/exit` | Sent from `BattleStateFinished` / `BattleStateAborted` | Sent through `exitBattle`, among others by `ScenePageBattleHandler.as:288` and `BattleFsm.cleanup` (`BattleFsm.as:181-199`) |
| `services/battle/surrender` | Sent from `BattleStateSurrender` | Also from `VersusCancelState.as:35` and `BattleFsm.cleanup` |

## The attempt to disprove

Run on 2026-12-07 on the record as first written, with a scratch test on our side and the 2013 side
read, not run, and again on the corrections.

| Claim | Verdict | What changed here |
|---|---|---|
| C1: a battle left before ready is called off there and scored here | Holds. Three statements did not: the abort went only to the player left behind; a frozen game never times out; the cancel button shows only in friend matches | Rewritten |
| C2: what the original did when a battle fell out of step | One statement refuted | Only the correction to #165 stays |
| C3: the floor of 6 | The rule holds; "a starting party is power 0" was wrong for ours (it is 6) | Narrowed |
| The "same" rows | Two did not hold: the rating order, and a death with no killer (which no stock game can report) | Both are small differences now |
| No turn or idle limit in the original | Holds | None |
| The small differences | Hold | Two reworded |
| The counts | Wrong by one row | Counted again |
| The Java line numbers | Hold | None |

## Counts

C1 writes saved data: a rating change, a win and a loss for a battle that should not have
counted. Nothing saved marks a battle that ended before loading, and the turn count is always empty,
so the count is an estimate: surrendered battles in which nobody killed anything, and the shorter of
them. It also counts real early surrenders. It names nobody.

| | Local (2026-12-07) | Live (2026-12-07) |
|---|---|---|
| Battles | 20 | 86 |
| Ended by a surrender | 10 | 33 |
| ... with no kill on either side | 10 | 29 |
| ... and under 3 minutes | 10 | 24 |
| Battle rows with no turn count | 20 | 86 |

The local battles are test battles, which is why every surrender is short. The three-minute line
misses a game closed while loading and left to time out, which ends about half an hour later.

C3 also writes saved data. Its count is the battles where either party's power was under 6: **0 of
20** on the local database (2026-12-07), and **1 of 86** live (2026-12-07).

## Searches made for "already known"

Issue titles and bodies in this repository for `battle`, `ranking`, `forfeit`, `surrender`,
`timer`, `abort`, `turn`, `rating`, `elo`, `draw`, `sync`, `battle_id`, `#224`, `cancel matched`,
`loading screen`, `VersusCancelState`, `before ready`, `called off`, `no result`, `power 6 rating`;
BSF-Client issues for `surrender`, `abort`, `loading`; docs, `misc/`, the changelog, `idea-triage.md`
and the plans for `abort`, `BattleAborted`, `allowRanking`, `RANKING_ALLOWED`, `power minimum`,
`before ready`, `battle_turns`; and, for a death with no killer, `killerparty`, `kill report`, `no killer`,
`battle never ends`. Found: #165, #198 (its comment of 2026-09-26 records the quick and friend
scoring), #209, #224, #356, #408, #416, and BSF-Client #49, #50, #57, #87 (games that froze while
loading). #19 is about who is declared the winner and #99 about kill credit, not a death with no killer.
Nothing for C1 or C3; #165 holds the wrong claim C2 corrects.

## Docs corrected in the same change

[`database-schema.md`](../database-schema.md) (`battle_turns` is never filled; `battle_aborted` is
never written), [`protocol-cross-reference.md`](../protocol-cross-reference.md) (a dated note under
the Battle table), [`serverEndpoints.md`](../serverEndpoints.md) (what the original did with `/exit`).
