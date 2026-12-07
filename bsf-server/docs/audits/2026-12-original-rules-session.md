# The 2013 server's sign-in, session and poll rules, compared with ours (2026-12-07)

## Co-Authored-By: Claude <noreply@anthropic.com>

The second area read with the method in [`original-rules-review.md`](original-rules-review.md), for
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415). It covers signing in,
signing out, how long a session lives, the poll (the request the game repeats to collect its
messages), the location and Steam-overlay reports, and the red notice the original called a system
message. Everything here was **read from code**, on `main` at `0c60215`, and nothing was watched in
the running game.

Left out, as the plan says: forum sign-in, the message queue itself, and Discord sign-in, which the
original never had.

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`.
"Decompile" is `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`. R-numbers (R1, R4 and so on)
are the numbered things the game needs from any server, listed in
[`client-contract.md`](../client-contract.md).

## In short

This record counts **lines of the rule table**, unlike the roster record, so the numbers can be
counted again from the table below. A line with two labels counts under its first.

| | |
|---|---|
| Rule lines | 45 |
| Same as ours | 14 |
| Different, and an issue or document already said why | 17 |
| Different, small, written down here for the first time and not filed | 3 |
| Part of something we never built, or another area's | 8 |
| Candidate lines | 3, which make three findings (C1, C2, C5) |
| Findings from our own closed bugs and the docs | 2 more (C3, C4) |
| Refuted by the second reviewer | none of the five; C2, C3 and C4 were corrected |

## Findings

| # | What differs | Evidence | History | Where it goes |
|---|---|---|---|---|
| C1 | **Signing in again leaves the player's friend lobbies standing.** The original ended every earlier session of the player at sign-in, and ending a session closed their lobbies. Ours, on a second sign-in, finishes their battle and takes them out of the queue, but not out of a lobby. After a crash and return: a player they had invited still sees them in the lobby; and while either player's lobby still holds the other, the lobby owner's next invitation is dropped without a word, because a lobby takes one guest. It clears when the owner leaves the friend-battle screen, which sends an exit, or when the new session ends. Not seen in the game. | `db/models/SessionData.java:169` (`generate` → `stopUser`) → `:327` (`stop` → `LobbySystem.terminateSession`); ours `src/services/auth/auth.ts` → `addSession` (no `exitAllLobbies`), `src/services/lobby.ts` → the invite route's one-guest rule; decompile `game/cfg/Lobby.as` → `exit`, `game/gui/pages/GuiFriendBattleOptions.as:98` | Never built: the lobby clean-up was added to the session clean-up and sign-out only (`ebe218b`, 2026-05-24) | #445 |
| C2 | **A game that has stopped stays signed in for up to 35 minutes; the original allowed 45 to 90 seconds.** By default the original ended a session 45 to 90 seconds after its last request of any kind (a request extended the session only once less than half of it was left), and checked almost continuously (its worker waits 45 milliseconds between checks, where a comment says seconds). Ours ends it 30 minutes after its last poll, checked every 5 minutes. Until then the player is shown online and can be invited, keeps any lobby, and a search they left running can be matched for about the queue's 5 minutes (it is swept once a minute, so up to about 6); their opponent then waits on the loading screen until the session ends. | `util/GameConfig.java:77,449` (`SESSION_TIMEOUT_SECS`, 90 unless the server's settings change it), `db/models/SessionData.java:84-87,119-126,413-458`, `worker/SessionWorker.java:37-38` → `BaseWorker.java:75`; ours `SESSION_TTL_MS` and the `setInterval` in `src/services/auth/auth.ts`, `QUEUE_TIMEOUT_MS` in `src/services/queue.ts` | The 30 minutes came with the first clean-up (`43f9e79`, 2026-05-01), to stop memory growing; nothing compares it with the original's | #446. Known in part: [#246](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/246) moved the clock to the poll and left the length alone; [`idea-triage.md`](../idea-triage.md#what-the-review-of-224-found-and-left-alone) keeps the wait for a crash during unit placement. Related: #413 (a search that joins the queue after its player has gone) |
| C3 | **The fix recorded on #46 is not in the code.** #46 was closed on 2026-06-03 saying that a sign-in with no name keeps the stored name. Since `19134e4` (2026-05-02) every sign-in writes the name it was given over the stored one, and a sign-in with no usable name gives a stand-in: `player_` and the Steam id as the server holds it, or a name from `data/accounts.json`. Every real Steam id is larger than the biggest whole number the server's language stores exactly, so the number in the stand-in almost always differs from the player's real id, by up to 16 (#34). The stock game always sends a name, so this takes a changed game, a hand-made request or a test script. The original failed a sign-in that left the name out, and wrote an empty name over the stored one when the name was not text. A fix has to change the #382 test "signs in normally and ignores %s", which expects the stand-in to be saved. | ours `upsertAccount` in `src/db/account.ts` (`username = excluded.username`), `getUser` and `displayNameFrom` in `src/services/auth/auth.ts`, `test/routes/auth.test.ts:186-203`; original `LoginSvc.java:211`, `AccountData.updateDisplayName`; decompile `AuthTxn.as:24` | Never built: the code at the closing date already overwrote | #447, linked from #46 |
| C4 | **Six lines of the client's `wire-protocol.md` are wrong** about this area: the sign-out body, how the server picks the in-game number, the `11` in the sign-in address, the leaderboards, the original's poll hold, and where the Steam-overlay exception lives. | BSF-Client `docs/wire-protocol.md` at `origin/master`; the table under *Client docs* below | Each line was true once or was never checked | BSF-Client #106 for four of the lines; the other two were already BSF-Client #84 (the 32-bit number) and #59 (the `11`) |
| C5 | **There is no way to bar an account from signing in.** The original refused a disabled account with `401` and `account_disabled`. Ours signs in anyone whose proof passes. | `LoginSvc.java:251-254`, `auth/AccountData.java` (`enabled`) | Never built | [`idea-triage.md`](../idea-triage.md#barring-an-account-from-signing-in) |

## Smaller differences, written down and not filed

- **Steam's check is retried once after a refusal in the original;** ours retries only when Steam
  did not answer. A refused proof does not become good a second later.
- **The `vbb_name` reply field** was empty for every Steam player in the original and is the
  display name in ours (#57). The game uses it to centre the camera on the player's party when a
  battle's placement starts (`BattleBoardController.as` → `fsmCurrentHandler`); what that matches
  was not traced.
- **The original filled in a missing language** from the system's and logged a malformed
  `client_config`; ours never reads `client_config`.

## Rule rows

| Original | Rule | Ours |
|---|---|---|
| `LoginSvc.login` | Protocol version must be 11, else `400` | recorded: any 1 to 3 digits (#167, [`client-contract.md`](../client-contract.md) R4) |
| | While rebooting, `503 game_rebooting` | recorded: never sent; [`error-handling.md`](../error-handling.md) says the game shows a dialog that quits it |
| | Unreadable body `400` | same (`express.json`) |
| | Kiosk mode: a new account for every sign-in | never built |
| | Steam number with a proof: Steam must say `OK` | recorded: ours also checks the proof belongs to that number (#326; the original did not, `Steam.java:542-544`), but lets a made-up small number (1 to 2,147,483,647) in with no proof at all ([`security.md`](../security.md)) |
| | No proof, or Steam refuses: `400 invalid steam login` | recorded: `401`, and `409` when Steam could not be asked (#326, #391); a made-up small number needs no proof, so it signs in. (In the original, a sign-in with no proof field at all failed with a server error, `500`, before the check: `LoginSvc.java:232` reads the field outside its error handling) |
| | No Steam key set: every Steam sign-in refused | recorded: ours lets it through and says so at start-up ([`serverEndpoints.md`](../serverEndpoints.md#login)) |
| | Retry the Steam check once after 1 second | different, small (above) |
| | Test switches: always accept, a load-test proof | never built |
| | Unknown Steam number: create the account | same |
| | Known one: update the stored display name | same; but see **C3** for a sign-in with no name |
| | Disabled account: `401 account_disabled` | **missing, C5** |
| | `child_number`: a numbered sub-account, for admin accounts only | never built (admin) |
| | Set the account up (`AccountInit`) | read in the roster record |
| | Reply: `user_id`, `session_key`, `build_number`, `display_name` | same (R1, R6) |
| | Reply: `vbb_name` | different, small (above) |
| | Reply: `system_msg`, the red notice | recorded: pushed instead, and cleared after 30 seconds (#269, the note under Auth in [`protocol-cross-reference.md`](../protocol-cross-reference.md#auth)) |
| | Missing language filled in | different, small (above) |
| `SessionData.generate` | End the player's earlier sessions: battle, search | recorded: the search is cancelled, as when any session ends; the battle is finished as the leaver's surrender, as in the "tell the battle" line below (#224) |
| | ... and their lobbies | **missing, C1** |
| | ... and their friends' "online" mark, then set again | same in effect: ours sends "online" again, and never "offline" between |
| | Save the session, and a history row (address, system, language, screen) | never built; sign-ins are counted without them (#267) |
| | Ask Steam for the player's country and currency, then send the currency | never built (store). The original handed that request to a background worker; if it could not hand it over, it ended the new session and the whole sign-in failed with a server error, `500` (`SessionData.java:173-178` and `updateSteamUserInfo`, `LoginSvc.java:286-288`). A refusal from Steam itself came later and did not stop the sign-in |
| | Empty the player's waiting messages | same: a new session starts with a new list |
| | Join the global chat and the player's own lobby chat room | global: same, everyone is in it. Lobby chat rooms belong to the chat area |
| | Tell friends the player is online | same (#91) |
| `SessionData` and `SessionWorker` | A session ends 45 to 90 s after its last request of any kind | **different, C2** |
| | Any request that carries the session key keeps it alive | recorded: ours counts the poll only, deliberately (#246) |
| | Ending a session: cancel the search | same |
| | ... end the lobby | same, on sign-out and the clean-up (not on a second sign-in: C1) |
| | ... tell friends the player went offline | same |
| | ... tell the battle | recorded: ours finishes it as the leaver's surrender (#224) |
| | ... daily streak and last-online time | recorded: #417 for the streak. Last-online belongs to the friends area |
| | An unknown or ended session key: `401` | recorded: ours answers `401` only to a key that looks like ours (32 characters, each a digit or a lowercase letter from a to f) and `403` to anything else ([`error-handling.md`](../error-handling.md), [`client-contract.md`](../client-contract.md), #180) |
| | Sessions are kept in the database, so a web-server restart keeps players signed in | recorded: ours are in memory (#392) |
| | While rebooting: every request `503`, and all sessions ended | recorded (as the first `503` line) |
| | Every hour, the daily streak of everyone online | recorded: #417 |
| `LogoutSvc` | End the session; reply `200` | same |
| `GameSvc` | The poll answers at once with everything waiting, or an empty `200` | recorded: ours holds it up to 5 seconds and answers `[]` (R8). A second poll at the same time gets `429` (R21) |
| | A message sent to everyone reaches every player's list | same in effect: ours pushes to each session |
| | `/game/check`: wait a second, answer `ok` | never built; nothing in the game calls it |
| `LocationSvc` | Tell friends the room | recorded: ours passes on only the room names the game sends (#91, [`serverEndpoints.md`](../serverEndpoints.md#location)) |
| | Entering the town or the versus screen joins the global chat | same in effect (everyone is in it) |
| `SessionSteamOverlaySvc` | Record whether the overlay was opened | never built; ours answers `200` and does nothing (#55) |
| `SystemMsgSystem` | Load the last message at start; send a new one to everyone online and save it | recorded: the operator's message is read from GitHub (#269); sending it to everyone online is #268 |

**Files read whole (21):** `web/svc/auth/login/LoginSvc`, `web/svc/auth/logout/LogoutSvc`,
`web/svc/session/steam/overlay/SessionSteamOverlaySvc`, `web/svc/game/GameSvc` and `LocationSvc`;
`db/models/SessionData`, `SessionExpiryData`, `SessionStartedData`; `auth/AccountData`;
`worker/SessionWorker`, `SteamUserWorker`; `util/ReliableMsg`, `ReliableAck`, `SystemMsg`,
`SteamUserLoadMsg`, `MsgSystem`; `data/ClientConfigData`, `ServerStatusData`;
`web/WebSessionListener`, `SystemMsgListener`, `SystemMsgSystem`.
**Read in part (4 more):** `web/WebConfig` (the session cache and `getSession`), `util/steam/Steam`
(`UserAuth`), `chat/ChatSystem` (`sessionStarted`, `sessionEnded`), `worker/BaseWorker` (the wait
between runs). `util/GameConfig` and
`db/models/UserData` were read again in part; the roster record already counts them.

`ServerStatusData` is sent by the matchmaking route; what its number means is in
[`dataStructures.md`](../dataStructures.md) and belongs to that area.

## The game's side

- **Sign-in reply** (`game/session/actions/AuthTxn.as`, `states/AuthState.as`): the game needs
  `session_key`, `user_id` and `display_name`, refuses to go on without them, and compares
  `build_number` with its own. It sets the red notice from `system_msg`, so a reply without it
  clears any notice; ours then pushes the message of the day.
- **Red notice** (`game/cfg/SystemMessageManager.as`, `game/view/GameWrapper.as`): stays up until
  another replaces it. A `SystemMsg` on the poll sets it; nothing in the message is checked.
- **A `503` whose body says `game_rebooting` or `Offline for Maintenance`**
  (`engine/core/http/HttpAction.as` → `isMaintenance`, `game/session/GameFsm.as:414-435`) is the
  one reply that opens the "Server Rebooting" or "Server Offline" dialog. Ours never sends it.
- **Sign-out** (`LogoutTxn.as`) sends `steam_id` and `steam_ticket`, which neither server reads.
- **Lobby exit** (`game/cfg/Lobby.as` → `exit`) is sent when the player leaves the friend-battle
  screen. That is what clears C1's leftover lobby for an owner.

## Our closed bugs, re-checked

| Issue | Result |
|---|---|
| #39, #55, #140, #146, #167, #188, #193, #231, #246, #269, #284, #311, #326, #337, #375, #382, #391 | Guarded: a test names it |
| #42, #56, #180, #217 | Guarded by tests named for later issues: the clean-up (#246), the sign-in limit (#284), the `401` for an unknown key and the sign-in address (#193) |
| #34, #53, #57 | Holds, re-read 2026-12-07: the provider id is set by `addSession`; the key is 16 random bytes; `vbb_name` is the display name |
| #46 | **Does not hold: C3** |

## Client docs

Six lines of BSF-Client `docs/wire-protocol.md` (at `origin/master`, 2026-12-07). The second
and third were already filed as BSF-Client #84 and #59; the other four are BSF-Client #106:

| Line | What it says | What is so |
|---|---|---|
| Auth table, sign-out | Body `{}` | `{steam_id, steam_ticket}` (`LogoutTxn.as`); neither server reads it |
| *32-bit constraint* | The server reduces a Steam number by subtracting a fixed amount, and a Discord id "the same way" | Since #140 each player's number is stored at first sign-in. A Steam player usually gets that reduced number and a Discord player the id's low 30 bits; a player whose usual number is taken gets a different one (`src/services/auth/accountId.ts`) |
| After the walkthrough | The server can use `11` as the "no session needed" value | Since #193 the server lets the sign-in address through by its shape, for any version of 1 to 3 digits (#167) |
| Game table, leaderboards | The server returns the static `data/lboard.json` | Built from the database since #84: live players are merged into the static file's historical names on every reply |
| *How long does the server hold it?* | The 10-second hold described the original server | The original answered at once (`MsgSystem.getResponse`); 300 ms was only the longest it would spend collecting messages |
| Session table | The overlay exception is in `src/index.ts` | It is in `src/app.ts` |

## The attempt to disprove

One reviewer was briefed to refute each of the five findings. It read code only. Each of its
answers was then checked at the source.

| Claim | Its answer | What it added or corrected | Checked at the source |
|---|---|---|---|
| C1 | Stands | No test covers it; no issue mentions a second sign-in and lobbies. Two Java line numbers were wrong | Yes, `SessionData.java:169,327` |
| C2 | **Partly** | Nothing drops a quiet player sooner: the queue never reads the poll time, the loading checks only log, and the game has no loading time limit. But the original's limit was 45 to 90 seconds, a default the settings could change, and three line numbers were wrong. #413 is related | Yes, `SessionData.java:84-87,119-126`, `GameConfig.java:449` |
| C3 | Stands | The #382 test expects the stand-in to be saved, so a fix changes it. The original failed a sign-in that left the name out, and wrote an empty name over the stored one when the name was not text | Yes, `auth.test.ts:186-203`, `AccountData.updateDisplayName` |
| C4 | **Partly** | Five lines stand. The sixth is half wrong: a Steam player's usual number is still the reduced one; only the Discord half and the "always" are wrong | Yes, `accountId.ts` |
| C5 | Stands | #428 (erasing an account) is a different matter | Yes |

It also found the rule table one line longer than the counts said; the counts above are corrected.

## Counts

C3 writes saved data. The count is read-only and names nobody: how many accounts carry a stand-in
name. A player whose real name starts with `player_` would be counted too.

| | Local (2026-12-07) | Live (2026-12-07) |
|---|---|---|
| Accounts | 8 | 25 |
| Name starting `player_` | 1 | 0 |

No live account carries a stand-in name today.

C1 and C2 change only what the server holds in memory, so there is nothing to count.

## Searches made for "already known"

Titles of every closed issue in this repository, and issue search for `35 minutes`, `session
timeout`, `reaper`, `crashed game`, `stale session`, `signs in again lobby`, `account disabled`,
`ban`, `maintenance`, `system message`, `protocol version`; docs, rules and `misc/` for
`exitAllLobbies`, `signs in again`, `SESSION_TIMEOUT`, `90 seconds`, `keepalive`, `game_rebooting`,
`Offline for Maintenance`, `rebooting`, `disabl`, `ban`. Found: #224, #246, #268, #269, #392, #413,
#417, and the 503 row of `error-handling.md`. Nothing public for C1, C3 or C5; C2 in part. For C4, a search of BSF-Client issues made after the review (2026-12-07) found BSF-Client #84 and #59, which already held two of its six lines.

## Docs corrected in the same change

[`serverEndpoints.md`](../serverEndpoints.md) (what `child_number` was, what sign-out does, a room
name, the leaderboards line, what an empty poll gets), [`protocol-cross-reference.md`](../protocol-cross-reference.md)
(the poll row, and a dated note under the three tables), [`gameFlow.md`](../gameFlow.md) (the poll
gap).
