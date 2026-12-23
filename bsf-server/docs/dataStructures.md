# Data Structures

There are soooo many different data structures, so this will be WIP for a long long time.
This is how the data is structured when sent between the client and server, although the internal client and server representation can be different. You can get an idea of how the server structures the data by reading the game's own source, which you can recover from your copy of the game — see [`extracting-the-game-client-source.md`](./extracting-the-game-client-source.md)

> **The same data seen from the client.** What the game client *does* with these shapes once it receives them — how a unit definition, its class template, and the loader that pairs them fit together — is in `bsf-client/docs/data-model.md` ([local](../../bsf-client/docs/data-model.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/data-model.md)). That doc cites this one for the wire shapes; this is the return trip.

---
## `party`:
 - `ids`: `Array<string>` An array of strings containing battle unit ids.

 The server caps a party at 6 units and rejects unknown IDs (must exist in the player's roster) — see `POST /roster/party/arrange` in `src/services/roster.ts`.

 e.g.
 ```JSON
 "party": {
    "ids": [
        "raider_start_0",
        "thrasher_start_0",
        "archer_start_0",
        "shieldbanger_start_0",
        "warrior_exp_0",
        "archer_start_1"
    ]
}
```
---
## `tiles`
An array of JSON objects, each with an x and y field denoting a units position on the board
- `class`: `tbs.srv.battle.data.Tile` Indicates data type
- `x`: `int` indicates units x position on board
- `y`: `int` indicates units y position on board

---
## `PurchasableUnitData`:
- `class`: `tbs.srv.data.PurchasableUnitsData` Indicates Data Type
- `id`: `string` Really not sure here. In my sample data it's always `global`, so maybe it indicates the availability of the units? i.e. global means available to all players? **To be investigated**
- `units`:  `Array<JSON>` Array of PurchasableUnit JSON objects
  - `class`: `tbs.srv.data.PurchasableUnitData` Indicates Data Type
  - `cost`: `int` Unit purchase cost in renwon
  - `def`: `JSON` EntityDef JSON object describing the unit [see EnitityDef](#entitydef)
  - `limit`: `int` `0` on every unit. Nothing on this server reads it when a unit is hired.

e.g.
```JSON
"purchasable_units": {
    "class": "tbs.srv.data.PurchasableUnitsData",
    "units": [{
        "class": "tbs.srv.data.PurchasableUnitData",
        "def": {
            "class": "tbs.srv.data.EntityDef",
            "id": "archer",
            "entityClass": "archer",
            "autoLevel": 1.0,
            "stats": [
                ...
            ],
            "start_date": 0,
            "appearance_acquires": 0,
            "appearance_index": 0
        },
        "limit": 0,
        "cost": 10
    },
    ...
    ],
    "id": "global"
}
```
---
## `EntityDef`:
- `class`: `tbs.srv.data.EntityDef` Indicates data type
- `id`: `thrasher_start_0` The id of the unit
- `entityClass`: `thrasher` The class/type of unit
- `name`: `string` Display name of the unit (e.g. `Thales`). **Required** — the client silently renders a blank unit if `name` is absent. Verified against `data/game_captures/extracted/raw/0058_s.txt`. See [Development.md → Key Gotchas](./Development.md#key-gotchas-for-new-developers).
- `stats`: `Array<JSON>` Array of stat types defining the units stats
    - `class`: `tbs.srv.data.Stat`Indicates data type
    - `stat`: `string `String indicating the stat category the value corresponds to. One of [`RANK`, `RANGE`, `EXERTION`, `ABILITY_0`, `WILLPOWER`, `MOVEMENT`, `ARMOR_BREAK`, `STRENGTH`, `ARMOR`]
      - `KILLS` and `BATTLES` also appear in capture `0058_s.txt`; recommend extending the list. The server raises both when a battle ends (#99, #416): the terms are in [`battle-simulation.md`](./battle-simulation.md#what-the-server-enforces-vs-defers). A unit with no `BATTLES` entry counts from 0.
      - **`RANK` is stored one above the number players see.** The game shows a unit's *power*, which it works out as `RANK` minus 1, so a new Archer is stored at 1 and shown as 0, and a fully promoted unit is stored at 4 and shown as 3. The unit's details page labels the shown number "Rank"; the players who reported #388 called it the unit's level. Promotion prices and the kills a promotion needs are both looked up by the stored number. `[source: decompiled client, Stats.as → GetTotalPower; GuiCharacterIconSlot.as → powerText; GuiPgDetails.as → populateCharacterElements; 2013 server, EntityDef.java → getPower]`
      - **`RANGE` is not how far a unit can hit.** Each attack and special move carries its own reach in its own file: an ordinary melee attack reaches 1 tile, and the Strongarm's Battering Ram is used from 1 tile away and pushes its target 1 to 4 tiles. The game's code never reads a unit's `RANGE` number by name. It only keeps the number inside the class's range when it loads the unit, and logs an error when it had to move it. `[source: the game's ability files abl_melee_str and abl_batteringram (rangeMin, rangeMax, minResultDistance, maxResultDistance); decompiled client, EntityDef.as → clampStats; StatType.RANGE appears only where it is declared]`
    - `value`: `int` The value of the given stat
- `start_date`: `int` In the original, the time the unit joined the roster, in milliseconds; the game's "Days in service" counts from it. This server never sets it: a hired unit keeps the template's `0` and a starting unit keeps a fixed 2015 date (#332).
- `appearance_index`: `int` Which colour this unit is currently wearing. `0` is the default; the twelve colourable classes also have `1` and `2`, and every other class has only `0`.
- `appearance_acquires`: `int` The set of colours this unit has **already unlocked**, packed one bit per colour (`1 << appearance_index`). It is why a colour is only ever paid for once: the game checks this before it checks anything else, so a colour already in the set is free forever after. Confirmed on the wire by capture `data/game_captures/extracted/raw/0058_s.txt`, which carries `"appearance_acquires": 2` with `"appearance_index": 1` — bit 1 set, colour 1 worn.

> **Two checks, pointing opposite ways — do not collapse them into one rule.** Each colour in the game's own class data can carry an *unlock* id and an *acquire* id, and the game asks whether the player holds them. A **missing unlock id means available**; a **missing acquire id means charged**. So "grant the id and the colour is free" needs the *acquire* id in particular. In the shipped data the default colour carries neither id, the second carries only an acquire id, and the third carries both — so granting the one id per class covers the second and third alike — but the general statement is false, and reasoning from it will produce the wrong price. Which ids we grant is [`../src/const.ts`](../src/const.ts) → `UNIVERSAL_UNLOCK_IDS`; the shape they travel in is [`UnlockData`](#unlockdata) below.

e.g.
```JSON

"defs": [{
    "class": "tbs.srv.data.EntityDef",
    "id": "thrasher_start_0",
    "entityClass": "thrasher",
    "stats": [
        {
            "class": "tbs.srv.data.Stat",
            "stat": "RANK",
            "value": 2
        },
        {
            "class": "tbs.srv.data.Stat",
            "stat": "RANGE",
            "value": 1
        },
        ...
    ]}
]
```

## `BattlePartyData`:
- `class`: `tbs.srv.battle.data.BattlePartyData` Indicates data type
- `user`: `int` User id for the relevant party
  - This is the **32-bit `account_id`**, not the 64-bit Steam ID. Both clients must agree on this value or the DJB hash diverges at turn 0. See [ARCHITECTURE.md → Key Design Decisions](./ARCHITECTURE.md#key-design-decisions).
- `team`: `string` String of the user id. I think the functionality for the team name was never fully implemented and so this field is unused.
- `display_name`: `string` String indicating the users display name
- `defs` : `Array<EntityDef>` An array of [EntityDefs](#entitydef), defining the parties units
  - The `stats` inside these defs are **what both players fight with** (measured 2026-08-21) — editing one here silently changes the battle for both sides, so they must be the roster's own numbers. Full explanation in [`../.claude/rules/gotchas.md`](../.claude/rules/gotchas.md).
- `match_handle`: The match handle for the users current battle
- `party_index`: `int` I've only seen this as either 1 or 0 so I think it indicates which party is first or second to move, although I'm not 100% sure. **To be investigated**
- `elo`: `int` The users elo rating. 0 for quick play, not sure if its set for tournament play. **To be investigated**
- `power`: `int` The power level of the users party
- `session_key`: `int` Really no idea what this is since it doesnt match with the users session key in the requests. Although maybe its the session key encoded as an `int` since normally the session key is a hex string in the requests? but the number seems a little bit small. **To be investigated**
- `battle_count`: `int` The number of battles played by a user
- `timer`: `int` The time in seconds the user has per turn (Thanks Stef! 🙂).
  - The field sits on each party, but **this server always puts the same number in both**: one clock for the battle, worked out from what the two players each asked for. The lower of the two wins, except that `0` counts only when both asked for it — otherwise a stranger could take away somebody else's clock, and the server never ends a battle with no clock for slow play.
  - **This is a deliberate divergence.** The original server really does give each player their own clock (`VsWorker.java:701-703`), and the game supports it — whoever is acting, both screens count down that player's value, so two different numbers would work. We send one because two players watching different countdowns is confusing, and because one side's request should not change the other side's battle.
  - **`0` means no clock at all**, and the game honours it literally: it builds no countdown for a zero. Never substitute a default for a zero.
  - Until #213 this server emitted `30` for `parties[0]` and `45` for `parties[1]`, which was read off the reference capture (`0058_s.txt`). That was a misreading — in that capture the two players had simply asked for 30 and 45.
- `tourney_id`: `int` Tournament id; `0` for quick play. Not sure if data changes if it is a tournament.  **To be investigated**
- `vs_type`: `string` The game mode of the battle. One of [`QUICK`, `RANKED`, `TOURNEY`, `FRIEND`]

```JSON
{
  "class": "tbs.srv.battle.data.BattlePartyData",
  "user": 343275,
  "team": "343275",
  "display_name": "Stef",
  "defs": [
    {
      "class": "tbs.srv.data.EntityDef",
      ...
    }, 
    ...
  ],
  "match_handle": 1,
  "party_index": 0,
  "elo": 0,
  "power": 6,
  "session_key": 3019478832626556667,
  "battle_count": 1212,
  "timer": 30,
  "tourney_id": 0,
  "vs_type": "QUICK"
}
```

## `BattleCreateData`: 
- `class`: `tbs.srv.battle.data.BattleCreateData` Indicates data type
- `reliable_msg_id`: `string` String formated as `{battle_id}_create` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` always seems to be null for BattleCreateData **To be investigated**
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` Always 0 for BattleCreateData
- `battle_id`: `string` Unique battle id. Formatted as a hexadecimal string, split with `:` after 11 and 16 bytes (not sure if this matter though).  **To be investigated**
  - This server generates the id as 80 random bits; the `:` segmentation appears to be cosmetic — clients accept it as an opaque string.
- `parties`: `Array<BattlePartyData>` An array of data describing each each party in battle. See [BattlePartyData](#battlepartydata)
- `scene`: `string` The map the battle is fought on. **Corrected 2026-08-27** — an earlier note here said the server always emits `"greathall"`; it has not for a long time. The server picks at random from the five maps it has watched load in the running game (`BATTLE_SCENES` in `src/services/battle/Battle.ts`), except for a friend match, where it uses the map chosen in the lobby if that name is one of the five. Widening the list is #200. A name the game cannot find in its own map index makes it abandon the whole battle, which is why an unrecognised one is replaced rather than passed on.
- `friendly`: `Boolean` `true` when both players arranged this battle between themselves in the friend lobby (#205) — nothing to do with Steam's friends system, which the game never reads back. It is `true` only when *both* sides asked for a friend match, so one player naming an opponent who was waiting in the open queue produces `false`. When `true` the battle pays no renown and credits no unit kills; it still moves both players' rating and win/loss record.
- `tourney_id`: `int` Tournament id; `0` for quick play. Not sure if data changes if it is a tournament.  **To be investigated**

```JSON
{
  "class": "tbs.srv.battle.data.BattleCreateData",
  "reliable_msg_id": "1840430f2a3:53ceb:47bda_create",
  "reliable_msg_target": null,
  "timestamp": 1666517627555,
  "user_id": 0,
  "battle_id": "1840430f2a3:53ceb:47bda",
  "parties":[
    {
      "class": "tbs.srv.battle.data.BattlePartyData",
      ...
    },
    ...
  ],
  "scene": "greathall",
  "friendly": false,
  "tourney_id": 0

}
```

## `BattleReadyData`
- `class`: `tbs.srv.battle.data.client.BattleReadyData` Indicates data type
- `reliable_msg_id`: `string` String formated as `{battle_id}_ready_{user_id}` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` always seems to be null for BattleReadyData **To be investigated**
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` User id of the user whose client is prepared to start battle
- `battle_id`: `string` Unique battle id. Formatted as a hexadecimal string, split with `:` after 11 and 16 bytes (not sure if this matter though).  **To be investigated**

```JSON
{
  "class":"tbs.srv.battle.data.client.BattleReadyData","reliable_msg_id":"1840430f2a3:53ceb:47bda_ready_343275",
  "reliable_msg_target":null,
  "timestamp":1666517657828,
  "user_id":343275,
  "battle_id":"1840430f2a3:53ceb:47bda"
}
```

## `BattleDeployData`
- `class`: `tbs.srv.battle.data.client.BattleDeployData`
- `reliable_msg_id`: `string` String formated as `{battle_id}_deploy_{user_id}` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` always seems to be null for BattleDeployData **To be investigated**
- `tiles`: Array of JSON objects, each with an x and y field denoting the unit position on the map (see [`tiles`](#tiles)). I assume the order of the tiles maps to the order of units in the [`party`](#party) array.
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` User id of the user whose client has deployed its units

```JSON
{
  "class": "tbs.srv.battle.data.client.BattleDeployData",
  "reliable_msg_id": "1840430f2a3:53ceb:47bda_deploy_343275",
  "reliable_msg_target": null,
  "timestamp": 1666517707879,
  "user_id": 343275,
  "battle_id": "1840430f2a3:53ceb:47bda",
  "tiles": [
    ...
  ]
}
```

## `BattleSyncData`
- `class`: `tbs.srv.battle.data.client.BattleSyncData` Indicates data type
- `reliable_msg_id`: `string` String formated as `{battle_id}_sync_{user_id}_{turn_number}` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` Not sure if this ever not null for BattleSyncData, haven't looked at it enough. **To be investigated**
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` User id of the user who has posted it's sync data
- `battle_id`: `string` Battle id for the relevant battle
- `entity`: `string` String composed of user id, some number (idk), and unit name. Indicates what units turn it currently is. **To be investigated**
  - Format is `{user_id}+{index}+{unit_id}`, where `{index}` is the unit's position in the owning party's `defs[]` array. Both clients must produce identical entity strings or the DJB hash diverges — see [gameFlow.md → Sync](./gameFlow.md#sync).
- `turn`: `int` Turn number of the battle
- `ordinal`: `int` Indicates the action number in the turn. Sync message always has ordinal 0 as it indicates the start of a new turn
- `hash`: `int` Both clients generate a hash. The server relays each side's sync message to the opponent without computing the hash itself; it compares the two only to decide whether the battle counts for its units (#416). The hash is a DJB hash on the hash string which is composed of game data. More info [here](https://github.com/Pieloaf/BSF-Custom-Server/issues/2).
- `team`: `string` String of the user id. I think the functionality for the team name was never fully implemented and so this field is unused.
- `hash_str`: `string` Seems to always be null in the sent data, but is used to generate the hash itself. See [here](https://github.com/Pieloaf/BSF-Custom-Server/issues/2#issuecomment-1321164727) for more.

```JSON
{
    "class": "tbs.srv.battle.data.client.BattleSyncData",
    "reliable_msg_id": "1840430f2a3:53ceb:47bda_sync_343275_0",
    "reliable_msg_target": null,
    "timestamp": 1666517707873,
    "user_id": 343275,
    "battle_id": "1840430f2a3:53ceb:47bda",
    "entity": "343275+0+axeman_exp_4",
    "turn": 0,
    "ordinal": 0,
    "hash": -1686485492,
    "team": "343275",
    "hash_str": null
}
```

## `BattleMoveData`
- `class`: `tbs.srv.battle.data.client.BattleMoveData` Indicates data type
- `reliable_msg_id`: `string` String formated as `{battle_id}_move_{user_id}_{turn_number}` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` Not sure if this ever not null for BattleSyncData, haven't looked at it enough. **To be investigated**
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` User id of the user who has posted it's sync data
- `battle_id`: `string` Battle id for the relevant battle
- `entity`: `string` String composed of user id, some number (idk), and unit name. Indicates what units turn it currently is.
- `turn`: `int` Turn number of the battle
- `ordinal`: `int` Indicates the action number in the turn.
- `tiles`: Array of JSON objects, each with an x and y field denoting the unit position on the map (see [`tiles`](#tiles)).

```JSON
{
    "class": "tbs.srv.battle.data.client.BattleSyncData",
    "reliable_msg_id": "1840430f2a3:53ceb:47bda_sync_343275_5",
    "reliable_msg_target": null,
    "timestamp": 1666517707873,
    "user_id": 343275,
    "battle_id": "1840430f2a3:53ceb:47bda",
    "entity": "343275+0+axeman_exp_4",
    "turn": 5,
    "ordinal": 1,
    "tiles": [
      ...
    ]
}
```

## `BattleActionData`
- `class`: `tbs.srv.battle.data.client.BattleActionData` Indicates data type
- `reliable_msg_id`: `string` String formated as `{battle_id}/{user_id}/{turn_number}` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` Not sure if this ever not null for BattleSyncData, haven't looked at it enough. **To be investigated**
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` User id of the user who has posted it's sync data
- `battle_id`: `string` Battle id for the relevant battle
- `entity`: `string` String composed of user id, some number (idk), and unit name. Indicates what units turn it currently is.
- `turn`: `int` Turn number of the battle
- `ordinal`: `int` Indicates the action number in the turn.
- `tiles`: Array of JSON objects, each with an x and y field denoting the unit position on the map, if changed (see [`tiles`](#tiles)).
- `terminator`: `boolean` Indicates if action ends the current turn.
- `action`: `string` Indicates the executed action.
- `executed_id`: `int` No idea what this is, always seems to be 0. **To be investigated**
- `level`: `int` Assuming its the level of the unit but I have no idea where that comes from . **To be investigated**
- `target_ids`: `Array<strings>` An array of entity ids that the action targets

```JSON
{
    "class": "tbs.srv.battle.data.client.BattleActionData",
    "reliable_msg_id": "1840430f2a3:53ceb:47bda/293850/23",
    "reliable_msg_target": null,
    "timestamp": 1666517707873,
    "user_id": 293850,
    "battle_id": "1840430f2a3:53ceb:47bda",
    "entity": "293850+2+archer_start_0",
    "turn": 23,
    "ordinal": 2,
    "executed_id": 0,
    "level": 1,
    "terminator": true,
    "tiles": [
      ...
    ],
    "target_ids": [
      "343275+4+archer_exp_1"
    ],
}
```

## `BattleKilledData`
- `class`: `tbs.srv.battle.data.client.BattleActionData` Indicates data type
  - Yes, this is intentional in the original protocol — `BattleKilledData` reuses the `BattleActionData` class string. The route (`/battle/killed`) is what distinguishes it.
- `reliable_msg_id`: `string` String formated as `_killed_{user_id}_{killedparty}_{entity_id}` Not exactly sure what it's used for  **To be investigated**
- `reliable_msg_target`: `string` Not sure if this ever not null for BattleSyncData, haven't looked at it enough. **To be investigated**
- `timestamp`: `int` Epoch timestamp of the message
- `user_id`: `int` User id of the user who has posted it's sync data
- `battle_id`: `string` Battle id for the relevant battle
- `entity`: `string` Entity id of the unit that has been killed
- `turn`: `int` Turn number of the battle
- `ordinal`: `int` Indicates the action number in the turn.
- `killedparty`: `int` User id of the team whose unit has been killed.
  - The client sends this as a **string** in the request body; the server `Number(...)`s it before strict-equality comparison. Skipping the cast was a 0.2.0 bug where the wrong player was always declared winner — see [the 0.2.0 endgame fixes in the changelog archive](changelog-archive/CHANGELOG-2026-H1.md).
- `killer`: `string` Entity id of the unit that made the kill.
- `killerparty`: `int` User id of the team whose unit made the kill.

```JSON
{
    "class": "tbs.srv.battle.data.client.BattleActionData",
    "reliable_msg_id": "1840430f2a3:53ceb:47bda_killed_343275_293850_archer_start_0",
    "reliable_msg_target": null,
    "timestamp": 1666517707873,
    "user_id": 343275,
    "battle_id": "1840430f2a3:53ceb:47bda",
    "entity": "293850+2+archer_start_0",
    "turn": 23,
    "ordinal": 2,
    "killedparty": 293850,
    "killer": "warrior_vet_3",
    "killerparty": 343275
}
```

## `BattleQueryData`
A **request** the client POSTs to `services/battle/query/{session_key}` to recover messages it missed within a turn (e.g. after a dropped long-poll). The server does **not** reply with a distinct `BattleQueryData` class — it re-pushes every message stored for that turn back to the **requesting** session's own buffer, delivered on its next long-poll. Java DTO: `tbs.srv.battle.data.client.BattleQueryData`. Handler: `src/services/battle/Battle.ts` (`/query` route).
- `battle_id`: `string` Battle id for the player's current battle.
- `turn`: `int` Turn number being queried. Must be `>= 0` — the server returns `400` for a missing, negative or non-numeric turn, an empty `200` if that turn slot holds no messages yet (#213), and `400` if the battle is no longer held (#164) — the game asks again 5 s after every successful answer, so a `200` there would keep it asking for ever.

```JSON
{
  "battle_id": "1840430f2a3:53ceb:47bda",
  "turn": 5
}
```
Response: `200 OK`, with the turn's stored `BattleMove`/`BattleAction`/`BattleSync` messages pushed to the caller's long-poll (each re-stamped with a fresh `timestamp`).

---

## `BattleSurrenderData`
Pushed to the **winner** (the side that did *not* surrender) the instant a player surrenders — sent **before** `BattleFinishedData` so the winner's client leaves its turn-state and transitions to the finish screen (`BattleFsm.as:273-289`). Without it the subsequent `BattleFinishedData` is dropped and the winner stays stuck on the battle screen. Produced by the shared `finalizeSurrender()` helper, reached from both `POST /battle/surrender` and `POST /battle/exit` (when the battle hasn't finished yet). Delivered on the long-poll. Java DTO: `tbs.srv.battle.data.client.BattleSurrenderData`.
- `class`: `tbs.srv.battle.data.client.BattleSurrenderData` Indicates data type.
- `reliable_msg_id`: `string` Formatted as `{battle_id}_surrender_{surrenderer_account_id}`.
- `reliable_msg_target`: `string` Always `null`.
- `timestamp`: `int` Epoch-ms timestamp of the message.
- `user_id`: `int` 32-bit `account_id` of the player who surrendered.
- `battle_id`: `string` Battle id for the relevant battle.
- `turn`: `int` Always `0`.
- `entity`: `string` Always `""` (empty).
- `ordinal`: `int` Always `0`.

```JSON
{
  "class": "tbs.srv.battle.data.client.BattleSurrenderData",
  "reliable_msg_id": "1840430f2a3:53ceb:47bda_surrender_343275",
  "reliable_msg_target": null,
  "timestamp": 1666517757828,
  "user_id": 343275,
  "battle_id": "1840430f2a3:53ceb:47bda",
  "turn": 0,
  "entity": "",
  "ordinal": 0
}
```

---

## `BattleExitData`
The client POSTs `services/battle/exit/{session_key}` to leave a battle. **This server does not emit a class-tagged `BattleExitData` push** — the route's reply is a plain JSON success object (not wrapped in the long-poll message envelope). If the battle had not already finished (`battle.winner` still `null`), `/exit` delegates to `finalizeSurrender()`, so the *opponent* receives a [`BattleSurrenderData`](#battlesurrenderdata) followed by [`BattleFinishedData`](#battlefinisheddata). Along with `/battle/surrender`, this is one of only two battle routes allowed to succeed after the opponent has disconnected. Java DTO (request): `tbs.srv.battle.data.client.BattleExitData`. Handler: `src/services/battle/Battle.ts` (`/exit` route).
- Request body: `battle_id`: `string`.
- Response:

```JSON
{ "status": "success", "battle_id": "1840430f2a3:53ceb:47bda" }
```

---

## `BattleFinishedData`
Pushed to **both** players at endgame to close out the match. It is sent **only after every endgame database write resolves**, so a client never sees a renown total that wasn't actually saved; if the writes fail, a fallback `BattleFinishedData` with `total_renown: 0` and an empty `rewards` array is sent instead (plus a chat line asking the player to report it). Produced by `endgame()` in `src/services/battle/Battle.ts`. Delivered on the long-poll. Java DTO: `tbs.srv.battle.data.client.BattleFinishedData`.
- `class`: `tbs.srv.battle.data.client.BattleFinishedData` Indicates data type.
- `reliable_msg_id`: `string` Formatted as `{battle_id}_finished_0`.
- `reliable_msg_target`: `string` Always `null`.
- `timestamp`: `int` Epoch-ms timestamp of the message.
- `user_id`: `int` Always `0`.
- `battle_id`: `string` Battle id for the relevant battle.
- `victoriousTeam`: `string` The winner's 32-bit `account_id` as a string. The winner is **server-derived** (the side still holding units), not read from any client-supplied `killerparty`.
- `total_renown`: `int` The **combined** renown of both players (winner + loser). Each player's own amount is in their `rewards` bundle below.
- `rewards`: `Array<BattleRewardData>` One [`BattleRewardData`](#battlerewarddata) per party, **indexed by `party_index`** — `rewards[0]` is the `party_index=0` player's bundle, `rewards[1]` the `party_index=1` player's. **Not** winner-first. The client reads its own bundle via `rewards[localBattleOrder]` where `localBattleOrder` is the local player's `party_index` (`BattleStateFinished.as:32`); filling slot `0` with the winner's bundle regardless of index makes a loser at `party_index=0` see the winner's bonus icons.

```JSON
{
  "class": "tbs.srv.battle.data.client.BattleFinishedData",
  "reliable_msg_id": "1840430f2a3:53ceb:47bda_finished_0",
  "reliable_msg_target": null,
  "timestamp": 1666517807879,
  "user_id": 0,
  "battle_id": "1840430f2a3:53ceb:47bda",
  "victoriousTeam": "343275",
  "total_renown": 28,
  "rewards": [
    { "class": "tbs.srv.battle.data.client.BattleRewardData", "...": "party_index 0 bundle" },
    { "class": "tbs.srv.battle.data.client.BattleRewardData", "...": "party_index 1 bundle" }
  ]
}
```

---

## `BattleRewardData`
A single player's reward bundle, carried inside [`BattleFinishedData`](#battlefinisheddata)`.rewards[party_index]`. Java DTO: `tbs.srv.battle.data.client.BattleRewardData`.
- `class`: `tbs.srv.battle.data.client.BattleRewardData` Indicates data type.
- `awards`: `JSON` A map of renown-award type → amount for this player, e.g. `{ "WIN": 5, "KILLS": 3, "UNDERDOG": 2 }`. Award types come from the renown calculator (`src/services/battle/renownAwards.ts`): **WIN**, **KILLS**, **UNDERDOG**, **EXPERT**, **STREAK** are implemented; **DAILY** and **BOOST** are deferred until their supporting data lands; **FRIEND** was declined in #205 and is not coming. Absent types simply aren't keyed — and a friendly battle keys none of them, on either side.
- `achievements`: `JSON` Achievement-renown breakdown. Currently always `{}` (achievements aren't wired up).
- `total_renown`: `int` This player's own renown for the battle (sum of `awards`).
- `total_achievement_renown`: `int` Currently always `0`.

```JSON
{
  "class": "tbs.srv.battle.data.client.BattleRewardData",
  "awards": { "WIN": 5, "KILLS": 3 },
  "achievements": {},
  "total_renown": 8,
  "total_achievement_renown": 0
}
```

---

## `RenownMessage`
Sets the game's renown counter. The game **copies** `total` onto the counter rather than adding it, so `total` is always the player's **whole balance**, never the amount that just changed. Until #307 a battle sent only its award here, and the counter showed that award until the next sign-in. Built by `renownMessage()` in `src/services/account.ts`. Java DTO: `tbs.srv.util.RenownMsg`.

**Who sends it.** Every route that changes a player's renown, straight after the change is saved: the end of a battle (alongside [`BattleFinishedData`](#battlefinisheddata)), promote, rename, retire, barracks row unlock (#306), and the development-only `/debug/renown`. **Hire is the one exception, on purpose.** The game takes the hire cost off its counter only when the reply to that request arrives, and this message can reach it first, so the cost would come off twice on screen. Promote and rename are safe because the game lowers its counter before sending them.

**Where we differ from the original.** The 2013 server sent this after every renown change, but not when a battle paid nothing, and not when saving a battle's results failed (`BattleMonitor.java`, `RenownWorker.java`). We send the unchanged balance in both cases. That gives one rule for every battle, and it puts the counter back in line with the server if it had drifted for any other reason. The original also sent this after a hire (`UnitHireSvc.java`), through a message queue, so it normally arrived after the reply; we send nothing there (above, and [`idea-triage.md`](./idea-triage.md#sending-the-renown-balance-after-a-hire)).

- `class`: `tbs.srv.util.RenownMsg` Indicates data type.
- `reliable_msg_id`: `string` Formatted as `renown_{account_id}_{timestamp}_{total}`, as the original did. The game ignores it.
- `reliable_msg_target`: `string` Always `null`.
- `timestamp`: `int` Epoch-ms timestamp of the message.
- `total`: `int` The player's whole renown balance after the change.
- `user_id`: `int` The player's 32-bit `account_id`. The game ignores this too: it reads a field named `user`, which neither server sends.

A recorded example from the original server: this player had 10 renown and a battle had just paid them 3.

```JSON
{
  "class": "tbs.srv.util.RenownMsg",
  "reliable_msg_id": "renown_293850_1647351654819_13",
  "reliable_msg_target": null,
  "timestamp": 1647351654819,
  "total": 13,
  "user_id": 293850
}
```

---

## `SystemMsg`
The game's red notice, shown in the lower part of the screen until another one replaces it (seen on three screens, 2026-10-14). We send one at each sign-in when there is a message of the day (#269), and an **empty `msg` removes it**: the server sends one 30 seconds later, unless another notice has been sent to that player since. Built by `sendNotice()` in `src/services/messageOfTheDay.ts`. Java DTO: `tbs.srv.util.SystemMsg`.

- `class`: `tbs.srv.util.SystemMsg` Indicates data type.
- `msg`: `string` The text. The only field the game uses (the branch for this class in `GameFsm.as:354-358` of the shipped client's decompile). The game first looks the text up as one of its own text words and shows that wording when it finds one (`SystemMessageManager.as:26-32`), so a message that is exactly such a word, such as `news`, is shown as the game's wording.

The 2013 server also wrote `reliable_msg_id` (`system_<timestamp>`), `reliable_msg_target` and `timestamp` (`ReliableMsg.java`, `SystemMsg.java`); the game ignores them and we send none. Where the original sends the active message instead is in [`protocol-cross-reference.md`](./protocol-cross-reference.md#auth).

```JSON
{
  "class": "tbs.srv.util.SystemMsg",
  "msg": "Battle Hour is Saturday, 20:00 UTC"
}
```

---

## `AchievementProgressData`
Pushed to **both** players at the start of endgame (before the database writes), one message per achievement type. **Placeholder today** — every `delta` is `0` and `total` is `1`; real achievement tracking is not yet implemented. The game only writes these messages to its own log; earned achievements would show on the end-of-battle screen, which reads them from `BattleFinishedData` (see [the review of this area](./audits/2026-12-original-rules-social.md), C1). Produced by `endgame()`. Java DTO: `tbs.srv.util.AchievementProgressData`.
- `class`: `tbs.srv.util.AchievementProgressData` Indicates data type.
- `account_id`: `int` The player's 32-bit `account_id`.
- `session_key`: `string` Always `""` (blanked). These messages go to **both** players, so sending the real key would hand each one the other's auth token — the same leak class fixed for `BattleCreateData`. The client never reads this field.
- `achievement_type`: `string` One of `BATTLES`, `ELO`, `STREAK`, `UNIT_KILL`, `WINS`.
- `delta`: `int` Progress added this battle. Always `0` today.
- `total`: `int` Running total. Always `1` today.
- `acquired`: `Array` Newly-unlocked achievement tokens. Always `[]` today.
- `handle`: `string` Formatted as `{battle_id}.{index}.{account_id}.{achievement_type}`.
- `battle_id`: `string` Battle id for the relevant battle.

```JSON
{
  "class": "tbs.srv.util.AchievementProgressData",
  "account_id": 343275,
  "session_key": "",
  "achievement_type": "BATTLES",
  "delta": 0,
  "total": 1,
  "acquired": [],
  "handle": "1840430f2a3:53ceb:47bda.0.343275.BATTLES",
  "battle_id": "1840430f2a3:53ceb:47bda"
}
```

---

## `ServerStatusData`
Returned as the **HTTP response body** to `POST services/vs/start/{session_key}` — a one-element array containing a single `ServerStatusData` object. It is a direct POST response, **not** a long-poll push. (Matching `BattleCreateData`, when an opponent is immediately available, is delivered separately on each client's next `GET services/game/{session_key}`.) Java DTO: `tbs.srv.data.ServerStatusData`.
- `class`: `tbs.srv.data.ServerStatusData` Indicates data type.
- `session_count`: `int` How many searches, of every kind, are waiting in the matchmaking queue as the reply is sent. This request's own search is included unless it was matched straight away. **It is not the number of players online**, although the name suggests it, and the original server sent its count of signed-in sessions (`VsSvc.java:65`). The game copies the number into `GameFsm.playersOnline`, and nothing in the 2013 source or the decompiled game reads that field. For how many players are online, see [`observability.md`](observability.md#player-numbers).

```JSON
[
  {
    "class": "tbs.srv.data.ServerStatusData",
    "session_count": 12
  }
]
```

---

## `UnlockData`

Sent as the `unlocks` array of `/account/info`. One entry per thing the player owns that is not a unit — today that is the alternate unit colours, granted to everyone (#98). Built by `buildUnlocksData` in `src/services/account.ts`.

Send these four fields, because they are exactly what the game's parser reads. Note it does **not** enforce that — entries inside an array are never property-checked — so nothing will tell you if this shape is wrong.

- `account_id`: `int` The player's **32-bit in-game id** — not the provider id string the database is keyed on.
- `unlock_id`: `string` What is owned, e.g. `var_thrashers`.
- `unlock_time`: `int` When it was granted, in milliseconds. Only read for a grant that expires.
- `unlock_duration`: `int` How long it lasts, in milliseconds. **Zero means it never expires**, and the game stops there without reading `unlock_time` — so we send `0`/`0` for the universal grants, which also keeps the reply identical between requests.

There is deliberately **no `class` field**. Some shapes on this route carry one (`purchasable_units` does); nothing that reads this one does. The original server did send one here, so its absence is a divergence rather than a requirement — harmless in both directions.

e.g.
```JSON
"unlocks": [
    {
        "account_id": 12345,
        "unlock_id": "var_thrashers",
        "unlock_time": 0,
        "unlock_duration": 0
    }
]
```

> **Adding or removing a top-level key of `/account/info` does not fail loudly.** See [`../.claude/rules/gotchas.md`](../.claude/rules/gotchas.md) — the game validates that level and throws, and the throw leaves it quietly showing the account data it already had. The array entries described here are exempt from that check.

---

## Friends list

Three messages, all delivered on the long poll (`GET services/game/{session_key}`). There is no friends
endpoint — the game never asks for the list, so the server sends one whenever the answer changes.

**The one rule that shapes all three:** the game's copy of the list **only ever grows**. It merges what
we send by id and has no way to delete an entry, so a name we have sent can never be taken off that
player's screen. Somebody who signs out is marked offline instead, which greys their row and stops
anyone inviting them.

### `FriendsData`

The whole list. Send the whole list every time — a shorter one is read as an addition, not a
replacement, so it silently leaves stale names in place.

- `class`: `tbs.srv.data.FriendsData`
- `friends`: `Array<FriendData>` Everyone signed in right now, except the recipient.

An **empty list is a real answer and worth sending.** Until the first `FriendsData` arrives the screen
reads *"waiting for friend list"* for ever; the empty one moves it to *"find a friend to battle"*.

Send one `FriendsData` per sign-in, from one place. [`data/first.json`](../data/first.json) used to
carry an empty one as well and no longer does — not because the stub broke anything (the friends screen
is rebuilt from the live list every time a player opens it, so both messages had merged long before
anyone could look), but because two sources for one list is a trap waiting for whoever edits either.

### `FriendData` — one entry

Three of these fields will break the screen rather than merely look wrong, and they are marked.

- `id`: `int` The friend's **32-bit `account_id`**. The game hands this exact value back as the target
  of `services/lobby/invite`, so it has to be the id their session is keyed on. **Keep it above zero** —
  anything else renders as a greyed "not a player" row with no win/loss shown. (The row stays clickable;
  only `online` blocks an invite.)
- `display_name`: `String` **Must not be null.** The game assigns it straight to a text field as it
  draws the row and throws on null, so the list stops drawing at that point.
- `online`: `Boolean` **Not decoration.** With `false` the row is greyed and the invite button answers
  *"X is currently offline"* and sends nothing at all, so the whole feature depends on this being right.
- `location`: `String | null` Which room they are standing in — `loc_great_hall`, `loc_friend_lobby`
  and so on (full list in [`serverEndpoints.md`](./serverEndpoints.md)). `null` shows as "unknown".
- `avatar128` / `avatar64` / `avatar32`: `String` A picture. **`avatar64` or `avatar32` must be a
  non-empty string** — the game's loader throws on an empty one, part-way down the list, and the row's
  own placeholder graphic is hidden during setup so a failed load leaves a blank square rather than a
  fallback. We send one shared path to an image the game already carries. `avatar128` is never read:
  the size-picking code has a bug that always falls through to `avatar64`.
- `steam_id`: `String` Sent empty. The original put the player's real Steam id here; we hold the
  equivalent but it identifies a person off-game to everyone signed in, and nothing on the row shows it.
- `wins` / `losses`: `int` Drawn as "3:1" beside the name. Sent as zeros. In the original this was
  the two players' record against **each other** in friend battles, not anyone's ranked record; that
  per-pair record was never built here (#205; [the review of this area](./audits/2026-12-original-rules-social.md), C2).
- `last_battle_time`: `int` Unused by the row. Sent as zero.

```JSON
{
  "class": "tbs.srv.data.FriendsData",
  "friends": [
    {
      "id": 293850,
      "display_name": "Pieloaf",
      "location": "loc_friend_lobby",
      "online": true,
      "steam_id": "",
      "avatar128": "common/achievement/icons/friendmatch_achievement_icon.png",
      "avatar64": "common/achievement/icons/friendmatch_achievement_icon.png",
      "avatar32": "common/achievement/icons/friendmatch_achievement_icon.png",
      "wins": 0,
      "losses": 0,
      "last_battle_time": 0
    }
  ]
}
```

> **Never send `tbs.srv.data.FriendData` on its own.** The game handles that class, but for a name it
> already holds it builds a *fresh* object, fails to find that object in its own list, and writes to
> index −1. The list is growable — it throws because it is a **typed** list, where any out-of-range
> index is an error rather than a silent no-op. And the damage is worse than losing that message: the
> throw lands before both of the two places that re-arm the long poll, so **the client stops polling
> altogether**. The plural `FriendsData` is safe for both new and known names.

### `FriendOnlineData`

Flips one name between available and greyed, without resending the list. The game also prints
"*name* has logged in" or "*name* has logged out" into the global chat off the back of this — that
line is the game's own doing, not a chat message we send, and it is how a player waiting for company
learns somebody arrived without watching the friends screen.

- `class`: `tbs.srv.data.FriendOnlineData`
- `account_id`: `int` Whose row to change. (Note the name: this message says `account_id` where
  `FriendData` says `id`. Both are the same number; the original server was inconsistent and the game
  reads each by its own name.)
- `online`: `Boolean`

```JSON
{ "class": "tbs.srv.data.FriendOnlineData", "account_id": 293850, "online": false }
```

### `GameLocationData`

Updates the room shown beside one name. The game treats receiving this as proof that player is online
as well, which is correct — only a signed-in player reports a room.

- `class`: `tbs.srv.data.GameLocationData`
- `account_id`: `int`
- `location`: `String`

```JSON
{ "class": "tbs.srv.data.GameLocationData", "account_id": 293850, "location": "loc_mead_house" }
```

**One limitation worth knowing before you debug it.** A name that arrives while a player is *sitting
on* the friends screen lands in their copy of the list but paints no row — the game raises no event
for an appended name, only for a changed one. Leaving the screen and coming back redraws it. There is
no server-side fix; it is how the game is built.

---

## WIP

If you've been linked to this section it means the data structure has not yet been documented 🙃

---

*Last updated: 2026-08-27*
