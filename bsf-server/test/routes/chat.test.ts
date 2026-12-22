import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import app from "../../src/app";
import { sessionHandler } from "../../src/services/auth/auth";
import { battleHandler } from "../../src/services/battle/Battle";
import { gameQueue } from "../../src/services/queue";
import { loginPlayer } from "../helpers";

vi.mock("../../src/db/account", () => ({
    upsertAccount: vi.fn().mockImplementation(async (steam_id: string) => ({
        user_id: Number(steam_id),
        username: `player_${steam_id}`,
        renown: 100,
        daily_login_streak: 1,
        login_count: 1,
        completed_tutorial: true,
        roster_rows: 2,
        roster_json: [
            { id: "unit1", entityClass: "Archer", stats: [{ stat: "RANK", value: 1 }] },
            { id: "unit2", entityClass: "Warrior", stats: [{ stat: "RANK", value: 2 }] },
        ],
        party_ids_json: ["unit1", "unit2"],
    })),
    addRenown: vi.fn().mockResolvedValue(undefined),
    saveParty: vi.fn().mockResolvedValue(undefined),
    saveRoster: vi.fn().mockResolvedValue(undefined),
    saveRosterAndSpendRenown: vi.fn().mockResolvedValue(undefined),
    saveRosterAndParty: vi.fn().mockResolvedValue(undefined),
    expandBarracks: vi.fn().mockResolvedValue(true),
    getAccountByUserId: vi.fn().mockResolvedValue(null),
    getAccountById: vi.fn().mockResolvedValue(null),
    parseRow: vi.fn(),
}));

beforeEach(() => {
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    gameQueue.length = 0;
    battleHandler.getBattles().forEach((b) => battleHandler.removeBattle(b.battle_id));
});

describe("POST /services/chat/global/:session_key", () => {
    it("delivers the message to all connected sessions", async () => {
        const a = await loginPlayer("601");
        const b = await loginPlayer("602");

        const sessionA = sessionHandler.getSession("session_key", a.session_key)!;
        const sessionB = sessionHandler.getSession("session_key", b.session_key)!;

        // Clear initial poll data so we can detect only the chat message
        sessionA.data = [];
        sessionB.data = [];

        const res = await request(app)
            .post(`/services/chat/global/${a.session_key}`)
            .set("Content-Type", "text/plain")
            .send("hello world");

        expect(res.status).toBe(200);
        expect(sessionA.data).toHaveLength(1);
        expect(sessionA.data[0]).toMatchObject({ msg: "hello world", room: "global" });
        expect(sessionB.data).toHaveLength(1);
        expect(sessionB.data[0]).toMatchObject({ msg: "hello world", room: "global" });
    });
});

describe("POST /services/chat/:room/:session_key (battle room)", () => {
    it("delivers the message only to battle participants", async () => {
        const a = await loginPlayer("603");
        const b = await loginPlayer("604");
        const c = await loginPlayer("605");

        // Create a battle between a and b
        await request(app).post(`/services/vs/start/${a.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });
        await request(app).post(`/services/vs/start/${b.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });

        const battle = battleHandler.getBattles().find((bt) => a.session_key in bt.parties)!;
        expect(battle).toBeDefined();

        const sessionA = sessionHandler.getSession("session_key", a.session_key)!;
        const sessionB = sessionHandler.getSession("session_key", b.session_key)!;
        const sessionC = sessionHandler.getSession("session_key", c.session_key)!;

        sessionA.data = [];
        sessionB.data = [];
        sessionC.data = [];

        const res = await request(app)
            .post(`/services/chat/${battle.battle_id}/${a.session_key}`)
            .set("Content-Type", "text/plain")
            .send("battle chat");

        expect(res.status).toBe(200);
        expect(sessionA.data).toHaveLength(1);
        expect(sessionB.data).toHaveLength(1);
        // c is not in the battle — should receive nothing
        expect(sessionC.data).toHaveLength(0);
    });

    it("sends nothing when the session has no battle_id", async () => {
        const a = await loginPlayer("606");
        const b = await loginPlayer("607");

        const sessionB = sessionHandler.getSession("session_key", b.session_key)!;
        sessionB.data = [];

        // room is a non-"global" string but session.battle_id is undefined
        const res = await request(app)
            .post(`/services/chat/some-room/${a.session_key}`)
            .set("Content-Type", "text/plain")
            .send("lost message");

        expect(res.status).toBe(200);
        expect(sessionB.data).toHaveLength(0);
    });

    // The game sends battle chat to the room named by the battle_id the server gave it. A line
    // for any other room (a friend-lobby line, say) must not reach the battle opponent.
    it("delivers nothing to the battle when a battle player writes to a room that is not their battle", async () => {
        const a = await loginPlayer("608");
        const b = await loginPlayer("609");
        await request(app).post(`/services/vs/start/${a.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });
        await request(app).post(`/services/vs/start/${b.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });
        expect(battleHandler.getBattles().find((bt) => a.session_key in bt.parties)).toBeDefined();

        const sessionA = sessionHandler.getSession("session_key", a.session_key)!;
        const sessionB = sessionHandler.getSession("session_key", b.session_key)!;
        sessionA.data = [];
        sessionB.data = [];

        const res = await request(app)
            .post(`/services/chat/lobby-608/${a.session_key}`)
            .set("Content-Type", "text/plain")
            .send("not for the battle");

        expect(res.status).toBe(200);
        expect(sessionA.data).toHaveLength(0);
        expect(sessionB.data).toHaveLength(0);
    });
});

