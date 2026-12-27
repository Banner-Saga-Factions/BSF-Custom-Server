-- 008_remembered_computer.sql
--
-- Computers a Discord player asked us to remember (#397), so the game can sign in there again
-- without the browser. One row per computer.
--
-- The game holds a token of two random parts, the computer's id and a secret. Only a SHA-256
-- hash (a one-way scramble) of each part is kept here, so nobody can sign in with a copy of this
-- table. The secret is replaced at every sign-in; previous_token_hash is the one before, accepted
-- until the game is known to hold the new one.
--
-- external_id is the same text as accounts.user_id. Discord only: a Steam player proves who they
-- are at every sign-in and has nothing to remember. The times are UTC text written by the server
-- (src/db/rememberedComputers.ts), all in one format, so they compare as text.
--
-- No BEGIN/COMMIT here -- src/db/migrations.ts wraps each file in a transaction.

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
