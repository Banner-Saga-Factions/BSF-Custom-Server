# Endpoints

These are all the server endpoints that the client makes requests to.

All endpoints are formatted as `services/{service name}/{some action}/{session key}`

There is a looooot of data so this will be very much WIP for a long time and subject to change as more of the data is understood.

Two routing exceptions worth noting: the login route is `services/auth/login/11` (the trailing `11` is the game's protocol version, not a session key), and the Steam-overlay no-op uses `services/session/steam/overlay/*`. Routes outside `services/*` (`/login/discord/*`, `/account/delete/*`, `/account/computers/*`, `/privacy`, `/download`, `/health`, `/debug/*`) bypass the session-key middleware entirely.

**Transport pattern.** Every battle/chat route below is "fire-and-forget at the request level" — the handler returns `200 OK` with no useful body, and the actual response is pushed via `session.pushData()` into the recipient's buffer and delivered on their next `GET services/game/{session_key}` long-poll. Auth/account/queue routes return inline. The Quick Reference Table at the bottom of this file classifies each route.

> ⚠ **Before you add a route or pick a status code, know that the client retries by itself.** When a response code is `0`, `404`, or `500`-and-above, the client waits one to two seconds and **sends the same request again — with no limit on attempts.** Twenty-three request types opt in, including every roster route that spends or refunds renown except rename, every battle route, and every lobby route. Two rules follow: **(1)** answer anything that will not change on a second attempt with `400`, `403`, or `409` — never `404`; a route we have not built yet answering `404` puts the client in a permanent loop. **(2)** a route that changes state must survive being replayed, because a reply that never reaches the client is indistinguishable from a failure. Full detail and the affected route list: [`client-contract.md`](./client-contract.md) → R10.

> **Cross-reference:** for the Java `*Svc.java` analogue of each route below and milestone status, see [`protocol-cross-reference.md`](./protocol-cross-reference.md). For the pinned reference SHA and top-7 highest-value Java paths, see [`../../REFERENCE.md`](../../REFERENCE.md).
>
> **The same routes from the client's side:** `bsf-client/docs/wire-protocol.md` ([local](../../bsf-client/docs/wire-protocol.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/wire-protocol.md)) walks the same route list reading outward from the game program — the request bodies as the client builds them, and the route-by-route index of *which* client class calls each route (this file names several inline: `PurchaseStatsTxn`, `ResetStatsTxn`, `BattleTxnSurrenderSend`). For those same classes grouped by what they do rather than by route, see `bsf-client/docs/game-flow.md` → "The actions" ([local](../../bsf-client/docs/game-flow.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/game-flow.md)).
>
> ActionScript class paths cited below (e.g. `game/session/actions/AuthTxn.as`) are relative to the decompiled client tree at `%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\` — see [`../../REFERENCE.md`](../../REFERENCE.md).

## Auth Endpoints

  ### Login

  `POST services/auth/login/11`

  Request
  Key|Value|Description
  ---|---|---|
  `child_number` | `int` | In the 2013 server, a numbered sub-account that only an administrator's account could open (`LoginSvc.java` → `loginChild`). `Unused`
  `client_config` | `JSON` | Client metadata (e.g. O.S., language, screen resolution) `Unused`
  `display_name` | `string` | User display name, set by the username launch argument. `Used` on the Steam route as the account's name when it is text: kept to plain text and cut to 32 characters (`cleanDisplayName` in `src/util/playerText.ts`). Sent as anything else, empty after that, or starting with "[server]", it is treated as if no name was sent, and the sign-in carries on (#382); a player with no other name is shown as `Player` and their number
  `password` | `string` | Used for Virtual Bulletin Board (VBB) login on official servers. `Used` only when it starts `discord:` — then the rest is a Discord hand-off key and the sign-in is a Discord one, whatever `steam_id` says (#251; see *Discord sign-in* below) — or `discord-remembered:`, when the rest is a remembered computer's token (#397; see *Remembering a computer* below). The stock game sends `kiosk` or nothing, which goes the Steam way
  `steam_auth_ticket` | `string` | The proof from Steam that the player owns `steam_id`. `Used` only on a server with `STEAM_WEB_API_KEY` set, and only for a number in the real Steam range: the server asks Steam, and answers `401` unless Steam confirms the proof for that same number (#326). When Steam could not be asked (unreachable, or it rejects the server's key) the answer is `409` with plain text instead (#391). `Unused` otherwise
  `steam_id` | `string` | Users Steam ID. Can be overridden with launch arg `--steam_id`. `Used` for user authentication in this implementation. Must be 1–20 digits, sent as text or as a whole number below 2^53, or it gets `400`; leading zeros are then dropped, and `0` or anything above the largest Steam number (76561202255233023) also gets `400` (#231, #326), as does a number a Discord player already holds, or a number from 2,147,483,648 up to the start of the Steam range (76561197960265728), which is too big to be a made-up number and is where early Discord ids sit (#375)
  `username` | `string` | Used for VBB login on official servers. `Unused`
  
  Response
  Key|Value|Description
  ---|---|---|
  `build_number`| `string`| Server build number. Using 1.10.51 as its the same as official servers.
  `display_name`| `string` | Display name used by game client.
  `remember_token`| `string` | Only for a Discord sign-in on a remembered computer: the token for the next sign-in (#397; see *Remembering a computer* below). Left out of every other reply, Steam ones included.
  `session_key`|`string`|Session key for the user session. Included in all future requests.
  `user_id`|`int`|The player's 32-bit in-game number (`account_id`), the same one every battle message uses. Handed out at their first sign-in and stored (#140; [`database-schema.md` → `account_numbers`](./database-schema.md#account_numbers)) — see [ARCHITECTURE.md → Key Design Decisions](./ARCHITECTURE.md#key-design-decisions).
  `vbb_name`|`string`|VBB-style display name. Equals the value of `display_name`. Was hardcoded `null` before issue #57; the client stored that as the username for the rest of the session, so any UI that printed the username showed nothing.

  **Side effects:** `upsertAccount()` writes the account row to SQLite; `accountData` (party, roster, renown, login streak) is loaded into `session.accountData` for the lifetime of the session. Once the reply has gone, the server also sends the player the message of the day, when there is one, as a `[server]` chat line and as the game's red notice (`tbs.srv.util.SystemMsg`, cleared by an empty one 30 seconds later; #269, [`dataStructures.md` → `SystemMsg`](./dataStructures.md#systemmsg)), then a chat line with the player numbers and, at most once a minute, every other online player a line with the new count (#337; see [observability.md → What players see in chat](./observability.md#what-players-see-in-chat)).

---
  ### Logout

  `POST services/auth/logout/{session_key}`

  Request 
  Key|Value|Description
  ---|---|---|
  `steam_id` | `int` | Users Steam ID. `Unused`.
  `steam_ticket` | `string` | Steam Authentication Ticket used for authentication via Steam on official servers `Unused`
  
  Response
  
  `200 OK`

  **Side effects:** `dequeuePlayer(session_key)` runs first so a stale queue entry can't outlive the session. Then, if the key was still signed in: a battle the player is in ends as their surrender (#224), they leave every friend lobby (`exitAllLobbies`), and their friends see them go offline (#91). Last, `removeSession(session_key)`.

## Account Endpoints

  ### Account Info

  `GET services/account/info/{session_key}`

  Response
  Key|Value|Description
  ---|---|---|
  `completed_tutorial`|`boolean `|Indicates if the game client should start the first tutorial battle. It is the only thing **we send** that decides — the game also has two inputs of its own that beat it, both in `FactionsState.as`: its `--tutorial` launch flag is tested first, and a session running offline never plays the tutorial whatever we send. `true` for brand-new accounts since #230, so nobody is made to play it — set `SKIP_TUTORIAL=false` to hand it back to new players. Written one-way to complete by [Tutorial Completed](#tutorial-completed) below. The game reads this field for a second, unrelated purpose too: `GameConfig.checkShowNews` suppresses the "News of the Banner" popup while it is false (issue #28).
  `daily_login_bonus`|`int`| Always `1` in this server. No daily bonus is paid (#417).
  `daily_login_streak`|`int`| The account's stored streak, which nothing updates, so `1` for every account (#417).
  `iap_sandbox`|`boolean`| Always `false` in this server — no IAP path exists.
  `login_count`| `int` | Total user login count
  `party`|`JSON`|Object containing user party data. For deatils see [`party`](./dataStructures.md#party)
  `purchasable_units`|`JSON`|Object containing units availbale for the player to purchase. FOr details see [`PurchasableUnitData`](./dataStructures.md#purchasableunitdata)
  `purchases`|`?`|Always empty in this server — no IAP path exists.
  `renown`|`int`| Amount of renown in user account
  `roster`|`JSON`|Object containing all users battle units. For details see [`roster`](./dataStructures.md#wip)
  `roster_rows`|`int`| Number of barracks **grid rows** the client renders. Total unit capacity is `roster_rows × 9` (9 slots per row). Capped at `MAX_ROSTER_ROWS = 8` (72 slots). Mutated only by `POST services/roster/unlock/{session_key}` (60 renown per row) and at account creation.
  `unlocks`|`Array<JSON>`|What the player owns that is not a unit. Every alternate unit colour is granted to everybody (#98), so this holds twelve entries for every account, plus anything that account specifically owns. Shape: [`UnlockData`](./dataStructures.md#unlockdata) — the game validates it and fails silently if it is wrong.

  This handler returns the in-memory `session.accountData` snapshot — the authoritative source during a session. DB writes (`saveParty`, `saveRoster`) are fire-and-forget; reading back from SQLite mid-session would return stale data.

  ### Tutorial Completed

  `POST services/account/tutorial/{session_key}`

  Sent by the game once, when a player finishes the tutorial, to record that they will not need it again. No request body; the account is identified by the session key alone.

  Response

  - `200 OK` — also returned, doing nothing, when the account is already marked complete. That repeat is deliberate: the request is safe to send twice, and answering it with an error would leave the player's screen believing they still owe a tutorial.
  - `401` — the session has no account data loaded. Note the session gate in `app.ts` answers first and can end the request before this handler runs at all: `401` for a well-formed session key it does not know, `403` for one that is not shaped like a key.
  - `500` — the database write failed.

  **Side effects:** sets `completed_tutorial` on the account row via `markTutorialComplete()` and updates the in-memory `session.accountData`. The change is one-way — no route ever sets it back.

  Note the game does **not** re-send this if it fails (`TutorialCompletedTxn` does not opt into retrying), so a completion that never reached the server means the tutorial comes back at the next sign-in. Since #230 that only matters for accounts created before the change, or on a server running `SKIP_TUTORIAL=false` — a new account is already marked complete in the database, so there is nothing for a lost message to undo. Java counterpart: `AccountTutorialSvc.java`.

  ### Party Arrange

  `POST services/roster/party/arrange/{session_key}`

  Saves which units are in the player's party, and in what order. Hire, retire, rename, promote, stat purchases and barracks rows each have their own route.

  **Side effects:** updates `session.accountData.party_ids_json` in memory and saves it with `saveParty()`. It does not tell a lobby the player is in (#419). `roster_rows` is **only** mutated by `POST /roster/unlock` (calling `expandBarracks()`), which costs 60 renown per row and rejects with `400 {"error":"barracks at max"}` once `roster_rows >= MAX_ROSTER_ROWS` (8).

  **Refusals of the party itself:** `400` with `{"error"}` when `party` is not a list, has more than 6 units, has an empty unit name, or names a unit that is not in the roster (that one also carries `ids`, the unknown ones). Saving a party (*Saved Parties*, below) uses the same check (`partyProblem()` in `src/services/roster.ts`).

  ### Saved Parties

  Up to five named parties per player, kept beside the active one (#395). Ours only: the 2013 server had nothing like it. **There is no route to load one:** loading is left to the game, which changes the party and sends *Party Arrange* above. The saved-party buttons on the Proving Grounds screen use these three routes (BSF-Client#91), in game builds that have them. Nothing here changes the `/account/info` reply.

  All three answer `401` when the session has no account data and `500` when the database fails. List and save also answer `409` when the player's stored roster or active party is not a list. No refusal is a `404`, which the game re-sends for ever for any request that asks to be re-sent ([`client-contract.md`](./client-contract.md) → R10). They live in `src/services/roster.ts` and `src/db/savedParties.ts`; the table is [`saved_party`](./database-schema.md#saved_party).

  #### List

  `GET services/roster/parties/{session_key}`

  Response: `{ "parties": [ … ] }`, in slot order, holding only the slots in use. A saved party whose units are not a list of ids is logged and left out.

  Key|Value|Description
  ---|---|---|
  `slot`|`int`|0 to 4.
  `name`|`string`|As saved.
  `party`|`string[]`|Unit ids in the order saved, including any the player no longer owns.
  `power`|`int`|Each unit's rank less one, summed, by the same function matchmaking uses. Worked out when asked, from the units still owned.
  `missing`|`string[]`|The ids in `party` that are no longer in the roster; empty when all are. *Party Arrange* refuses a party that still names one, so the game must leave these out when it loads the party.

  #### Save

  `POST services/roster/parties/save/{session_key}`

  Request: `{ "slot": 0, "name": "Ranked", "party": ["unit id", …] }`. Replaces whatever the slot held, so a repeat is safe.

  `200` with an empty body, or `400` with `{"error"}` when `slot` is not a whole number from 0 to 4, when `name` is not text of 1 to 24 characters or holds a null character (`\0`), or for any *Party Arrange* refusal. As there, an empty party is accepted.

  #### Delete

  `POST services/roster/parties/delete/{session_key}`

  Request: `{ "slot": 0 }`. `200` with an empty body, also when the slot was already empty; `400` for a bad `slot`.

  ### Roster Stats Purchase

  `POST services/roster/unit/stats/purchase/{session_key}`

  Spends renown to increase one or more of a unit's stat values. Called by the client's `PurchaseStatsTxn` (per `game/session/actions/PurchaseStatsTxn.as`); the AS3 stat panel batches every `+` click on a stat into one delta per stat when the player hits Confirm, so a single request often carries the cumulative delta for several stats.

  Request

  Key|Value|Description
  ---|---|---|
  `unit_id`|`string`|ID of the unit on the player's roster.
  `stats`|`string[]`|Stat names (e.g. `["STRENGTH", "ARMOR"]`). Duplicates rejected with 400.
  `deltas`|`number[]`|Per-stat deltas, parallel to `stats`. Must be integers in `[-20, 20]`. **Negative values are legitimate, not an error** — the stat panel *subtracts* a point on right-click, so moving points back out of a stat sends a negative delta. `0` is tolerated as a no-op (the client adds any interacted stat to its batch, so `+1 then -1` yields `0` for that stat).

  Response

  `200 OK`

  Status codes: `400` (missing fields, non-integer delta, `|delta| > 20`, a delta that would push the resulting stat below `0`, unknown stat name, duplicate stat names, unknown `unit_id` — `404` until #164, which the game re-sent for ever), `401` (no `accountData`), `500` (DB error — in-memory stats are rolled back).

  **A repeat is applied again.** The request carries only the changes, so a re-send whose first reply was lost cannot be told from a second purchase, and it is applied a second time, as the 2013 server did. See [`client-contract.md`](./client-contract.md) → R19.

  **Per-delta bounds.** Server enforces `-20 <= delta <= 20` as a generous symmetric sanity check, plus a floor so a resulting stat value can never go below `0` (`src/services/roster.ts -> the /unit/stats/purchase validation loop`). The bound is symmetric because the AS3 panel batches both `+` and `-` clicks into one delta per stat at Confirm time — **rejecting negatives is what caused issue #118**: it `400`'d the player's entire batch, and their units silently reverted to default stats in the next battle. An earlier cap of 5 was likewise too tight for the batched-confirm flow (issue #71). The original 2013 Java reference (`UnitStatsSvc.java:88-118`) has no per-delta cap at all and never checks the sign — it validates the *resulting value* against the unit's `StatRange`.

  **Why the server can't fully validate a stat purchase yet.** The real per-stat minimum and maximum live **client-side**: the class definition carries the ranges and the client validates against them (its `StatRange`, `FactionsLegend.as:252-260`) — see `bsf-client/docs/data-model.md` §3 "Class definitions are templates" ([local](../../bsf-client/docs/data-model.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/data-model.md)). The server has had the same ranges since 2026-11-14 (`src/classRanks.ts`, used by promotion), but this route does not read them, so the bounds above are a sanity check, not the real ceiling (#420).

  **No renown deduction.** Cost is computed by the client locally (see the comment above `src/services/roster.ts -> the /unit/stats/purchase handler`). Future stream: add server-side cost table to close this loop.

  ### Roster Stats Reset

  `POST services/roster/unit/stats/reset/{session_key}`

  Copies the numbers of the `purchasable_units` template for the unit's class over the unit's own. **Nothing in the shipped game sends this, and the 2013 server had no such route** (#418): the game has a `ResetStatsTxn` class, and the one function that would use it is never called.

  Request

  Key|Value|Description
  ---|---|---|
  `unit_id`|`string`|ID of the unit on the player's roster (e.g. `archer_start_0`).

  Response

  `200 OK`

  Status codes: `400` (missing `unit_id`), `401` (no `accountData`), `404` (unit or template not found), `500` (DB error — in-memory stats are rolled back).

  **No renown refund.** The symmetric `/unit/stats/purchase` route does not deduct renown server-side (cost is computed by the client locally — see the comment above `src/services/roster.ts -> the /unit/stats/purchase handler`). Refunding here would mint free renown.

  **Side effects:** Looks up the template by `entityClass` (the class key; a unit's `id` does not name its class). Replaces `unit.stats` with a deep copy of `template.def.stats`. Calls `saveRoster()` and on success leaves `session.accountData.roster_json` as the new state; on DB failure restores the snapshot.

  ### Roster Unit Promote

  `POST services/roster/unit/promote/{session_key}`

  Raises a unit by one rank and charges the game's price for it. The first promotion also changes the unit's class (Archer to Bowmaster); the later ones keep it.

  Request

  Key|Value|Description
  ---|---|---|
  `unit_id`|`string`|ID of the unit on the player's roster.
  `name`|`string`|The unit's name, 1–32 characters, stored as sent.
  `class_id`|`string`|The class the unit should have afterwards: its own class for one more rank, or the class it advances into.

  Response

  `200 OK`, empty. The new renown balance follows on the next poll.

  **Price.** 20, 80 and 160 renown for the first, second and third promotion, read by the unit's stored `RANK` (1, 2, 3). These are the first three entries of `promotes` in the game's cost table.

  **What is allowed.** Decided against the game's own class table, as the 2013 server did:

  - **The unit's own class named:** one rank up, refused once the unit is at that class's highest rank. A promoted class such as Warhawk runs from stored rank 2 to 4; `wardog` and the two tutorial classes stop at 2; a base class stops at 1, so it can only be promoted by naming a class that advances from it.
  - **A different class named:** allowed only when that class lists the unit's current class as the one it grows out of. Archer to Bowmaster is; Archer to Warhawk and Bowmaster to Siege Archer are not.
  - **A class the table does not list**, as the named class or as the unit's stored class, is refused.

  **On a change of class, the unit's numbers are brought into the new class's range**, and any number the class has that the unit lacked is added at its lowest value. The game makes the same correction every time it loads a unit. Units promoted before this was added were not corrected (#409).

  For example, a Shieldbanger promoted to Strongarm:

  Number|Shieldbanger allows|Strongarm allows|A unit that had|Is saved as
  ---|---|---|---|---|
  `STRENGTH`|8 to 10|9 to 15|8|9, raised to the new lowest value
  `ARMOR`|9 to 14|9 to 15|12|12, already inside
  `ABILITY_0`|0|1 to 3|0|1
  `RANGE`|1|2 to 4|1|2
  `MOVEMENT`|3|3|missing|3, added at the lowest value

  **Every promotion also sets `ABILITY_0` to the new `RANK` minus 1**, kept inside the class's range, as the 2013 server did (`EntityDef.checkAbilityRanks`). A promotion that keeps the class (a Strongarm from stored rank 2 to 3) changes `RANK` and `ABILITY_0` (to 2) and nothing else.

  Status codes: `400` (a field missing or not text, an unknown `unit_id`, no `RANK` stat, `{"error":"unknown class"}`, `{"error":"class is not a direct advancement"}`, `{"error":"unit already at max rank"}`), `401` (no `accountData`), `402` (`{"error":"insufficient renown"}`), `500` (DB error — the unit's stats, name and class are put back).

  **Every `400` and `402` also sends the player's unchanged balance** (#317). The game takes the price off its own renown counter before it asks, and never puts it back when refused. A `500` sends no balance: the game re-sends a promotion that could not be saved, and takes the price off its counter only once. A refusal is never `404`, which the game re-sends for ever.

  **A repeat is applied again**, as in the 2013 server — see [`client-contract.md`](./client-contract.md) → R19.

  Source: `src/services/roster.ts` -> `planPromotion` and the `/unit/promote` handler; the class table and prices are `src/classRanks.ts`. Java counterpart: `UnitPromoteSvc.java`.

  ### Roster Unit Rename

  `POST services/roster/unit/rename/{session_key}`

  Changes a unit's name for 10 renown.

  Request

  Key|Value|Description
  ---|---|---|
  `unit_id`|`string`|ID of the unit on the player's roster.
  `name`|`string`|The new name, 1–32 characters.

  Response

  `200 OK`, empty. The new renown balance follows on the next poll.

  Status codes: `400` (a field missing, or a name that is not 1–32 characters of text), `401` (no `accountData`), `402` (`{"error":"insufficient renown"}`), `404` (unknown `unit_id`), `500` (DB error — the old name is put back).

  **Every one of those except `401` also sends the player's unchanged balance** (#317), the `500` included: the game never re-sends a rename, so nothing else would put its renown counter right.

  ### Roster Unit Hire

  `POST services/roster/unit/hire/{session_key}`

  Adds a unit from the `purchasable_units` catalogue to the player's roster and charges its price.

  Request

  Key|Value|Description
  ---|---|---|
  `purchasable_unit_id`|`string`|Which catalogue entry (e.g. `archer`, `archer_vet`).
  `new_unit_id`|`string`|The id the game made for the new unit (e.g. `archer_0`). Stored **exactly as sent**, because the game keeps using it on screen; until #164 we renamed it and every later request about the unit in that session missed (#304). Must be 1–64 letters, digits or `_`.
  `new_unit_name`|`string`|1–32 characters.

  Response

  `200 OK`, empty. **No renown message is pushed**, unlike the other routes that change renown — see the comment in `src/services/roster.ts -> the /unit/hire handler`.

  Status codes: `400` (a field missing or not text, an id outside the rule above, an unknown `purchasable_unit_id`, "barracks full", or "unit ID already exists"), `401` (no `accountData`), `402` (not enough renown), `500` (DB error — the in-memory roster and renown are unchanged).

  **A repeat answers `200` and does nothing.** When the id already exists, and this session hired exactly that id, however long ago, and the unit is still of that class, the request is a re-send whose first reply was lost: no second unit, no second charge. This is checked before renown and space, since the first hire may have used the last of either. Any other clash answers `400`, as the 2013 server did ("already have unit"). See [`client-contract.md`](./client-contract.md) → R19.

  ### Roster Unit Retire

  `POST services/roster/unit/retire/{session_key}`

  Dismisses a unit from the player's roster and refunds the renown spent promoting it — never its hire price (#95).

  Request

  Key|Value|Description
  ---|---|---|
  `unit_id`|`string`|ID of the unit on the player's roster (e.g. `archer_start_0`).

  Response

  `200 OK`

  Status codes: `400` (`unit_id` missing or not text), `401` (no `accountData`), `500` (DB error — in-memory roster, party, and renown all unchanged).

  **A unit that is not in the roster answers `200` and changes nothing** — no write, no refund, no renown message. It is almost always a re-send of a retire whose reply was lost; until #164 it answered `404`, which the game re-sent for ever. One `[ROSTER] retire: … not in roster` log line records it.

  **Refund formula.** The sum of the promotion prices below the unit's stored rank (`computeRetireRefund`), taken from the same list `/unit/promote` charges from: nothing at rank 1, 20 at rank 2, 100 at rank 3, 260 at rank 4. The hire price is never refunded: a class has several hire prices (archer 10, `archer_vet` 0), and refunding them let hire-then-retire mint renown (#95).

  **Missing RANK stat.** Falls back to `rank = 1`, so it refunds nothing.

  **Side effects.** If the unit is in the active party, removes it from `party_ids_json`. The new helper `saveRosterAndAddRenown(user_id, roster_defs, delta, party_ids?)` updates `roster_json`, `renown`, and (when changed) `party_ids_json` in a single atomic `UPDATE`. On DB failure the in-memory `accountData` is left untouched (locals never assigned to `acc`).

  **Push side-effects.** On success the route calls `session.pushData(...)` with a `tbs.srv.util.RenownMsg` (`ServerClasses.RENOWN_MESSAGE`) carrying the **new absolute renown total** (`acc.renown`), not the refund delta. This is because the AS3 client at `bsf-refs/client-2013-as3/.../GameFsm.as:346` does `config.accountInfo.legend.renown = rm.total` — an assignment, not an addition. Sending the delta would set the on-screen counter to just the refund amount. Without the push the counter would stay wrong until the next sign-in, the only time the game asks for `/account/info`. The message is built by `renownMessage()` in `src/services/account.ts`, like every other balance message ([`RenownMessage`](./dataStructures.md#renownmessage)). No push fires on the 500 DB-failure path, where `acc.renown` is unchanged.

  **Divergence from original.** The 2013 Stoic Java server (`tbs/srv/web/svc/roster/unit/retire/UnitRetireSvc.java`) just `DELETE`d the row by id with no refund, and answered success whether or not the unit was there. We refund promotion costs; the answer for a missing unit now matches it.

  ### Roster Unit Variation

  `POST services/roster/unit/variation/{session_key}/{unit_id}/{variation}/{lobby_id}`

  Records which colour a unit is wearing. Twelve of the thirty unit classes have three colours; the rest have one.

  **The address is the request.** Every value travels in the path — this is the only roster route that reads its parameters from the URL rather than the body, and the game sends no body and no content type at all. It is also the only route whose session key is **not** the last segment: three parts follow it, so `src/app.ts` matches this exact shape to find the key (#188, and [`client-contract.md`](./client-contract.md) → R5).

  Request

  Key|Value|Description
  ---|---|---|
  `unit_id`|`string`|ID of the unit on the player's roster (e.g. `archer_start_0`).
  `variation`|`int`|Which colour, counting from `0`. Must be below the unit class's colour count.
  `lobby_id`|`int`|The room the player is in. **Read but not acted on** — the original notified the room; we do not yet.

  Response

  `200 OK`, empty body — same as the original server.

  Status codes: `400` (unknown `unit_id`, or a colour this unit's class does not have), `401` (no `accountData`), `403` (no session; the session check normally refuses this first), `500` (DB error, with the in-memory roster restored).

  **Nothing is charged.** Every colour is granted to every player ([`account/info`](#account-info) → `unlocks`), so the game asks for no payment — and the two have to agree, or the player's renown counter visibly springs back at the next refresh.

  **Two fields are written, and both matter.** `appearance_index` is the colour being worn; `appearance_acquires` is a bitmask of the colours this unit has ever unlocked, and it is what keeps a colour free once it has been worn. The server has to set the bit itself: the game sets it locally but this request carries no body, so it has no way to tell us.

  **Never answer `404` here.** This transaction re-sends itself every second on `0`/`404`/`5xx` with no attempt cap and is never abandoned, so an unknown unit answers `400` — as the original did too. See [`client-contract.md`](./client-contract.md) → R10.

  **Divergences from the original** (`tbs/srv/web/svc/roster/unit/variation/UnitVariationSvc.java`): it charged renown and we do not; it answered `400` for a repeat of the colour already worn where we answer `200` (both are safe — neither is retried — but the repeat did achieve what it asked for); and it pushed the change to everyone in the lobby, which we do not yet.

## Game Endpoints
  
  ### Leaderboards

  `POST services/game/leaderboards/{session_key}`
    
  Request
  Key|Value|Description
  ---|---|---|
  `board_ids`|`Array<strings>`|List of leaderboard ids to request data from. Any of [`ELO`, `WINS`, `WINLOSS`, `TOTAL`, `BEST_WIN_STREAK`, `WIN_STREAK`]
  `tourney_id`|`int`|Tournament id; `0` for quick play
  
  Response
  Key|Value|Description
  ---|---|---|
  `boards`|`Array<JSON>`|An array of leaderboard objects. See [`LeaderboardData`](./dataStructures.md#wip)
  `class`|`tbs.srv.data.LeaderboardsData`|Indicates the data structure to the game client
  `max_entries`|`int`|Maximum number of leaderboard entries returned from the server

---
  ### Location

  `POST services/game/location/7bda00000e7454dd`
  
  Request
  
  This is one of the few endpoints that sends plaintext data.

```
data = {player current location} e.g. loc_strand, loc_great_hall, loc_proving_grounds
```

  Response

  `200 OK`

  The server remembers the room and tells every other signed-in player, so the room shows beside that player's name on their friends screens (#91). Only the room names the game actually sends are accepted — `loc_strand`, `loc_great_hall`, `loc_mead_house`, `loc_hall_of_valor`, `loc_proving_grounds`, `loc_assemble_heroes`, `loc_friend_lobby`, `loc_versus`, `loc_battle`, `loc_login_queue`, `loc_tutorial`, `map_camp` — because the string is drawn on other people's screens. Anything else is dropped.

  **The handler replies before it inspects anything, and never refuses** — there is nothing here worth refusing over, so no body can make it fail. Note that is the *handler*; the request can still be turned away ahead of it by the session gate (`401`/`403`) or by a body parser (`413` on an oversized body, and so on).

---

  ### Friends list (pushed, not requested)

  There is no friends endpoint — the game never asks for the list, and neither did the original 2013 server. The list arrives as ordinary messages on the long poll above, and the game has no way to request a refresh, so the server has to send one whenever the answer changes.

  | Message | When it is sent | What it does |
  |---|---|---|
  | `tbs.srv.data.FriendsData` | to a player as they finish signing in, and to everyone else when somebody new signs in | Carries the whole list. Never send a partial one — the game merges by id and cannot remove a name |
  | `tbs.srv.data.FriendOnlineData` | when a player signs in, signs out, or is timed out | Flips one name between available and greyed. The game also prints "*name* has logged in/out" in chat off the back of it |
  | `tbs.srv.data.GameLocationData` | when a player changes room | Updates the room shown beside one name |

  Who is on the list: everyone signed in right now, except you. There is no stored friendship, because the game ships no control to add, remove or search for a friend — the screen is a read-only view of whatever we send.

  Each entry carries `id` (the friend's 32-bit `account_id` — the game hands this exact value back as the target of `/services/lobby/invite`), `display_name`, `online`, `location`, three avatar paths, and a `wins`/`losses` record. Three of those will break the screen rather than merely look wrong if they are neglected, and the shapes are documented field by field in [`dataStructures.md`](./dataStructures.md#friends-list) with the reasons.

---

  ### Session Data

  `GET services/game/{session_key}`

  Response

  The response to this data can be anything really. All thats certain is, if theres data its returned as an array. The 2013 server answered at once, with an empty `200` when nothing was waiting; ours waits, as below. See [Data Structures](./dataStructures.md) and [Typical Game Flow](./gameFlow.md) for more information on what to expect as return data on the `game/{session_key}` endpoint.

  **Long-poll behaviour:** if `session.data` already has buffered messages, the response returns them immediately and clears the buffer. Otherwise the request waits up to **5 seconds** for a `'data'` event from `session.pushData()`. On timeout the response is `200 OK` with an **empty JSON array**. The client then **waits a fixed gap before polling again — 3 seconds normally, 1 second during a battle** (`HttpCommunicator._pollTimeMs`, passed as the pre-send delay of `HttpAction.send`). The gap never grows; there is no back-off after an error. So worst-case delivery for a pushed message is that gap, not the 5-second hold — a message pushed into an already-open poll goes out immediately. A `pollingActive` flag prevents two concurrent polls per session — the second returns `429`; measured at about 7% of polls during a live battle, which is the normal overlap around a gap change (battle start drops it 3 s → 1 s) rather than a stuck session. The 5-second hold is correct as it stands: a captured battle showed 85% of polls waiting the full five seconds. See [`client-contract.md`](./client-contract.md) → R7–R9.


## Queue Endpoints

  ### Join Queue

`POST services/vs/start/{session_key}`

  Request 

Key|Value|Description
---|---|---|
`match_handle`|`int`|The game's number for this search. It adds one for every search, the battle hands it back in each party, and the game ignores a battle that carries an older number (`VersusFindMatchState.as`). Anything but a whole number is stored as `0`
`vs_type`|`string`|Indicates the game mode. One of [`QUICK`, `RANKED`, `TOURNEY`, `FRIEND`]
`tourney_id`|`int`|Tournament id; `0` for quick play
`party`|`array`|The ids of the units in the player's party. Not read: this server judges the search on the party saved on the account. The original server read it, and dropped a search with no units or with a unit the player did not own
`timer`|`int`|Seconds this player gets per turn. Sent by every screen on every request (unlike `forcematch` and `scene`) and honoured for every match type. `0` means no clock at all. Only `0`, `30`, `45` or `60`, the lengths the game offers (#222); anything else falls back to `45`, the value the game itself sends when nothing special is chosen. See **Turn length** below
`forcematch`|`int`|*Optional.* The `account_id` of the one person this player wants to play. The friend lobby sends it; every other screen omits it. `0` or absent means "anybody". See **Friend matches** below
`scene`|`string`|*Optional.* The map chosen in the friend lobby. Only applied when both players asked for a friend match, and only when the server recognises the name 

  Response

Returns an array with a single `ServerStatusData` object:

Key|Value|Description
---|---|---|
`class`|`tbs.srv.data.ServerStatusData`|Indicates the data structure to the game client
`session_count`|`int`|How many searches are waiting in the matchmaking queue as the reply is sent — **not** players online, despite the name. See [`ServerStatusData`](dataStructures.md#serverstatusdata)

**Errors**:
- `400` — `vs_type` is not one of `QUICK`, `RANKED`, `TOURNEY`, `FRIEND`
- `400` — `forcematch` names the caller themselves (a request nothing could ever satisfy)
- `409` — player is already in the queue, or an earlier ranked or tournament start of theirs is still looking up their rating (#413)
- `409` — the player cancelled, signed out, signed in again or lost their session while a ranked or tournament start was looking up their rating; the search does not join the queue (#413)
- `409` — the player's session ended between the sign-in check and the start (#413)

  **On match:** the handler tries once, straight away, to pair this player with somebody already waiting. A player who has just joined only pairs on the spot with an opponent of almost identical strength; anyone else waits, and a background pass every five seconds retries them against a slowly widening range of strengths and ratings. Either way, when a pair is made both entries leave the queue, a `Battle` is constructed, and `BattleCreateData` is pushed to **both** sessions. Each client receives it on its next `GET services/game/{session_key}`. The full pairing rules are in [`ARCHITECTURE.md`](./ARCHITECTURE.md#2-queue-service-srcservicesqueuets).

  **Turn length** (#213). The game chooses how many seconds a player gets per turn and sends that
  number on every request: the Great Hall asks for 45, or 30 when the player has expert mode switched
  on and for any tournament; the friend lobby offers 0, 30 or 60. **Both players then get one shared
  clock**, worked out from what each of them asked for: the lower of the two wins, except that zero
  counts only when *both* asked for it. **Zero means no clock at all**, which the game honours by
  building no countdown, so a zero must never be replaced by a default.

  The "both must ask" part is load-bearing rather than tidy. The server never ends a battle with no
  clock because a player is slow, only when a game stops asking for messages (#224), so honouring a
  lone request for none would let one modified client put `"timer": 0` on an ordinary match, take a
  stranger's clock away, and then sit on its turn for ever — leaving the honest player no way out
  but to quit, which costs them the match and their rating. It is the same rule already used for `friendly` and for the chosen map: anything that
  changes the rules of a battle needs both sides to have asked for it.

  Until #213 this number was dropped and one was stamped on by seat instead — 30 for the first player,
  45 for the second, or 15 whenever the server was not running in production. A player who chose "Zero"
  therefore got a clock, and the server's own per-turn deadline then surrendered them for thinking.
  That deadline now follows the waiting player's own length plus a minute of headroom. A battle with
  no clock surrenders nobody for thinking: once a minute the server checks whether both games are
  still asking for messages, and surrenders a player only after five minutes of silence (#224).

  **Friend matches** (#205). Two players who meet in the friend lobby and both press ready each send
  `vs_type: "FRIEND"` naming the other in `forcematch`. Two people who named each other are put
  together on that basis alone — the usual power and rating checks are skipped, because their match
  was never about being evenly matched. **A one-sided request is honoured too**: naming somebody who
  is waiting in the open queue pulls them into your battle, which is how the original server behaved
  and was kept deliberately. That battle is *not* a friendly one, because being friendly needs both
  sides to have asked for it — so it pays and rates normally, and the map you chose is not imposed
  on them.

  **What a friend match counts for**, decided 2026-08-27: it moves both players' rating and their
  win/loss record exactly as a quick match does, and it **pays no renown and no unit kill credit at
  all**. It does add to each unit's Battles number, as in the original (#416). The map is used when the server recognises the name; an unfamiliar one falls back to a
  random known map rather than risk a name the game cannot find, which would make it abandon the
  battle for both players. Friend matches are also left out of the waiting-player counts sent to everybody else —
  the game shows no counter for them, and sending one would in fact break it (see
  `.claude/rules/gotchas.md`).


---

### Cancel Queue

  `POST services/vs/cancel/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `match_handle`|`int`|Always `0` from the game, which clears its search number before sending the cancel. Not read here

  Response

  `200 OK`

  Takes every search the player has off the waiting list, and stops one that is still starting from
  joining it (#413). **The cancel can cross a match**: if the server paired the player a moment before the cancel arrived, the player is no
  longer on the list and the new battle stands, though the cancelling game never shows it. The
  original server called such a battle off. See
  [`audits/2026-12-original-rules-matchmaking.md`](./audits/2026-12-original-rules-matchmaking.md), M2.

## Battle Endpoints

### Battle Ready Route

  `POST services/battle/ready/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle

  Response

  `200 OK`

  Pushes `BattleReadyData` to the opponent's session (delivered on their next long-poll).

--- 

### Battle Deploy Route

  `POST services/battle/deploy/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `tiles`|`Array<x,y>`|Array of JSON objects, each with an x and y field denoting the unit position on the map (see [`tiles`](./dataStructures.md#tiles)). I assume the order of the tiles maps to the order of units in the [`party`](./dataStructures.md#party) array.

  Response

  `200 OK`; `400` when a relayed field is not a plain value ([`security.md`](./security.md#what-the-server-enforces-today) → *Input shapes*)

  Pushes `BattleDeployData` to the opponent's session.

--- 

### Battle Sync Route

   `POST services/battle/sync/{session_key}` 

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `entities`|`Array`|Array of entites? This field seems to be always empty for sync requests. **To be investigated**
  `entity`|`string`|The unit whose turn is starting, formatted as `{account_id}+{index}+{unit_id}`.
  `hash`|`int`|A unique hash generated by the client. Both clients generate the same new hash for each turn. The server forwards each side's hash to the opponent unchanged, so the opponent's client can compare. It also compares the two itself, only so that a battle whose hashes ever differ is not added to any unit's Battles number (#416).
  `randomSampleCount`|`int`|The number of RNG samples consumed since the previous sync, used by the client's deterministic-RNG check.
  `team`|`string`|String of current turns team (just the user id). Not sure exactly what its for, possibly for validating the team whose turn it is, is agreed by both clients? **To be investigated**
  `turn`|`int`|Turn number

  Response

  `200 OK`; `400` when a relayed field is not a plain value ([`security.md`](./security.md#what-the-server-enforces-today) → *Input shapes*)

  Pushes `BattleSyncData` to the opponent.

---

### Battle Query Route

   `POST services/battle/query/{session_key}` 

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `turn`|`int`|Turn number being queried

  Response

  `200 OK`; `400` for a missing, negative or non-numeric turn, or a battle no longer held (#164)

  If `battle.turns[turn]` exists, every message in it is pushed back to the **requesting** session's own buffer (not the opponent's); the client receives them on its next long-poll. Used to recover from missed messages within a turn.

---

### Battle Move Route

  `POST services/battle/move/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `entity`|`string`|String composed of user id and enitity id, indicating the unit to be moved
  `ordinal`|`int`|Number between 0 and 2, seems to increment for each request in a single turn and reset on next turn but not sure. **To be investigated**
  `tiles`|`Array<x,y>`|An array of JSON objects, each with an x and y field indicating the path take by the unit
  `turn`|`int`|Battle turn number

  Response

  `200 OK`; `400` when a relayed field is not a plain value ([`security.md`](./security.md#what-the-server-enforces-today) → *Input shapes*)

  Pushes `BattleMoveData` to the opponent.

---

### Battle Action Route

  `POST services/battle/action/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `action`|`string`|Action name
  `entity`|`string`|String composed of user id and enitity id, indicating the unit to be moved
  `execution_id`|`int`|Per-action sequence number used by the client to disambiguate same-turn repeats of the same ability.
  `level`|`int`|The unit's stat value for this ability (`RANK`/`SP`/etc, depending on `action`).
  `ordinal`|`int`|Number between 0 and 2, seems to increment for each request in a single turn and reset on next turn but not sure. **To be investigated**
  `target_ids`|`Array<string>`|Array of entity ids targetted by the ability
  `terminator`|`Boolean`|Indicates if action ends current turn
  `tiles`|`Array<x,y>`|AoE/line footprint for abilities like Run-Through.
  `turn`|`int`|Battle turn number
  `user_id`|`int`|Always `0` in the client request; the server overwrites it from `session.account_id` before forwarding so the recipient sees the correct shooter.

  Response

  `200 OK`; `400` when a relayed field is not a plain value ([`security.md`](./security.md#what-the-server-enforces-today) → *Input shapes*)

  Pushes `BattleActionData` to the opponent.

---

### Battle Killed Route

  `POST services/battle/killed/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `entity`|`string`|Unit id indicating the killed unit
  `killedparty`|`int`|User id of the team whose unit has been killed. Arrives as a **string** in the request body; the server `Number(...)`s it before strict-equality comparison — see [the 0.2.0 endgame fixes in the changelog archive](changelog-archive/CHANGELOG-2026-H1.md).
  `killer`|`string`|Unit id of the killing unit
  `killerparty`|`int`|User id of the team whose unit has made the kill
  `ordinal`|`int`|Number between 0 and 2, seems to increment for each request in a single turn and reset on next turn but not sure. **To be investigated**
  `turn`|`int`|Battle turn number
  `user_id`|`int`|Always `0` in the client request; the server overwrites it from `session.account_id` before forwarding.

  Response

  `200 OK`; `400` when a relayed field is not a plain value ([`security.md`](./security.md#what-the-server-enforces-today) → *Input shapes*)

  **Side effects:** the killed entity is removed from `battle.aliveUnits[killedparty]`. If `aliveUnits[killedparty]` is now empty, the battle ends: `battle.winner` is **server-derived** (the side still holding units, *not* the client's `killerparty` — #19) and `endgame()` runs (fire-and-forget) — it computes kills from `aliveUnits` deltas, each side's new Elo (`calculateNewElo`), and renown via `computeRenownAwards()` (additive WIN/KILLS/UNDERDOG/EXPERT/STREAK bonuses — **not** the flat `20 + kills × 3`, which is now only the `BSF_RENOWN_LEGACY_FORMULA` rollback), persists the ranking/`battle`/roster rows, then pushes `BattleFinishedData` + `RenownMessage` to **both** sessions. See [`battle-simulation.md`](./battle-simulation.md). Otherwise just `BattleKilledData` is pushed to the opponent.


--- 

### Battle Exit Route

  `POST services/battle/exit/{session_key}`

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle id for players current battle
  `entity`|`string`|String composed of user id and enitity id. Always set to `NULL` on battle exit
  `ordinal`|`int`|Number between 0 and 2, seems to increment for each request in a single turn and reset on next turn. Think it's always set to 0 for battle exit but not sure. **To be investigated** 
  `turn`|`int`|Battle turn number. Set to 0 on battle exit
  `user_id`|`int`|Always `0` in the client request; the server overwrites it from `session.account_id` before forwarding.

  Response

```json
{ "status": "success", "battle_id": "<battle_id>" }
```

  The player's entry is removed from `battle.parties`. If both players have exited, the battle is removed from the battle map.

  **Surrender path:** if `/battle/exit` is called while `battle.winner` is still `null`, the server delegates to the shared `finalizeSurrender()` helper (see [Battle Surrender Route](#battle-surrender-route)) which declares the opponent the winner, pushes `BattleSurrenderData` to the winner, and runs `endgame()`. Both players receive `BattleFinishedData` and renown. This route and `/battle/surrender` are the only two battle routes allowed to succeed after the opponent has disconnected.

  The 2013 server did not do this: to it, `/exit` meant the player had left, not given up ([`audits/2026-12-original-rules-battle.md`](audits/2026-12-original-rules-battle.md)).

---

### Battle Surrender Route

  `POST services/battle/surrender/{session_key}`

  Called by the client's `BattleTxnSurrenderSend` when a player surrenders mid-battle (per `engine/battle/fsm/txn/BattleTxnSurrenderSend.as`).

  Request

  Key|Value|Description
  ---|---|---|
  `battle_id`|`string`|Battle ID for the player's current battle.
  `turn`|`int`|Current battle turn. **Accepted but ignored server-side** — the server doesn't track per-battle turn numbers; the client uses `turn` only for its own retry de-duplication.

  Response

  `200 OK`

  **Effects:**
  - Calls the shared `finalizeSurrender()` helper. Bails out (no-op) if `battle.endgameStarted === true` already, or if no opponent is present.
  - Sets `battle.endgameStarted = true` and `battle.winner = opponent.account_id`.
  - Pushes a `BattleSurrenderData` message to the opponent **first** (with `user_id` = the surrendering player's `account_id`). This is required so the opponent's client transitions to `BattleStateFinish` per `BattleFsm.as:273-289` — without it, the subsequent `BattleFinishedData` is dropped because the winner is still in a turn-state.
  - Calls `endgame()` which writes renown and the battle-result row to SQLite, then pushes `RenownMessage` + `BattleFinishedData` to both sessions.
  - Does **not** delete the player's entry from `battle.parties` and does **not** clear `session.battle_id`. The client follows up with its own `/battle/exit` call (per `BattleStateSurrender.as` flow); both routes share the same `finalizeSurrender()` helper so the second call is a no-op via the `endgameStarted` guard.

---

## Chat Endpoint

### Send Chat Message

  `POST services/chat/{room}/{session_key}`

  `room` is `global` for the town chat, the `battle_id` string for in-battle chat, or `lobby_` followed by the lobby's number for the friend lobby's chat (`game/cfg/Lobby.as`).

  Request body is **plaintext** (not JSON) — the raw chat message string. A line longer than **140 characters**, the game's own input limit (`CHAT_MAX_CHARS`), or a body that is not text, is dropped. Markup is removed (plain text only; the rule is `stripMarkup` in `src/util/playerText.ts`), and a line left empty is dropped too. Each drop is logged without the line.

  Response

  `200 OK`, whether the line was delivered or dropped: the game re-sends a refused line every second.

  Pushes a `ChatMessage` object to every signed-in player for `global`, and to both players of the sender's battle when the room is the sender's own `battle_id`; recipients receive it on their next `GET services/game/{session_key}` long-poll. A line for any other room reaches nobody, so a friend lobby's line does not reach the lobby today (#249), nor a battle opponent. The message's `user` is the sender's **player number** (`account_id`), as the game expects, not their Steam number.

---

## Lobby Endpoints

The Flash client makes eight distinct calls into `/services/lobby/*` for squad creation, party invites, and the "Challenge a Friend" private-match flow. All eight keep real state and deliver real invitations.

**Until 2026-08-27 none of them could be reached from inside the game.** The only way to invite anyone is to pick a name off the "Challenge a Friend" screen, and the server had never sent a friends list, so that screen was permanently blank (#91). It now sends one, and the invite flow has been walked end to end by two players.

**The battle at the end of it works as of 2026-08-27 (#205).** Readying up posts `/services/vs/start` with `vs_type: "FRIEND"` plus `forcematch` (the chosen opponent) and `scene` (the chosen map), and all three are now read. Two players have invited each other, readied up, fought and finished, in the running game.

**What a friend match is worth was decided, not inherited.** It moves both players' rating and win/loss record exactly like a quick match, and **pays no renown and no unit kill credit at all**. The original server withheld all three; we kept only the last. The consequence, accepted knowingly, is that two players can trade wins to climb the leaderboard at no cost.

*Measured at the end of one such battle: renown `+0` to both with an empty award breakdown, no unit kill credit, and both ratings and win/loss records written to ladder 0 (`937 -> 956` and `1023 -> 1004`, `battle_type = FRIEND`, `friend_battles` still 0). The **winner's** empty breakdown is the part that proves it — an ordinary winner is given the WIN award unconditionally, so an empty one can only mean the battle was friendly. A loser's can be empty in an ordinary battle too, and proves nothing on its own.*

### How the lobby behaves

`src/services/lobby.ts` ports the 8 endpoints from `tbs/srv/web/svc/lobby/LobbySvc.java` (`invite`, `uninvite`, `exit`, `join`, `decline`, `options`, `ready`, `unready`). Lobby state is in-memory only — a `Map<lobby_id, Lobby>` at module scope. That is fine: a lobby is a waiting room two players use for a few minutes, and nothing of value is lost if it disappears when the server restarts. The original Java kept them in the database instead, but what travels over the wire is identical either way.

**Key invariants ported from `LobbySystem.java`:**

- **`lobby_id` equals the owner's 32-bit `account_id`.** The client picks the inviter's own `account_id` as the lobby id (`doJoin(config, data.lobby_id, data.lobby_id)`); we keep the convention.
- **1 invitee per lobby.** Java enforced the same cap. We keep it so that supporting two-against-two stays a separate, deliberate change rather than something that happens by accident.
- **`uninvite` does NOT push to the kicked invitee.** Java pushes after the removal (`removeInvite()` then `sendRabbit()`), so by the time the fan-out runs the invitee is already gone from `lobby_invite` and only the owner sees the event. We match this verbatim — a quirk we chose to keep, not a bug.
- **Readying up does not start the battle.** The lobby is only a waiting room; once both people are ready the game asks for the match separately, through the ordinary queue.

**Deliberate divergences from Java for safety** (don't "fix" these by porting the Java behavior; tests assert each one):

- **`/join` returns `409`** when the lobby is gone and **`403`** when the caller was not invited. Java checked neither: it set the caller's stored lobby to whatever number arrived, and sent the join notice and the caller's party to that lobby's owner and guests. **Both numbers matter — they are not cosmetic:** `404` is the only refusal *in the 400s* that the game re-sends for ever with no attempt cap (it also re-sends on a network failure and on any `5xx`, which is why neither of those may answer a permanent "no" either), all 8 lobby routes opt into re-sending, and only a session-expiry or maintenance reply can abandon one — so answering `404` left any client that sent a join against a room that had already gone asking for the life of the process. The trigger is the owner leaving or their session being reaped, **not** a server restart (a restart clears the sessions too, so the gate in `app.ts` answers `401` before `LobbyRouter` is reached). Don't "fix" this back to Java's behaviour, and don't collapse either code to `404`. See [`client-contract.md`](./client-contract.md) → R23.
- **`/invite` returns 403** when the body's `lobby_id` is not the caller's own `account_id`. Java accepted any `lobby_id` from the body, which lets a hostile client create a phantom lobby in someone else's namespace (the 1-invitee cap only fires once an invitee already exists, not at lobby creation).
- **`/invite` returns 400** when the caller invites themselves. Without this refusal our lobby code would overwrite the owner's `members` entry with the invitee shape (`joined: false, ready: false`). (Java has no such entry; there, a self-invite filled the lobby's one guest place.)
- **`/options` returns 403** when the caller has not **joined that lobby** — an invited player who has not accepted is refused too (#224). It also clears every member's ready mark. Java accepted `/options` from any session at all, which lets a hostile client rewrite `display_name`/`scene`/`timer`/`msg` in a room they have nothing to do with. Narrowed from owner-only in #213: both players' screens carry the map and turn-length buttons, so refusing the invited player threw their clicks away while their own screen applied them anyway. The game already handles the rest — an incoming `OPTIONS` message replaces its copy wholesale and clears its own ready toggle — so the last person to click decides and both screens follow. A turn length other than `0`, `30`, `45` or `60` is ignored here and in `/invite`, and the lobby keeps the one it has (a new lobby starts on `30`), because both players' games send it back when the match starts (#222).
- **`/invite` names the lobby after its owner**, whatever `display_name` the request carries, and `/invite` and `/options` keep `msg` to plain text (`stripMarkup`), as `/options` does `display_name`.

**Wire format:** the AS3 client sends every lobby request with `Content-Type: text/plain` (because `HttpRequest.as:67-69` stamps that on any String body, and every `LobbyTxn` passes a String — either `arg.toString()` or `JSON.stringify(options)`). `lobby.ts` therefore wires `LobbyRouter.use(express.text({ type: "text/plain" }))` and a small `readBody(req)` helper that `JSON.parse`s the raw string in handlers. Do NOT remove either piece — global `express.json()` will leave `req.body` undefined for these requests and every route will 400.

**Push events** carry a `class` field (`tbs.srv.data.LobbyData` / `LobbyOptionsData` / `LobbyPartyData`) that the client's long-poll dispatcher reads to choose the right handler — same pattern as `BattleCreateData` and friends. The three constants live in `src/const.ts` as `ServerClasses.LOBBY_*`.

**Session lifecycle:** `exitAllLobbies(account_id, display_name)` is called from `reapStaleSessions` and `endSession` (`auth.ts`); `endSession` runs on `/auth/logout` and on the page `/account/computers`. It TERMINATES any lobby the user owns (pushes `TERMINATED` to everyone, deletes the lobby) and EXITs any lobby the user was invited to. Without this hook, a ghost owner whose session expired would leave the invitee's UI showing them forever. The reaper, `endSession` and a second sign-in that replaces a session also finish any battle the player is in, as their surrender, so the opponent is told they won (#224).

> **The per-route detail below is still out of date** — it predates the real implementation and gives `200 OK` as the only outcome of every route, which is wrong for several of them. Rewriting it is tracked as **#183**; only the prose above it has been brought up to date, to avoid mixing two subjects in one change.

### LobbyTxn

  `POST services/lobby/{action}/{session_key}`

  Where `{action}` is one of `uninvite`, `join`, `decline`, `exit`, `ready`, `unready` (verified from `game/cfg/Lobby.as`).

  Request body: an integer (lobby ID or user ID, depending on action) sent as a plaintext string.

  Response: `200 OK` empty body.

### LobbyOptionsTxn

  `POST services/lobby/options/{session_key}`

  Request body: `LobbyOptionsData` JSON (per `tbs/srv/data/LobbyOptionsData.as`).

  Response: `200 OK` empty body.

### LobbyInviteTxn

  `POST services/lobby/invite/{session_key}`

  Request body: `LobbyOptionsData` JSON.

  Response: `200 OK` empty body.

---

## Discord sign-in (hand-off) Endpoints

Signing in through Discord when Steam is not available (#251). The game and the browser each do half,
joined by a **hand-off** — a waiting sign-in held in the server's memory for 5 minutes. A hand-off has a
short **code** (`ABCD-2345`) that the game and the web page both show, so the player can check they
match, and a long secret **key** that only the game holds. All of these are outside `/services`, so
they need no session key. Every limit below is counted per address and skipped under `NODE_ENV=test`.

The whole sequence, step by step:

1. The game asks for a hand-off.
2. The game shows the code and opens the page in the browser.
3. The player checks the code and presses Continue.
4. Discord's own page asks the player to Authorize.
5. Discord sends the browser back to us; the page says "go back to the game".
6. Meanwhile the game keeps asking "done yet?" until the answer is "ready".
7. The game signs in through the ordinary sign-in route, with the key as its password.

Code: `src/services/auth/discord.ts` (the routes), `src/services/auth/discordHandoff.ts` (the waiting
sign-ins), `src/services/auth/auth.ts` → the sign-in route's Discord branch. What the game has to do is
in [`client-contract.md`](./client-contract.md) → *Signing in through Discord*.

  ### Ask for a hand-off (the game)

  `POST /login/discord/handoff` with the JSON body `{}` (AIR sends a POST with no body as a GET), or
  `{"remember": true}` from a game that can keep a token (#397): the page then offers a box to tick

  `200 {code, key, url, expires_in}` — `url` is the page to open (this server's address, taken from
  `DISCORD_REDIRECT_URI`, plus `/login/discord/?code=…`); `expires_in` is `300` seconds. `429` past
  10 a minute, or once 10,000 hand-offs are waiting.

  ### Has it finished? (the game)

  `POST /login/discord/handoff/poll` body `{key}`

  `200` for a JSON object body (a `404` or `5xx` would make the game re-send forever, [`client-contract.md`](./client-contract.md) → R10):
  `{status:"pending"}` · `{status:"ready"}` · `{status:"failed", message}` (Discord step refused for
  good, e.g. #375) · `{status:"expired", message}` (unknown, used or older than 5 minutes). `429` past 300
  a minute from one address. Send the body as JSON with `Content-Type: application/json`: sent any
  other way, the key is not read and the answer is `expired`. The key goes in the body, never the address. No reply here carries a secret.

  ### The page the game opens (browser)

  `GET /login/discord/?code=…`

  HTML: the code, large, and "Is this the code shown in your game?" with a **Continue** button. When the
  game asked to be remembered, also an unticked box, "Remember the computer the game is running on" (#397). Sets a
  `__Host-bsf_confirm` cookie that the button must echo. `410` page for an unknown or expired code. Works again
  and again while the hand-off waits, so the game's Retry can reopen it. Never framed by another site
  (`X-Frame-Options: DENY`). 10 a minute, shared with `/start`,
  `POST /account/delete/discord` and `POST /account/computers/discord`.
  `429` page once 10,000 Continue values are waiting (#385).

  ### Continue (browser)

  `POST /login/discord/start` (form: `code`, `confirm`, and `remember=yes` when the box was ticked)

  `303` to Discord's Authorize page, always with `prompt=consent`. `400` page when the `confirm` value
  does not match the cookie (a press another site forged), was not handed out for this code, is used
  or over 5 minutes old, or when the cookie comes twice (#385); each value works once, so a refused
  press needs the page reopened. `410` for an expired code, `429` once
  10,000 Discord states are waiting (#301).

  ### Back from Discord (browser)

  `GET /login/discord/oauth-callback`

  Checks the state against its cookie (#54), asks Discord who the player is, then shows a plain page:
  **200** "Signed in as *name*" and the hand-off becomes `ready`; **400** the player said no at Discord
  (hand-off still waiting, so Retry works); **502** Discord could not be reached (still waiting); **400**
  the id is unusable or already held by a Steam player (#375) — the hand-off becomes `failed` and the
  game is told the same message; **410** no valid state. The account itself is saved only at
  sign-in; this step stores the player's number if they have none yet (#140).

  The delete page (*Account delete page* below) uses this same return address, so Discord's settings
  need no second one. A state started there is marked for deleting: the step then shows the delete
  page's confirm step instead, stores no number, logs no id, and its failure pages say "start again"
  with a link instead of "go back to the game". The *Remembered computers page* below does the same,
  with a mark of its own.

  When the game asked to be remembered, the "Signed in" page also links `/account/computers` (#397).

  ### Sign in with the key

  `POST /services/auth/login/11` with `password: "discord:<key>"` — see *Login* above. The Discord
  branch runs first, before anything looks at `steam_id`. The key works once. `200` the same reply as
  a Steam sign-in, with the player's stored number (#140), and the same message of the day and player
  numbers afterwards. Refusals are plain text for the game to show: `401` not finished yet, `401` expired
  or already used, `400` the Discord step failed or the id is held by a Steam player (#375, checked
  again here, before any session is made).

### Remembering a computer

Built on the server in Wave 1 of #397; no released game asks for it yet
([the plan](../misc/Plan-Remember-Device.md)). When the box was ticked, the reply to *Sign in with the
key* also carries `remember_token`. If storing the computer fails, the player is signed in without one.

  `POST /services/auth/login/11` with `password: "discord-remembered:<token>"`

  Signs in without the browser and without asking Discord anything. `200` the same reply as above with
  a **new** `remember_token`, which replaces the one sent. The player keeps their stored name; any
  `steam_id` or `display_name` sent is ignored. The token just used keeps working until a request
  arrives with the new session key, so a lost reply locks nobody out.

  Every refusal is `401` with one plain sentence, comes before any session is touched, and creates no
  account or player number: the token is badly shaped, unknown or already replaced; the computer has
  gone unused for more than 90 days; the account was deleted; or the id is held by a Steam player.
  Whenever the computer is one we know, a refusal also forgets it. `500` when the database fails: the
  same token can be sent again. `429` past the sign-in cap, as for every sign-in.

  `POST /login/discord/forget` with the JSON body `{token}`

  Forgets that one computer, whether the token is the current one or an older one. `200 {}`
  whether or not we knew the computer, so repeating it is safe; `409` when the database fails; `429` past
  10 a minute. It does not sign the player out.

  A player has at most 10 remembered computers; one more, and the one unused for longest is forgotten.
  Each tick of the box adds one, on a computer already remembered too. To forget them all, see
  *Remembered computers page* below.
  Storage: [`database-schema.md` → `remembered_computer`](./database-schema.md#remembered_computer).

---

## Account delete page

Where a player deletes their own account (#412). The player proves the account is theirs by signing in
with Steam or Discord in the browser, not with a game session, so these sit outside `/services`. A Steam
proof only reaches a Steam account and a Discord proof only a Discord account. Nothing here creates a
row, and nothing logs a Steam or Discord id. The answers are plain HTML pages from `sendPage`
(`src/services/webPage.ts`), except past a cap, which answers `429` with a short JSON message. The caps
are per address: 30 a minute for the page, 10 each for the Steam start, the Steam return and Delete.
The Discord start shares the game's cap (`discordStartLimiter`), and the Discord return has none. All
are skipped under `NODE_ENV=test`.

Cookies, here and on the Discord pages above, are `HttpOnly; Secure; SameSite=Lax; Path=/` (`Lax`,
because `Strict` would be dropped on the way back from Steam), with names starting `__Host-`, which
browsers accept only over https or, in Chrome, Edge and Firefox, on `localhost` (#438). A cookie sent
twice counts as missing. There is no browser session: proving an account gives a one-time **pass**,
held in memory for 5 minutes, which the confirm form must carry both as a field and as the
`__Host-bsf_delete_pass` cookie.

Code: `src/services/accountDelete.ts` (the routes), `src/services/auth/steamOpenId.ts` (Steam's browser
sign-in), `src/db/accountLookup.ts` (the read-only lookup), `src/services/accountErasure.ts` (the erase).

  ### The page

  `GET /account/delete`

  What deleting does, a warning to close the game first, and two buttons, **Sign in with Steam** and
  **Sign in with Discord**, both carrying the value of the `__Host-bsf_delete_form` cookie. `429` page
  once 10,000 of those values are waiting. Players who cannot prove an account here are sent to GitHub
  issues or the community Discord, never to email.

  ### Start a sign-in

  `POST /account/delete/steam` (form: `form`) and `POST /account/delete/discord` (form: `form`)

  `400` page when `form` does not match the cookie, was not handed out by the page, is used or over 5
  minutes old; each value works once, so a second press needs the page reopened (#438). Steam: `303` to
  Steam's sign-in page, with a return address and realm built from `DISCORD_REDIRECT_URI`'s origin
  (never from the request) carrying a one-time `state`, also set as the `__Host-bsf_delete_state`
  cookie. Discord: `303` to Discord exactly as *Continue* above, with the same state cookie. `429` once
  10,000 sign-ins of that kind are waiting.

  ### Back from Steam

  `GET /account/delete/steam-return?state=…&openid.…`

  The state must match its cookie and be unused and under 5 minutes old, else `410`; it is used up
  before Steam is asked. Then every `openid.*` field must be text, the reply must name Steam's own
  address, our exact return address, the same account in `claimed_id` and `identity` in the shape
  `https://steamcommunity.com/openid/id/<17 digits>`, and Steam's signature must cover those fields.
  The reply is then posted back, as `check_authentication`, to Steam's fixed address (never one the
  reply names), with a 5-second limit and no redirects; only an `is_valid:true` line counts. `400`
  refused, `502` Steam unreachable. On success, the confirm step below.

  ### Confirm step (after either sign-in)

  The lookup reads the player's stored number. **404** no account for that id. **409** the id is filed
  under the other route (an early Discord id, before August 2015, filed under Steam): sent to GitHub
  or the Discord. **429** 10,000 passes are waiting. **500** the lookup failed (the log says only that
  it failed). **200** the account's name (or its player number when it has no account row), a tick box
  and the Delete button; sets `__Host-bsf_delete_pass`.

  ### Delete

  `POST /account/delete/confirm` (form: `pass`, `understood=yes`)

  `400` when `pass` does not match the cookie; `410` for an unknown or expired pass, or one
  used up without deleting anything; `400` with
  the confirm page again when the box is not ticked; `409` with the confirm page again while the
  player is signed in to the game (the pass stays good, so they can close the game and press again; a
  Discord player also gets a link to `/account/computers`, which signs the game out);
  `500` when the erase failed and undid itself (the log says only that it failed); `404` nothing left
  to delete; `200` deleted. A pass that did delete an account still answers `200`, saying so, for
  about 5 minutes and deletes nothing more, because a double-click sends the form twice and the browser
  shows the second answer (#494).

---

## Remembered computers page

Where a Discord player forgets every computer they asked us to remember, and is signed out of the game
(#397). Discord only: nothing is ever remembered for a Steam sign-in. It is built like the account
delete page above: button values and a one-time pass, each both a form field and a `__Host-` cookie and
good for 5 minutes, and HTML answers. Its own caps are 30 a minute for the page and 10 for the button
that forgets; the Discord start shares the game's cap. Nothing here creates a row or logs a Discord id.
Code: `src/services/accountComputers.ts`.

  `GET /account/computers`

  What the page does, and **Sign in with Discord**; sets `__Host-bsf_computers_form`. `429` page once
  10,000 of those values are waiting.

  `POST /account/computers/discord` (form: `form`)

  `303` to Discord. `400` when `form` does not match the cookie, was not handed out by the page, is used
  or over 5 minutes old. `429` once 10,000 Discord sign-ins are waiting.

  Back from Discord, the list: **200** when each remembered sign-in was added and last used, with one
  button; sets `__Host-bsf_computers_pass`. It gives dates and no count, because one computer can be in
  the list more than once. The button is there with an empty list too, because it also signs the game
  out. **404** no account for that id, or the id is filed under Steam. **429** 10,000 passes are
  waiting. **500** the lookup failed.

  `POST /account/computers/forget` (form: `pass`)

  Deletes every `remembered_computer` row of that player, drops any Discord sign-in the browser has
  finished and the game has not picked up yet, and ends the player's game session exactly as
  `/services/auth/logout` does: a battle in progress ends as their surrender and the opponent is told
  they won. The game's next request gets `401`. `400` when `pass` does not match the cookie; `410` for an
  unknown or expired pass; `500` when a step failed (the pass stays good, and pressing again is safe);
  `200` done. A second press with the same pass also answers `200` for about 5 minutes and does nothing
  more, as on the delete page (#494).

---

## Health & Debug Endpoints

  ### Health Check

  `GET /health`

  Liveness check used by Caddy / Docker. Returns `200 OK`. Bypasses session-key middleware.

  ### Privacy policy

  `GET /privacy`

  The privacy policy as a web page, for anyone, signed in or not (#377). The text is `data/privacy-policy.html`, read once at start-up; `503` with a short page if that file could not be read. Every other page the server shows in a browser links it at the bottom. Outside the session gate, and pinned in `test/protocol/session-required.test.ts`.

  ### Official download page

  `GET /download`

  The official place to get the Windows installer, for anyone, signed in or not (#465). It shows the setup file's name, version and SHA-256 fingerprint, how to check the fingerprint, and the warning Windows shows. The installer is linked on the BSF-Client releases page and never sent from here. The details are in `src/installerRelease.ts`: while that holds `null`, or anything that fails its checks (which also writes a `[DOWNLOAD-PAGE]` line to the log), the page says the installer is not out. The rest of the text is `data/download-page.html`, read once at start-up; `503` with a short page if that file could not be read. Outside the session gate, and pinned in `test/protocol/session-required.test.ts`. Not related to `/services/download`, which no request can reach (#308).

  ### Newest setup file version

  `GET /download/version`

  The version of the newest setup file as plain text, such as `1.13.0`, or an empty text when no setup file is out or its details fail the download page's checks. Status `200`, `Cache-Control: no-store`, no session needed. The number is the one in `src/installerRelease.ts`, so it changes with the download page. It still answers when `data/download-page.html` could not be read. Meant for our version of the game to ask at launch (BSF-Client #139). Outside the session gate, and pinned in `test/protocol/session-required.test.ts`.

  ### Debug: Party Limit

  `GET /debug/party-limit`

  Dev-only — gated by `process.env.NODE_ENV !== "production"`. Returns or sets the maximum party size for testing.

---

**Quick reference table**:

| Route | Method | Transport |
|---|---|---|
| `services/auth/login/11` | POST | Direct |
| `services/auth/logout/{key}` | POST | Direct |
| `services/account/info/{key}` | GET | Direct |
| `services/account/tutorial/{key}` | POST | Direct |
| `services/roster/party/arrange/{key}` | POST | Direct |
| `services/roster/parties/{key}` | GET | Direct |
| `services/roster/parties/save/{key}` | POST | Direct |
| `services/roster/parties/delete/{key}` | POST | Direct |
| `services/roster/unit/retire/{key}` | POST | Direct |
| `services/game/{key}` | GET | Long-poll itself |
| `services/game/leaderboards/{key}` | POST | Direct |
| `services/game/location/{key}` | POST | Direct + Long-poll target → every other player |
| `services/vs/start/{key}` | POST | Direct + Long-poll target on match |
| `services/vs/cancel/{key}` | POST | Direct |
| `services/chat/{room}/{key}` | POST | Long-poll target → room members |
| `services/battle/ready/{key}` | POST | Long-poll target → opponent |
| `services/battle/deploy/{key}` | POST | Long-poll target → opponent |
| `services/battle/sync/{key}` | POST | Long-poll target → opponent |
| `services/battle/query/{key}` | POST | Long-poll target → self |
| `services/battle/move/{key}` | POST | Long-poll target → opponent |
| `services/battle/action/{key}` | POST | Long-poll target → opponent |
| `services/battle/killed/{key}` | POST | Long-poll target → opponent (+ both on last kill) |
| `services/battle/exit/{key}` | POST | Direct |
| `/login/discord/handoff` | POST | Direct (the game) |
| `/login/discord/handoff/poll` | POST | Direct (the game; `200` for a JSON object body, `429` past the cap) |
| `/login/discord/forget` | POST | Direct (the game; `200`, `409` when the database fails, `429` past the cap) |
| `/login/discord/` | GET | Direct (browser page) |
| `/login/discord/start` | POST | Direct (browser; `303` to Discord) |
| `/login/discord/oauth-callback` | GET | Direct (browser page) |
| `/account/delete` | GET | Direct (browser page) |
| `/account/delete/steam` | POST | Direct (browser; `303` to Steam) |
| `/account/delete/discord` | POST | Direct (browser; `303` to Discord) |
| `/account/delete/steam-return` | GET | Direct (browser page) |
| `/account/delete/confirm` | POST | Direct (browser page) |
| `/account/computers` | GET | Direct (browser page) |
| `/account/computers/discord` | POST | Direct (browser; `303` to Discord) |
| `/account/computers/forget` | POST | Direct (browser page) |
| `/privacy` | GET | Direct (browser page) |
| `/download` | GET | Direct (browser page) |
| `/download/version` | GET | Direct (the game; plain text) |
| `/health` | GET | Direct |
| `/debug/party-limit` | GET | Direct (dev only) |

---

*Last updated: 2026-12-27*
