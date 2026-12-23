import { describe, it, expect, beforeEach, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import request from "supertest";
import app from "../../src/app";
import { runMigrations } from "../../src/db/migrations";
import { query, queryOne } from "../../src/db/connection";
import { sessionHandler } from "../../src/services/auth/auth";
import { gameQueue } from "../../src/services/queue";
import { loginPlayer } from "../helpers";

// Saved parties (#395), one group of tests per acceptance criterion on the issue.
//
// test/setup.ts replaces the database for the whole suite. This file points the replacement at a
// real in-memory database that the real migration runner has set up, so the saved-party
// statements and their table are really run, not only compared as text.

const RANKS = [1, 2, 3, 4, 1, 2, 3];

vi.mock("../../src/db/account", () => ({
    // Seven units, unit1 to unit7, with the ranks above; the active party is the first two.
    upsertAccount: vi.fn().mockImplementation(async (id: string) => ({
        user_id: Number(id),
        username: `player_${id}`,
        renown: 1000,
        daily_login_streak: 1,
        login_count: 1,
        completed_tutorial: true,
        roster_rows: 2,
        roster_json: RANKS.map((value, i) => ({
            id: `unit${i + 1}`,
            entityClass: "archer",
            name: `Unit ${i + 1}`,
            stats: [{ stat: "RANK", value }],
        })),
        party_ids_json: ["unit1", "unit2"],
    })),
    saveParty: vi.fn().mockResolvedValue(undefined),
    saveRosterAndAddRenown: vi.fn().mockResolvedValue(undefined),
    getAccountByUserId: vi.fn().mockResolvedValue(null),
    getAccountById: vi.fn().mockResolvedValue(null),
    MAX_ROSTER_ROWS: 8,
    UNITS_PER_ROW: 9,
}));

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

let db: DatabaseSync;

beforeEach(() => {
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    gameQueue.length = 0;

    db = new DatabaseSync(":memory:");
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
});

const list = (key: string) => request(app).get(`/services/roster/parties/${key}`);
const save = (key: string, body: object) => request(app).post(`/services/roster/parties/save/${key}`).send(body);
const remove = (key: string, body: object) => request(app).post(`/services/roster/parties/delete/${key}`).send(body);
const arrange = (key: string, body: object) => request(app).post(`/services/roster/party/arrange/${key}`).send(body);

async function signIn(id: string): Promise<string> {
    return (await loginPlayer(id)).session_key;
}

describe("Criterion 1: saving a party into one of five slots, under a name", () => {
    it("keeps one party in each of the five slots, listed in slot order", async () => {
        const key = await signIn("700");
        for (const slot of [4, 2, 0, 3, 1]) {
            const res = await save(key, { slot, name: `Party ${slot}`, party: ["unit1"] });
            expect(res.status).toBe(200);
        }
        const { body } = await list(key);
        expect(body.parties.map((p: any) => [p.slot, p.name])).toEqual([
            [0, "Party 0"],
            [1, "Party 1"],
            [2, "Party 2"],
            [3, "Party 3"],
            [4, "Party 4"],
        ]);
    });

    it("replaces what a used slot held", async () => {
        const key = await signIn("701");
        await save(key, { slot: 1, name: "Old", party: ["unit1"] });
        db.exec("UPDATE saved_party SET updated_at = 'long ago'");
        const res = await save(key, { slot: 1, name: "New", party: ["unit3", "unit2"] });
        expect(res.status).toBe(200);
        const row = db.prepare("SELECT updated_at FROM saved_party").get() as { updated_at: string };
        expect(row.updated_at).toMatch(/^\d{4}-\d\d-\d\d /);
        const { body } = await list(key);
        expect(body.parties).toHaveLength(1);
        expect(body.parties[0]).toMatchObject({ slot: 1, name: "New", party: ["unit3", "unit2"] });
    });

    it("accepts names of 1 and of 24 characters", async () => {
        const key = await signIn("702");
        expect((await save(key, { slot: 0, name: "A", party: ["unit1"] })).status).toBe(200);
        expect((await save(key, { slot: 1, name: "B".repeat(24), party: ["unit1"] })).status).toBe(200);
    });

    it.each([
        ["an empty name", { slot: 0, name: "" }, "name"],
        ["a name of 25 characters", { slot: 0, name: "C".repeat(25) }, "name"],
        ["a name that is not text", { slot: 0, name: ["Ranked"] }, "name"],
        ["no name", { slot: 0 }, "name"],
        ["a name holding a null character", { slot: 0, name: "Ran\0ked" }, "name"],
        ["slot 5", { slot: 5, name: "Ranked" }, "slot"],
        ["slot -1", { slot: -1, name: "Ranked" }, "slot"],
        ["half a slot", { slot: 1.5, name: "Ranked" }, "slot"],
        ["a slot that is text", { slot: "1", name: "Ranked" }, "slot"],
        ["no slot", { name: "Ranked" }, "slot"],
    ])("refuses %s and says why", async (_what, body, field) => {
        const key = await signIn("703");
        const res = await save(key, { ...body, party: ["unit1"] });
        expect(res.status).toBe(400);
        expect(res.body.error).toContain(field);
        expect((await list(key)).body.parties).toEqual([]);
    });
});

describe("Criterion 2: listing saved parties", () => {
    it("gives slot, name, the units in the order saved, and the power", async () => {
        const key = await signIn("710");
        await save(key, { slot: 2, name: "Ranked", party: ["unit4", "unit1", "unit3"] });
        const res = await list(key);
        expect(res.status).toBe(200);
        // Ranks 4, 1 and 3: power is each rank less one, summed.
        expect(res.body).toEqual({
            parties: [{ slot: 2, name: "Ranked", party: ["unit4", "unit1", "unit3"], power: 5, missing: [] }],
        });
    });

    it("gives the same power matchmaking gives that party", async () => {
        const key = await signIn("711");
        const party = ["unit2", "unit4", "unit7"];
        await save(key, { slot: 0, name: "Quick", party });
        await arrange(key, { party });
        await request(app).post(`/services/vs/start/${key}`).send({ vs_type: "QUICK", match_handle: 1 });
        expect(gameQueue).toHaveLength(1);
        expect(gameQueue[0].power).toBe(6);
        expect((await list(key)).body.parties[0].power).toBe(gameQueue[0].power);
    });

    it("is empty for a player who has saved nothing, and never shows another player's", async () => {
        const saver = await signIn("712");
        const other = await signIn("713");
        await save(saver, { slot: 0, name: "Mine", party: ["unit1"] });
        const res = await list(other);
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ parties: [] });
    });
});

