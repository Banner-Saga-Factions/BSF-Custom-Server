import { describe, it, expect, beforeEach, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "./migrations";
import { cleanStoredNames } from "./storedNameCleanup";

// The start-up step that puts every stored name through the name rule, against a real in-memory
// database with the real migrations.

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

function addAccount(user_id: string, username: string, account_id?: number): void {
    db.prepare("INSERT INTO accounts (user_id, username) VALUES (?, ?)").run(user_id, username);
    if (account_id !== undefined) {
        db.prepare("INSERT INTO account_numbers (external_id, provider, account_id) VALUES (?, 'steam', ?)").run(
            user_id,
            account_id
        );
    }
}

const nameOf = (user_id: string) =>
    (db.prepare("SELECT username FROM accounts WHERE user_id = ?").get(user_id) as { username: string }).username;

beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(INLINE_BASE);
    runMigrations(db);
});

describe("cleanStoredNames", () => {
    it("rewrites a stored name with markup in it", () => {
        addAccount("1001", "<b>Bold</b>\nName", 1001);

        cleanStoredNames(db);

        expect(nameOf("1001")).toBe("bBold/b Name");
    });

    it("leaves a clean name untouched", () => {
        addAccount("1002", "Plain Name", 1002);
        const before = db.prepare("SELECT updated_at FROM accounts WHERE user_id = '1002'").get();

        expect(cleanStoredNames(db)).toBe(0);
        expect(nameOf("1002")).toBe("Plain Name");
        expect(db.prepare("SELECT updated_at FROM accounts WHERE user_id = '1002'").get()).toEqual(before);
    });

    it.each([
        ["only markup", "<<>>"],
        ["the server's own name", "[server]"],
        ["the old default made from the Steam number", "player_76561197960266000"],
    ])("names a player whose stored name was %s after their player number", (_label, username) => {
        addAccount("76561197960265999", username, 272);

        cleanStoredNames(db);

        expect(nameOf("76561197960265999")).toBe("Player 272");
    });

    it("changes nothing on a second run", () => {
        addAccount("1003", "<b>x</b>", 1003);
        addAccount("1004", "fine", 1004);

        expect(cleanStoredNames(db)).toBe(1);
        expect(cleanStoredNames(db)).toBe(0);
        expect(nameOf("1003")).toBe("bx/b");
    });

    it("logs how many names it changed, and never a name", () => {
        const log = vi.mocked(console.log);
        log.mockClear();
        addAccount("1005", "<b>Secret Name</b>", 1005);

        cleanStoredNames(db);

        const logged = log.mock.calls.map((c) => c.join(" ")).join("\n");
        expect(logged).toContain("1");
        expect(logged).not.toContain("Secret");
    });
});
