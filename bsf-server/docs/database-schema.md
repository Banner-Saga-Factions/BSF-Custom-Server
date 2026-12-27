# Database Schema Reference

The BSF custom server stores all persistent state in a single SQLite database (`DB_PATH`, default `data/bsf.db`, WAL mode). There is no separate init step: `src/db/connection.ts` creates the base tables inline on startup (`CREATE TABLE IF NOT EXISTS`), then `src/db/migrations.ts` applies every file under `src/db/migrations/` that hasn't run yet. This doc enumerates every table, its columns, and the code that reads and writes it.

> **Two sources of schema truth.** The `accounts` table is defined **inline** in `connection.ts` (the fresh-install base), and migrations have changed it since. The `ranking`, `battle`, `unlocks`, `activity_hourly`, `account_numbers`, `saved_party`, and `remembered_computer` tables are defined in **migration files**, and `schema_version` by the migration runner itself. The inline `CREATE … IF NOT EXISTS` only does work on a brand-new database, so on an existing install *only migrations change the schema* — see [`database-migrations.md`](./database-migrations.md). When you change an inline table you **must** also ship a migration, or fresh installs and existing installs silently diverge.
>
> **This doc grows.** Issue #29 (registration without Steam) will add tables; update the relevant section and the ER diagram when it lands. (#91, the friends list, was expected to add one and did not — the list is built from who is signed in right now, because the game ships no way to add or remove a friend, so there is nothing to store.)

## Entity relationships

```mermaid
erDiagram
    accounts {
        TEXT    user_id PK "full provider id string"
        TEXT    username
        INTEGER renown
        INTEGER roster_rows
        TEXT    roster_json
        TEXT    party_ids_json
        INTEGER last_sign_in_at
    }
    account_numbers {
        TEXT    external_id PK "same text as accounts.user_id"
        TEXT    provider "steam or discord"
        INTEGER account_id "32-bit, unique"
    }
    ranking {
        INTEGER account_id PK "32-bit (part of composite PK)"
        INTEGER tourney_id PK
        INTEGER battle_elo
        INTEGER battle_wins
        INTEGER battle_losses
        INTEGER win_streak
    }
    battle {
        TEXT    battle_id PK
        INTEGER winner_account_id
        INTEGER loser_account_id
        INTEGER winner_elo_after
        INTEGER loser_elo_after
    }
    unlocks {
        TEXT    user_id PK "full provider id string"
        TEXT    unlock_id PK
        INTEGER unlock_time
        INTEGER unlock_duration
    }
    saved_party {
        INTEGER account_id PK "32-bit"
        INTEGER slot PK "0 to 4"
        TEXT    name
        TEXT    party_ids_json
    }
    remembered_computer {
        TEXT    computer_hash PK "one-way scramble"
        TEXT    provider "always discord"
        TEXT    external_id "same text as accounts.user_id"
        TEXT    token_hash
        TEXT    previous_token_hash
        TEXT    last_used_at
    }
    activity_hourly {
        TEXT    hour PK "UTC hour; totals only, no player ids"
        INTEGER sign_ins
        INTEGER daily_players
        INTEGER peak_online
    }
    schema_version {
        INTEGER version PK
        TEXT    applied_at
    }
    accounts ||..|| account_numbers : "logical: user_id = external_id"
    account_numbers ||..o{ ranking : "logical: same account_id"
    account_numbers ||..o{ battle  : "logical: winner/loser_account_id"
    account_numbers ||..o{ saved_party : "logical: same account_id"
    accounts ||..o{ unlocks : "logical: same user_id, no derivation"
    accounts ||..o{ remembered_computer : "logical: user_id = external_id"
```

**There are no SQL `FOREIGN KEY` constraints** between these tables — the relationships above are logical only. Note the **key mismatch**: `accounts` is keyed by `user_id` (the *full* provider id string — a 64-bit Steam ID or a Discord snowflake), while `ranking`, `battle` and `saved_party` use the `account_id` (the *32-bit* in-game id). Since #140 that number is handed out once, at a player's first sign-in, and stored in `account_numbers`, which joins the two. `unlocks` and `remembered_computer` hold the full id text, like `accounts`. See [ARCHITECTURE.md → Key Design Decisions](./ARCHITECTURE.md#key-design-decisions) for why in-game data uses the 32-bit form.

