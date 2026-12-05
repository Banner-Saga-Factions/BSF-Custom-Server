import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import app from "../../src/app";
import { sessionHandler } from "../../src/services/auth/auth";
import { loginPlayer } from "../helpers";
import {
    saveParty,
    saveRoster,
    saveRosterAndSpendRenown,
    saveRosterAndParty,
    saveRosterAndAddRenown,
    expandBarracks,
} from "../../src/db/account";

vi.mock("../../src/db/account", () => ({
    // Fresh object per call — mutations in one test must not bleed into the next
    upsertAccount: vi.fn().mockImplementation(async () => ({
        user_id: 123,
        username: "testplayer",
        renown: 1000,
        daily_login_streak: 1,
        login_count: 1,
        completed_tutorial: true,
        roster_rows: 10,
        roster_json: [
            {
                id: "unit1",
                entityClass: "archer",
                name: "Iver",
                stats: [
                    { stat: "RANK", value: 1 },
                    { stat: "STRENGTH", value: 7 },
                    { stat: "ARMOR", value: 5 },
                ],
            },
            { id: "unit2", entityClass: "warrior", name: "Rook", stats: [{ stat: "RANK", value: 2 }] },
        ],
        party_ids_json: ["unit1"],
    })),
    addRenown: vi.fn().mockResolvedValue(undefined),
    saveParty: vi.fn().mockResolvedValue(undefined),
    saveRoster: vi.fn().mockResolvedValue(undefined),
    saveRosterAndSpendRenown: vi.fn().mockResolvedValue(undefined),
    saveRosterAndParty: vi.fn().mockResolvedValue(undefined),
    saveRosterAndAddRenown: vi.fn().mockResolvedValue(undefined),
    expandBarracks: vi.fn().mockResolvedValue(true),
    getAccountByUserId: vi.fn().mockResolvedValue(null),
    getAccountById: vi.fn().mockResolvedValue(null),
    parseRow: vi.fn(),
    MAX_ROSTER_ROWS: 8,
    UNITS_PER_ROW: 9,
}));

beforeEach(() => {
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    vi.mocked(saveParty).mockClear().mockResolvedValue(undefined);
    vi.mocked(saveRoster).mockClear().mockResolvedValue(undefined);
    vi.mocked(saveRosterAndSpendRenown).mockClear().mockResolvedValue(undefined);
    vi.mocked(saveRosterAndParty).mockClear().mockResolvedValue(undefined);
    vi.mocked(saveRosterAndAddRenown).mockClear().mockResolvedValue(undefined);
    vi.mocked(expandBarracks).mockClear().mockResolvedValue(true);
});

// Every renown message pushed since the spy was attached. The game copies each one's `total`
// onto its renown counter, so a route that changes renown must send the whole new balance.
function renownMessages(pushSpy: { mock: { calls: any[][] } }): any[] {
    return pushSpy.mock.calls.flat().filter((m: any) => m?.class === "tbs.srv.util.RenownMsg");
}

// ──────────────────────────────────────────────
// party/arrange
// ──────────────────────────────────────────────
describe("POST /services/roster/party/arrange/:session_key", () => {
    it("updates in-memory party and calls saveParty", async () => {
        const { session_key } = await loginPlayer("300");
        const session = sessionHandler.getSession("session_key", session_key)!;

        const res = await request(app)
            .post(`/services/roster/party/arrange/${session_key}`)
            .send({ party: ["unit1", "unit2"] });

        expect(res.status).toBe(200);
        expect(session.accountData!.party_ids_json).toEqual(["unit1", "unit2"]);
        expect(vi.mocked(saveParty)).toHaveBeenCalledOnce();
    });

    it("returns 400 when party is not an array", async () => {
        const { session_key } = await loginPlayer("301");
        const res = await request(app).post(`/services/roster/party/arrange/${session_key}`).send({ party: "unit1" });
        expect(res.status).toBe(400);
    });

    it("returns 400 when party exceeds 6 units", async () => {
        const { session_key } = await loginPlayer("302");
        const res = await request(app)
            .post(`/services/roster/party/arrange/${session_key}`)
            .send({ party: ["u1", "u2", "u3", "u4", "u5", "u6", "u7"] });
        expect(res.status).toBe(400);
    });

    it("returns 400 when party references unknown unit IDs", async () => {
        const { session_key } = await loginPlayer("303");
        const res = await request(app)
            .post(`/services/roster/party/arrange/${session_key}`)
            .send({ party: ["unit_not_in_roster"] });
        expect(res.status).toBe(400);
    });
});

