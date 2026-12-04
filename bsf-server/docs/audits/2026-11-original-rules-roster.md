# The 2013 server's roster and account rules, compared with ours (2026-11-16)

## Co-Authored-By: Claude <noreply@anthropic.com>

The first area read with the method in [`original-rules-review.md`](original-rules-review.md), for
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415). It covers the eight
roster routes, the account answer, and what the original did to an account at sign-in. Everything
here was **read from code**, on `main` at `b9a90bb`, and nothing was watched in the running game
unless its row says so. Each finding names the first thing to measure.

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`.
"Decompile" is `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`.

## In short

| | |
|---|---|
| Rules listed | 73 |
| Same as ours | 37 |
| Different, and an issue or document already said why | 12 |
| Different, small, written down here for the first time and not filed | 5 |
| Part of something we never built, or another area's | 8 |
| Candidate rows | 11, which make six findings (C1, C2, C3, C6, C7, C8) |
| Findings from the game's side, the docs and our own data | 4 more (C4, C5, C9, C10) |
| Refuted by the second reviewer | none of the ten; C6 was corrected |

The numbers above count rules, not table lines: many lines below merge several rules (promotion's
eleven are one line), so the count cannot be re-made by counting lines. The C-numbers are findings, not rows.

## Findings

| # | What differs | Evidence | History | Where it went |
|---|---|---|---|---|
| C1 | **Days in service is wrong for every unit.** The original stamped the date at hire and when it created the account. Ours never sets it. A hired unit keeps the hire template's `0`, which the game shows as about 20,800 days after the next sign-in; a starting unit keeps a fixed 2015 date, about 4,250 days. A new hire looks right until then, because the game stamps its own copy. | `web/svc/roster/unit/hire/UnitHireSvc.java:67`, `web/svc/account/info/AccountInit.java:76`; ours: the hire handler in `src/services/roster.ts` copies the template, `data/acc.json`; decompile `GuiBio.as` → `setupBio` | Never built | Answers the question in [#332](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/332) |
| C2 | **A unit's Battles count never goes up.** The original added one to each unit after a finished battle the player did not surrender. Ours never counts battles. | `battle/BattleMonitor.java:820-827` → `data/EntityDef.java:530`; ours: nothing adds to `BATTLES` after a battle; decompile `GuiBio.as` → `battlesCount` | Never built | #416 |
| C3 | **The game is told a daily streak of 1 and a bonus of 1 at every sign-in, and neither is real.** The streak comes from a column nothing updates; the bonus is a fixed 1; no bonus is paid. The game's code shows a "Days Logged In / Bonus Renown Remaining" pop-up from these two numbers, except during the tutorial. Not yet seen on screen. | ours `src/services/account.ts` → the `/info` reply; decompile `game/cfg/GameConfig.as:872-903` → `checkLoginStreakAlert`; original `db/models/UserData.java:799-827` | Bonus fixed at 1 since `e3720cb` (2026-04-19); streak never built | #417 |
| C4 | **The stat-reset route has no original and nothing in the shipped game sends it.** The 2013 stat handler has one route, purchase. The game has a function that would send a reset, and nothing calls it. Our route copies a hire template's numbers over the unit's, which is not a rule the original had, and six of the seven starting units' classes have no template, so they get `404`. | `web/svc/roster/unit/stats/UnitStatsSvc.java`; decompile `FactionsLegend.as` → `setStatsToMinimum`; ours `/unit/stats/reset` | Added `cdc9d3e` (2026-05-09) for #58, whose text says the game calls it | #418 |
| C5 | **Six hire templates carry an ability number of 0, outside their class's 1 to 3,** and a hire stores it. The original corrected its templates at start-up. Nothing looks wrong on screen, because the game corrects the number when it loads the unit; the cost is a database that disagrees with the rules, and new such rows after #409's one-time repair. The same six cost 0 in the file where #62 plans 25 and 100. | `data/acc.json` (`skystriker_base`, `provoker_base`, `warleader_base`, `axemaster_base`, `warhawk_base`, `strongarm_base`); `data/PurchasableUnitData.java:28-36` → `data/EntityDef.java:143-163,202-258` | Templates added `4c7c8b0` (2026-05-09) | Comment on [#409](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/409) |
| C6 | **A party change is not told to the lobby.** The original told it after every party change. The game never sends the lobby's number, and the original looked the lobby up itself. Two things a player can see: a friend's party panel keeps showing the party they joined with, and a player who joined with an empty party and then filled it keeps a greyed-out Ready button. Neither server checks the party when a player marks ready; the game's button does. | `web/svc/roster/party/PartySvc.java:75-79`, `util/LobbySystem.java:120-133`; ours `/party/arrange`; decompile `GuiFriendLobby.as:212-215`, `GuiFriendBattleOptions.as:166`, `game/cfg/Lobby.as` → `set ready` | Never built | #419 (the colour half of the same gap is #216) |
| C7 | **The original gave back any missing starting unit at sign-in** when the roster held fewer than six. Ours never does. The game refuses to dismiss a unit at six or fewer, so only a changed game or a hand-made request gets below six; our retire route does not check. | `web/svc/account/info/AccountInit.java:55-80`; decompile `GuiBio.as` → `onDismissButtonClick` | Never built | [`idea-triage.md`](../idea-triage.md#giving-back-missing-starting-units-at-sign-in) |
| C8 | **A stat purchase is not held to the game's own limits.** The original allowed only the five numbers a player can buy, kept each inside its class's range, and capped a unit's points at 9 plus its rank; it also took back points over that total at every load. Ours checks a wide fixed bound instead. The game applies the same three limits before it sends. | `web/svc/roster/unit/stats/UnitStatsSvc.java:86-132`, `data/StatType.java`, `data/EntityDef.java:70-106`; decompile `FactionsLegend.as` → `purchaseStats`, `StatRanges.as` → `GetMaxUpgrades` | Never built | #420 |
| C9 | **Our account answer passes the game's check,** at the top level, for each unit and for each hire template (table below). Each roster unit is checked on its own, and one bad unit fails the whole answer. | decompile `game/cfg/AccountInfoDefVars.as`, `engine/entity/def/EntityListDefVars.as`, `EntityDefVars.as`, `tbs/srv/data/PurchasableUnitData.as` | n/a | Comment on [#190](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/190); [`client-contract.md`](../client-contract.md) R22 corrected |
| C10 | **Barracks rows: the game's data says 9, the original refused at 9, the game's button stops at 8, ours refuses at 8.** The ninth row cannot be reached from the game's screens. | game data `stat_costs.json.z` (`max_num_roster_rows: 9`); decompile `GuiRoster.as:244`; `web/svc/roster/unlock/RosterRowUnlockSvc.java:44` | Deliberate, `516ff00` (2026-05-09) | Recorded here only |

### C9: the account answer against the game's rules

The game refuses a key its rule block does not name, and a missing key that is not marked
optional.

| Key we send | The game's rule | Result |
|---|---|---|
| `roster` | object with `defs`, each a unit | passes |
| `party` | object with `ids`, a list of text | passes |
| `renown`, `daily_login_streak`, `daily_login_bonus`, `roster_rows` | number, required | passes |
| `purchasable_units` | object with `id` and `units`; `class` optional | passes |
| `unlocks`, `purchases` | list; entries are not checked here | passes |
| `iap_sandbox`, `completed_tutorial`, `login_count` | optional | passes |
| (not sent) `server_time` | optional | passes |

A unit may carry `id` and `entityClass` (required) and `name`, `stats`, `autoLevel`, `class`,
`start_date`, `appearance_acquires`, `appearance_index` (optional). Ours carry only these. A
stat whose name the game does not know also fails the unit. A hire template needs `def`, `limit`
and `cost`. #190's last step, a test that keeps the shape honest, was still open on 2026-11-16.

## Smaller differences, written down and not filed

- **Too little renown answers `402` where the original said `400`.** The game counts `401` and
  above towards its network-trouble notice (decompile `HttpCommunicator.as:53`).
- **Names must be 1 to 32 characters;** the original accepted anything. The game's own field
  limit was not read.
- **Rename:** the original charged 10 renown even for a unit that did not exist; ours refuses.
- **Retire:** the original built the new party list and never saved it; ours removes the unit
  from the party.
- **Hire:** the original's reply repeated the request; ours is empty, and the game ignores it.
  A hired unit keeps the template's `autoLevel: 1` for good, which is harmless: all five of its
  numbers are written out.
- **An owned unlock is reported as permanent whatever length is stored** (`buildUnlocksData`).
  The table is empty today. The original's worker extended a timed unlock and never let a
  permanent one run out; our `grantUnlock` overwrites the length, and has no caller yet.
- **Every new account starts with 8 barracks rows,** so new players never use the route that
  adds one.
- **Two bugs in the original, not to be copied:** its stat-purchase price loop adds nothing up,
  so its renown check compares 0 (anyone porting prices for #313 would copy that); and it reads
  slots-per-row from the max-rows key (`util/GameStatCosts.java`).

## Rule rows

| Original | Rule | Ours |
|---|---|---|
| `PartySvc` | Unknown unit id refused `400` | same |
| | Save the party | same |
| | Tell the lobby | **missing, C6** |
| `UnitHireSvc` | Unknown template `400`; id already owned `400`; renown check; set the name; charge | same (a repeat of a hire is safe here, #164/#304; `402` as above) |
| | Stamp the start date | **missing, C1** |
| | Send the new balance | recorded: [`idea-triage.md`](../idea-triage.md#sending-the-renown-balance-after-a-hire) |
| | Reply repeats the request | different, harmless (above) |
| `UnitPromoteSvc` | Eleven rules | same since `c04b863` (#305, #388, #410). Neither server checks kills; the game does |
| | Name optional | different (above) |
| `UnitRenameSvc` | Cost 10; renown check | same |
| | Charges for a missing unit | ours refuses (above) |
| `UnitRetireSvc` | Delete the unit; unknown unit answers OK (#164) | same |
| | No refund | recorded: #95 |
| | New party list never saved | ours saves it (above) |
| `UnitStatsSvc` | Lists the same length; unknown unit refused | same |
| | Only five numbers; each inside its class's range; points at most 9 plus rank | **missing, C8** |
| | Price | recorded: #313 (the game's price list is all zeros, re-read 2026-11-16) |
| `UnitVariationSvc` | Charge; a repeat refused; tell the lobby | recorded: three notes in [`protocol-cross-reference.md`](../protocol-cross-reference.md#roster), #216 |
| | The rest | same |
| `RosterRowUnlockSvc` | 60 renown; add the row; send the balance (#306) | same |
| | Most rows | **C10** |
| `AccountSvc` | The twelve keys | same |
| | Daily streak and bonus | **C3** |
| | Unlocks | recorded: #98 |
| | Purchases; store flag; tournament state | never built |
| `AccountTutorialSvc` | Mark the tutorial done | same |
| `AccountInit` (runs at sign-in) | Count the sign-in; starting party | same |
| | Give back starting units | **missing, C7** |
| | Start date | **missing, C1** |
| | Daily streak | **missing, C3** |
| | Renown floor | recorded: #227 |
| | Kiosk colours; message queue | never built |
| | Collect friends | belongs to the lobby and friends area |
| `EntityDef` | Count kills (#99); colour bits | same |
| | Count battles | **missing, C2** |
| | Pull numbers into the class range at load | recorded: #409 (the game does this for itself) |
| | Ability number follows rank | recorded: #410 (ours at promotion only; the game works it out again) |
| | Take back points over the total at load | **missing, C8** |
| `BattlePartyData.setupCharacterClasses` | Apply class numbers again at battle start | recorded: [`client-contract.md`](../client-contract.md) R13 (both games correct them the same way, measured 2026-08-21) |
| `UnitAddSystem`, `UnlockSystem` and their workers | Push a new unit or an unlock to a signed-in player | never built (only the store called them, `IapUtil.java:367,376`); the game does handle both messages |
| `GameStatCosts` | Rename 10; row 60; promotions 20, 80, 160 | same |
| | Colour 90 | recorded: free here, #98 |

**Files read whole (31):** the eight handlers under `web/svc/roster/`; `web/svc/account/info/`
`AccountSvc` and `AccountInit`; `web/svc/account/tutorial/AccountTutorialSvc`; under `data/`
`EntityDef`, `CharacterClassDef`, `Stat`, `StatRange`, `StatType`, `PurchasableUnitData`,
`PurchasableUnitsData`, `AccountInfoDef`, `PartyDef`, `AppearanceDef`; under `util/`
`GameStatCosts`, `UnitAddSystem`, `UnitAddData`, `UnlockSystem`, `UnlockData`, `RenownMsg`;
`db/models/UserData`; `worker/UnitAddWorker` and `UnlockWorker`; `battle/data/BattlePartyData`.
**Read in part (5):** `util/GameConfig` (the loaders), `util/LobbySystem` (`ready`, `notifyParty`,
`notifyVariation`, `getParty`, `doGetLobbyId`), `battle/BattleSystem:170-200`,
`battle/BattleMonitor:630-652,800-828`, `web/svc/auth/login/LoginSvc:262-300`.

## Our closed bugs, re-checked

| Issue | Result |
|---|---|
| #95, #99, #118, #306, #307 | Guarded: a test names it |
| #119, #304, #305, #317, #388 | Guarded: a comment on a test in `test/routes/roster.test.ts` names it |
| #313 | Closed as not needed (2026-09-25), and that holds, re-read 2026-11-16: the game's stat price list is still all zeros |

## The attempt to disprove

One reviewer was briefed to refute each of the ten findings. It read code only. Each of its
answers was then checked at the source.

| Claim | Its answer | What it added or corrected | Checked at the source |
|---|---|---|---|
| C1 | Stands | The day counts; a new hire is right until the next sign-in | Yes |
| C2 | Stands | Six of the seven starting units carry 23; one carries 0 | Yes, `data/acc.json` |
| C3 | Stands | Skipped only during the tutorial; no client patch touches it | Yes |
| C4 | Stands | Six of the seven starting units' classes have no template; #58 is where "the game calls it" began | Yes, `data/acc.json` and #58 |
| C5 | Stands | The game corrects the number at load; #62's prices differ from the file | Yes, `data/acc.json` and #62 |
| C6 | **Partly** | The Ready button is not the only reader: the friend's party panel reads the same data | Yes, `GuiFriendLobby.as:212-215`. Its further point, that our ready route checks no party, is true and the same as the original (`util/LobbySystem.java:104-118,207-220`), so it is not a gap |
| C7 | Stands | Reachable only by a changed game or a hand-made request; an empty roster is thrown away silently by the game (#190) | Yes |
| C8 | Stands | | Yes |
| C9 | Stands | The traps file's sentence stays right for unlocks and purchases, and is wrong only for roster units | Yes, the four rule blocks |
| C10 | Stands | The changelog archive says 8 is what "the original game treats as the maximum", which is not what the game's data says. Archives are left alone | Yes |

## Counts

A read-only script counted both databases on 2026-11-16. It was tried on a copy of a local one
(8 accounts, 77 units) and then run on the live one (25 accounts, 324 units).

| | Local | Live |
|---|---|---|
| No start date (hired) | 24 | 160 |
| The fixed 2015 date (starting units) | 53 | 164 |
| A real date | 0 | 0 |
| Battles missing | 24 | 160 |
| Battles 0 | 8 | 24 |
| Battles 23 (the starting file's number) | 45 | 140 |
| Battles any other value | 0 | 0 |
| Above the class's top number, or outside its rank range | 0 | 0 |
| More points than 9 plus rank | 0 | 13 |

So no unit on the live server has a real start date or a battles count that has ever moved. The
13 units over their points are each one over, all at stored rank 3; what they point to is on #420.

## Searches made for "already known"

Titles of every issue in both repositories; issue search for `start_date`, `BATTLES`,
`incrementBattles`; docs, rules, `misc/`, the changelog and its archive for `start_date`,
`BATTLES`, `daily_login`, `Days Logged In`, `Bonus Renown Remaining`, `stats/reset`,
`setStatsToMinimum`, `notifyParty`, `arrange`, `MAX_ROSTER_ROWS`, `402`, `MAX_NAME_LEN`. Found:
#332, #216, #190, #313, #320, #409, #62. Nothing public for C2, C3, C4 or C8.

## Docs corrected in the same change

[`protocol-cross-reference.md`](../protocol-cross-reference.md) (the reset route's Java
counterpart did not exist), [`serverEndpoints.md`](../serverEndpoints.md) (six statements),
[`dataStructures.md`](../dataStructures.md) (`limit`, `start_date`),
[`ARCHITECTURE.md`](../ARCHITECTURE.md) (the reset route), [`client-contract.md`](../client-contract.md)
R22, and the account-answer trap in the code traps file. Three stale lines in the client's
`wire-protocol.md` are BSF-Client #102.
