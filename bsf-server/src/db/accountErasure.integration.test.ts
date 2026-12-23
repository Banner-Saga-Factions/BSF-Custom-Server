import { describe, it, expect, beforeEach, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "./migrations";
import { inTransaction } from "./connection";
import { runTransaction } from "./transaction";
import { eraseAccount } from "./accountErasure";

// Erasing an account (#412) against a real in-memory database: the real migrations and the
// real begin/commit/undo steps, with the mocked connection pointed at this database (the
// pattern of accountNumbers.integration.test.ts).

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
    vi.mocked(inTransaction).mockImplementation((work) => runTransaction(db, work));
});

// Two players with full rows. Player 12 is the one erased; player 123 is chosen so that a text
// search for "12" also finds them.
const ERASED = { id: "76561198000000012", provider: "steam" as const, number: 12, name: "Erased" };
const OTHER = { id: "76561198000000123", provider: "steam" as const, number: 123, name: "Opponent" };

function addPlayer(p: { id: string; provider: string; number: number; name: string }, withAccount = true): void {
    db.prepare("INSERT INTO account_numbers (external_id, provider, account_id) VALUES (?, ?, ?)").run(
        p.id,
        p.provider,
        p.number
    );
    if (withAccount) {
        db.prepare("INSERT INTO accounts (user_id, username, roster_json) VALUES (?, ?, ?)").run(
            p.id,
            p.name,
            JSON.stringify([{ id: "archer_start_0", name: `${p.name}'s archer` }])
        );
    }
    db.prepare("INSERT INTO unlocks (user_id, unlock_id) VALUES (?, 'bst_renown')").run(p.id);
    db.prepare("INSERT INTO ranking (account_id, tourney_id, battle_elo) VALUES (?, 0, 1100)").run(p.number);
    db.prepare("INSERT INTO ranking (account_id, tourney_id, battle_elo) VALUES (?, 7, 1050)").run(p.number);
    const saveParty = db.prepare(
        "INSERT INTO saved_party (account_id, slot, name, party_ids_json) VALUES (?, ?, ?, ?)"
    );
    saveParty.run(p.number, 0, "Ranked", '["archer_start_0"]');
    saveParty.run(p.number, 4, "Quick", "[]");
}

function party(p: { number: number; name: string }, index: number) {
    return {
        class: "tbs.srv.data.BattlePartyData",
        user: p.number,
        team: String(p.number),
        display_name: p.name,
        defs: [
            { id: "archer_start_0", name: `${p.name}'s archer`, stats: [] },
            { id: "thrasher_start_0", name: `${p.name}'s thrasher`, stats: [] },
        ],
        party_index: index,
        elo: 1000,
    };
}

function addBattle(id: string, winner: { number: number; name: string }, loser: { number: number; name: string }) {
    db.prepare(
        `INSERT INTO battle (battle_id, battle_type, battle_create_time, battle_victor_team,
                             winner_account_id, loser_account_id, winner_renown, loser_renown,
                             winner_elo_before, winner_elo_after, loser_elo_before, loser_elo_after, parties_json)
         VALUES (?, 'QUICK', 1, ?, ?, ?, 5, 2, 1000, 1016, 1000, 984, ?)`
    ).run(id, String(winner.number), winner.number, loser.number, JSON.stringify([party(winner, 0), party(loser, 1)]));
}

type BattleRow = {
    battle_id: string;
    battle_victor_team: string | null;
    winner_account_id: number | null;
    loser_account_id: number | null;
    winner_renown: number;
    loser_renown: number;
    winner_elo_after: number;
    loser_elo_after: number;
    parties_json: string;
};
const battle = (id: string) => db.prepare("SELECT * FROM battle WHERE battle_id = ?").get(id) as unknown as BattleRow;
const count = (sql: string, ...params: (string | number)[]) =>
    Number((db.prepare(sql).get(...params) as { n: number }).n);

function rowsHeldBy(p: { id: string; number: number }) {
    return {
        accounts: count("SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?", p.id),
        unlocks: count("SELECT COUNT(*) AS n FROM unlocks WHERE user_id = ?", p.id),
        numbers: count("SELECT COUNT(*) AS n FROM account_numbers WHERE external_id = ?", p.id),
        ranking: count("SELECT COUNT(*) AS n FROM ranking WHERE account_id = ?", p.number),
        savedParties: count("SELECT COUNT(*) AS n FROM saved_party WHERE account_id = ?", p.number),
    };
}