// ──────────────────────────────────────────────
// unit/promote
// ──────────────────────────────────────────────
describe("POST /services/roster/unit/promote/:session_key", () => {
    // The stored rank is one above the number players see. A base class (archer) stays at rank 1,
    // so the first promotion always names one of its advanced classes; the later ones name the
    // class the unit already has. The limits are the game's own -- see src/classRanks.ts.
    const promote = (session_key: string, body: object) =>
        request(app).post(`/services/roster/unit/promote/${session_key}`).send(body);
    const rankOf = (unit: any) => unit.stats.find((s: any) => s.stat === "RANK").value;
    const statOf = (unit: any, stat: string) => unit.stats.find((s: any) => s.stat === stat)?.value;

    // unit2 as an advanced-class unit at the given rank.
    async function loginWithWarhawk(steamId: string, rank: number) {
        const { session_key } = await loginPlayer(steamId);
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const unit = acc.roster_json.find((u: any) => u.id === "unit2")!;
        unit.entityClass = "warhawk";
        unit.stats.find((s: any) => s.stat === "RANK").value = rank;
        return { session_key, session, acc, unit };
    }

    it("promotes rank 1 → 2 into an advanced class for 20 renown", async () => {
        const { session_key } = await loginPlayer("310");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const unit = acc.roster_json.find((u: any) => u.id === "unit1")!;

        const res = await promote(session_key, { unit_id: "unit1", name: "IverNew", class_id: "bowmaster" });

        expect(res.status).toBe(200);
        expect(rankOf(unit)).toBe(2);
        expect(unit.entityClass).toBe("bowmaster");
        expect(unit.name).toBe("IverNew");
        expect(acc.renown).toBe(980);
        expect(vi.mocked(saveRosterAndSpendRenown)).toHaveBeenCalledOnce();
    });

    it("promotes rank 2 → 3 for 80 renown", async () => {
        const { session_key, acc, unit } = await loginWithWarhawk("311", 2);

        const res = await promote(session_key, { unit_id: "unit2", name: "RookMax", class_id: "warhawk" });

        expect(res.status).toBe(200);
        expect(rankOf(unit)).toBe(3);
        expect(acc.renown).toBe(920);
    });

    // #305 / #388: the game offers this step and prices it at 160. The server used to refuse it
    // as "already at max rank", which players saw as a promotion that failed every time.
    it("promotes rank 3 → 4 for 160 renown", async () => {
        const { session_key, acc, unit } = await loginWithWarhawk("312", 3);

        const res = await promote(session_key, { unit_id: "unit2", name: "RookMax", class_id: "warhawk" });

        expect(res.status).toBe(200);
        expect(rankOf(unit)).toBe(4);
        expect(acc.renown).toBe(840);
        expect(vi.mocked(saveRosterAndSpendRenown).mock.calls[0][2]).toBe(160);
    });

    it("refuses a unit already at its class's highest rank (4)", async () => {
        const { session_key, acc, unit } = await loginWithWarhawk("318", 4);

        const res = await promote(session_key, { unit_id: "unit2", name: "x", class_id: "warhawk" });

        expect(res.status).toBe(400);
        expect(rankOf(unit)).toBe(4);
        expect(acc.renown).toBe(1000);
        expect(vi.mocked(saveRosterAndSpendRenown)).not.toHaveBeenCalled();
    });

    it("refuses a wardog at rank 2 -- that class stops there", async () => {
        const { session_key, acc, unit } = await loginWithWarhawk("319", 2);
        unit.entityClass = "wardog";

        const res = await promote(session_key, { unit_id: "unit2", name: "x", class_id: "wardog" });

        expect(res.status).toBe(400);
        expect(rankOf(unit)).toBe(2);
        expect(acc.renown).toBe(1000);
    });

    it("refuses a base-class unit named for its own class -- a base class stays at rank 1", async () => {
        const { session_key } = await loginPlayer("410");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: "archer" });

        expect(res.status).toBe(400);
        expect(rankOf(unit)).toBe(1);
    });

    it.each([
        ["an advanced class of another base class", "archer", "warhawk"],
        ["another advanced class of the same base class", "bowmaster", "siegearcher"],
        ["the class it was promoted from", "bowmaster", "archer"],
        ["a class the game does not have", "archer", "ghost_class"],
        ["a word every object answers to", "archer", "constructor"],
    ])("refuses a class the unit cannot be promoted into: %s", async (_why, from, to) => {
        const { session_key } = await loginPlayer("411");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const unit = acc.roster_json.find((u: any) => u.id === "unit1")!;
        unit.entityClass = from;

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: to });

        expect(res.status).toBe(400);
        expect(unit.entityClass).toBe(from);
        expect(rankOf(unit)).toBe(1);
        expect(acc.renown).toBe(1000);
        expect(vi.mocked(saveRosterAndSpendRenown)).not.toHaveBeenCalled();
    });

    it("refuses a unit whose stored class the game does not have", async () => {
        const { session_key } = await loginPlayer("412");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        unit.entityClass = "ghost_class";

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: "ghost_class" });

        expect(res.status).toBe(400);
        expect(rankOf(unit)).toBe(1);
    });

    // The 2013 server did this on every change of class. Without it a new Strongarm kept a RANGE
    // number of 1 where its class asks for 2 to 4 (#305), and the game corrected it, with an
    // error line in the player's log, at every sign-in.
    it("brings the unit's numbers into the new class's range when the class changes", async () => {
        const { session_key } = await loginPlayer("413");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        unit.entityClass = "shieldbanger";
        unit.stats = [
            { stat: "RANK", value: 1 },
            { stat: "STRENGTH", value: 8 },
            { stat: "ARMOR", value: 12 },
            { stat: "ABILITY_0", value: 0 },
            { stat: "RANGE", value: 1 },
        ];

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: "strongarm" });

        expect(res.status).toBe(200);
        expect(rankOf(unit)).toBe(2);
        expect(statOf(unit, "RANGE")).toBe(2); // strongarm: 2 to 4
        expect(statOf(unit, "STRENGTH")).toBe(9); // strongarm: 9 to 15
        expect(statOf(unit, "ABILITY_0")).toBe(1); // strongarm: 1 to 3
        expect(statOf(unit, "ARMOR")).toBe(12); // already inside 9 to 15, so untouched
        expect(statOf(unit, "MOVEMENT")).toBe(3); // was missing; starts at the class's lowest
    });

    // As the 2013 server did (EntityDef.checkAbilityRanks): setting RANK also sets each ability
    // rank the class has to RANK minus 1.
    it("sets the ability rank and leaves every other number alone when the class stays the same", async () => {
        const { session_key, unit } = await loginWithWarhawk("414", 2);
        unit.stats.push({ stat: "STRENGTH", value: 99 }); // outside warhawk's range on purpose
        unit.stats.push({ stat: "ABILITY_0", value: 1 });

        const res = await promote(session_key, { unit_id: "unit2", name: "x", class_id: "warhawk" });

        expect(res.status).toBe(200);
        expect(unit.stats).toEqual([
            { stat: "RANK", value: 3 },
            { stat: "STRENGTH", value: 99 },
            { stat: "ABILITY_0", value: 2 }, // warhawk: 1 to 3
        ]);
    });

    it("adds the ability rank when the unit lacked it", async () => {
        const { session_key, unit } = await loginWithWarhawk("416", 3);

        const res = await promote(session_key, { unit_id: "unit2", name: "x", class_id: "warhawk" });

        expect(res.status).toBe(200);
        expect(statOf(unit, "ABILITY_0")).toBe(3);
    });

    it("keeps the ability rank inside the class's range", async () => {
        const { session_key } = await loginPlayer("417");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        unit.entityClass = "spearman";

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: "lancer" });

        expect(res.status).toBe(200);
        expect(rankOf(unit)).toBe(2);
        expect(statOf(unit, "ABILITY_0")).toBe(0); // lancer: 0 to 0, though rank minus 1 is 1
    });

    it("returns 402 when renown is insufficient", async () => {
        const { session_key } = await loginPlayer("313");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.renown = 5;

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: "bowmaster" });
        expect(res.status).toBe(402);
    });

    it("refuses an unknown unit_id with 400 — never 404, which the game re-sends for ever", async () => {
        const { session_key } = await loginPlayer("314");
        const res = await promote(session_key, { unit_id: "ghost", name: "x", class_id: "bowmaster" });
        expect(res.status).toBe(400);
    });

    it("reverts in-memory state when DB throws", async () => {
        const { session_key } = await loginPlayer("315");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const unit = acc.roster_json.find((u: any) => u.id === "unit1")!;
        const before = structuredClone(unit);

        vi.mocked(saveRosterAndSpendRenown).mockRejectedValueOnce(new Error("db down"));

        const res = await promote(session_key, { unit_id: "unit1", name: "ShouldRevert", class_id: "bowmaster" });

        expect(res.status).toBe(500);
        expect(unit).toEqual(before);
        expect(acc.renown).toBe(1000);
    });

    // The game lowers its own counter before it sends a promotion, so this message only
    // confirms the number it already shows. The original server sent it too.
    it("sends the new renown balance after the charge", async () => {
        const { session_key } = await loginPlayer("316");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await promote(session_key, { unit_id: "unit1", name: "IverNew", class_id: "bowmaster" });

        expect(res.status).toBe(200);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(980);
        expect(sent[0].total).toBe(session.accountData!.renown);
        expect(sent[0].user_id).toBe(session.account_id);
    });

    // The game re-sends a promotion the server could not save, so its counter is right again
    // once the re-send goes through. A balance sent here would undo the game's own subtraction
    // just before the re-send repeats it.
    it("sends no renown balance when the promotion is not saved", async () => {
        const { session_key } = await loginPlayer("317");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");
        vi.mocked(saveRosterAndSpendRenown).mockRejectedValueOnce(new Error("db down"));

        const res = await promote(session_key, { unit_id: "unit1", name: "x", class_id: "bowmaster" });

        expect(res.status).toBe(500);
        expect(renownMessages(pushSpy)).toHaveLength(0);
    });

    // #317: the game takes the price off its counter before asking, and never puts it back when
    // the answer is no. The unchanged balance puts the counter right.
    it.each([
        ["the unit is at its highest rank", { unit_id: "unit2", name: "x", class_id: "wardog" }, 1000, 400],
        ["the class is not a direct advancement", { unit_id: "unit1", name: "x", class_id: "warhawk" }, 1000, 400],
        ["the unit does not exist", { unit_id: "ghost", name: "x", class_id: "bowmaster" }, 1000, 400],
        ["the name is missing", { unit_id: "unit1", class_id: "bowmaster" }, 1000, 400],
        ["there is not enough renown", { unit_id: "unit1", name: "x", class_id: "bowmaster" }, 5, 402],
    ])("sends the unchanged renown balance when a promotion is refused: %s", async (_why, body, renown, status) => {
        const { session_key } = await loginPlayer("415");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        acc.renown = renown;
        acc.roster_json.find((u: any) => u.id === "unit2")!.entityClass = "wardog";
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await promote(session_key, body);

        expect(res.status).toBe(status);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(renown);
        expect(sent[0].user_id).toBe(session.account_id);
    });
});

