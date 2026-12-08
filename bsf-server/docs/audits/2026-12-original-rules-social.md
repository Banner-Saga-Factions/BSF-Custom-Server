# The 2013 server's lobby, chat, friends, leaderboard and achievement rules, compared with ours (2026-12-07)

## Co-Authored-By: Claude <noreply@anthropic.com>

The fifth area read with the method in [`original-rules-review.md`](original-rules-review.md), for
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415). It covers the friend
lobby (the waiting room where two friends set up a match), chat, the friends list, the leaderboards
page and achievements (the badges a player earns for a number of battles, wins and so on).
Everything here was **read from code**, on `main` at `bca0b79`, and nothing was watched in the
running game.

Left out, as the plan says: importing a player's Steam friends, which we never built, and the renown
(the game's currency) a friend battle paid, which is the renown area's. The renown an achievement paid
is kept here, inside C1, because the renown area's notes hand it to this one and an achievement that
pays nothing is only half of it.

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`.
"Decompile" is `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`. "The procedure" is the stored
database routine that built the 2013 leaderboards, `leaderboard_update_tourney` in
`%USERPROFILE%\Code\bsf-refs\server-2013-java\db\game\83\apply.sql` (its last version).

## In short

This record counts **lines of the rule table**, as the sign-in and matchmaking records do. A line
with two labels counts under its first.

| | |
|---|---|
| Rule lines | 54 |
| Same as ours, or the same on the player's screen | 18 |
| Different, and an issue or document already said why | 15 |
| Different, small, written down here for the first time and not filed | 10 |
| Part of something we never built, or another area's | 4 |
| Candidate lines | 7, which make two findings (C1 from six, C2 from one) |
| Findings from the docs | 2 more (C3, C4) |
| Findings refuted by the second reviewer | none (see *The attempt to disprove*) |

## Findings

| # | What differs | Evidence | History | Where it goes |
|---|---|---|---|---|
| C1 | **Players never earn achievements.** After every battle that was not a friend battle and was not called off, the original counted towards each player's achievements: one more battle and, for the winner, one more win (neither for a player who surrendered); for the winner, their win streak; their rating; and the highest kill count of any unit they brought. It kept a running total of each, awarded every achievement in the game's own list whose number had been reached, and listed the new ones, with the renown each pays (5 or 6), on the end-of-battle screen. Ours sends each player progress messages that report nothing, and the end-of-battle screen's achievement list is always empty. The game only writes those progress messages to its log; the screen reads the list in the battle-finished message. | `battle/BattleMonitor.java:934-937,956-1053` (what is counted), `:1055-1089` (the battle waits for every answer, then adds each earned achievement and its renown), `:742-760`; `worker/AchievementWorker.java:78-101,104-151,159-212`; `util/GameConfig.java:294-318` (loads the game's own `achievement_defs.json`, and stops the server if it cannot); ours `endgame` in `src/services/battle/Battle.ts` (the progress messages and `achievements: {}`); decompile `game/session/GameFsm.as:229-234` (progress only logged), `game/gui/battle/GuiMatchResolution.as:204` (the screen's list) | Never built: the zero-progress messages came with the first battle-ending code (`7f023dd`, `35ebb34`, 2023-02). `README.md` lists it under *Not yet*; no issue, plan, idea-list entry or changelog line asks for it | Issue to file (draft in the handoff) |
| C2 | **The friends list's win:loss figure has a reason on record that is wrong.** The row shows `wins:losses` beside each name, and ours always sends `0:0`. Our code and `dataStructures.md` say the figure waits for #198, the ranked-ladder split. The original's figure was never a player's ranked record: it was the two players' record against **each other** in friend battles, from the same `friend_battle_record` table that #205 declined to build. #91 and #205 both say that table existed only for a renown bonus. As the original's query is written, read and not run, the figure (and the online mark and room) came back only for a friend who was signed in when the list was collected **and** had a record against you, which only a friend battle with no surrender and no abort wrote; otherwise the row showed `0:0`, and offline until that friend next signed in, changed room or sent a chat line. | `worker/FriendWorker.java:96-131`; `battle/BattleMonitor.java:1228-1235,1294-1399`; ours `src/services/friends.ts` (`toEntry`, and the comment on `wins`); decompile `game/gui/pages/GuiFriendListEntry.as:187` | Never built; #205 (2026-08-27) declined the table for its renown half and does not mention this one | `dataStructures.md` corrected here; a comment on #205 (draft in the handoff); the comment on `wins` in `src/services/friends.ts` is left for the next change to that file |
| C3 | **Statements in our own docs were wrong** about this area. | The table under *Docs corrected in the same change* | Each was written from the code of its day, or from Java not followed to the end | Corrected in this change |
| C4 | **One line of the client's `subsystem-index.md` is wrong**: it says no lobby can be made because the friends list is empty. The list has been filled since #91 (2026-08-27). | BSF-Client `docs/subsystem-index.md`, the `Lobby` row, at `origin/master` | True when written | One BSF-Client issue (draft in the handoff) |

## Smaller differences, written down and not filed

The rule table marks each one *different, small*; the ones that need more than a line are here.

- **A guest who left a lobby stayed linked to it in the original.** Its exit swapped two values in
  the database query (`util/LobbySystem.java:284-287`), so the guest's own exit did not clear their
  stored lobby; it stayed until the owner's lobby ended (`:320-323`) or the guest joined another.
  Until then, changes to their party kept going to that lobby's owner through the lookup that #419
  describes (`web/svc/roster/party/PartySvc.java:75-79`, then `util/LobbySystem.java:124-125`). Whoever builds #419 should
  not copy that lookup as it stands (comment drafted).
- **The WINS board left out players with no wins** (the procedure, type 2). Ours ranks them too, at
  the bottom, so such a player sees a rank just below every player with a win, where the original
  showed "1000+".
- **The original gave tied players different ranks**, in the order the database returned them, and
  broke ties on the rating board by wins and then by fewest losses (the procedure, type 1). Ours does
  not break ties, and gives a player the rank of the first player they tie with.
- **The original's boards were up to about 40 seconds old**: rebuilt within 30 seconds of a battle on
  that ladder (`worker/LeaderboardWorker.java:28,84-93`, `battle/BattleMonitor.java:1275-1277`) and
  kept 10 seconds once read (`data/LeaderboardCache.java:18,55`). Ours builds them on every request.
- **The original did not fill in a leaderboard request's gaps**: with no ladder number it answered
  `400`, and with no board list or an unknown board name the request failed
  (`web/svc/game/LeaderboardSvc.java:43-49,70-72`). Ours uses ladder 0 or the six usual boards for
  what is missing, and leaves an unknown board out. The game always sends both values
  (`game/cfg/LeaderboardsManager.as`).

## Rule rows

| Original | Rule | Ours |
|---|---|---|
| `LobbySvc.invite`, `LobbySystem.invite` (`:30-54`) | The lobby number and the invited player are read from the request; the inviter is put in their own lobby | recorded: ours refuses (`403`) a lobby number that is not the inviter's own, and (`400`) inviting yourself ([`serverEndpoints.md`](../serverEndpoints.md#how-the-lobby-behaves)) |
| | A lobby that already has a guest drops the invitation, logged and unanswered (`:39-43`) | same: ours drops it too, having by then taken its settings, which it sends to nobody |
| | The invitation, with the lobby's settings, goes to the owner and every invited player; then the owner's party (`:50-53`) | same |
| | The invited player joins the lobby's chat room at once (`:426`) | recorded: ours has no lobby chat room (#249) |
| `uninvite` (`:56-62`) | The guest is removed; the notice goes to the owner only, because the guest is already off the list | same, kept on purpose ([`serverEndpoints.md`](../serverEndpoints.md#how-the-lobby-behaves)) |
| `exit` by the owner (`:67-72,301-342`) | Everyone is told the lobby has ended; every member's lobby and ready mark are cleared; invitations deleted | same |
| `exit` by a guest (`:74-77`) | The guest is removed and the others are told, with the guest's name | same on screen: ours passes on only a member's exit, and the game sends one only once it has joined |
| | The guest's stored lobby is cleared (`:278-299`) | different, small: the query has two values swapped, so the guest's own exit did not clear it (see above) |
| `join` (`:79-87`) | No check that the player was invited or that the lobby exists; the joiner's lobby is set, and a join notice and the joiner's party go to the room | recorded: ours answers `409` and `403` ([`client-contract.md`](../client-contract.md) R23, #181) |
| `decline` (`:89-95`) | The guest is removed and the owner told | different, small: when an owner leaves the lobby before the guest answers, the guest's game declines by itself; the original passed that on, so the owner saw a "declined" notice, and ours drops it |
| `option` (`:97-102`, `LobbyOptionsData.save`) | Any player's settings are saved and sent to the room | recorded: ours takes them only from someone who has joined that lobby, and clears both ready marks (#213, #224) |
| `ready`, `unready` (`:104-118`) | The ready mark is saved where the player and lobby match, and the room is told, whoever sent it | same on screen: ours takes it only from a member, and the game ignores a ready mark for someone not in its lobby (`game/cfg/Lobby.as` → `doReady`) |
| `notifyParty` (`:120-132`) | A party change is sent to the player's lobby, found from the player | recorded: #419 |
| `notifyVariation` (`:134-142`) | A colour change is sent to the lobby | recorded: #216 |
| `terminateSession` (`:144-148,344-398`) | When a session ends: the player's own lobby ends and they leave every lobby they were invited to | same on sign-out and time-out; recorded for a second sign-in: #445 |
| `getParty` (`:150-182`) | A party member missing from the roster fails the request | different, small: ours leaves that unit out (`buildOrderedPartyDefs`) |
| `lobby`, `account_info.lobby_ready` | Saved to the database and never read back | same on the wire: ours keeps lobbies in memory ([`serverEndpoints.md`](../serverEndpoints.md#how-the-lobby-behaves)) |
| `LobbySvc`, every route | A body that cannot be read: `unready` answers `400`, and the other seven have no such check, so the request fails | different, small: ours has a check on every route, but a blank body passes it on the six that expect a number |
| `ChatSvc.post` (`:23-30`) | A line goes to everyone listening to the named room | same for the town and, while the server holds the battle, a battle; recorded: a friend lobby's line does not reach the lobby in ours (#249) |
| | The sender is named by their in-game number | recorded: ours sends a Steam player's Steam number; fixed in draft PR #432 (#377) |
| `ChatSystem.persistChat` (`:85-113`) | Every line is saved with the sender's session, room and time | recorded: ours saves none; the privacy page drafted for #377 says so (PR #432) |
| `ChatSystem.sessionStarted`, `sessionEnded` (`:164-177`), `LocationSvc` (`:34-36`) | Every signed-in player hears the town chat; the town or versus screen puts them back in it | same |
| `BattleMonitor.handleBattleReady` (`:665-673`), `GameConfig.java:73,441` | A player leaves the town chat on entering a battle unless a setting keeps them, and it does by default | same by default |
| `BattleSystem.initializeBattle` (`:184-192`), `unbindUserFromBattle` (`:257-258`), `BattleMonitor.handleBattleExit` (`:504-507`) | Each battle has its own chat room, and a player stays in it until their own game leaves the battle | different, small: ours drops a battle 30 seconds after it ends, or sooner if either player's sign-in ends, and a line sent from the results screen after that reaches nobody |
| `ChatRoom.addMember`, `removeMember` (`:37-77`) | Joining or leaving any room but the town's sends "entered" or "left" to the room | same on screen: ours sends nothing, and the game's handler for it is empty (`GlobalChatHelper.as` → `processChatRoomMsg`) |
| `SessionData.java:186`, `LobbySystem.java:337-356,402` | The owner joins their own lobby's chat room at sign-in; guests leave it on being removed, and it closes with the session | recorded: #249 |
| `AccountInit.java:45` → `FriendWorker.doCollectFriends` (`:183-243`) | Half a second after the account loads, the list is the player's Steam friends who have accounts | recorded: ours lists everyone signed in (#91, [`idea-triage.md`](../idea-triage.md)) |
| `FriendData` (`FriendWorker.java:83`) | Steam's pictures and the friend's real Steam number | recorded: ours sends a picture the game carries and no Steam number ([`dataStructures.md`](../dataStructures.md#frienddata--one-entry)) |
| `FriendWorker.updateSteamFriends` (`:96-131`) | Online mark, room and win:loss come from one query that needs all three present | **C2** for the win:loss; recorded for the rest (#91) |
| `FriendWorker.doCollectFriends` (`:226-236`) | Each friend with an account is told the player is online | same in kind: ours tells everyone (#91) |
| `FriendSystem.notifyOnline` (`:53-64`), `SessionData.java:190,293` | Friends are told when a session starts and ends | same |
| `FriendSystem.notifyLocation` (`:37-51`), `FriendWorker.handleGameLocation` (`:146-163`) | Room changes go to friends and are saved | the sign-in area's (`LocationSvc`, read whole there) |
| `BattleMonitor` (`:1294-1399`) | Each pair's friend-battle record, updated after a friend battle with no surrender and no abort | never built: declined in #205; its second use is C2 |
| `BattleMonitor.constructAchievementData` (`:956-1003`) | Battles and wins counted after a non-friend battle, not for a player who surrendered | **C1** |
| | Streak, rating and best unit's kills reported (`:1005-1050`) | **C1** |
| `AchievementWorker` (`:78-101,159-212`) | Battles and wins are added to a running total; the others keep the higher value | **C1** |
| `AchievementWorker.checkForAchievements` (`:104-151`) | Every achievement whose number is reached and not yet held is awarded and saved | **C1** |
| | The answer goes to the player and to the battle (`:176-179,202-206`), which both players' games listened to (`battle/BattleSystem.java:215`) | same on screen: ours also sends both players' progress to each, and the game only logs it |
| `BattleMonitor.finalizeFinishing` (`:1055-1089`) | The battle's result waits for every answer, then lists each new achievement with its renown | **C1** |
| `AchievementWorker.handleSessionStartedData` (`:67-69,259-282`) | At sign-in, achievements are checked again, any newly reached one is saved, and all are sent to Steam | **C1** for the check; never built: the copy to Steam |
| `AchievementWorker.notifySteam` (`:214-257`) | Totals and achievements are copied to Steam | never built: it writes the game's own Steam stats through Steam's `SetUserStatsForGame` with the game's key (`util/steam/Steam.java:103-111`), which needs publisher access to the game; not checked further |
| `LeaderboardSvc.post` (`:43-49,70-72`) | A request with no ladder number is refused with `400`; one with no board list or an unknown board name fails | different, small (see above) |
| `LeaderboardSvc` (`:60-66`) | A tournament's boards carry its name | never built: tournaments (#201) |
| `LeaderboardData.getLeaderboard` (`:117-121`), `LeaderboardCache` | Each board shows its top 20 players | recorded: ours mixes the 2013 names kept in `data/lboard.json` into each board and into every rank (#84, [`protocol-cross-reference.md`](../protocol-cross-reference.md)) |
| `LeaderboardWorker` (`:28,34-55,84-93`), `BattleMonitor.java:1275-1277` | A ladder's boards are rebuilt within 30 seconds of a battle on it, and once at start | different, small (see above) |
| The procedure, `GameConfig.java:75` | At most 1,000 players per board; the reply says 1,000 | same |
| The procedure, type 1 | The rating board breaks ties on wins, then fewest losses | different, small (see above) |
| The procedure, type 2 | The wins board leaves out players with no wins | different, small (see above) |
| The procedure, type 5 | The best-streak board reads each player's best streak | recorded: ours never writes it, so it shows zero (#209) |
| The procedure; `LeaderboardsManager.as` | Each ladder has its own boards; the game asks for ladder 0 and, in a tournament, that tournament's | recorded: ours reads ladder 0 while ranked results are saved to ladder 1 (#198) |
| The procedure, type 6 | Wins divided by losses, rounded to two places | different, small: ours does not round, and the game cuts the player's own figure to two places instead of rounding it (`GuiHallOfValor.as:280-282`), so it can read 0.01 lower than the original's |
| `LeaderboardData.getLeaderboard` (`:145-190`) | A player outside the top 1,000 is given rank 1,001 | recorded: ours gives every player their true rank ([`leaderboard.ts`](../../src/db/leaderboard.ts) header); past 1,000 the game shows "1000+" either way |
| The procedure (end) | Names come from each account's display name | same; recorded: #380 for players without Steam |
| `LeaderboardData` (`:45-61`) | Collects each row's player number and never sends it | same: ours sends none |

`ChatMsg`, `LobbyData`, `LeaderboardType` and the other message classes hold no rules of their own.
`MetricsChatData` has no caller. The three `TEST` achievements in the game's list need a number of
0 and could never be reached, since nothing reports progress of that kind.

**Files read whole (31):** `web/svc/lobby/LobbySvc`; `util/LobbySystem`; `data/LobbyData`,
`LobbyOptionsData`, `LobbyPartyData`, `LobbyUnitVariationData`; `chat/ChatMsg`, `ChatRoom`,
`ChatRoomMsg`, `ChatSystem`; `web/svc/chat/ChatSvc`; `metrics/data/MetricsChatData`;
`worker/FriendWorker`; `util/FriendSystem`; `data/FriendData`, `FriendOnlineData`, `FriendsData`;
`util/steam/SteamFriend`; `web/svc/game/LeaderboardSvc`; `data/LeaderboardCache`, `LeaderboardData`,
`LeaderboardType`, `LeaderboardsData`; `util/LeaderboardDirtyData`; `worker/LeaderboardWorker`,
`AchievementWorker`; `util/AchievementListDef`, `AchievementListItemDef`, `AchievementProgressData`,
`AchievementSystem`, `AchievementType`. Three of these were counted in part by earlier records and
move to whole: `util/LobbySystem` (roster), `chat/ChatSystem` (sign-in), `worker/AchievementWorker`
(battle). So 28 are new to the total.
**Read in part (none new):** `util/GameConfig`, `util/steam/Steam`, `worker/BaseWorker`, all counted
in part by earlier records; and `battle/BattleMonitor`, `battle/BattleSystem`, `db/models/SessionData`, `db/models/UserData`, `web/svc/game/LocationSvc`,
`web/svc/account/info/AccountInit`, `web/svc/roster/party/PartySvc`,
`web/svc/roster/unit/variation/UnitVariationSvc`, all read whole by earlier records. The procedure is
not a Java file and is not counted.

## The game's side

- **Achievement progress** (`game/session/GameFsm.as:229-234`) is read and written to the game's
  log, and nothing else. Earned achievements appear only on the end-of-battle screen, from the
  battle-finished message's list (`game/gui/battle/GuiMatchResolution.as:204`), looked up in the
  game's own `common/achievement/achievement_defs.json.z` (45 entries: 9 for battles, 9 for wins, 13
  for rating, 5 for streaks, 6 for a unit's kills, and 3 tests).
- **Lobby chat** uses the room `lobby_` and the lobby's number (`game/cfg/Lobby.as:395-398`). The
  friend-lobby screen sends there by default, and `/lobby` does from the town
  (`game/gui/page/GlobalChatHelper.as`).
- **Room enter and leave notices** reach an empty handler and show nothing
  (`GlobalChatHelper.as` → `processChatRoomMsg`).
- **A friend's row** (`game/gui/pages/GuiFriendListEntry.as:160-190`) shows "offline" in place of
  the room for a friend marked offline, so a stored room for an offline friend is never seen; it
  shows `wins:losses` for every player row.
- **The leaderboards page** (`game/gui/pages/GuiHallOfValor.as:231-283`) always asks for the same six
  boards, writes the player's own name over the row at their rank (the last row if lower), shows
  "1000+" for a rank past the reply's `max_entries`, and replaces the reply's name for the player
  with its own.
- **A lobby the game is told has ended** is dropped without a notice to a guest
  (`game/cfg/LobbyManager.as` → `handleData`).

## Our closed bugs, re-checked

| Issue or pull request | Result |
|---|---|
| #71, #91, #140, #159, #193, #205, #213, #222, #224 | Guarded: a test names it |
| #84, #145, #181, #60 | Guarded by tests named for what they do: the leaderboard tests in `src/db/leaderboard.test.ts`, the index tests in `src/db/migrations.test.ts`, and the `409` and `403` join tests in `test/routes/lobby.test.ts` |
| #22, #26, #126 | Holds, re-read 2026-12-07: a battle's end clears the player's battle; the leaderboard file is read once at start; the achievement messages carry an empty session key |

## Client docs

One line of BSF-Client `docs/subsystem-index.md` (at `origin/master`, 2026-12-07). The lobby and
chat sections of `wire-protocol.md` were read and are right; its leaderboards line is already
BSF-Client #106.

| Line | What it says | What is so |
|---|---|---|
| `Lobby` row | All eight server routes are built, but no lobby can be made because the friends list the server sends is empty | The list has held everyone signed in since #91 (2026-08-27), and friend battles have been played end to end since #205 |

## The attempt to disprove

A reviewer briefed to refute was given ten claims, and a separate checker read the whole change.
Neither knocked down a finding. C2 was narrowed to a record that only a finished friend battle
wrote, and rests on reading the 2013 query, which was not run in a database. Between them they
corrected the rule count, the verdicts or wording of several lines, and a sentence this change had
added about inviting yourself. One step could not be settled on this machine: that the 2013 server's
JSON library reads a missing lobby number as 0, which the party lookup above depends on.

## Counts

None of the four findings writes saved data: C1 and C2 are about things never built, and C3 and C4 are
about documents. So there is nothing to count. How many friend battles a pair has fought could be
counted from saved battles, if C2 is ever built; that is a question for then.

## Searches made for "already known"

Issue search in both repositories for `achievement`, `achievements`, `friend_battle_record`,
`friend record`, `lobby chat`, `chat room`, `ChatRoomMsg`, `leaderboard`, `friends list`, `chat log`,
`WINLOSS`, `game_location`; in BSF-Client for `subsystem-index`, `friends list`, `nobody to invite`,
`empty friends`, and its open `wire-protocol` issues; the titles of every closed issue in this
repository that mention the lobby, chat, friends, leaderboards or achievements; the docs, `misc/`,
the changelog and its archive, and the plans for `achievement`. Found: #91, #205 (the friend-battle
record), #249 (lobby chat), #419, #216, #445, #183, #209, #198, #380, #84, #137, #270, #276, and
BSF-Client #106. Nothing asks for achievements to be earned.

## Docs corrected in the same change

| Where | What it said | What is so |
|---|---|---|
| [`dataStructures.md`](../dataStructures.md#achievementprogressdata) → `AchievementProgressData` | The messages exist to keep the game's achievement screen from failing | The game only logs them (`GameFsm.as:229-234`) |
| [`dataStructures.md`](../dataStructures.md#frienddata--one-entry) → `wins` / `losses` | Zeros until #198 | The original's figure was the pair's record against each other in friend battles (C2) |
| [`serverEndpoints.md`](../serverEndpoints.md#send-chat-message) → chat | `global` is the lobby chat, and a line goes to everyone "subscribed" to its room | `global` is the town chat; a friend lobby's room is `lobby_` and a number, and a line for it does not reach the lobby (#249) |
| [`serverEndpoints.md`](../serverEndpoints.md#how-the-lobby-behaves) → `/join` | The original "pushed to no-one" | It sent the join notice and the joiner's party to the lobby's owner and guests |
| [`serverEndpoints.md`](../serverEndpoints.md#how-the-lobby-behaves) → `/invite` to yourself | The original "would overwrite the owner's `members` entry" | The original has no such entry; that is what ours would do without the refusal |

Three code comments repeat statements corrected above and are left for the next change to their
files: the one on `wins` in `src/services/friends.ts`; and in `src/services/lobby.ts`, the one above
the join route, which says the original "pushed to no-one", and the one on inviting yourself, which
says the owner could no longer mark themselves ready.

Also: [`protocol-cross-reference.md`](../protocol-cross-reference.md) (the friend-battle record row,
and a dated note under the *Game*, *Friends*, *Chat* and *Lobby* tables), and
[`battle-simulation.md`](../battle-simulation.md) and [`gameFlow.md`](../gameFlow.md) (each player
is sent both players' achievement progress, not only their own).
