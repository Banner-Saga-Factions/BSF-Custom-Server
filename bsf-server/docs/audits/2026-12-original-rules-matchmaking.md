# The 2013 server's matchmaking rules, compared with ours (2026-12-07)

## Co-Authored-By: Claude <noreply@anthropic.com>

The fourth area read with the method in [`original-rules-review.md`](original-rules-review.md), for
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415). It covers a match
search from the moment the game asks for one to the moment two players are handed a battle: the two
versus routes, the waiting list (the queue), how two waiting players are judged a fair pair, what
happens when a player cancels, and the "players waiting" counts the game shows. Everything here was
**read from code**, on `main` at `0c60215`, and nothing was watched in the running game.

Left out, as the plan says: preferring players who want the same length of turn (already in
[`idea-triage.md`](../idea-triage.md)), and renown (Wave 6). What a battle does once it exists is
the battle record's.

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`.
"Decompile" is `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`; "2013 game source" is
`%USERPROFILE%\Code\bsf-refs\client-2013-as3\`. "Power" is a party's strength: the sum of each unit's
rank less one, the same in both servers. A "search number" is the `match_handle` the game sends with
each search: it adds one for every search, and ignores a battle that names an older number.

## In short

This record counts **lines of the rule table**, as the battle record did. A line with two labels is
counted by its first.

| | |
|---|---|
| Rule lines | 43 |
| Same as ours, or the same in effect | 18 |
| Different, and an issue or document already said why | 11 |
| Different, small, written down here for the first time and not filed | 6 |
| Part of something we never built, or another area's | 5 |
| Candidate lines | 3: M1, M4, and the cancel's abort, which is the battle record's C1 refined here as M2 |
| Findings from the game's side, the docs and the issues | 2 more (M3, M5) |
| Refuted by the second reviewer | no finding; statements inside M1, M2 and M4, one smaller note, three rule rows and two file notes (below) |

## Findings

| # | What differs | Evidence | History | Where it goes |
|---|---|---|---|---|
| M1 | **A search nobody answers within five minutes is dropped without telling the game, and the player goes on searching a list they are no longer on.** The original put no time limit on a search: it lasted until the player cancelled, searched again, was matched, or their session ended. Ours drops it after five minutes (swept once a minute, so up to six). The searching screen reads only the battle-created message, and it has no time limit of its own (its only timer is the ten-second countdown after an opponent is found). So the player keeps waiting with the searching text and music running, is left out of the "players waiting" counts everyone else sees, and can be matched by nobody, until they back out by hand and search again. On a server this quiet, the cost is the match itself: a second player who starts searching at minute six is not paired with the first, though both are on the searching screen. The other half of the five minutes, a game that has stopped whose search stays matchable, is the sign-in record's C2 ([#446](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/446)). | Original: `worker/VsWorker.java:265-273` (`isExpiring`, `isExpired` always false), `:973-981` (the only place a search could expire), `db/models/SessionData.java:320` (a session that ends cancels its search); ours `QUEUE_TIMEOUT_MS` and `expireStaleSearches` in `src/services/queue.ts:720-745`; decompile `game/session/states/VersusFindMatchState.as:107-178` (reads only `BattleCreateData`), `game/gui/pages/GuiVersus.as:256-269`, `:297-308`, `:321-330` (the only timer is the countdown after a match), `game/gui/page/VersusPage.as:186-196`, `:212-222` (backing out by hand) | Never built: ours added an "idle timeout" (`e2d654d`, 2026-04-20), a month before the original's matchmaking was ported. Nothing compares it with the original | [#454](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/454) |
| M2 | **A cancel that crosses a new match leaves that battle standing. The original called it off.** The game's cancel from the searching screen always carries search number 0: it sets the number to 0 before sending the cancel, in both the shipped game and the 2013 game source. In the original, every cancel also sent an abort with no battle named, which reached every battle the player was in, and 0 matched any search; so a cancel that arrived just after the server had paired the player, before their game had seen the battle, called the battle off for both under the battle record's C1 rules (the canceller's game had not said ready). In ours, a cancel only takes the player off the waiting list, which by then they are not on, so the battle stands. The canceller's game never shows it: only the searching screen reads the battle-created message, and it has gone. The other player loads in and waits. On our side nothing ends that: the loading checks only write to the log, the turn deadline starts only at the first turn message, and both games go on asking for messages, so both sessions live. The waiting player's way out is to leave, which the game sends as a surrender, so they take the loss and the player who cancelled is given the win. What the waiting player's game shows meanwhile was not traced. The window is short: from the pairing until the battle-created message reaches the canceller's game. | Original: `worker/VsWorker.java:413-417`, `:492-504` (every cancel sends `BattleAbortData` with no battle id), `battle/BattleSystem.java:273-276` (an abort with no battle goes to all the player's battles), `battle/BattleMonitor.java:675-685` ("zero match_handle means match all"), `:698-732` (the abort itself, battle record C1), `:1936`; game: decompile `game/session/states/VersusFindMatchState.as:88-105` (`match_handle = 0` at `:95`, then the cancel at `:103`), 2013 game source `game/code/client/lib.game/src/game/session/states/VersusFindMatchState.as:38-59` (the same order, `:47` and `:58`), decompile `VersusFindMatchState.as:122-177` (the only reader of the battle-created message); ours `/vs/cancel` → `dequeuePlayer` in `src/services/queue.ts:747-750`, `:905-908`, `startLoadChecks` and `refreshTurnDeadline` (the second called only from the battle's turn routes) in `src/services/battle/Battle.ts:286-308`, `:382-447` | Never built (the battle record's C1) | **Not a new issue:** a fourth way into the battle record's C1, added to [#449](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/449) with its own acceptance criterion: a `/vs/cancel` from a player who is in a battle they have not said ready in must call that battle off. It arrives on another route than the surrender and session-end paths C1 lists, so a fix aimed only at those would miss it |
| M3 | **Two lines of the client's `wire-protocol.md` versus section are wrong.** It says the matchmaking math "is still M2 on the server side"; it was ported on 2026-05-21. And the cancel's search number is always 0, which the table's `{match_handle}` does not say. | BSF-Client `docs/wire-protocol.md` → *Versus / queue*; `98c3029` (the port); decompile `VersusFindMatchState.as:95,103` | Never checked | [BSF-Client #108](https://github.com/Banner-Saga-Factions/BSF-Client/issues/108) |
| M4 | **A pair of searches of different types plays as one type.** Neither server keeps match types apart: the original only adds 1 to a mixed pair's score, so a quick search and a ranked one of equal power can be paired once the ranked search's rating window has opened past 50, which takes about 12 seconds; with the five-second passes, they are paired between about 12 and 22 seconds after the ranked search starts. The original then gave each party its own type, and rated each by it. Ours stamps both parties with the type of whichever search was being checked, and the battle's ladder follows that type. Where neither search names an opponent, that is the quick search, so the ranked player's battle is a quick one on ladder 0. #198's first wave is about to take the battle's tournament from the queue entries; it should take the type per party too. Whether the game's Ranked button works at all is not settled (#198). | `worker/VsWorker.java:700-703` (each party's own `type`), `:753-756`; ours `tryCreateBattle` in `src/services/queue.ts:538-546` (`a.type`), `src/services/battle/Battle.ts:229`, `:378` | Never built | Comment on [#198](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/198), for its first wave |
| M5 | **The "players waiting" counts a player gets at sign-in arrive the same way in both servers**, so #334 (the Steam Deck showed no "player is searching" banner) is not a difference between them. A lead, not traced: the game drops a count message without a word if it arrives before its own match-monitor exists. | Original `worker/VsWorker.java:430-436` (counts queued for each new session); ours `getInitialData` in `src/services/auth/auth.ts:72-80`; decompile `game/session/GameFsm.as:219-226` (`if(config.factions)`, else dropped), `game/cfg/GameConfig.as:455-468` (when that is built) | Not a code history | Comment on [#334](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/334) |

## Smaller differences, written down and not filed

- **The party a search is judged on.** The original read the party from the request, loaded each
  unit from the player's roster, and dropped the search without a word if the list was empty or named
  a unit the player did not own (`VsWorker.java:182-209`). Ours ignores the request's party and uses
  the party saved on the account (`calculateLevel`, `queue.ts:271-285`). Nothing refuses an empty
  one.
- **A second search from the same player.** The original took the earlier search out and kept the
  new one (`VsWorker.java:592`). Ours answers `409` and keeps the earlier one (`queue.ts:797-800`),
  which the game does not re-send. The game's own re-send of a search whose reply was lost lands on
  the earlier search, so the player is still searching. A cancel that is lost is not re-sent: the old
  search stays, the next one gets `409`, and a match made from the old search carries the old number,
  which the searching screen ignores, so the other player is left in a battle alone, as in M2. The
  "Battle!" button on a "Match Available"
  notice (`game/cfg/VsMonitor.as:317-321`) sends a cancel and then a new search as two separate
  requests (`VersusFindMatchState.as:63-66`, `VersusCancelState.as:47-53`). If the search arrived
  first, both servers would leave the player on the searching screen with no search; the original
  could also pair it at once and then call that battle off. The order they arrive in was not traced.
- **Which player is party 0.** On a match made the moment a player searched, the original put the
  newcomer first (`VsWorker.java:625`, `:697-703`); on the five-second pass, whichever search was
  being checked (`:984`). Ours
  always puts the earlier search first (`queue.ts:505-510`). Rewards are read by position either way
  ([`client-contract.md`](../client-contract.md) R12); what else the game does with the order was not
  traced.
- **Counts sent to players in a battle.** The original sent every change in the "players waiting"
  counts to everyone (`VsWorker.java:651`). Ours skips players who are in a battle
  (`queue.ts:712-717`), so a player leaving a battle has the counts from before it until the next
  change.
- **A test name states a rule neither server has.** `queue.test.ts:140`, "does not match players
  with different vs_type", passes only because a new ranked search's rating window starts at 4; the
  same pair is matched between about 12 and 22 seconds later (M4).

## Rule rows

| Original | Rule | Ours |
|---|---|---|
| `VsSvc.start` | A number missing from the body: an error, so `500`, which the game re-sends while it stays on the screen | different, small: ours accepts the search (`timer` falls back to 45, `tourney_id` is not read, `match_handle` is kept as sent) |
| | An unknown match type: an error, so `500` | recorded: ours answers `400` ([`serverEndpoints.md`](../serverEndpoints.md#join-queue)) |
| | Answer: the count of signed-in sessions, with the player's waiting messages | recorded: ours sends the number of waiting searches, which the game never reads ([`dataStructures.md`](../dataStructures.md#serverstatusdata)); waiting messages go by the poll (next row) |
| `VsSvc.cancel` | Answer: the player's waiting messages | different, small: ours answers with nothing; they go by the poll, as #356 says of the leave-battle reply |
| `VsWorker.handleFind` | The player's earlier search is taken out first | different, small (above) |
| | A tournament that does not exist, or one the player may not fight in now (not started, ended, not joined, or the day's battles used up): dropped without a word | never built: tournaments (#201) |
| `VsFindEntry` | No party, or a unit the player does not own: dropped without a word | different, small (above) |
| | Power is each unit's rank less one, summed | same (`calculateLevel`) |
| | A tournament search whose power is not the tournament's: dropped without a word | never built: tournaments (#201) |
| | The rating used is the one for the tournament searched in, rated types only | recorded: #198 (ours reads ladder 0) |
| | The account's battle count is carried into the battle | read in the battle record (never built; the game never reads it) |
| `handleFind` | Try for a match at once; otherwise wait | same |
| `saveVsFindStart`, `saveVsFindStop`, `reloadPersistedVs`, `purgePersistedVs` | Each search's start, end and battle are saved, reloaded after a restart, and closed when the server is rebooting | recorded: ours keeps searches in memory, lost on a restart, and counts them per hour (#267; [`observability.md`](../observability.md#player-numbers)) |
| `processMatches` | Every 5 seconds | same |
| `isExpired` | A search has no time limit | **different, M1** |
| `bumpThresholds` | Ranked and tourney: equal power only | same |
| | Quick, friend: the power window opens from 0 over 90 s | recorded: 20 s ([`ARCHITECTURE.md`](../ARCHITECTURE.md), the settings table) |
| | ... to 3 + (power − 1) / 3, kept between 0 and 4: 3 for power 0 to 3, 4 above | recorded: 4 for everyone (#97, `b2cc6c0`) |
| | Rated types: the rating window opens from 4 to 4,000 over 1,000 s | same |
| `checkWindows` | Both players' windows must admit the gap | same |
| | A rating gap counts as 50 when either rating is 0 | same |
| `findBestMatch` | Never yourself | same |
| | Only searches in the same tournament | same (every search is tournament 0) |
| | Two who named each other, or one named and the other open: paired at once, windows skipped | same; a one-sided name is honoured either way round in ours, where the original's mirror branch could not fire (recorded: [`protocol-cross-reference.md`](../protocol-cross-reference.md), the FRIEND row) |
| | A search holding out for somebody else is paired with nobody else | same |
| | Match types are not kept apart: a mixed pair scores 1 worse | same; see M4 for what happens next |
| | Kiosk (show-floor) mode skips the windows | never built |
| `VsBestMatchComparator` | Best: the smallest of rating gap / 200 + power gap / 4 + turn-length gap / 30 | recorded: the turn-length term is left out ([`idea-triage.md`](../idea-triage.md)) |
| (none) | Power read once, when the search starts | recorded: ours reads it again on every pass and before the battle ([`ARCHITECTURE.md`](../ARCHITECTURE.md), steps 3 and 5) |
| `createMatch` | The map: the first search's, else the second's, any type | recorded: only when both asked for a friend match ([`serverEndpoints.md`](../serverEndpoints.md#join-queue), *Friend matches*) |
| | Each player keeps their own turn length | recorded: one clock for both (#213) |
| | Friendly only when both asked for a friend match | same |
| | The tournament from either search | recorded: #198 (ours from the type) |
| | Each party keeps its own match type | **different, M4** |
| | Each party carries its player's own search number back | same (`Battle.ts:363`) |
| | The newcomer is party 0 on an immediate match | different, small (above) |
| `evictUser` | A cancel takes out only the search with that number, or any when 0 | same in effect: the game always sends 0 |
| `noticeCancel` | Every cancel also calls off any battle the player has not said ready in | **missing: the battle record's C1, refined as M2** |
| `decrementMatching` | ... held back while a match is being made | never needed: ours makes a match in one step |
| `SessionData.stop` | A session that ends cancels the search | same (the sign-in record) |
| `broadcastVsQueueData` | Each join or leave sends that type's counts (quick, ranked or tourney), by power, to everyone | different, small: ours skips players in a battle (above) |
| `constructVsQueueData` | Searches that named an opponent are left out of the counts | same |
| `handleSessionStartedData` | A new session is sent the three counts | same (M5) |

**Files read whole (8):** `web/svc/vs/VsSvc`; `vs/VsSystem`; `vs/data/VsCancelData`, `VsFindData`,
`VsMatchData`; `worker/VsWorker`; `data/VsQueueData`; `util/VsType`.
**Read in part (4 more):** `util/Tourney` (`canUserBattle`), `data/TourneyDef` (one field name),
`db/models/SessionData` (`stop`), `worker/BaseWorker` (the wait between passes). Read again in part,
and counted by the roster record: `battle/BattleMonitor` (`handleBattleAbort`), `battle/BattleSystem`
(the abort's routing, the battle count), `data/EntityDef` (`getPower`), `db/models/UserData`,
`util/GameConfig` (`KIOSK`). The battle and sign-in records, merged since, count some of these too;
the [areas table](original-rules-review.md#areas-read) says which are new.

The original also sent counts of searches, cancels, matches, waiting times and battles under way to
a monitoring service (`VsWorker.java:867-942`, `BattleSystem.recordBattleConcurrency`). Ours counts
searches, matches and timeouts per hour (#267); there is no rule in either to compare.

## The game's side

- **Searching** (`game/session/states/VersusFindMatchState.as`): entering the screen adds one to the
  search number and sends the search, re-sent after a second on a failure the game retries
  (`VersusStartMatchTxn.as:34-36`). The screen reads only the battle-created message, and drops one
  that names an older search number (`:137-141`). Leaving the screen before a match sends a cancel
  with number 0 (`:95`, `:103`). A request in autologin mode also carries a `priority` field neither
  server reads.
- **The screen** (`game/gui/pages/GuiVersus.as`) has no time limit while searching; its only timer
  is the countdown once an opponent is shown.
- **Counts** (`game/session/GameFsm.as:219-226` → `game/cfg/VsMonitor.as`): the game shows a "Quick /
  Ranked / Tourney Match Available at Power …" notice from them, with a "Battle!" button when
  someone waits at the player's own power and the party has six units (`VsMonitor.as:255-270`). It
  keeps counts for those three types only.
- **The search's answer** (`ServerStatusData`) is copied into `GameFsm.playersOnline`, which nothing
  reads.
- **Cancel after the match arrives** sends a surrender, not a cancel (`VersusCancelState.as:29-43`);
  that is the battle record's C1.

## Our closed bugs, re-checked

| Issue | Result |
|---|---|
| #23, #205, #210, #213, #222, #267 | Guarded: a test names it |
| #35, #97 | Holds, re-read 2026-12-07: `calculateLevel` takes the session it is given; every search's power window opens to 4 |

## Client docs

Two lines of BSF-Client `docs/wire-protocol.md` → *Versus / queue* (at `origin/master` `6e3fcbd`,
2026-12-07), for one BSF-Client issue:

| Line | What it says | What is so |
|---|---|---|
| The note under the table | "Matchmaking math is still M2 on the server side" | Ported on 2026-05-21 (`98c3029`); [`ARCHITECTURE.md`](../ARCHITECTURE.md) describes it |
| `services/vs/cancel` | body: `{match_handle}` | The game always sends `0` (`VersusFindMatchState.as:95,103`) |

## The attempt to disprove

One reviewer was briefed to refute the findings and the notes beside them. It read code and ran
our queue code with stand-ins; nothing was run in the game. Its corrections were then checked at the
source. M5 was not put to it.

| Claim | Its answer | What it added or corrected |
|---|---|---|
| M1 | Stands, one statement refuted | The game does read a server notice in every state, so "nothing could tell it" was cut |
| M2 | Stands, one statement refuted | A canceller paired again is no longer tied to the first battle, so "it ends when their session ends" was cut |
| M4 | Stands, one statement refuted | Where neither names an opponent, a quick and ranked pair is stamped quick, so it goes to ladder 0 |
| Smaller differences | One refuted | If the search arrives first, the original can also make a battle and call it off |
| "Recorded" rows | Three refuted | #164 and #356 do not cover these routes |
| Counts and files | Table count stands; two file notes refuted | Which files an earlier record counts |
| Docs corrected | Stands, two lines missed | `protocol-cross-reference.md`'s new note and `ARCHITECTURE.md` |

## Counts

M1 writes no saved data, so this is a measure of how often it happens, not of damage. Each dropped
search adds one to `search_timeouts` in the hourly player numbers. M2's battles are counted with the
battle record's C1. M4's finished battles where a ranked search met a quick or
friend one can be counted: a saved battle keeps each party's rating at search time, 0 for a quick or
friend search, so exactly one rating above 0 marks such a pair.

| | Local (2026-09-16 to 2026-12-05) | Live (from 2026-09-26, run 2026-12-07) |
|---|---|---|
| Searches that named nobody | 166 | 193 |
| ... matched | 68 | 128 |
| Searches dropped after five minutes | 1 | 2 |
| Finished battles from a ranked search and an unrated one (M4) | 0 of 20 | 0 of 86 (2026-12-07) |

The local searches and battles are test ones. The search numbers are all-time totals of the hourly
player numbers; the last line is read from the saved battles. Neither names anybody.

## Searches made for "already known"

Issue titles and bodies in this repository for `queue`, `matchmaking`, `match_handle`, `cancel`,
`vs/start`, `five minutes`, `timeout search`, `searching`, `spinner`, `power window`, `elo window`,
`forcematch`, `abort`, `VsQueueData`, `Match Available`, `party ids`, `409`, `expire`, `stale`,
`nobody found`, `wait forever`, `timed out`, `versus screen`, `find match`, `quick match`, `ranked`,
`players waiting`, `match type`; BSF-Client issues for `queue`, `search`, `matchmaking`, `cancel`,
`versus`, `match available`; docs, `misc/`, the changelog, `idea-triage.md` and the plans for
`QUEUE_TIMEOUT`, `five min`, `5 min`, `EQ_CONST`, `computeDynamicPowerMax`, `uniform cap`,
`session_count`, `playersOnline`. Found: #97, #198 (with its comments of 2026-09-26 and
2026-10-15), #201, #205, #208, #210, #213, #232, #256, #267, #288, #289, #334, #356, #413, and
BSF-Client #50. Also open, about the counts' notice and not traced here: #389. Nothing for M1, M2 or
M4; the five-minute drop is described in
[`ARCHITECTURE.md`](../ARCHITECTURE.md), [`gameFlow.md`](../gameFlow.md) and
[`observability.md`](../observability.md), none of which says what the game does after it.

## Docs corrected in the same change

[`protocol-cross-reference.md`](../protocol-cross-reference.md) (the start route is no longer "still
M2", and a dated note under the Versus table), [`serverEndpoints.md`](../serverEndpoints.md) (what the
search number is, what `party` holds, and that a cancel can cross a match),
[`gameFlow.md`](../gameFlow.md) (the search's answer, and the cancel's number),
[`ARCHITECTURE.md`](../ARCHITECTURE.md) (the search number is not used for a cancel).