// ──────────────────────────────────────────────
// unit/rename
// ──────────────────────────────────────────────
describe("POST /services/roster/unit/rename/:session_key", () => {
    it("renames the unit and deducts 10 renown", async () => {
        const { session_key } = await loginPlayer("320");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const unit = acc.roster_json.find((u: any) => u.id === "unit1")!;

        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "NewName" });

        expect(res.status).toBe(200);
        expect(unit.name).toBe("NewName");
        expect(acc.renown).toBe(990);
    });

    it("returns 402 when renown < 10", async () => {
        const { session_key } = await loginPlayer("321");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.renown = 9;

        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "x" });
        expect(res.status).toBe(402);
    });

    it("returns 400 for empty name", async () => {
        const { session_key } = await loginPlayer("322");
        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "" });
        expect(res.status).toBe(400);
    });

    it("returns 400 for name longer than 32 chars", async () => {
        const { session_key } = await loginPlayer("323");
        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "x".repeat(33) });
        expect(res.status).toBe(400);
    });

    it("returns 404 for unknown unit_id", async () => {
        const { session_key } = await loginPlayer("324");
        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "ghost", name: "x" });
        expect(res.status).toBe(404);
    });

    it("reverts the name when DB throws", async () => {
        const { session_key } = await loginPlayer("325");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const original = unit.name;

        vi.mocked(saveRosterAndSpendRenown).mockRejectedValueOnce(new Error("db down"));

        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "ShouldRevert" });

        expect(res.status).toBe(500);
        expect(unit.name).toBe(original);
    });

    // Like promotion: the game lowers its own counter before it sends a rename.
    it("sends the new renown balance after the charge", async () => {
        const { session_key } = await loginPlayer("326");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "NewName" });

        expect(res.status).toBe(200);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(990);
        expect(sent[0].total).toBe(session.accountData!.renown);
    });

    // #317: as with a promotion, the game takes the 10 off its counter before asking. It never
    // re-sends a rename, so a rename that could not be saved needs the balance as well.
    it.each([
        ["the name is empty", { unit_id: "unit1", name: "" }, 1000, 400],
        ["the unit does not exist", { unit_id: "ghost", name: "x" }, 1000, 404],
        ["there is not enough renown", { unit_id: "unit1", name: "x" }, 9, 402],
    ])("sends the unchanged renown balance when a rename is refused: %s", async (_why, body, renown, status) => {
        const { session_key } = await loginPlayer("327");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.renown = renown;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unit/rename/${session_key}`).send(body);

        expect(res.status).toBe(status);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(renown);
    });

    it("sends the unchanged renown balance when a rename is not saved", async () => {
        const { session_key } = await loginPlayer("328");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");
        vi.mocked(saveRosterAndSpendRenown).mockRejectedValueOnce(new Error("db down"));

        const res = await request(app)
            .post(`/services/roster/unit/rename/${session_key}`)
            .send({ unit_id: "unit1", name: "ShouldRevert" });

        expect(res.status).toBe(500);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(1000);
    });
});

// ──────────────────────────────────────────────
// unit/retire
// ──────────────────────────────────────────────
describe("POST /services/roster/unit/retire/:session_key", () => {
    it("removes a non-party unit and refunds hire + rank-up renown", async () => {
        const { session_key } = await loginPlayer("330");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const prevLen = acc.roster_json.length;
        const pushSpy = vi.spyOn(session, "pushData");

        // unit2 is warrior RANK 2, not in party. Refund = template.cost (10) + 20 = 30.
        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit2" });

        expect(res.status).toBe(200);
        expect(acc.roster_json).toHaveLength(prevLen - 1);
        expect(acc.renown).toBe(1020);
        expect(vi.mocked(saveRosterAndAddRenown)).toHaveBeenCalledOnce();
        const call = vi.mocked(saveRosterAndAddRenown).mock.calls[0];
        expect(call[2]).toBe(20); // refund delta
        expect(call[3]).toBeUndefined(); // no party arg when party unchanged
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
        expect(vi.mocked(saveRosterAndParty)).not.toHaveBeenCalled();

        // The client only learns about the refund via a pushed RenownMsg — total is absolute, not delta.
        expect(pushSpy).toHaveBeenCalledOnce();
        const pushed = pushSpy.mock.calls[0][0] as any;
        expect(pushed.class).toBe("tbs.srv.util.RenownMsg");
        expect(pushed.total).toBe(1020);
        expect(pushed.user_id).toBe(session.account_id);
    });

    it("removes a party unit and refunds renown with party update in one write", async () => {
        const { session_key } = await loginPlayer("331");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const pushSpy = vi.spyOn(session, "pushData");

        // unit1 is archer RANK 1, in the party. Refund = template.cost (10) + 0 = 10.
        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit1" });

        expect(res.status).toBe(200);
        expect(acc.party_ids_json).not.toContain("unit1");
        expect(acc.renown).toBe(1000);
        expect(vi.mocked(saveRosterAndAddRenown)).toHaveBeenCalledOnce();
        const call = vi.mocked(saveRosterAndAddRenown).mock.calls[0];
        expect(call[2]).toBe(0); // refund delta
        expect(call[3]).toEqual([]); // party arg is the new (emptied) party
        expect(vi.mocked(saveRosterAndParty)).not.toHaveBeenCalled();

        expect(pushSpy).toHaveBeenCalledOnce();
        const pushed = pushSpy.mock.calls[0][0] as any;
        expect(pushed.class).toBe("tbs.srv.util.RenownMsg");
        expect(pushed.total).toBe(1000);
    });

    it("refunds 100 renown for a rank-3 unit (hire 0 + 20 + 80)", async () => {
        const { session_key } = await loginPlayer("334");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        acc.roster_json.find((u: any) => u.id === "unit2")!.stats.find((s: any) => s.stat === "RANK")!.value = 3;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit2" });

        expect(res.status).toBe(200);
        expect(acc.renown).toBe(1100);
        const call = vi.mocked(saveRosterAndAddRenown).mock.calls[0];
        expect(call[2]).toBe(100);

        expect(pushSpy).toHaveBeenCalledOnce();
        const pushed = pushSpy.mock.calls[0][0] as any;
        expect(pushed.total).toBe(1100);
    });

    // The third promotion costs 160 (#305), so a unit at the top rank gives back all three prices.
    it("refunds 260 renown for a rank-4 unit (20 + 80 + 160)", async () => {
        const { session_key } = await loginPlayer("339");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        acc.roster_json.find((u: any) => u.id === "unit2")!.stats.find((s: any) => s.stat === "RANK")!.value = 4;

        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit2" });

        expect(res.status).toBe(200);
        expect(acc.renown).toBe(1260);
        expect(vi.mocked(saveRosterAndAddRenown).mock.calls[0][2]).toBe(260);
    });

    it("refunds promotion renown regardless of entityClass", async () => {
        const { session_key } = await loginPlayer("335");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        // unit2 is RANK 2. entityClass no longer affects the refund (#95: hire cost is
        // never refunded), so even an unknown class still returns the rank-up renown.
        acc.roster_json.find((u: any) => u.id === "unit2")!.entityClass = "ghost_class";
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit2" });

        expect(res.status).toBe(200);
        expect(acc.renown).toBe(1020); // 20 (rank-up), no hire cost
        expect(acc.roster_json.find((u: any) => u.id === "unit2")).toBeUndefined();

        expect(pushSpy).toHaveBeenCalledOnce();
        const pushed = pushSpy.mock.calls[0][0] as any;
        expect(pushed.total).toBe(1020);
    });

    it("still dismisses with no refund when template missing and unit is rank 1", async () => {
        const { session_key } = await loginPlayer("336");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        // unit1 is RANK 1, in the party. Unknown class + rank 1 → refund 0.
        acc.roster_json.find((u: any) => u.id === "unit1")!.entityClass = "ghost_class";
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit1" });

        expect(res.status).toBe(200);
        expect(acc.renown).toBe(1000); // unchanged
        expect(acc.party_ids_json).not.toContain("unit1");
        expect(acc.roster_json.find((u: any) => u.id === "unit1")).toBeUndefined();
        const call = vi.mocked(saveRosterAndAddRenown).mock.calls[0];
        expect(call[2]).toBe(0);

        // Push still fires on success even when refund is 0 — keeps the contract simple.
        expect(pushSpy).toHaveBeenCalledOnce();
        const pushed = pushSpy.mock.calls[0][0] as any;
        expect(pushed.total).toBe(1000);

        warnSpy.mockRestore();
    });

    // A unit that is already gone is almost always a re-send of a retire whose reply was lost.
    // The 2013 server answered success; a 404 would be re-sent for ever.
    it("answers 200 for a unit that is not in the roster, and changes nothing", async () => {
        const { session_key } = await loginPlayer("332");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const prevRoster = [...session.accountData!.roster_json];
        const prevRenown = session.accountData!.renown;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "ghost" });

        expect(res.status).toBe(200);
        expect(session.accountData!.roster_json).toEqual(prevRoster);
        expect(session.accountData!.renown).toBe(prevRenown);
        expect(vi.mocked(saveRosterAndAddRenown)).not.toHaveBeenCalled();
        expect(pushSpy).not.toHaveBeenCalled();
    });

    // The game always sends text. A list nested thousands deep used to reach the log line for a
    // missing unit, where printing it failed.
    it.each([
        ["a list holding a real id", JSON.stringify({ unit_id: ["unit2"] })],
        ["a list nested 20,000 deep", `{"unit_id":${"[".repeat(20000)}${"]".repeat(20000)}}`],
    ])("returns 400 for a unit_id that is %s", async (_label, rawBody) => {
        const { session_key } = await loginPlayer("338");
        const res = await request(app)
            .post(`/services/roster/unit/retire/${session_key}`)
            .set("Content-Type", "application/json")
            .send(rawBody);
        expect(res.status).toBe(400);
        expect(vi.mocked(saveRosterAndAddRenown)).not.toHaveBeenCalled();
    });

    it("is safe to repeat: a second copy answers 200 without a second write, refund or message", async () => {
        const { session_key } = await loginPlayer("337");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");

        // unit2 is a rank-2 warrior, so the first retire refunds 20.
        const first = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit2" });
        const second = await request(app)
            .post(`/services/roster/unit/retire/${session_key}`)
            .send({ unit_id: "unit2" });

        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(vi.mocked(saveRosterAndAddRenown)).toHaveBeenCalledOnce();
        expect(session.accountData!.renown).toBe(1020);
        expect(renownMessages(pushSpy)).toHaveLength(1);
    });

    it("returns 500 and leaves roster + renown unchanged when DB throws", async () => {
        const { session_key } = await loginPlayer("333");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const prevLen = session.accountData!.roster_json.length;
        const prevRenown = session.accountData!.renown;
        const pushSpy = vi.spyOn(session, "pushData");

        vi.mocked(saveRosterAndAddRenown).mockRejectedValueOnce(new Error("db down"));

        const res = await request(app).post(`/services/roster/unit/retire/${session_key}`).send({ unit_id: "unit2" });

        expect(res.status).toBe(500);
        expect(session.accountData!.roster_json).toHaveLength(prevLen);
        expect(session.accountData!.renown).toBe(prevRenown);
        expect(pushSpy).not.toHaveBeenCalled();
    });

    it("never refunds the hire cost on retire, so hire→retire can't mint renown (#95)", async () => {
        const { session_key } = await loginPlayer("350");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        acc.renown = 100;

        // Hire a fresh archer — costs 10 after the #95 cost re-arm.
        const hire = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "honest_start_0", new_unit_name: "Honest" });
        expect(hire.status).toBe(200);
        expect(acc.renown).toBe(90); // paid 10

        const retire = await request(app)
            .post(`/services/roster/unit/retire/${session_key}`)
            .send({ unit_id: "honest_start_0" });
        expect(retire.status).toBe(200);

        // Rank-1 unit → refund is promotion renown only (0), NOT the 10 hire cost.
        const call = vi.mocked(saveRosterAndAddRenown).mock.calls[0];
        expect(call[2]).toBe(0);
        expect(acc.renown).toBe(90); // hire cost is gone — no way to net positive
    });
});

// ──────────────────────────────────────────────
// unit/hire
// ──────────────────────────────────────────────
describe("POST /services/roster/unit/hire/:session_key", () => {
    it("hires a unit, appends it to the roster, deducts renown", async () => {
        const { session_key } = await loginPlayer("340");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const prevLen = acc.roster_json.length;
        const prevRenown = acc.renown;

        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "archer_anything", new_unit_name: "Gunnar" });

        expect(res.status).toBe(200);
        expect(acc.roster_json).toHaveLength(prevLen + 1);
        expect(acc.renown).toBeLessThanOrEqual(prevRenown);
        expect(vi.mocked(saveRosterAndSpendRenown)).toHaveBeenCalledOnce();
    });

    // The one route that changes renown and must NOT send the balance. The game takes the
    // hire cost off its counter only when this reply arrives, and a pushed message can reach
    // it before the reply does -- so the cost would come off twice on screen. Promotion and
    // rename are different: the game lowers its counter before sending those.
    it("deliberately sends no renown balance, unlike the other renown routes", async () => {
        const { session_key } = await loginPlayer("348");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "archer_anything", new_unit_name: "Gunnar" });

        expect(res.status).toBe(200);
        expect(session.accountData!.renown).toBe(990); // it did charge (archer costs 10)
        expect(renownMessages(pushSpy)).toHaveLength(0);
    });

    it("refuses an unknown purchasable_unit_id with 400 — never 404, which the game re-sends for ever", async () => {
        const { session_key } = await loginPlayer("341");
        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "unknown_class", new_unit_id: "x_start_0", new_unit_name: "x" });
        expect(res.status).toBe(400);
    });

    it("allows hiring when renown is 0 since cost is 0", async () => {
        const { session_key } = await loginPlayer("342");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.renown = 0;

        // archer_vet still costs 0 after the #95 cost re-arm (archer=10, archer_exp=25).
        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer_vet", new_unit_id: "x_start_0", new_unit_name: "x" });
        expect(res.status).toBe(200);
    });

    it("returns 400 when barracks are full", async () => {
        const { session_key } = await loginPlayer("343");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        // Capacity is roster_rows * 9. Set roster_rows so length == capacity.
        // Pad with placeholders so we don't exceed an integer roster_rows.
        const targetRows = Math.ceil(acc.roster_json.length / 9) || 1;
        while (acc.roster_json.length < targetRows * 9) {
            acc.roster_json.push({ id: `pad_${acc.roster_json.length}`, entityClass: "archer", stats: [] });
        }
        acc.roster_rows = targetRows;

        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "x_start_0", new_unit_name: "x" });
        expect(res.status).toBe(400);
        expect(res.body.error).toContain("barracks full");
    });

    // The game names a new unit itself ("archer_0") and keeps using that name on screen, so the
    // server must store it unchanged. It used to rename it, and every later request about the
    // unit in that session then named a unit the server did not have (#304).
    it("stores the unit under the id the game sent", async () => {
        const { session_key } = await loginPlayer("344");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;

        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Third" });

        expect(res.status).toBe(200);
        const hired = acc.roster_json[acc.roster_json.length - 1];
        expect(hired.id).toBe("archer_0");
        expect(hired.entityClass).toBe("archer");
    });

    it("returns 400 when a unit this session did not hire already has the id", async () => {
        const { session_key } = await loginPlayer("345");
        const session = sessionHandler.getSession("session_key", session_key)!;
        // A unit from an earlier sign-in, so it cannot be a re-send of a hire from this one.
        session.accountData!.roster_json.push({ id: "archer_start_0", entityClass: "archer", stats: [] });

        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "archer_start_0", new_unit_name: "Dupe" });

        expect(res.status).toBe(400);
        expect(vi.mocked(saveRosterAndSpendRenown)).not.toHaveBeenCalled();
    });

    it("lets the game use an id again once its unit has been retired", async () => {
        const { session_key } = await loginPlayer("346");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        acc.roster_json.push({ id: "axeman_0", entityClass: "axeman", stats: [{ stat: "RANK", value: 1 }] });

        const retire = await request(app)
            .post(`/services/roster/unit/retire/${session_key}`)
            .send({ unit_id: "axeman_0" });
        expect(retire.status).toBe(200);

        const hire = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "axeman", new_unit_id: "axeman_0", new_unit_name: "Reborn" });

        expect(hire.status).toBe(200);
        expect(acc.roster_json.filter((u: any) => u.id === "axeman_0")).toHaveLength(1);
    });

    // After a retire the game may hand the same id to its next hire of that unit. That is a new
    // hire, charged again, not a repeat of the first one.
    it("treats a hire under an id this session hired and then retired as a new hire", async () => {
        const { session_key } = await loginPlayer("347");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const body = { purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Gunnar" };

        const first = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);
        const retire = await request(app)
            .post(`/services/roster/unit/retire/${session_key}`)
            .send({ unit_id: "archer_0" });
        expect(session.hiredIds.has("archer_0")).toBe(false);
        const again = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);

        expect([first.status, retire.status, again.status]).toEqual([200, 200, 200]);
        expect(acc.roster_json.filter((u: any) => u.id === "archer_0")).toHaveLength(1);
        expect(vi.mocked(saveRosterAndSpendRenown)).toHaveBeenCalledTimes(2);
        expect(acc.renown).toBe(980); // archer costs 10, charged for both hires
    });

    // The game re-sends a hire whose reply was lost, with the same id. The repeat must neither add
    // a second unit nor charge again, and must answer success so the game adds the unit on screen.
    it("is safe to repeat: a second copy adds no unit, charges nothing and answers 200", async () => {
        const { session_key } = await loginPlayer("400");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const prevLen = acc.roster_json.length;
        const pushSpy = vi.spyOn(session, "pushData");
        const body = { purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Gunnar" };

        const first = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);
        const second = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);

        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(acc.roster_json).toHaveLength(prevLen + 1);
        expect(acc.renown).toBe(990); // archer costs 10, charged once
        expect(vi.mocked(saveRosterAndSpendRenown)).toHaveBeenCalledOnce();
        expect(renownMessages(pushSpy)).toHaveLength(0);
    });

    it("still answers 200 to a repeat when the first hire spent the last of the renown", async () => {
        const { session_key } = await loginPlayer("401");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.renown = 10; // exactly one archer
        const body = { purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Gunnar" };

        const first = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);
        const second = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);

        expect(first.status).toBe(200);
        expect(second.status).toBe(200); // not 402
        expect(session.accountData!.renown).toBe(0);
    });

    it("still answers 200 to a repeat when the first hire filled the last barracks slot", async () => {
        const { session_key } = await loginPlayer("402");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        // One row of nine, with one slot left for the hire.
        acc.roster_rows = 1;
        while (acc.roster_json.length < 8) {
            acc.roster_json.push({ id: `pad_${acc.roster_json.length}`, entityClass: "archer", stats: [] });
        }
        const body = { purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Gunnar" };

        const first = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);
        const second = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);

        expect(first.status).toBe(200);
        expect(second.status).toBe(200); // not "barracks full"
        expect(acc.roster_json).toHaveLength(9);
    });

    // The game keeps re-sending for as long as a failure lasts, so a re-send can arrive long after
    // the hire it repeats. It must still be recognised, or the game shows "Hiring Failed" for a unit
    // it was charged for.
    it("still answers 200 to a repeat that arrives half an hour after the hire", async () => {
        const { session_key } = await loginPlayer("403");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const prevLen = acc.roster_json.length;
        const t0 = Date.now();
        const nowSpy = vi.spyOn(Date, "now").mockReturnValue(t0);
        try {
            const body = { purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Gunnar" };
            const first = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);
            expect(first.status).toBe(200);

            nowSpy.mockReturnValue(t0 + 30 * 60_000);
            const late = await request(app).post(`/services/roster/unit/hire/${session_key}`).send(body);
            expect(late.status).toBe(200);
            expect(acc.roster_json).toHaveLength(prevLen + 1);
            expect(acc.renown).toBe(990); // archer costs 10, charged once
        } finally {
            nowSpy.mockRestore();
        }
    });

    it("refuses the same id for a different class, even straight after hiring it", async () => {
        const { session_key } = await loginPlayer("404");
        const first = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: "archer_0", new_unit_name: "Gunnar" });
        const other = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "axeman", new_unit_id: "archer_0", new_unit_name: "Gunnar" });

        expect(first.status).toBe(200);
        expect(other.status).toBe(400);
    });

    // A list must be refused by its type: the pattern test alone would read ["archer_0"] as
    // "archer_0" and let it through, and the list would be stored as the unit's id.
    it.each([
        ["a character outside letters, digits and _", "archer-0"],
        ["65 characters", "a".repeat(65)],
        ["a list holding a valid id", ["archer_0"]],
    ])("returns 400 for an id with %s", async (_label, badId) => {
        const { session_key } = await loginPlayer("405");
        const res = await request(app)
            .post(`/services/roster/unit/hire/${session_key}`)
            .send({ purchasable_unit_id: "archer", new_unit_id: badId, new_unit_name: "x" });
        expect(res.status).toBe(400);
        expect(vi.mocked(saveRosterAndSpendRenown)).not.toHaveBeenCalled();
    });

    // Each hired unit must get its own stats. Hire used to hand each unit the template's own set
    // of stats rather than a copy, so every unit of that kind hired since the last restart shared
    // one set with the template itself: promoting one promoted them all, and every later hire, for every
    // player, started at the promoted rank. The game then showed rank 1 and offered a promotion
    // the server refused as "already at max rank".
    it("gives each hired unit its own stats, so promoting one changes no other unit", async () => {
        const { session_key } = await loginPlayer("406");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        const hire = (id: string) =>
            request(app)
                .post(`/services/roster/unit/hire/${session_key}`)
                .send({ purchasable_unit_id: "shieldbanger_exp", new_unit_id: id, new_unit_name: "x" });
        const rankOf = (id: string) =>
            acc.roster_json.find((u: any) => u.id === id).stats.find((s: any) => s.stat === "RANK").value;

        expect((await hire("shieldbanger_0")).status).toBe(200);
        expect((await hire("shieldbanger_1")).status).toBe(200);
        const promote = await request(app)
            .post(`/services/roster/unit/promote/${session_key}`)
            .send({ unit_id: "shieldbanger_0", name: "x", class_id: "provoker" });
        expect(promote.status).toBe(200);
        expect((await hire("shieldbanger_2")).status).toBe(200);

        expect(rankOf("shieldbanger_0")).toBe(2);
        expect(rankOf("shieldbanger_1")).toBe(1); // hired before the promotion
        expect(rankOf("shieldbanger_2")).toBe(1); // hired after it, from the template
    });
});

// ──────────────────────────────────────────────
// unit/stats/purchase
// ──────────────────────────────────────────────
describe("POST /services/roster/unit/stats/purchase/:session_key", () => {
    it("applies a single valid stat delta", async () => {
        const { session_key } = await loginPlayer("350");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [2] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr + 2);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("accepts delta = 0 as a no-op (issue #71 — client sometimes includes unchanged stats in a batched confirm)", async () => {
        const { session_key } = await loginPlayer("351");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [0] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("returns 400 for delta > 20", async () => {
        const { session_key } = await loginPlayer("352");
        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [21] });
        expect(res.status).toBe(400);
    });

    it("applies a batched delta of 6 (issue #71 regression — old code 400'd anything > 5)", async () => {
        const { session_key } = await loginPlayer("380");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [6] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr + 6);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("applies a batched delta of 20 at the upper bound", async () => {
        const { session_key } = await loginPlayer("381");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [20] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr + 20);
    });

    it("applies a negative delta — lowering a stat is legitimate (issue #118; client right-click decrements)", async () => {
        const { session_key } = await loginPlayer("382");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [-2] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr - 2);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("applies a mixed raise+lower batch in one confirm (issue #118 regression — reallocated points)", async () => {
        const { session_key } = await loginPlayer("385");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;
        const originalArm = unit.stats.find((s: any) => s.stat === "ARMOR").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH", "ARMOR"], deltas: [2, -1] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr + 2);
        expect(unit.stats.find((s: any) => s.stat === "ARMOR").value).toBe(originalArm - 1);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("returns 400 when a delta would drive the resulting value below 0", async () => {
        const { session_key } = await loginPlayer("386");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value; // fixture: 7

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [-8] });

        expect(res.status).toBe(400);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("mixed batch with one zero-delta and one non-zero delta applies only the non-zero", async () => {
        const { session_key } = await loginPlayer("383");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;
        const originalArm = unit.stats.find((s: any) => s.stat === "ARMOR").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH", "ARMOR"], deltas: [0, 3] });

        expect(res.status).toBe(200);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr);
        expect(unit.stats.find((s: any) => s.stat === "ARMOR").value).toBe(originalArm + 3);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("rejects a batch where one stat is over-cap (validate-all-before-mutate)", async () => {
        const { session_key } = await loginPlayer("384");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;
        const originalArm = unit.stats.find((s: any) => s.stat === "ARMOR").value;

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH", "ARMOR"], deltas: [3, 21] });

        expect(res.status).toBe(400);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr);
        expect(unit.stats.find((s: any) => s.stat === "ARMOR").value).toBe(originalArm);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("returns 400 for a non-integer delta", async () => {
        const { session_key } = await loginPlayer("353");
        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [1.5] });
        expect(res.status).toBe(400);
    });

    it("returns 400 for duplicate stat names", async () => {
        const { session_key } = await loginPlayer("354");
        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH", "STRENGTH"], deltas: [1, 1] });
        expect(res.status).toBe(400);
    });

    it("returns 400 for an unknown stat name", async () => {
        const { session_key } = await loginPlayer("355");
        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["INVISIBLE_STAT"], deltas: [1] });
        expect(res.status).toBe(400);
    });

    it("refuses an unknown unit_id with 400 — never 404, which the game re-sends for ever", async () => {
        const { session_key } = await loginPlayer("356");
        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "ghost", stats: ["STRENGTH"], deltas: [1] });
        expect(res.status).toBe(400);
    });

    it("reverts all stat values when DB throws", async () => {
        const { session_key } = await loginPlayer("357");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        const originalStr = unit.stats.find((s: any) => s.stat === "STRENGTH").value;

        vi.mocked(saveRoster).mockRejectedValueOnce(new Error("db down"));

        const res = await request(app)
            .post(`/services/roster/unit/stats/purchase/${session_key}`)
            .send({ unit_id: "unit1", stats: ["STRENGTH"], deltas: [3] });

        expect(res.status).toBe(500);
        expect(unit.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(originalStr);
    });
});

// ──────────────────────────────────────────────
// unlock (expand barracks)
// ──────────────────────────────────────────────
describe("POST /services/roster/unlock/:session_key", () => {
    it("increments roster_rows and deducts 60 renown", async () => {
        const { session_key } = await loginPlayer("360");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const acc = session.accountData!;
        acc.roster_rows = 5; // below MAX_ROSTER_ROWS=8 so the unlock is allowed
        const prevRows = acc.roster_rows;
        const prevRenown = acc.renown;

        const res = await request(app).post(`/services/roster/unlock/${session_key}`);

        expect(res.status).toBe(200);
        expect(acc.roster_rows).toBe(prevRows + 1);
        expect(acc.renown).toBe(prevRenown - 60);
    });

    it("returns 402 when renown < 60 before the DB call", async () => {
        const { session_key } = await loginPlayer("361");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.roster_rows = 5;
        session.accountData!.renown = 59;

        const res = await request(app).post(`/services/roster/unlock/${session_key}`);
        expect(res.status).toBe(402);
        expect(vi.mocked(expandBarracks)).not.toHaveBeenCalled();
    });

    it("returns 402 when expandBarracks returns false (race condition at DB level)", async () => {
        const { session_key } = await loginPlayer("362");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.roster_rows = 5;
        vi.mocked(expandBarracks).mockResolvedValueOnce(false);
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unlock/${session_key}`);
        expect(res.status).toBe(402);
        expect(renownMessages(pushSpy)).toHaveLength(0);
    });

    it("returns 500 when expandBarracks throws", async () => {
        const { session_key } = await loginPlayer("363");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.roster_rows = 5;
        vi.mocked(expandBarracks).mockRejectedValueOnce(new Error("db down"));
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unlock/${session_key}`);
        expect(res.status).toBe(500);
        expect(renownMessages(pushSpy)).toHaveLength(0);
    });

    // #306: the game adds the row but never touches its own renown counter after an unlock;
    // it waits for the server to send the new balance, as the original server did.
    it("sends the new renown balance after the charge (#306)", async () => {
        const { session_key } = await loginPlayer("365");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.roster_rows = 5;
        const prevRenown = session.accountData!.renown;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post(`/services/roster/unlock/${session_key}`);

        expect(res.status).toBe(200);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(prevRenown - 60);
        expect(sent[0].total).toBe(session.accountData!.renown);
        expect(sent[0].user_id).toBe(session.account_id);
    });

    it("returns 400 when roster_rows already at MAX_ROSTER_ROWS", async () => {
        const { session_key } = await loginPlayer("364");
        const session = sessionHandler.getSession("session_key", session_key)!;
        session.accountData!.roster_rows = 8; // MAX_ROSTER_ROWS
        const prevRenown = session.accountData!.renown;

        const res = await request(app).post(`/services/roster/unlock/${session_key}`);
        expect(res.status).toBe(400);
        expect(res.body.error).toContain("max");
        expect(vi.mocked(expandBarracks)).not.toHaveBeenCalled();
        expect(session.accountData!.renown).toBe(prevRenown); // no renown deducted
    });
});

describe("POST /services/roster/unit/stats/reset/:session_key", () => {
    it("restores unit stats to the purchasable_units template defaults", async () => {
        const { session_key } = await loginPlayer("370");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        unit.stats.find((s: any) => s.stat === "STRENGTH")!.value = 99;

        const res = await request(app)
            .post(`/services/roster/unit/stats/reset/${session_key}`)
            .send({ unit_id: "unit1" });

        expect(res.status).toBe(200);
        const reset = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        expect(reset.stats.find((s: any) => s.stat === "STRENGTH").value).toBe(7);
        expect(reset.stats.find((s: any) => s.stat === "RANK").value).toBe(1);
        expect(reset.stats.length).toBeGreaterThan(2);
        expect(vi.mocked(saveRoster)).toHaveBeenCalledOnce();
    });

    it("returns 400 when unit_id is missing", async () => {
        const { session_key } = await loginPlayer("371");
        const res = await request(app).post(`/services/roster/unit/stats/reset/${session_key}`).send({});
        expect(res.status).toBe(400);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("returns 404 when unit is not in the roster", async () => {
        const { session_key } = await loginPlayer("372");
        const res = await request(app)
            .post(`/services/roster/unit/stats/reset/${session_key}`)
            .send({ unit_id: "missing_unit" });
        expect(res.status).toBe(404);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("rolls back in-memory stats when saveRoster throws", async () => {
        const { session_key } = await loginPlayer("373");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        unit.stats.find((s: any) => s.stat === "STRENGTH")!.value = 99;
        const before = unit.stats.map((s: any) => ({ ...s }));

        vi.mocked(saveRoster).mockRejectedValueOnce(new Error("db down"));

        const res = await request(app)
            .post(`/services/roster/unit/stats/reset/${session_key}`)
            .send({ unit_id: "unit1" });

        expect(res.status).toBe(500);
        const after = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        expect(after.stats).toEqual(before);
    });
});

// ──────────────────────────────────────────────
// unit/variation (the colour a unit wears)
// ──────────────────────────────────────────────
describe("POST /services/roster/unit/variation/:session_key/:unit_id/:variation/:lobby_id", () => {
    // Both units in this file's mock are classes with only ONE colour, so any test that expects
    // a colour change to succeed has to say which colourable class the unit is.
    async function loginWithColourableUnit(steamId: string) {
        const { session_key } = await loginPlayer(steamId);
        const session = sessionHandler.getSession("session_key", session_key)!;
        const unit = session.accountData!.roster_json.find((u: any) => u.id === "unit1")!;
        unit.entityClass = "siegearcher"; // three colours
        unit.appearance_index = 0;
        unit.appearance_acquires = 0;
        return { session_key, session, unit };
    }

    // The lobby id the game really sends is its own number, never 0 -- when the player is not in
    // a room it falls back to a lobby keyed to their own account. Use a realistic one.
    const LOBBY = "5150";

    it("applies the colour and records that the unit now owns it", async () => {
        const { session_key, unit } = await loginWithColourableUnit("500");

        const res = await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/2/${LOBBY}`);

        expect(res.status).toBe(200);
        expect(unit.appearance_index).toBe(2);
        expect(unit.appearance_acquires & (1 << 2)).toBeTruthy();
        expect(vi.mocked(saveRoster)).toHaveBeenCalledTimes(1);
    });

    it("keeps colours the unit already owned when a new one is chosen", async () => {
        // appearance_acquires is a set, not a single value -- picking a second colour must not
        // forget the first, or the player would be asked to buy it again.
        const { session_key, unit } = await loginWithColourableUnit("501");
        unit.appearance_acquires = 1 << 1;

        await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/2/${LOBBY}`);

        expect(unit.appearance_acquires & (1 << 1)).toBeTruthy();
        expect(unit.appearance_acquires & (1 << 2)).toBeTruthy();
    });

    it("is safe to repeat: the same colour again succeeds and writes nothing", async () => {
        const { session_key, unit } = await loginWithColourableUnit("502");
        unit.appearance_index = 2;

        const res = await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/2/${LOBBY}`);

        expect(res.status).toBe(200);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("refuses an unknown unit with 400 — never 404", async () => {
        // 404 is re-sent every second for ever and this transaction is never abandoned, so the
        // code here is the whole point of the test, not an incidental detail.
        const { session_key } = await loginWithColourableUnit("503");

        const res = await request(app).post(`/services/roster/unit/variation/${session_key}/nosuchunit/1/${LOBBY}`);

        expect(res.status).toBe(400);
        expect(res.status).not.toBe(404);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("refuses a colour this unit's class does not have with 400 — never 404", async () => {
        // Colour 2 exists for a siege archer but not for a plain archer, which has only one.
        const { session_key, session } = await loginWithColourableUnit("504");
        session.accountData!.roster_json.find((u: any) => u.id === "unit1")!.entityClass = "archer";

        const res = await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/2/${LOBBY}`);

        expect(res.status).toBe(400);
        expect(res.status).not.toBe(404);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("turns away an address whose colour is not a whole number, before the route sees it", async () => {
        // Not 400, and that is worth understanding rather than 'fixing'. src/app.ts matches this
        // route's exact seven-segment shape to find the session key, and a colour of "-1" does not
        // fit that shape -- so the gate falls back to reading the last segment, finds the lobby id
        // there, knows no session by that name, and answers 403. The request never reaches the
        // handler. That is safe (403 is not re-sent) and unreachable from the real game, which
        // refuses a negative colour on its own side before it sends anything. The handler keeps
        // its own numeric check anyway, so loosening that address match later cannot open a hole.
        const { session_key } = await loginWithColourableUnit("505");

        const res = await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/-1/${LOBBY}`);

        expect(res.status).toBe(403);
        expect(res.status).not.toBe(404);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("puts the unit back as it was when the write fails", async () => {
        const { session_key, unit } = await loginWithColourableUnit("506");
        unit.appearance_index = 1;
        unit.appearance_acquires = 1 << 1;
        vi.mocked(saveRoster).mockRejectedValueOnce(new Error("db down"));

        const res = await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/2/${LOBBY}`);

        expect(res.status).toBe(500);
        expect(unit.appearance_index).toBe(1);
        expect(unit.appearance_acquires).toBe(1 << 1);
    });

    it("refuses the login sentinel in the key position instead of running the handler", async () => {
        // "11" in the key position -- the value the gate once let through without a session on any
        // route. The gate now refuses it itself (#193); the handler's own check stays as a second
        // line of defence.
        const res = await request(app).post(`/services/roster/unit/variation/11/unit1/0/${LOBBY}`);

        expect(res.status).toBe(403);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("survives a promotion — the colour is not lost when the unit changes class", async () => {
        // #119's other half: promote rewrites the whole roster, so a colour set beforehand has to
        // still be there afterwards.
        const { session_key, unit } = await loginWithColourableUnit("507");
        await request(app).post(`/services/roster/unit/variation/${session_key}/unit1/2/${LOBBY}`);

        await request(app)
            .post(`/services/roster/unit/promote/${session_key}`)
            .send({ unit_id: "unit1", name: "Iver", class_id: "bowmaster" });

        expect(unit.appearance_index).toBe(2);
        expect(unit.appearance_acquires & (1 << 2)).toBeTruthy();
    });
});

// ──────────────────────────────────────────────
// /debug/renown (development only). It lives here rather than in debug.test.ts because this
// file already fakes the account database the route writes to.
// ──────────────────────────────────────────────
describe("POST /debug/renown", () => {
    it("sends the new renown balance, so a tester sees the change on screen", async () => {
        const { session_key } = await loginPlayer("390");
        const session = sessionHandler.getSession("session_key", session_key)!;
        const pushSpy = vi.spyOn(session, "pushData");

        const res = await request(app).post("/debug/renown").send({ session_key, amount: 50 });

        expect(res.status).toBe(200);
        const sent = renownMessages(pushSpy);
        expect(sent).toHaveLength(1);
        expect(sent[0].total).toBe(1050);
        expect(sent[0].total).toBe(session.accountData!.renown);
    });

    // #384: a body that is not the right kind of value is refused, not looked up.
    it.each([
        ["session_key an object", { session_key: { toString: "x" }, amount: 1 }],
        ["session_key a number", { session_key: 7, amount: 5 }],
        ["account_id an object", { account_id: { valueOf: "x", toString: "y" }, amount: 1 }],
        ["account_id a list", { account_id: [1], amount: 5 }],
    ])("answers 400 when %s", async (_name, body) => {
        const res = await request(app).post("/debug/renown").send(body);
        expect(res.status).toBe(400);
    });

    // The issue's third body: a one-item list used to be read as its one value, finding the session.
    it("answers 400 when session_key is a one-item list holding a real key", async () => {
        const { session_key } = await loginPlayer("391");
        const res = await request(app)
            .post("/debug/renown")
            .send({ session_key: [session_key], amount: 5 });
        expect(res.status).toBe(400);
    });

    it("still finds the player by account_id given as a number or as text", async () => {
        const { session_key } = await loginPlayer("391");
        const session = sessionHandler.getSession("session_key", session_key)!;
        for (const account_id of [session.account_id, String(session.account_id)]) {
            const res = await request(app).post("/debug/renown").send({ account_id, amount: 1 });
            expect(res.status).toBe(200);
        }
    });
});
