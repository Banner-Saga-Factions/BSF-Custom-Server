import { describe, it, expect, beforeEach, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "./migrations";
import { query, queryOne } from "./connection";
import { findAccountToDelete } from "./accountLookup";

// The delete page's lookup (#412) against a real in-memory database, with the mocked connection
// helpers pointed at it (same pattern as accountNumbers.integration.test.ts). Above all: it
// never creates a row, so a stranger proving an id on the page leaves nothing behind.

const INLINE_BASE = `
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
`;

let db: DatabaseSync;

beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(INLINE_BASE);
    runMigrations(db);
    vi.mocked(query).mockImplementation(async (sql: string, params?: any[]) => {
        return db.prepare(sql).all(...(params ?? [])) as any;
    });
    vi.mocked(queryOne).mockImplementation(
        async (sql: string, params?: any[]) => (db.prepare(sql).get(...(params ?? [])) as any) ?? null
    );
});

const STEAM_ID = "76561198000000012";
const DISCORD_ID = "1100000000000000000";
// An early Discord id (before August 2015), filed under Steam by the start-up fill.
const EARLY_DISCORD_ID = "3000000000";

const rowCount = (table: string): number =>
    Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);

function store(externalId: string, provider: "steam" | "discord", accountId: number, username?: string): void {
    db.prepare("INSERT INTO account_numbers (external_id, provider, account_id) VALUES (?, ?, ?)").run(
        externalId,
        provider,
        accountId
    );
    if (username) db.prepare("INSERT INTO accounts (user_id, username) VALUES (?, ?)").run(externalId, username);
}

describe("findAccountToDelete (#412)", () => {
    it("finds a Steam account by a Steam proof, with its name", async () => {
        store(STEAM_ID, "steam", 12, "Alice");
        expect(await findAccountToDelete("steam", STEAM_ID)).toEqual({
            kind: "found",
            accountId: 12,
            username: "Alice",
        });
    });

    it("finds a number with no account row, and says there is no name", async () => {
        store(DISCORD_ID, "discord", 40);
        expect(await findAccountToDelete("discord", DISCORD_ID)).toEqual({
            kind: "found",
            accountId: 40,
            username: null,
        });
    });

    it("does not let a Discord proof reach an id filed under Steam", async () => {
        store(EARLY_DISCORD_ID, "steam", 3000, "Early");
        expect(await findAccountToDelete("discord", EARLY_DISCORD_ID)).toEqual({ kind: "other-route" });
    });

    it("does not let a Steam proof reach an id filed under Discord", async () => {
        store(STEAM_ID, "discord", 12, "Alice");
        expect(await findAccountToDelete("steam", STEAM_ID)).toEqual({ kind: "other-route" });
    });

    it("finds nothing for a stranger, and creates no row", async () => {
        store(STEAM_ID, "steam", 12, "Alice");
        const before = { numbers: rowCount("account_numbers"), accounts: rowCount("accounts") };

        expect(await findAccountToDelete("steam", "76561198000000099")).toEqual({ kind: "none" });
        expect(await findAccountToDelete("discord", DISCORD_ID)).toEqual({ kind: "none" });

        expect({ numbers: rowCount("account_numbers"), accounts: rowCount("accounts") }).toEqual(before);
    });
});