describe("POST /services/chat/global/:session_key -- what a line may carry", () => {
    const sendText = (session_key: string, text: string) =>
        request(app).post(`/services/chat/global/${session_key}`).set("Content-Type", "text/plain").send(text);

    async function twoPlayers(idA: string, idB: string) {
        const a = await loginPlayer(idA);
        const b = await loginPlayer(idB);
        const sessionA = sessionHandler.getSession("session_key", a.session_key)!;
        const sessionB = sessionHandler.getSession("session_key", b.session_key)!;
        sessionA.data = [];
        sessionB.data = [];
        return { a, b, sessionA, sessionB };
    }

    it("delivers nothing when the body is JSON rather than text", async () => {
        const { a, sessionB } = await twoPlayers("620", "621");

        const res = await request(app)
            .post(`/services/chat/global/${a.session_key}`)
            .set("Content-Type", "application/json")
            .send({ text: "hi" });

        expect(res.status).toBe(200);
        expect(sessionB.data).toHaveLength(0);
    });

    it("delivers a line of 140 characters, the game's own limit", async () => {
        const { a, sessionB } = await twoPlayers("622", "623");

        await sendText(a.session_key, "x".repeat(140));

        expect(sessionB.data).toHaveLength(1);
        expect(sessionB.data[0].msg).toBe("x".repeat(140));
    });

    it("answers 200 but delivers nothing for a line of 141 characters", async () => {
        const { a, sessionB } = await twoPlayers("624", "625");

        const res = await sendText(a.session_key, "x".repeat(141));

        expect(res.status).toBe(200);
        expect(sessionB.data).toHaveLength(0);
    });

    it("keeps only plain text", async () => {
        const { a, sessionB } = await twoPlayers("626", "627");

        await sendText(a.session_key, "<b>hi</b>");

        expect(sessionB.data).toHaveLength(1);
        expect(sessionB.data[0].msg).toBe("bhi/b");
    });

    // The game reads each poll reply in one piece, so a line that looks like the server's own
    // packaging must arrive as written and leave the reply readable.
    it("delivers a line that looks like the old packaging placeholder unchanged, in a readable reply", async () => {
        const { a, b, sessionB } = await twoPlayers("631", "632");

        await sendText(a.session_key, "__RAWINT_01__");
        const poll = await request(app).get(`/services/game/${b.session_key}`);

        expect(poll.status).toBe(200);
        expect(() => JSON.parse(poll.text)).not.toThrow();
        expect(JSON.parse(poll.text)).toEqual([expect.objectContaining({ msg: "__RAWINT_01__" })]);
        expect(sessionB.data).toHaveLength(0);
    });

    it("delivers nothing when a line was only markup", async () => {
        const { a, sessionB } = await twoPlayers("628", "629");

        await sendText(a.session_key, "<<>> &#60;");

        expect(sessionB.data).toHaveLength(0);
    });

    it("names the sender by their player number, as the game expects", async () => {
        // A Steam number, so the player number and the Steam number differ.
        const { a, sessionA, sessionB } = await twoPlayers("76561197960265999", "630");
        expect(sessionA.user_id).not.toBe(sessionA.account_id);

        await sendText(a.session_key, "hello");

        expect(sessionB.data[0].user).toBe(sessionA.account_id);
    });
});
