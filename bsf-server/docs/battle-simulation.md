# Battle simulation — where the rules actually run

**The server runs no combat simulation.** It is a thin **recorder and relay**: it forwards each player's moves to the other client, confirms kills by cross-client agreement, derives the winner, and does endgame bookkeeping (Elo, renown, KILLS, BATTLES). Every actual *rule* — turn order, move range and legality, targeting, the damage formula, ability resolution, even the per-turn lockstep hash — runs **client-side**, identically on both clients. This mirrors the original 2013 Stoic server, which was also a recorder, not a simulator.

Read this before you go looking for "the combat code" on the server — there isn't any. The pointers below are to where each rule actually lives.

- **Request/message lifecycle** → [`gameFlow.md`](./gameFlow.md)
- **Client-side engine** (FSM, board model, entity-ID contract, DJB hash) → `bsf-client/docs/battle-engine.md` ([local](../../bsf-client/docs/battle-engine.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/battle-engine.md))
- **The same engine with the server absent** (offline practice battles) → `bsf-client/docs/offline-ai.md` §3 "The same battle engine as multiplayer" ([local](../../bsf-client/docs/offline-ai.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/offline-ai.md))
- **Endgame flow + the `Battle` class** → [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- **Java-server parity** → [`protocol-cross-reference.md`](./protocol-cross-reference.md)
- **Threat model / trust boundary** → [`security.md`](./security.md)

## Why the server doesn't simulate

Both clients run the **identical compiled engine** and stay in step using a per-turn **DJB hash** — a short checksum computed over every entity's state. This design is called **lockstep**: as long as both sides begin from the same inputs and apply the same rules, they reach the same result with no referee in the middle. The server's jobs are (a) to relay each side's moves to the other, (b) to be the trust anchor for the few facts a player could otherwise cheat on, and (c) to supply those starting inputs — the stats every unit fights with, on both screens, come from the battle party we send (measured 2026-08-21; see [`client-contract.md`](./client-contract.md) → R13). Running no combat code is not the same as having no influence on the outcome.

Re-implementing the whole combat engine on the server would create a *second* source of truth that must stay bit-identical with the client forever — precisely the maintenance trap lockstep exists to avoid. So it doesn't.

**The plainest evidence:** the client can play an entire battle with **no server at all** — an offline practice battle runs on the same engine, with the server simply absent rather than stubbed out. Whatever else that shows, it shows the rules were never living here. How an offline battle differs in detail is the client's to document, not ours: `offline-ai.md` §3 "The same battle engine as multiplayer" (dual-linked above).

## What the server enforces vs. defers

**Enforced — server-authoritative:**

| Concern | How it's enforced | Source |
|---|---|---|
| Kill confirmation | A unit dies only when **both** clients report the same `entity` (#18) | `Battle.applyKillReport` |
| Winner | **Server-derived** — the side still holding units, *not* the client's `killerparty` (#19) | `Battle.applyKillReport` |
| Surrender on stall | A client past the per-turn deadline (crashed/disconnected) is surrendered. The deadline is the waiting player's **own** chosen turn length plus a minute of headroom (#213). If the player waited on is still asking for messages and the other is not, the silent one surrenders instead (#224). In a battle with **no** clock nobody is surrendered for thinking: both games are checked once a minute, and a player is surrendered only when their game has not asked for messages in five minutes (#224) | `finalizeSurrender`, `refreshTurnDeadline`, `STILL_ASKING_MS`, `CLIENT_GONE_MS` in `Battle.ts` |
| Request shape | `tiles` is an array, `turn` is a valid index, caller is a party in the battle | the `/sync`, `/move` and `/action` handlers, plus the battle middleware |
| Elo rating | `calculateNewElo` at endgame | `ranking.ts` (called from `endgame()`) |
| Renown | `computeRenownAwards` (see below) | `renownAwards.ts` (called from `endgame()`) |
| KILLS stat credit | Both clients must name the **same** killer, or no unit is credited (#99) | `applyKillReport` |
| BATTLES stat | One more for each unit in the party, unless the two games' checksums ever differed, that player surrendered, or somebody left before their own game had loaded (#416) | `countsForUnits`, `recordTurnHash` |

**Deferred to the client — lockstep, never checked server-side:**

| Rule | Where it lives (client) |
|---|---|
| Turn order | `BattleTurnOrder` / `BattleBoard` |
| Move range & legality | `BattleEntity*` / board model |
| Targeting & ability resolution | `Op_*` effect ops |
| Damage formula | `BattleCalculationHelper` + `Op_Damage*` |
| Per-turn DJB lockstep hash | Computed and **compared client-side**. The `/sync` handler forwards `req.body.hash` verbatim and sends `hash_str: null`. The server compares the two only to decide whether the battle counts towards its units' BATTLES numbers (#416); a mismatch writes one log line and does not end the battle. |

The client-side classes above are documented in `battle-engine.md` (dual-linked at the top).

## Endgame bookkeeping — the server's real work

On the confirmed final kill (or a surrender), `endgame()` (in `Battle.ts`) runs **once** — the `endgameStarted` flag makes a second, near-simultaneous "last unit died" message a no-op. It:

1. Computes each side's kills from the `aliveUnits` deltas.
2. Computes new **Elo** for both sides with `calculateNewElo` (`ranking.ts`). If *either* ranking row fails to load, the Elo update is skipped for both sides and the rest of endgame still runs: the battle is still recorded, and both players still see their result. The maths is ported from `tbs.srv.battle.BattleRanking`: `ELO_BEGIN = 1000`, `ELO_MIN = 100`, and a K-factor that interpolates 32 → 16 between Elo 2100 and 2400 (`getEloKFactor`). **`Math.trunc`, not `Math.floor`** — that is what matches Java's `(int)` cast, and getting it wrong changes stored ratings by one point in the negative direction. `ranking.test.ts` holds 18 parity assertions against the reference.
3. Computes **renown** with `computeRenownAwards` (`renownAwards.ts`) — five additive bonuses ported from the original Stoic server:

   | Award | Value | When |
   |---|---|---|
   | WIN | 5 | Winner, always |
   | KILLS | 1 per enemy unit killed | Either side; the winner's is suppressed if the loser **surrendered** |
   | UNDERDOG | up to 4 | Whichever side had the weaker party: 1 per point of power the other side had over theirs. A loser who surrendered, left, went quiet or ran out of time gets none (#456) |
   | EXPERT | 2 | Winner, for a win in ≤ 30 s |
   | STREAK | 1 | Winner already on a 2+ win streak, both parties power ≥ 6 |

   *(The flat `20 + kills × 3` is now only the `BSF_RENOWN_LEGACY_FORMULA=true` rollback, when that setting is switched on; it is off by default.)*

   The table describes ours, and three of its rows differ from the original: after a surrender the original paid the kill bonus to the winner, for the loser's whole party, and nothing to the player who gave up; it paid the expert bonus to a loser who fought to the end too, and measured it by the turn clock a player chose (#220); and it paid the streak bonus only to a player whose own search was of a rated type, and, outside tournaments, a battle with a party under power 6 changed nobody's streak. See the [renown record](./audits/2026-12-original-rules-renown.md).

   Three more things about that table are easy to get wrong:

   - **STREAK reads the streak from *before* this battle.** The value comes off the `ranking` row already loaded in step 2, so there is no chance of reading the streak this battle has just changed.
   - **A battle the two players arranged themselves pays nothing at all.** `isFriendly` zeroes every award *and* skips the per-unit KILLS credit. (It still counts as a battle for each unit, as in the original, #416.) This is slightly **stricter than the original**, which withheld six of its eight award types but still paid two: the daily-login bonus, and a first-time bonus for fighting someone new — an award that could *only* ever be earned in a friendly battle. Worth knowing if either is ever built.
   - **FRIEND is not a deferred award; it was declined.** The original paid 6 renown the first time you ever fought a given person, which needs a stored record of who has fought whom. #205 chose to ship friend matches without one, so unlike DAILY and BOOST there is no table this is waiting on (2026-08-27).

4. Sends both players' achievement-progress messages to each player straight away. They currently report no progress at all — every number is zero — and read nothing from the database, so they do not wait for step 5.
5. Writes the ranking rows, the `battle` row, and (when a side's units scored kills or the battle counts for them) its roster row in one `Promise.all`, **then** pushes `BattleFinishedData` + `RenownMessage`. The messages go out only *after* the writes succeed, so a player never sees renown that wasn't actually saved. If a write fails the player still gets a "battle finished" message, but with a renown total of zero and a chat line asking them to report it — the battle screen never freezes, and nobody is shown renown that was not awarded.

**The results screen carries no rating.** `BattleFinishedData` sends renown and nothing about Elo, which is what the original did too — it pushed rating to Steam leaderboards rather than showing it after a battle. So a player's new rating surfaces on the [leaderboards page](serverEndpoints.md#leaderboards) instead, built live from the `ranking` table (#84). Showing it in a post-battle chat line as well is tracked as #137.

`BattleFinishedData`'s wire shape is in [`dataStructures.md`](./dataStructures.md); the same flow is diagrammed in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## The one genuinely server-side concern — the trust boundary

Because the server never sees the actual combat, the only cheats it can stop are the ones it can derive from **cross-client agreement**: a kill (both clients must report the same entity), the winner (the side still standing), and which unit earns KILLS credit (both must name the same killer).

The unclosable gap: **two *colluding* modified clients can still agree on a false outcome.** The server cannot tell without re-simulating the battle — which is exactly what lockstep avoids. This is the same trust boundary described in [`security.md`](./security.md) and [`.claude/rules/gotchas.md`](../.claude/rules/gotchas.md); it's a deliberate, documented limit, not a bug.

*Last updated: 2026-12-23*
