# The 2013 server's renown rules, compared with ours (2026-12-07)

## Co-Authored-By: Claude <noreply@anthropic.com>

The fifth area read with the method in [`original-rules-review.md`](original-rules-review.md), for
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415). Renown is the game's
spending money. This record covers every place the original server changed it: what a battle pays
and why, the charges for hiring, promoting, renaming, buying stats, colours and barracks rows, the
renown a new account starts with, and the message that keeps the game's renown counter right.
Everything here was **read from code**, on `main` at `bca0b79`, and nothing was watched in the
running game.

**The bar for filing in this area** (set by the user on 2026-12-07): a difference in how much renown
a player earns, pays or is shown, on screen or in saved data, is filed; a difference no player can
notice is written down here and not filed. The roster record's price rows were judged again against
this bar.

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`.
"Decompile" is `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`. "Power" is a party's strength:
the sum of each unit's rank less one, the same in both servers. "Surrender" below means a battle our
server scores as the loser giving up, which is every scored battle in which the loser's last unit did
not fall (the [battle record](2026-12-original-rules-battle.md) lists how a battle ends).

## In short

This record counts **lines of the rule table**, as the battle record did. A line with two labels is
counted by its first.

| | |
|---|---|
| Rule lines | 43 |
| Same as ours, or the same in effect | 14 |
| Different, and an issue or document already said why | 10 |
| Different, small, written down here for the first time and not filed | 5 |
| Part of something we never built, or another area's | 9 |
| Candidate lines | 5, which make three findings (R1 and R3 have two lines each; R2) |
| Findings from the game's side, the docs and the issues | 1 more (R4) |

## Findings

| # | What differs | Evidence | History | Where it goes |
|---|---|---|---|---|
| R1 | **When a battle ends in a surrender, the kill bonus goes to the wrong player.** In the original, giving up counted as losing your whole party: the winner was paid one renown for every unit in the loser's party, and the player who gave up was paid nothing for the kills they had made. Ours does the reverse: the winner is paid nothing for kills, and the player who gave up is paid one renown for each kill they made. A winner whose opponent has a six-unit party and gives up therefore earns 6 renown less here, and the result screen's Kills row shows nothing. The original's rule tests whether the player *being paid* gave up; ours tests whether the *opponent* did. | `battle/BattleMonitor.java:1116-1124` (giving up counts every unit as lost), `:1154-1168` (the kill bonus goes to each other party that has not given up), `:629-630` (losses are kept per party that lost the unit), `data/EntityDef.java:134-136` (one renown a unit); ours `src/services/battle/renownAwards.ts:60-68`, `loserSurrendered` from `endedBySurrender` in `src/services/battle/Battle.ts:1099-1108` | Never built as the original had it. Before `e97fd43` (2026-04-21) no surrender reached the code that pays a battle, so the old "whole of the loser's party" count only ever ran when the last unit fell; `e97fd43` began paying surrendered battles and counted the kills actually made, and `952f0d9` (2026-05-20), which brought in the original's bonuses, stopped paying the winner any kills after a surrender | [#455](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/455); depends on #449 (a player who leaves before their own game has loaded is called off, not scored) |
| R2 | **The loser of a battle never gets the underdog bonus.** The original paid it to every player who did not give up and faced a stronger party: one renown for each point of power the other side had over theirs, at most 4. Ours pays it only to the winner. A player who fights to the end against a stronger party and loses earns up to 4 renown less here. | `battle/BattleMonitor.java:1170-1182` (inside the loop over every party, guarded only by "this player did not give up"); ours `src/services/battle/renownAwards.ts:72-75` (winner only) | Never built for the loser: `952f0d9` (2026-05-20) ported the bonus for the winner only | [#456](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/456) |
| R3 | **Battles the original would not have rated still build, break and pay a win streak here.** The original paid the streak bonus only to a player whose own search was of a rated type (ranked or tournament), and a player who searched quick never had their own streak changed by that battle. Outside tournaments it also changed nobody's streak in a battle where a party's power was under 6. Ours rates every battle, as #198 decided to keep, and puts no such floor on the streak: a quick battle builds a streak and pays the bonus, and a battle with a weak party builds or breaks one. Ours also keeps one type for the whole battle, not one per player, so a fix cannot copy the original's per-player check as it stands. #198 records the rating side of both (comments of 2026-09-26 and 2026-12-07), not what either does to the bonus; #205 notes that a streak built in friend battles pays in a later quick battle. | `battle/BattleMonitor.java:1202-1221` (the bonus needs the party's own type to allow rating), `util/VsType.java:5` (quick does not), `battle/BattleMonitor.java:1491` (a quick party's streak is not changed), `:1454-1470,1483-1486` (no rating or streak change under the floor); ours `src/services/battle/renownAwards.ts:85-91` (no type check), `src/services/battle/Battle.ts:1211-1226` (the streak is updated whatever the power) | Never built: the type check was left out when the bonus was ported (`952f0d9`), and the floor was ported for the bonus only ([battle finding C3](2026-12-original-rules-battle.md)) | Comment on [#198](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/198), so its decision covers the renown too |
| R4 | **The client's `battle-engine.md` describes a battle's result message that does not exist.** It lists `winner`, `loser` and `aliveUnits` fields, says the game shows the top-level `total_renown`, calls the per-bonus breakdown a future target, and puts the result screen under `game/view/`. The message has `victoriousTeam`, `total_renown` (both players' renown added together) and `rewards`, one per party; the game shows the player's own `rewards[...].total_renown`; the server sends the breakdown today; and the screen is under `game/gui/`. | BSF-Client `docs/battle-engine.md` → *Endgame — what `BattleFinishedData` carries*; decompile `engine/battle/fsm/BattleFinishedData.as:19-36`, `BattleStateFinished.as:32`, `game/gui/battle/GuiMatchResolution.as:544`, `game/gui/page/MatchResolutionPage.as:64` | Never checked | [BSF-Client #109](https://github.com/Banner-Saga-Factions/BSF-Client/issues/109) |

## Smaller differences, written down and not filed

Five of these are the rule table's "different, small" lines. The bullets on a payment of 0 and on the
stat-purchase check explain two "same in effect" lines.

- **The original kept a ledger.** Every change to a player's renown also wrote a row saying how much,
  the new total, why, and when (`worker/RenownWorker.java:71-84`). Ours keeps only the balance, so a
  past charge cannot be counted afterwards; a battle's pay is still on its battle row.
- **A failed save is handled better here.** The original applied every change later, from a message
  queue that marks each message done as it arrives, so a change whose database write failed was lost
  with only a log line (`RenownWorker.java:100-104,128-139`). Its battle paid nobody if the battle's
  renown row failed to save, yet the result message still showed the award (`BattleMonitor.java:886-895,1269,1273`).
  Ours saves first and, if a save fails, shows 0; some of the writes may still have landed (#43, #50).
- **The original checked the balance before the charge was applied,** since charges were applied
  later from the queue, and nothing stopped a balance going below zero.
- **A battle that pays a player nothing sent them no renown message** in the original
  (`BattleMonitor.java:897-905`). Ours sends every player their balance after every battle, which
  changes nothing on screen.
- **The kill bonus at zero.** Outside friend battles the original always wrote a Kills entry for a
  player who did not give up, even at 0; ours leaves it out. The result screen plays all six of its
  rows either way, and an absent entry reads as 0 (`GuiKillsAndBonuses.as:92-97`, `BattleRewardData.as:40-43`).
- **Only the battle's two totals are saved.** The original saved each player's bonuses one by one
  (`BattleMonitor.java:849-884`); ours saves each side's total on the battle row.
- **The original's stat-purchase check could pass a player who could not pay,** because it compared
  the balance with a price it had not yet added up (`web/svc/roster/unit/stats/UnitStatsSvc.java:70-84`);
  it then charged the full price (`:111-112,136-137`). The game's own stat prices are all 0, so
  neither server charges anything (#313). Not to be copied if stat prices ever return.

## Rule rows

An amount with no unit is renown.

| Original | Rule | Ours |
|---|---|---|
| `RenownSystem.modifyRenown`, `RenownWorker` | Add a change to the player's balance | same (`renown = renown ± ?`) |
| | Write a ledger row for each change | different, small (above) |
| | A player with no account row is skipped | same in effect (the update matches no row) |
| | A failed write is lost | different, small (above) |
| | No floor under the balance; the charge lands after the check | different, small (above) |
| | Send the player their new balance after each change | same, except after a hire: recorded, [`idea-triage.md`](../idea-triage.md#sending-the-renown-balance-after-a-hire) |
| `RenownSystem.setRenown` | Set a balance outright (only from `AccountInit`) | recorded: #227 (ours writes it when the account row is created) |
| `AccountInit` | A new account starts with the game file's renown (19); a sign-in that finds the roster empty and the balance under 19 raises it to 19 again | recorded: #227 and the *Account* note in [`protocol-cross-reference.md`](../protocol-cross-reference.md#account) (10,000, once) |
| `constructBattleFinishedData` | An aborted battle pays nothing | recorded: #449 (ours has no abort) |
| | Kills: one renown for each unit the other side lost | same, when the last unit falls |
| | A player who gives up has lost every unit, paid to the other side | **different, R1** |
| | A player who gives up is paid nothing for kills | **different, R1** |
| | A friend battle pays no kills, win, underdog, expert, boost or streak | same (#205: ours pays nothing at all in a friend battle) |
| | Win: 5 to the winner | same |
| | Underdog: up to 4 to the winner facing a stronger party | same |
| | ... and to the loser, if they did not give up | **different, R2** |
| | Expert: 2 to each player who did not give up and chose a turn clock of 30 seconds or less (no clock, stored as 0, passes too) | recorded: #220 (ours pays the winner of a battle that lasted 30 seconds or less) |
| | Boost: 5 to a player holding the `bst_renown` unlock | never built (the store); recorded, [`idea-triage.md`](../idea-triage.md) |
| | Streak: 1 to a winner already on two wins, every party at power 6 or more outside tournaments | **different, R3**: ours also builds and breaks the streak in battles under the floor. Ours reads the battle's own ladder: 0 for quick and friend battles, 1 for ranked (`Battle.ts:229`), where the original read the main ladder |
| | ... only to a player whose own search was of a rated type | **different, R3** |
| | ... in a tournament, the better of the tournament's and the main ladder's streak | never built (#201) |
| | Daily: 1 a battle while the day's sign-in bonus lasts, friend battles too | recorded: #417 |
| | Friend: 6 the first time two players finish a friend battle without giving up | recorded: declined in #205 |
| | Kills entry written even at 0 | different, small (above) |
| `finalizeFinishing` | Renown for achievements earned in the battle, added to the total | the achievements area (Wave 5, its finding on achievements never being earned) |
| `saveRenown` | Each player's bonuses saved one by one | different, small (above) |
| | Nobody is paid if that save fails | recorded: #43, #50 (ours shows 0; some writes may still have landed) |
| | No change and no message for a player paid 0 | same in effect (above) |
| `handleBattleFinished` | The result goes to both players, each player's bonuses in their own party's place | same (`952f0d9`) |
| `UnitHireSvc` | Price from the game's account file: 10, 25 and 100 for the three tiers (`data/acc.json` as this repository started, `362901c`, which also holds the starting 19) | recorded: #154 (ours charges 0, except `archer` 10 and `archer_exp` 25) |
| `UnitPromoteSvc` | 20, 80, 160 | same |
| `UnitRenameSvc` | 10, even for a unit that does not exist | same; the missing unit is refused here (roster record) |
| `UnitStatsSvc` | The game's price for each point | same in effect: 0 in both (#313); the original's check (above) |
| `UnitVariationSvc` | 90 for a colour | recorded: free here, #98 |
| `RosterRowUnlockSvc` | 60 for a barracks row | same |
| `UnitRetireSvc` | No refund | recorded: #95 and the retire line in [`protocol-cross-reference.md`](../protocol-cross-reference.md#roster) |
| `IapUtil`, `InAppPurchase*` | Renown bought in the store | never built |
| `SteamDlc` | Renown granted with paid add-ons | never built |
| `TourneyJoinSvc` | A tournament's entry fee | never built (#201) |
| `Tourney` | A tournament's prizes | never built (#201) |
| `RenownReason.ADMIN` | An operator's change | never reached: nothing in the 2013 code sends a change with it. Ours has a test-only route that adds renown, switched off in the Docker image, and an operator script that sets every account's renown to one number (`deploy/add-renown-all-accounts.sh`) |
| `RenownMsg` | The balance message: player and total | same |
| `PurchaseCountData` | How many of each store item a player bought, sent at sign-in | never built (the store) |

**Files read whole (5, all new to the total):** `util/RenownSystem`, `RenownReason`,
`ModifyRenownData`, `PurchaseCountData`; `worker/RenownWorker`.
**Read in part:** none new. The renown rules were read again in files earlier records already count:
`battle/BattleMonitor` (`:831-906`, `:908-1090`, `:1091-1251`, `:1253-1280`, `:1294-1399`,
`:1454-1470`), `battle/data/client/BattleRewardData`, `BattleRenownAwardType`, `BattleFinishedData`,
`util/VsType`, `util/RenownMsg`, `util/GameStatCosts`, `db/models/UserData` (`:760-928`),
`data/EntityDef` (`:134-136`), `web/svc/account/info/AccountInit` (`:96-99`) and the roster handlers.
`IapUtil`, `InAppPurchase*`, `SteamDlc`, `Tourney` and `TourneyJoinSvc` were found by a search for
the renown classes and not read; each is one line above.

## The game's side

- **The result screen** (`game/gui/battle/GuiKillsAndBonuses.as:92-97`) always plays six rows in
  this order: Kills, Win, Win Streak, Expert, Daily Streak, Underdog. Each shows as many icons as its
  amount. Boost and Friend appear only as award icons beside the achievements
  (`GuiMatchResolution.as:204-215`). The big number counts up to the player's own
  `rewards[...].total_renown` (`:544`, taken from `MatchResolutionPage.as:64`).
- **The renown counter**, outside the tutorial, takes its number from the balance at sign-in
  (`game/cfg/AccountInfoDefVars.as:60`) and from the renown message, which copies its total onto the
  counter (`game/session/GameFsm.as:318-338`). The game also takes its own charges off it (below). It
  never adds a battle's pay to the counter by itself, so ours sending the balance beside the result
  cannot count a battle twice.
- **Each charge**, as the game handles its own counter (`game/cfg/FactionsLegend.as`) and as ours
  then sends it:

| Charge | The game | Ours | End state |
|---|---|---|---|
| Promote | Takes its own price off before asking (`:139-162`) | Same price; sends the balance, also on a refusal (#317) | Right |
| Rename | Takes 10 off before asking (`:184-192`) | 10; sends the balance (#317) | Right |
| Stats | Takes its own price off (`:261-265`), which is 0 | Charges nothing | Right while the game's prices are 0 (#313) |
| Hire | Takes our price off once we say yes (`:309-344`) | Our price; sends nothing | Right, except in the race [`idea-triage.md`](../idea-triage.md#sending-the-renown-balance-after-a-hire) records |
| Colour | Takes the price off only if the colour is not already unlocked (`:395-399`); ours unlocks every colour | Free | Right (#98) |
| Barracks row | Leaves the counter alone | 60; sends the balance (#306) | Right |
| Dismiss | Leaves the counter alone | Refunds; sends the balance | Right |
| Battle | Leaves the counter alone | Sends the balance with the result (#307) | Right |

## Our closed bugs, re-checked

| Issue | Result |
|---|---|
| #43, #95, #306, #307, #317, #384 | Guarded: a test names it |
| #24, #50, #144, #313 | Holds, re-read 2026-12-07: renown is written by the account's text id; the result waits for the writes; a dismiss of a unit that is already gone changes nothing; the game's stat prices are still all 0 |
| #94 | Closed with no text; its refund was narrowed by #95 |

## Client docs

One section of BSF-Client `docs/battle-engine.md` (at `origin/master` `6e3fcbd`, 2026-12-07), for one
BSF-Client issue (**R4**). A search of that repository's issues for `BattleFinishedData` and
`battle-engine.md` found nothing about it.

| Line | What it says | What is so |
|---|---|---|
| `winner`, `loser` | Fields of the message | The message has `victoriousTeam`, the winning team's id |
| `total_renown` | The number the game shows | Both players' renown added together; the game shows its own `rewards[...].total_renown` |
| `aliveUnits` | A field of the message | No such field |
| The per-bonus breakdown | An M1.5 target, with boost and daily in its list | Sent in `rewards[...].awards`: kills, win, underdog, expert and streak; boost and daily are never sent |
| The result screen's code | Under `game/view/` | `game/gui/battle/` and `game/gui/page/` |

## The attempt to disprove

A reviewer briefed to disprove tried the findings and the "same" lines on 2026-12-07 and 2026-12-08,
with the 2013 side read, not run. R1, R2, R3's type rule and R4's message fields held. Some other
statements did not, and are corrected here. On our side, R1's rule is pinned by
today's tests, which its fix must change: `src/services/battle/renownAwards.test.ts:156-176` (after a
surrender the winner gets no kills, and the player who gave up keeps theirs). Its fix also needs the
loser's party size, which the award function is not given today. No test pins R2: none checks the awards
of a loser whose party is weaker than the winner's, and every underdog test checks the winner.

## Counts

R1 and R2 change saved data: each player's balance after a battle. Both counts read the battle rows
and the copy of each party saved with them, skip friend battles (they pay nobody, while every other
battle pays its winner at least 5), and name nobody.

| | Local (2026-12-07) | Live |
|---|---|---|
| Battles | 20 | to run |
| ... that paid renown (not friend battles) | 20 | |
| R1: ended in a surrender | 10 | |
| ... with no kill on either side | 10 | |
| R1: renown the winners were not paid (the losers' party sizes) | 60 | |
| ... in surrenders with at least one kill | 0 | |
| R1: renown paid to players who gave up, for their kills | 0 | |
| R2: losers who fought to the end against a stronger party | 0 | |
| R2: renown those losers were not paid | 0 | |

The local battles are test battles, which is why every surrender has no kill. A surrender with no
kill may be one that #449 would call off, which the original paid nobody for, so R1's count is given
both ways. Either is an upper estimate: it also takes in endings our turn clock caused, which the
original did not have. A battle from before 2026-05-20 was paid by an older formula. The battle
record's live count of 2026-12-07 found 29 of 33 surrenders with no kill.

## Searches made for "already known"

Issue titles and bodies in this repository for `surrender renown`, `underdog`, `KILLS surrender`,
`achievement`; BSF-Client issues for `renown`, `BattleFinishedData`, `battle-engine.md`; docs,
`misc/`, the changelog and its archive, and `idea-triage.md` for `underdog`, `surrender` with `kill`,
`BSF_RENOWN_LEGACY_FORMULA`. Opened and read, with their comments: #154, #198,
#205, #220, #227, #417, #449, #24, #50, #313. Found: #220 (the expert bonus, which already says the
original paid it to either player), #205 (the friend bonus, and that a streak built in friend battles
pays in a later quick battle), #198 (quick battles stay rated), #154 (hire prices). Nothing for R1 or
R2, or for what R3's two cases do to the bonus.

## Code comments to correct with the next code change

Not doc rows, and not changed here (this review changes no server code):

- `src/services/battle/renownAwards.ts:60-62` says the kill rule after a surrender
  "matches Java's" check. It does not (R1).
- `src/services/battle/Battle.ts:1037-1040`, above the friend-battle branch, says the original
  counted friend battles in a separate ladder column. Its code never reached that line (battle record).

## Docs corrected in the same change

- [`battle-simulation.md`](../battle-simulation.md): the renown table said its five bonuses were
  ported from the original; it now says where ours differs, and links here.
- [`protocol-cross-reference.md`](../protocol-cross-reference.md): the battle table's "the 6 renown
  award types are still M1.5", and its note that the renown awards were not compared; dated
  "rules read" notes under *Account*, *Roster*, *Battle*, *Friends* and *Originals not yet wired*.
- [`original-rules-review.md`](original-rules-review.md): this area's row in *Areas read*.
- [`README.md`](../README.md): this record in the index.
