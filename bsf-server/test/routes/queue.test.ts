import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import app from "../../src/app";
import { sessionHandler } from "../../src/services/auth/auth";
import { gameQueue } from "../../src/services/queue";
import { loginPlayer } from "../helpers";

vi.mock("../../src/db/account", () => ({
    upsertAccount: vi.fn().mockResolvedValue({
        user_id: 123,
        username: "testplayer",
        renown: 100,
        daily_login_streak: 1,
        login_count: 5,
        completed_tutorial: true,
        roster_rows: 2,
        roster_json: [
            { id: "unit1", entityClass: "Archer", stats: [{ stat: "RANK", value: 1 }] },
            { id: "unit2", entityClass: "Warrior", stats: [{ stat: "RANK", value: 2 }] },
        ],
        party_ids_json: ["unit1", "unit2"],
    }),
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
});

describe("POST /services/vs/start/:session_key", () => {
    it("adds the player to the queue and returns 200 with ServerStatusData", async () => {
        const { session_key } = await loginPlayer("300");
        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle: 1 });

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body[0]).toHaveProperty("class", "tbs.srv.data.ServerStatusData");
        expect(res.body[0]).toHaveProperty("session_count");
    });

    // The game sends a small counting integer and the server sends it back; anything else is
    // stored as 0 so it cannot reach another message.
    it.each([
        ["a list", [[1]]],
        ["an object", { a: 1 }],
        ["text", "7"],
        ["a fraction", 1.5],
    ])("stores a match handle that is %s as 0", async (_label, match_handle) => {
        const { session_key } = await loginPlayer("301");
        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle });

        expect(res.status).toBe(200);
        expect(sessionHandler.getSession("session_key", session_key)!.match_handle).toBe(0);
    });

    it("keeps an integer match handle", async () => {
        const { session_key } = await loginPlayer("302");
        await request(app).post(`/services/vs/start/${session_key}`).send({ vs_type: "QUICK", match_handle: 7 });

        expect(sessionHandler.getSession("session_key", session_key)!.match_handle).toBe(7);
    });

    it("returns 409 when the player is already in the queue", async () => {
        const { session_key } = await loginPlayer("301");

        await request(app).post(`/services/vs/start/${session_key}`).send({ vs_type: "QUICK", match_handle: 1 });

        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle: 1 });

        expect(res.status).toBe(409);
    });

    it("rejects a double-queue even for a large Steam ID where account_id != user_id (#23)", async () => {
        // For a Steam ID above STEAM_ID_BASE, session.account_id is the small 32-bit id,
        // distinct from the 64-bit user_id. Both the duplicate guard and the stored
        // QueueItem must key off account_id; this test pins the stored identity to
        // account_id so a regression that switched it to user_id would be caught.
        const { session_key } = await loginPlayer("76561197960265745");
        const session = sessionHandler.getSession("session_key", session_key)!;
        expect(session.account_id).not.toBe(session.user_id); // precondition: the ids really differ

        const first = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle: 1 });
        expect(first.status).toBe(200);

        const second = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle: 1 });
        expect(second.status).toBe(409);

        expect(gameQueue.length).toBe(1);
        expect(gameQueue[0].account_id).toBe(session.account_id); // stored by account_id (16), not the big user_id
    });

    it("returns 400 for an unknown vs_type", async () => {
        const { session_key } = await loginPlayer("302");
        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "UNKNOWN_MODE", match_handle: 1 });

        expect(res.status).toBe(400);
    });

    // #205 — the request the friend lobby actually sends. Before this, the server
    // answered 400 and both players sat on a spinner with nothing on screen to say why.
    it("accepts a friend match and remembers who was asked for and where", async () => {
        const { session_key } = await loginPlayer("304");
        const session = sessionHandler.getSession("session_key", session_key)!;

        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "FRIEND", forcematch: 999, scene: "beach", match_handle: 1 });

        expect(res.status).toBe(200);
        expect(gameQueue).toHaveLength(1);
        expect(gameQueue[0].forcematch).toBe(999);
        expect(gameQueue[0].scene).toBe("beach");
        expect(gameQueue[0].account_id).toBe(session.account_id);
    });

    it("treats a missing or nonsense opponent as no preference", async () => {
        const { session_key } = await loginPlayer("305");

        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", forcematch: "not-a-number", match_handle: 1 });

        expect(res.status).toBe(200);
        expect(gameQueue[0].forcematch).toBe(0);
        expect(gameQueue[0].scene).toBe("");
    });

    // #213 — THE regression test for this issue. A friend lobby's "Zero" button means
    // no clock at all, and the game honours a zero literally by building no countdown.
    // The server used to drop the number entirely and stamp one on by seat instead, so
    // "no clock" silently became a 30- or 45-second clock (15 outside production).
    it("keeps a request for no clock at all as no clock at all", async () => {
        const { session_key } = await loginPlayer("307");

        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "FRIEND", forcematch: 999, scene: "beach", timer: 0, match_handle: 1 });

        expect(res.status).toBe(200);
        expect(gameQueue[0].timer).toBe(0);
    });

    it("keeps the other lengths the game can ask for", async () => {
        for (const [steamId, asked] of [
            ["308", 30],
            ["309", 60],
            ["310", 45],
        ] as const) {
            gameQueue.length = 0;
            const { session_key } = await loginPlayer(steamId);
            await request(app)
                .post(`/services/vs/start/${session_key}`)
                .send({ vs_type: "QUICK", timer: asked, match_handle: 1 });
            expect(gameQueue[0].timer).toBe(asked);
        }
    });

    // A negative in particular must never survive: the game multiplies this by 1000 and
    // hands the result to a countdown it builds without checking, so a bad value would
    // break the battle screen for BOTH players, not just whoever sent it. Since #222 only
    // the four lengths the game offers get through, so a one-second clock is refused too,
    // and nothing that merely converts to 0 (null, "", false) can turn the clock off.
    it("falls back to the game's own everyday value for anything it cannot use", async () => {
        const cases: Array<[string, unknown]> = [
            ["311", "not-a-number"],
            ["312", -5],
            ["313", 1e9],
            ["314", 22.5],
            ["315", undefined],
            ["316", 1],
            ["317", 300],
            ["318", null],
            ["319", ""],
            ["320", false],
            ["321", true],
            ["322", "30"],
        ];
        for (const [steamId, sent] of cases) {
            gameQueue.length = 0;
            const { session_key } = await loginPlayer(steamId);
            const body: any = { vs_type: "QUICK", match_handle: 1 };
            if (sent !== undefined) body.timer = sent;

            const res = await request(app).post(`/services/vs/start/${session_key}`).send(body);

            expect(res.status).toBe(200);
            expect(gameQueue[0].timer).toBe(45);
        }
    });

    // Asking to play yourself can never be satisfied, so it is refused outright
    // rather than left to sit until the five-minute queue timeout.
    it("returns 400 when a player asks to play themselves", async () => {
        const { session_key } = await loginPlayer("306");
        const session = sessionHandler.getSession("session_key", session_key)!;

        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "FRIEND", forcematch: session.account_id, match_handle: 1 });

        expect(res.status).toBe(400);
        expect(gameQueue).toHaveLength(0);
    });

    it("session_count reflects current queue size", async () => {
        const { session_key } = await loginPlayer("303");
        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle: 1 });

        expect(res.body[0].session_count).toBe(1);
    });

    // #210: whether to announce a new arrival used to be worked out from the queue's length,
    // which also shrinks when matching drops a player whose game has gone. Here a friend asked
    // for this player and then their game died; joining the open queue drops the friend's
    // search, the queue is the same length as before, and the arrival went unannounced.
    it("announces a new arrival even when matching dropped a vanished friend's search", async () => {
        const watcher = await loginPlayer("304");
        const watcherSession = sessionHandler.getSession("session_key", watcher.session_key)!;
        const pushed: any[] = [];
        vi.spyOn(watcherSession, "pushData").mockImplementation((...items: any[]) => {
            pushed.push(...items);
        });

        const { session_key } = await loginPlayer("305");
        const joiner = sessionHandler.getSession("session_key", session_key)!;
        gameQueue.push({
            account_id: 999_999,
            type: "FRIEND",
            power: 0,
            session_key: "key-of-a-game-that-has-gone",
            queuedAt: new Date(),
            elo: 0,
            threshold_power: 0,
            threshold_elo: Number.MAX_SAFE_INTEGER,
            threshold_power_max: 4,
            tourney_id: 0,
            forcematch: joiner.account_id,
            scene: "",
            timer: 45,
        } as any);

        const res = await request(app)
            .post(`/services/vs/start/${session_key}`)
            .send({ vs_type: "QUICK", match_handle: 1 });

        expect(res.status).toBe(200);
        expect(gameQueue.map((i) => i.session_key)).toEqual([session_key]);
        const quick = pushed.filter((m) => m?.class === "tbs.srv.data.VsQueueData" && m.type === "QUICK");
        expect(quick).toHaveLength(1);
        expect(quick[0].counts).toEqual([1]);
        // And the friend's search, which the game cannot show, was never announced.
        expect(pushed.some((m) => m?.type === "FRIEND")).toBe(false);
    });
});
