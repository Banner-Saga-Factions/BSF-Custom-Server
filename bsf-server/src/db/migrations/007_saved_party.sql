-- 007_saved_party.sql
--
-- Saved parties (#395): up to five named parties per player, kept beside the one active
-- party in accounts.party_ids_json, which this does not change.
--
-- account_id is the player's stored 32-bit number (account_numbers, migration 006).
-- party_ids_json is the ordered list of unit ids, the same shape as the accounts column. It
-- may name a unit the player has since retired; the list route marks those as missing.
--
-- The limits (slots 0 to 4, names of 1 to 24 characters) are enforced in
-- src/services/roster.ts and not here: SQLite cannot change a CHECK without rebuilding the
-- table.
--
-- No BEGIN/COMMIT here -- src/db/migrations.ts wraps each file in a transaction.

CREATE TABLE IF NOT EXISTS saved_party (
    account_id     INTEGER NOT NULL,
    slot           INTEGER NOT NULL,
    name           TEXT    NOT NULL,
    party_ids_json TEXT    NOT NULL,
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (account_id, slot)
);
