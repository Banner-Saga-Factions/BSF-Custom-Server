import { vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "../src/db/migrations";
import { inTransaction, query, queryOne } from "../src/db/connection";
import { runTransaction } from "../src/db/transaction";

// A real in-memory database for tests that must run the real statements.
//
// test/setup.ts replaces src/db/connection.ts for the whole suite. This points the replacement at
// a new empty database that the real migration runner has set up, with the real begin, commit and
// undo steps. Call it before each test.

// The table migration 002 rebuilds, which connection.ts makes before the migrations run.
const INLINE_BASE = `
    CREATE TABLE accounts (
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
`;

export function useRealDatabase(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(INLINE_BASE);
    runMigrations(db);
    vi.mocked(query).mockImplementation(async (sql: string, params?: any[]) => {
        const stmt = db.prepare(sql);
        if (/^\s*SELECT/i.test(sql)) return stmt.all(...(params ?? [])) as any;
        stmt.run(...(params ?? []));
        return [] as any;
    });
    vi.mocked(queryOne).mockImplementation(
        async (sql: string, params?: any[]) => (db.prepare(sql).get(...(params ?? [])) as any) ?? null
    );
    vi.mocked(inTransaction).mockImplementation((work) => runTransaction(db, work));
    return db;
}

// Every value in every table, as one text, to search for something that must not be stored.
export function everythingStored(db: DatabaseSync): string {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    return tables.map(({ name }) => JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())).join("\n");
}