describe("Criterion 3: deleting a saved party", () => {
    it("removes that slot only, and leaves other players' parties alone", async () => {
        const key = await signIn("720");
        const other = await signIn("721");
        await save(key, { slot: 0, name: "Keep", party: ["unit1"] });
        await save(key, { slot: 1, name: "Drop", party: ["unit2"] });
        await save(other, { slot: 1, name: "Theirs", party: ["unit2"] });

        expect((await remove(key, { slot: 1 })).status).toBe(200);
        expect((await list(key)).body.parties.map((p: any) => p.name)).toEqual(["Keep"]);
        expect((await list(other)).body.parties.map((p: any) => p.name)).toEqual(["Theirs"]);
    });

    it("answers OK when the slot is already empty, so a repeat is safe", async () => {
        const key = await signIn("722");
        await save(key, { slot: 1, name: "Drop", party: ["unit2"] });
        expect((await remove(key, { slot: 1 })).status).toBe(200);
        expect((await remove(key, { slot: 1 })).status).toBe(200);
    });

    it.each([[{ slot: 5 }], [{ slot: "0" }], [{}]])("refuses %j and deletes nothing", async (body) => {
        const key = await signIn("723");
        await save(key, { slot: 0, name: "Keep", party: ["unit1"] });
        const res = await remove(key, body);
        expect(res.status).toBe(400);
        expect(res.body.error).toContain("slot");
        expect((await list(key)).body.parties).toHaveLength(1);
    });
});