const cleared = (p: ReturnType<typeof party>) => ({
    ...p,
    user: null,
    team: null,
    display_name: null,
    defs: p.defs.map((d) => ({ ...d, name: null })),
});

describe("eraseAccount (#412)", () => {
    it("removes the player's rows from every table and leaves another player's alone", () => {
        addPlayer(ERASED);
        addPlayer(OTHER);

        const result = eraseAccount("steam", ERASED.id);

        expect(result).toEqual({ erased: true, accountRow: true, unlocks: 1, ranking: 2, battles: 0 });
        expect(rowsHeldBy(ERASED)).toEqual({ accounts: 0, unlocks: 0, numbers: 0, ranking: 0, savedParties: 0 });
        expect(rowsHeldBy(OTHER)).toEqual({ accounts: 1, unlocks: 1, numbers: 1, ranking: 2, savedParties: 2 });
    });

    it("empties the player's side of matches on both sides, and leaves the opponent's side as it was", () => {
        addPlayer(ERASED);
        addPlayer(OTHER);
        addBattle("won", ERASED, OTHER);
        addBattle("lost", OTHER, ERASED);
        const wonBefore = battle("won");
        const lostBefore = battle("lost");

        const result = eraseAccount("steam", ERASED.id);
        expect(result).toMatchObject({ erased: true, battles: 2 });

        const won = battle("won");
        expect(won.winner_account_id).toBeNull();
        expect(won.battle_victor_team).toBeNull();
        expect(won.loser_account_id).toBe(OTHER.number);
        expect(JSON.parse(won.parties_json)).toEqual([cleared(party(ERASED, 0)), party(OTHER, 1)]);
        // Scores stay; only who played is gone.
        expect({ ...won, parties_json: "", winner_account_id: 0, battle_victor_team: "" }).toEqual({
            ...wonBefore,
            parties_json: "",
            winner_account_id: 0,
            battle_victor_team: "",
        });

        const lost = battle("lost");
        expect(lost.loser_account_id).toBeNull();
        expect(lost.winner_account_id).toBe(OTHER.number);
        expect(lost.battle_victor_team).toBe(String(OTHER.number));
        expect(JSON.parse(lost.parties_json)).toEqual([party(OTHER, 0), cleared(party(ERASED, 1))]);
        expect({ ...lost, parties_json: "", loser_account_id: 0 }).toEqual({
            ...lostBefore,
            parties_json: "",
            loser_account_id: 0,
        });
    });

    it("leaves a match the player was not in untouched, even when its numbers contain theirs", () => {
        const third = { id: "76561198000000999", provider: "steam" as const, number: 1212, name: "Third" };
        addPlayer(ERASED);
        addPlayer(OTHER);
        addPlayer(third);
        addBattle("not-theirs", OTHER, third);
        const before = battle("not-theirs");

        expect(eraseAccount("steam", ERASED.id)).toMatchObject({ erased: true, battles: 0 });
        expect(battle("not-theirs")).toEqual(before);
    });

    it("erases a player number that has no account row", () => {
        addPlayer(ERASED, false);
        addPlayer(OTHER);
        addBattle("won", ERASED, OTHER);

        expect(eraseAccount("steam", ERASED.id)).toEqual({
            erased: true,
            accountRow: false,
            unlocks: 1,
            ranking: 2,
            battles: 1,
        });
        expect(rowsHeldBy(ERASED)).toEqual({ accounts: 0, unlocks: 0, numbers: 0, ranking: 0, savedParties: 0 });
        expect(battle("won").winner_account_id).toBeNull();
    });

    it("changes nothing for an id it does not know, or a proof from the other sign-in route", () => {
        addPlayer(ERASED);
        addBattle("won", ERASED, OTHER);
        const before = battle("won");

        expect(eraseAccount("steam", "76561198000000777")).toEqual({ erased: false, reason: "not-found" });
        expect(eraseAccount("discord", ERASED.id)).toEqual({ erased: false, reason: "not-found" });
        expect(rowsHeldBy(ERASED)).toEqual({ accounts: 1, unlocks: 1, numbers: 1, ranking: 2, savedParties: 2 });
        expect(battle("won")).toEqual(before);
    });

    it("will not let a Steam proof erase a Discord account", () => {
        const discordPlayer = { id: "300000000000000012", provider: "discord", number: 12, name: "Erased" };
        addPlayer(discordPlayer);

        expect(eraseAccount("steam", discordPlayer.id)).toEqual({ erased: false, reason: "not-found" });
        expect(rowsHeldBy(discordPlayer)).toEqual({ accounts: 1, unlocks: 1, numbers: 1, ranking: 2, savedParties: 2 });
    });

    it("keeps the player's name out of the error when a match record is not valid text", () => {
        addPlayer(ERASED);
        addPlayer(OTHER);
        addBattle("good", ERASED, OTHER);
        addBattle("broken", OTHER, ERASED);
        db.prepare("UPDATE battle SET parties_json = ? WHERE battle_id = 'broken'").run(
            `[{"user":12,"display_name":Erased}]`
        );
        const goodBefore = battle("good");

        let message = "";
        try {
            eraseAccount("steam", ERASED.id);
        } catch (err) {
            message = (err as Error).message;
        }
        expect(message).toMatch(/cannot be read/);
        expect(message).not.toContain(ERASED.name);
        expect(rowsHeldBy(ERASED)).toEqual({ accounts: 1, unlocks: 1, numbers: 1, ranking: 2, savedParties: 2 });
        expect(battle("good")).toEqual(goodBefore);
    });

    it("undoes everything when one match record cannot be read", () => {
        addPlayer(ERASED);
        addPlayer(OTHER);
        addBattle("good", ERASED, OTHER);
        addBattle("broken", OTHER, ERASED);
        db.prepare("UPDATE battle SET parties_json = ? WHERE battle_id = 'broken'").run(`{"not": "a list", "x": 12}`);
        const goodBefore = battle("good");

        expect(() => eraseAccount("steam", ERASED.id)).toThrow();
        expect(rowsHeldBy(ERASED)).toEqual({ accounts: 1, unlocks: 1, numbers: 1, ranking: 2, savedParties: 2 });
        expect(battle("good")).toEqual(goodBefore);
    });
});

