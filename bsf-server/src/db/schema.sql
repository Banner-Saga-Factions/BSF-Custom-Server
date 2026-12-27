-- BSF Custom Server — SQLite Database Schema
-- Documentation only: schema is initialized automatically by src/db/connection.ts on server startup.
-- No manual import needed.
--
-- This file lists the fresh-install base (the accounts table), saved_party
-- (#395, created by migration 007) and remembered_computer (#397, migration 008). The other tables -- and every schema change
-- after the base, including the migration-003 drop of the legacy battles table --
-- live in src/db/migrations/NNN_*.sql.

CREATE TABLE IF NOT EXISTS accounts (
    user_id             TEXT    NOT NULL PRIMARY KEY,
    username            TEXT    NOT NULL,
    renown              INTEGER NOT NULL DEFAULT 0,
    daily_login_streak  INTEGER NOT NULL DEFAULT 1,
    login_count         INTEGER NOT NULL DEFAULT 1,
    completed_tutorial  INTEGER NOT NULL DEFAULT 1,
    roster_rows         INTEGER NOT NULL DEFAULT 1,
    roster_json         TEXT    NOT NULL DEFAULT '[]',
    party_ids_json      TEXT    NOT NULL DEFAULT '[]',
    created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS saved_party (
    account_id     INTEGER NOT NULL,
    slot           INTEGER NOT NULL,
    name           TEXT    NOT NULL,
    party_ids_json TEXT    NOT NULL,
    updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (account_id, slot)
);

CREATE TABLE IF NOT EXISTS remembered_computer (
    computer_hash       TEXT NOT NULL PRIMARY KEY,
    provider            TEXT NOT NULL CHECK (provider = 'discord'),
    external_id         TEXT NOT NULL,
    token_hash          TEXT NOT NULL,
    previous_token_hash TEXT,
    created_at          TEXT NOT NULL,
    last_used_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_remembered_computer_owner ON remembered_computer (external_id);