> **Doc-vs-rule drift to fix:** `.claude/rules/db.md` refers to a `steam_id` column on `accounts`. No such column exists — the full provider id lives in the `user_id` TEXT primary key. Treat this doc as authoritative.

---

## `accounts`

Per-player profile, roster, and party. Defined inline in `src/db/connection.ts`; the `completed_tutorial` default was later flipped `1 → 0` by migration `002` (existing rows keep their value), and migration `005` added `last_sign_in_at`. **Two of these columns are written explicitly when the row is created and so never reach their default** — `renown` (#227) and `completed_tutorial` (#230); see their rows below.

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `user_id` | TEXT | NOT NULL, PRIMARY KEY | Full provider id **as a string** — 64-bit Steam ID or Discord snowflake. Kept as text to preserve precision above 2^53. A Steam ID is stored without leading zeros, so one player has one row (#231). |
| `username` | TEXT | NOT NULL | Display name. |
| `renown` | INTEGER | NOT NULL DEFAULT 0 | Soft currency. **New accounts do not fall through to this default** — `upsertAccount` writes the starting grant (`startingRenown()` in `src/const.ts`, 10,000, overridable with `STARTING_RENOWN`, which lands on 0 only when set there deliberately) in the INSERT, and only the INSERT. A returning login takes the `ON CONFLICT` branch, which never names this column, so an existing balance survives (#227). |
| `daily_login_streak` | INTEGER | NOT NULL DEFAULT 1 | Not auto-incremented by the server today (see gotchas). |
| `login_count` | INTEGER | NOT NULL DEFAULT 1 | Bumped by `upsertAccount` on each login. |
| `completed_tutorial` | INTEGER | NOT NULL DEFAULT 0 | Whether the game should skip its scripted first battle. **New accounts do not fall through to this default** — `upsertAccount` writes `skipTutorial()` (`src/const.ts`, on by default, overridable with `SKIP_TUTORIAL`) in the INSERT, and only the INSERT, so a returning login takes the `ON CONFLICT` branch and keeps whatever progress it had (#230). Set one-way to `1` by `markTutorialComplete` when the game reports the tutorial finished. **Migration `002`'s stated purpose — telling new players from returning ones — no longer holds for this column and never had a reader; `login_count = 1` is the value that actually carries it.** |
| `roster_rows` | INTEGER | NOT NULL DEFAULT 1 | Number of barracks **grid rows** (not unit count). Capacity = `roster_rows × UNITS_PER_ROW (9)`, capped at `MAX_ROSTER_ROWS (8)`. |
| `roster_json` | TEXT | NOT NULL DEFAULT `'[]'` | The player's full roster (array of unit `EntityDef`s) as JSON. |
| `party_ids_json` | TEXT | NOT NULL DEFAULT `'[]'` | Ordered list of the unit ids in the active party. **Order drives battle turn order** (#71). |
| `created_at` | TEXT | NOT NULL DEFAULT `datetime('now')` | Row creation time. |
| `updated_at` | TEXT | NOT NULL DEFAULT `datetime('now')` | Meant as a last-write time, but **nothing writes it after the row is created**, so it always holds the creation time. For when a player was last seen, use `last_sign_in_at`. |
| `last_sign_in_at` | INTEGER | — | When the player last signed in, in milliseconds. Saved at sign-in (#267). Accounts that existed before migration `005` were dated 24 hours before it ran, so their next visit counts as that day's first rather than as a brand-new player — see [Player numbers](observability.md#player-numbers). Empty on a new account until a sign-in saves it. |

**Writers** (`src/db/account.ts`): `upsertAccount` (INSERT … ON CONFLICT(user_id) DO UPDATE login_count), `addRenown`, `saveParty`, `saveRoster`, `saveRosterAndSpendRenown`, `saveRosterAndParty`, `saveRosterAndAddRenown`, `markTutorialComplete`, `expandBarracks`. `last_sign_in_at` alone is written by `setLastSignInAt` in `src/db/activity.ts`.
**Readers:** `getAccountByUserId` (alias `getAccountById`), `parseRow`; `getLastSignInAt` in `src/db/activity.ts` for `last_sign_in_at`. The result is cached on `session.accountData` and treated as the in-memory source of truth for the session lifetime.

> **Where these two columns end up.** `roster_json` and `party_ids_json` arrive at the game client as `legend.roster` and `legend.party` — see `bsf-client/docs/data-model.md` §5 "Your account and roster" ([local](../../bsf-client/docs/data-model.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/data-model.md)). Worth knowing before you go looking elsewhere: these two columns decide how strong a unit is in battle — but by way of the battle party we build from them, which is **what both players fight with** (measured 2026-08-21). Change a unit here, never in a battle payload. Full statement of that rule: [`../.claude/rules/gotchas.md`](../.claude/rules/gotchas.md).

> **Invariant:** only `upsertAccount` and `expandBarracks` may write `roster_rows`. The `saveRoster*` helpers update `roster_json` (and renown/party as applicable) but must **never** touch `roster_rows`, or paid barracks expansions silently revert. Enforced by convention + `.claude/rules/db.md`.

---

## `battles`  *(removed in migration 003)*

The original thin results table — dropped by migration `003` (2026-07-22). Its writer (`saveBattleResult`) was removed in #43 and the richer `battle` table (below) replaced it; nothing read or wrote it afterward. Kept here only so anyone reading older code or backups knows where it went. **Do not re-add it.**

---

## `unlocks`

What a player owns that is not a unit: alternate unit colours, and — once it is built — the BOOST renown bonus. Added by migration `004` (#98). Ported from the original server's `db/game/58/apply.sql`.

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `user_id` | TEXT | NOT NULL, PK part 1 | Full provider id **as a string**, the same key `accounts` uses. |
| `unlock_id` | TEXT | NOT NULL, PK part 2 | What was unlocked, e.g. `bst_renown`. |
| `unlock_time` | INTEGER | NOT NULL DEFAULT 0 | When it was granted, in milliseconds. Only read for a grant that expires. |
| `unlock_duration` | INTEGER | NOT NULL DEFAULT 0 | How long it lasts, in milliseconds. **Zero or less means it never expires** — the game reads it the same way, and stops there without looking at the time. |

**Writers** (`src/db/unlocks.ts`): `grantUnlock` (safe to call twice — a repeat updates the row rather than failing).
**Readers:** `getUnlockIds` (everything one account holds, merged into the `/account/info` reply), `hasUnlock` (one specific unlock — the shape the deferred BOOST award needs).

> **This table is empty on a fresh install, and that is not a bug.** The twelve alternate unit colours are granted to *everybody*, so they live as one list in `src/const.ts` (`UNIVERSAL_UNLOCK_IDS`) rather than as twelve identical rows per player — a rule, not data. What lands here is what one particular account earns or buys. Nothing writes to it yet; its first real user is BOOST, which needs exactly "does this account hold `bst_renown`?".

> **Two deliberate differences from the original server.** It keyed on a numeric `account_id`; we key on the provider id string, because that is what our `accounts` table uses; the numeric id lives only in `account_numbers`. And it capped `unlock_id` at 32 characters; SQLite ignores such a cap, so declaring one would only be decorative.

---

## `saved_party`

A player's named parties, up to five, beside the one active party in `accounts.party_ids_json`. Added by migration `007` (#395). The routes: [Saved Parties](./serverEndpoints.md#saved-parties).

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `account_id` | INTEGER | NOT NULL, PK part 1 | The player's 32-bit number, from `account_numbers`. |
| `slot` | INTEGER | NOT NULL, PK part 2 | 0 to 4. |
| `name` | TEXT | NOT NULL | 1 to 24 characters, chosen by the player. |
| `party_ids_json` | TEXT | NOT NULL | Ordered list of unit ids, the same shape as the `accounts` column. **It may name a unit the player no longer owns:** retiring a unit does not touch this table, and the list route marks the unit as missing instead. |
| `updated_at` | TEXT | NOT NULL DEFAULT `datetime('now')` | When the slot was last saved. |

The limits on `slot` and `name` are checked by the route, not by the table.
**Writers** (`src/db/savedParties.ts`): `putSavedParty` (replaces what the slot held), `deleteSavedParty`.
**Reader:** `getSavedParties`.

---

## `remembered_computer`

The computers a Discord player asked us to remember, so the game can sign in there again without the browser. Added by migration `008` (#397). One row per computer, at most 10 per player. The routes: [Remembering a computer](./serverEndpoints.md#remembering-a-computer).

The game holds a **token** of two random parts, `<computer id>.<secret>`. This table holds only a hash (a one-way scramble) of each part.

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `computer_hash` | TEXT | NOT NULL, PRIMARY KEY | SHA-256 of the computer id, which stays the same for as long as the computer is remembered. |
| `provider` | TEXT | NOT NULL, `discord` only | Steam players prove who they are at every sign-in and have nothing to remember. |
| `external_id` | TEXT | NOT NULL | The Discord number: the same text as `accounts.user_id`. |
| `token_hash` | TEXT | NOT NULL | SHA-256 of the current secret. Every sign-in replaces it. |
| `previous_token_hash` | TEXT | | SHA-256 of the secret used at the last sign-in, still accepted in case the reply was lost. Emptied by the first request that uses the new session key, which shows the reply arrived. |
| `created_at` | TEXT | NOT NULL | When the computer was added. |
| `last_used_at` | TEXT | NOT NULL | When it last signed in. More than 90 days ago and it is refused, and deleted. |

Both times are written by the server as `2026-12-26T12:00:00.000Z`, not by SQLite's `datetime('now')`, whose shape differs, so do not compare the two as text.

**Index:** `idx_remembered_computer_owner (external_id)`.
**Reader and writers** (`src/db/rememberedComputers.ts`): `rememberComputer`, `useComputer`, `confirmComputer`, `forgetComputer`, `listComputers` and `forgetAllComputers` (the page `/account/computers`), `deleteExpiredComputers` (at start-up and once a day). `eraseAccount` deletes a player's rows.
**After restoring a backup, empty this table:** [Deployment.md → Restore from a backup](./Deployment.md#restore-from-a-backup).

---

## `activity_hourly`

Player numbers, one row per hour in UTC: sign-ins, match searches and how they ended, and the most players online at once. Added by migration `005` (#267). **Totals only — no column names a player.** How to read it, and what to check before drawing conclusions: [Player numbers](observability.md#player-numbers).

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `hour` | TEXT | NOT NULL, PRIMARY KEY | The hour's start, exactly `YYYY-MM-DD HH:00:00` in UTC — the shape SQLite's `datetime()` gives, so it compares directly with `datetime('now', '-7 days')`. |
| `sign_ins` | INTEGER | NOT NULL DEFAULT 0 | Successful sign-ins, repeats included. |
| `daily_players` | INTEGER | NOT NULL DEFAULT 0 | Players whose first sign-in of that UTC day fell in this hour. Adding up one day's hours gives that day's different players; **never add it up across days**. |
| `new_players` | INTEGER | NOT NULL DEFAULT 0 | First sign-in ever. |
| `returning_players` | INTEGER | NOT NULL DEFAULT 0 | Previous sign-in 14 or more days earlier. |
| `find_match_joins` | INTEGER | NOT NULL DEFAULT 0 | Searches accepted into the queue that named no opponent. |
| `challenge_joins` | INTEGER | NOT NULL DEFAULT 0 | Searches accepted into the queue that named an opponent. A friend match adds 2, one per player. |
| `find_match_matched` | INTEGER | NOT NULL DEFAULT 0 | Searches that named no opponent and became a battle, one per player. |
| `challenge_matched` | INTEGER | NOT NULL DEFAULT 0 | Searches that named an opponent and became a battle, one per player. |
| `search_timeouts` | INTEGER | NOT NULL DEFAULT 0 | Searches dropped after about five minutes with nobody found. |
| `peak_online` | INTEGER | NOT NULL DEFAULT 0 | The most players online at once, sampled once a minute. |

**Writer** (`src/db/activity.ts`): `addToHour` — every count is **added** to what the row holds and `peak_online` keeps the larger value, so a restart never resets an hour. Its only caller is `src/services/activityStats.ts`.
**Readers:** `getHour` (for the hourly `[STATS]` log line) and `deploy/inspect-db.mjs`.

---

## `account_numbers`

Each player's in-game number, handed out once and kept (#140). Added by migration `006`. Before it, the number was worked out from the player's id at every sign-in, which let two players land on one number and made the leaderboard miss Discord players' names (#159).

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `external_id` | TEXT | NOT NULL, PRIMARY KEY | The same text as `accounts.user_id`. |
| `provider` | TEXT | NOT NULL, `steam` or `discord` | Which sign-in route owns this id. The other route is refused it (#375), because a Discord account made before August 2015 has an id small enough to arrive on the Steam route. |
| `account_id` | INTEGER | NOT NULL, UNIQUE, above 0 | The player's number. At first sign-in: their usual number (Steam id minus the Steam base, or a Discord id's low 30 bits) if it is free and fits the game's 32-bit field, otherwise the smallest free number. |
| `created_at` | TEXT | NOT NULL | When the number was handed out. |

**Filling existing accounts:** `seedAccountNumbers` (`src/db/accountNumberSeed.ts`) runs at start-up after the migrations and stores a number for every account that has none, using the same plain-Number Steam maths the `ranking` rows were stored with. Newest account first, so where two existing accounts shared a number the newest keeps it. It prints one `[DB] Account numbers:` line naming any account that moved.
**Writers:** `accountNumberFor` (`src/db/accountNumbers.ts`), called by the Steam and Discord browser sign-ins before the session is made (a remembered computer's sign-in only reads the table); the start-up fill above.
**Readers:** include the same function and the leaderboard's name lookup (`src/db/leaderboard.ts`).

---

## `ranking`

Per-player, per-tournament Elo and win/loss record. Ported from the 2013 Java server's schema-4 `ranking` table (`bsf-refs/server-2013-java/db/game/4/apply.sql`). Defined in migration `001_ranking_and_battle.sql`.

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `account_id` | INTEGER | NOT NULL | 32-bit in-game id. |
| `tourney_id` | INTEGER | NOT NULL DEFAULT 0 | `0` = the global (non-tournament) ladder. |
| `battle_wins` | INTEGER | NOT NULL DEFAULT 0 | |
| `battle_losses` | INTEGER | NOT NULL DEFAULT 0 | |
| `battle_elo` | INTEGER | NOT NULL DEFAULT 1000 | `ELO_BEGIN = 1000`. |
| `win_streak` | INTEGER | NOT NULL DEFAULT 0 | Current streak; feeds the STREAK renown award (read **pre-update** at endgame). |
| `best_win_streak` | INTEGER | NOT NULL DEFAULT 0 | High-water mark. |
| `friend_battles` | INTEGER | NOT NULL DEFAULT 0 | **Dead column — nothing writes it and nothing reads it.** It was reserved for the original server's FRIEND renown bonus, which #205 declined on 2026-08-27. Friend matches update the ordinary `battle_wins` / `battle_losses` instead. (`src/db/ranking.ts` does select the column, but no code uses the value.) Left in place rather than dropped — removing a column is a migration, and an unused one costs nothing. |

**Primary key:** composite `(account_id, tourney_id)`.
**Indexes:** `idx_ranking_tourney (tourney_id)` — added in migration `003`; lets the leaderboard read one ladder's rows through the index instead of scanning the whole table.
**Writers** (`src/db/ranking.ts`): `getOrCreateRanking` (INSERT OR IGNORE + SELECT, default row on miss), `applyBattleRankingUpdate` (single-statement UPDATE of elo + win/loss + streak; streak rules mirror Java `BattleRanking.incrementWins/Losses`).
**Readers:** endgame Elo calc (`src/services/battle/Battle.ts`), leaderboard build (`src/db/leaderboard.ts` `buildLeaderboards`, used by `/game/leaderboards`).

---

## `battle`

The full per-battle record (per-side Elo before/after, renown, kills, surrender flag, party snapshot). Ported from the 2013 schema-5 `battle` table plus BSF additions for leaderboards and replay parity. Defined in migration `001_ranking_and_battle.sql`.

| Column | Type | Constraints | Meaning |
|---|---|---|---|
| `battle_id` | TEXT | NOT NULL, PRIMARY KEY | |
| `battle_type` | TEXT | NOT NULL | `QUICK` / `RANKED` / `TOURNEY` / `FRIEND`. For a pair who asked for different kinds this is whichever of the two the matchmaker happened to be scanning — usually the later arrival, not the earlier one. **It is not the same question as "was this friendly"**, which needs both sides to have asked; a one-sided force match can produce `FRIEND` here on a battle that was not friendly. The per-side kind is not stored. |
| `battle_scene` | TEXT | | Map id (e.g. `greathall`). |
| `battle_create_time` | INTEGER | NOT NULL | Epoch-ms. |
| `battle_end_time` | INTEGER | | Epoch-ms. |
| `battle_victor_team` | TEXT | | Winner's `account_id` as a string. Empty (NULL) once the winner's account is erased. |
| `battle_surrender` | INTEGER | NOT NULL DEFAULT 0 | `1` if won by surrender. |
| `battle_turns` | INTEGER | | Meant for the turn count, but empty on every row: nothing raises the count it is copied from (found 2026-12-07, [`audits/2026-12-original-rules-battle.md`](audits/2026-12-original-rules-battle.md)). The per-turn log itself is not saved (#41). |
| `battle_aborted` | INTEGER | NOT NULL DEFAULT 0 | Never written: this server has no way to call a battle off, so it is always `0`. |
| `battle_renown` | INTEGER | NOT NULL DEFAULT 0 | Combined renown awarded. |
| `winner_account_id` / `loser_account_id` | INTEGER | | 32-bit ids. Empty (NULL) on the side of an erased account. |
| `winner_renown` / `loser_renown` | INTEGER | NOT NULL DEFAULT 0 | Per-side renown. |
| `winner_kills` / `loser_kills` | INTEGER | NOT NULL DEFAULT 0 | Per-side kill counts. |
| `winner_elo_before` / `winner_elo_after` | INTEGER | | |
| `loser_elo_before` / `loser_elo_after` | INTEGER | | |
| `parties_json` | TEXT | | Both parties' snapshot (session keys stripped before write). In an erased account's party, `user`, `team`, `display_name` and every unit's `name` are null. |

Indexes: `idx_battle_winner (winner_account_id)`, `idx_battle_loser (loser_account_id)`, `idx_battle_end (battle_end_time)`.
**Writer** (`src/db/battles.ts`): `saveBattle(BattleRow)`, called once per battle from `endgame()`.
**Readers:** none yet — written for future replay/parity tooling (integration-plan M6). A reader must cope with an erased side: see *Erasing an account* below.

---

## Erasing an account

No table is linked to another in a way the database follows by itself, so erasing a player (#412) lists every table by hand, in one all-or-nothing step (`eraseAccount`, `src/db/accountErasure.ts`): it deletes the player's `accounts`, `unlocks`, `account_numbers` and every `ranking`, `saved_party` and `remembered_computer` row, and in each `battle` row it played it empties that side's number and names (see the table above), leaving scores and the opponent's side as they were. It works when a player number has no `accounts` row. **A new table that holds player data must be added there**, and to [`privacy-data-map.md`](./privacy-data-map.md).

---

## `schema_version`

Bookkeeping for the migration runner: one row per applied migration. Created and written by `runMigrations` in `src/db/migrations.ts`.

| Column | Type | Constraints |
|---|---|---|
| `version` | INTEGER | NOT NULL, PRIMARY KEY |
| `applied_at` | TEXT | NOT NULL DEFAULT `datetime('now')` |

A migration file `NNN_*.sql` is skipped if its `NNN` already appears here. See [`database-migrations.md`](./database-migrations.md).

---

*Last updated: 2026-12-26. Source of truth: `src/db/connection.ts` (inline base) + `src/db/migrations/*.sql` (deltas). Compare against the original MySQL schema 88 at `%USERPROFILE%\Code\bsf-refs\server-2013-java\db\game\0\schema.sql` when porting columns.*