describe("runTransaction (#412)", () => {
    it("refuses work that waits, and undoes what it had done", () => {
        addPlayer(ERASED);
        expect(() =>
            runTransaction(db, (tx) => {
                tx.run("DELETE FROM accounts WHERE user_id = ?", [ERASED.id]);
                return Promise.resolve();
            })
        ).toThrow(/must not wait/);
        expect(rowsHeldBy(ERASED).accounts).toBe(1);
    });

    it("undoes everything, and leaves no transaction open, when the final save fails", () => {
        db.exec("PRAGMA foreign_keys = ON");
        db.exec(`CREATE TABLE parent (id INTEGER PRIMARY KEY);
                 CREATE TABLE child (parent_id INTEGER REFERENCES parent(id) DEFERRABLE INITIALLY DEFERRED)`);
        // The missing parent is only noticed at the save, so the save itself fails.
        expect(() => runTransaction(db, (tx) => tx.run("INSERT INTO child (parent_id) VALUES (1)"))).toThrow(
            /FOREIGN KEY/
        );
        expect(db.isTransaction).toBe(false);
        expect(count("SELECT COUNT(*) AS n FROM child")).toBe(0);
    });

    it("lets nothing land that the work tries after it waits", async () => {
        addPlayer(ERASED);
        addPlayer(OTHER);
        let work: Promise<void> | undefined;
        expect(() =>
            runTransaction(db, (tx) => {
                work = (async () => {
                    tx.run("DELETE FROM accounts WHERE user_id = ?", [ERASED.id]);
                    await Promise.resolve();
                    tx.run("DELETE FROM accounts WHERE user_id = ?", [OTHER.id]);
                })();
                return work;
            })
        ).toThrow(/must not wait/);
        await expect(work).rejects.toThrow(/already ended/);
        expect(rowsHeldBy(ERASED).accounts).toBe(1);
        expect(rowsHeldBy(OTHER).accounts).toBe(1);
    });
});