describe("Criterion 4: a party the server refuses", () => {
    const REFUSED: [string, unknown, string][] = [
        ["more than 6 units", RANKS.map((_, i) => `unit${i + 1}`), "party has more than 6 units"],
        ["an empty unit name", ["unit1", ""], "party has an empty unit name"],
        ["a unit the player does not own", ["unit1", "stranger"], "unknown unit IDs"],
        ["something that is not a list", "unit1", "party is not a list"],
    ];

    it.each(REFUSED)("refuses to save %s, says why, and keeps what the slot held", async (_what, party, error) => {
        const key = await signIn("730");
        await save(key, { slot: 0, name: "Before", party: ["unit1"] });
        const res = await save(key, { slot: 0, name: "After", party });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe(error);
        expect((await list(key)).body.parties[0]).toMatchObject({ name: "Before", party: ["unit1"] });
    });

    it.each(REFUSED)("gives the party change the same answer for %s", async (_what, party, error) => {
        const key = await signIn("731");
        const saved = await save(key, { slot: 0, name: "Ranked", party });
        const arranged = await arrange(key, { party });
        expect(arranged.status).toBe(400);
        expect(arranged.body.error).toBe(error);
        expect([saved.status, saved.body]).toEqual([arranged.status, arranged.body]);
    });
});

describe("Criterion 5: a saved party naming a unit the player no longer owns", () => {
    it("is still listed, with that unit marked missing and left out of the power", async () => {
        const key = await signIn("740");
        await save(key, { slot: 0, name: "Old guard", party: ["unit4", "unit3", "unit1"] });
        const retired = await request(app).post(`/services/roster/unit/retire/${key}`).send({ unit_id: "unit4" });
        expect(retired.status).toBe(200);

        expect((await list(key)).body.parties).toEqual([
            { slot: 0, name: "Old guard", party: ["unit4", "unit3", "unit1"], power: 2, missing: ["unit4"] },
        ]);
    });
});

describe("Criterion 6: the account reply the game reads at sign-in", () => {
    it("is the same after a party is saved as before", async () => {
        const key = await signIn("750");
        const before = await request(app).get(`/services/account/info/${key}`);
        expect((await save(key, { slot: 0, name: "Ranked", party: ["unit3"] })).status).toBe(200);
        const after = await request(app).get(`/services/account/info/${key}`);

        expect(after.body).toEqual(before.body);
        // The game refuses the whole reply over one key it does not know (gotchas.md).
        expect(Object.keys(after.body).sort()).toEqual([
            "completed_tutorial",
            "daily_login_bonus",
            "daily_login_streak",
            "iap_sandbox",
            "login_count",
            "party",
            "purchasable_units",
            "purchases",
            "renown",
            "roster",
            "roster_rows",
            "unlocks",
        ]);
    });
});

describe("When stored data is damaged", () => {
    it.each(["{bad", "null", "{}", "5", '"abc"', "[1]"])(
        "lists the other parties when one holds %s",
        async (stored) => {
            const key = await signIn("770");
            await save(key, { slot: 0, name: "Damaged", party: ["unit1"] });
            await save(key, { slot: 1, name: "Fine", party: ["unit2"] });
            db.prepare("UPDATE saved_party SET party_ids_json = ? WHERE slot = 0").run(stored);
            const log = vi.spyOn(console, "error").mockClear();
            const res = await list(key);
            const logged = log.mock.calls.map((c) => String(c[0]));
            expect(logged).toEqual([expect.stringContaining("saved_party slot 0")]);
            expect(res.status).toBe(200);
            expect(res.body.parties.map((p: any) => p.name)).toEqual(["Fine"]);
        }
    );

    it("answers 409, not 500, when the roster holds something that is not a unit", async () => {
        const key = await signIn("771");
        await save(key, { slot: 0, name: "Fine", party: ["unit1"] });
        const session = sessionHandler.getSessions().find((s) => s.session_key === key);
        session!.accountData!.roster_json.push(null as any);
        expect((await list(key)).status).toBe(409);
    });
});

describe("When the database fails", () => {
    it.each([
        ["listing", (key: string) => list(key)],
        ["saving", (key: string) => save(key, { slot: 0, name: "Ranked", party: ["unit1"] })],
        ["deleting", (key: string) => remove(key, { slot: 0 })],
    ])("%s answers 500", async (_what, send) => {
        const key = await signIn("760");
        vi.mocked(query).mockRejectedValue(new Error("disk full"));
        expect((await send(key)).status).toBe(500);
    });
});
