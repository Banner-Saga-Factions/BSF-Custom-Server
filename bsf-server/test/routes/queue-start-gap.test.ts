import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import app from "../../src/app";
import { sessionHandler, reapStaleSessions, SESSION_TTL_MS } from "../../src/services/auth/auth";
import { dequeuePlayer, gameQueue } from "../../src/services/queue";
import { getOrCreateRanking } from "../../src/db/ranking";
import { loginPlayer } from "../helpers";

// #413: a ranked or tournament start reads the player's rating before it joins the queue. These
// tests hold that read open, do something else to the player, and then let it finish. Today's
// database finishes the read in one go, so only a held read opens this gap; the last group in this
// file covers the gap that does open.

vi.mock("../../src/db/account", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/db/account")>()),
    upsertAccount: vi.fn().mockResolvedValue({
        user_id: 123,
        username: "testplayer",
        renown: 100,
        daily_login_streak: 1,
        login_count: 5,
        completed_tutorial: true,
        roster_rows: 2,
        roster_json: [{ id: "unit1", entityClass: "Archer", stats: [{ stat: "RANK", value: 1 }] }],
        party_ids_json: ["unit1"],
    }),
}));

vi.mock("../../src/db/ranking", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/db/ranking")>()),
    getOrCreateRanking: vi.fn(),
}));

const lookup = vi.mocked(getOrCreateRanking);
// One entry per rating read in progress, oldest first. Calling it lets that read finish.
let finishLookup: Array<() => void> = [];

beforeEach(() => {
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    gameQueue.length = 0;
    finishLookup = [];
    lookup.mockReset().mockImplementation(
        () =>
            new Promise((resolve) => {
                finishLookup.push(() => resolve({ battle_elo: 1000 } as any));
            })
    );
});

// supertest sends nothing until the request is waited on, so .then() is what starts it.
function start(session_key: string, body: Record<string, unknown> = {}) {
    return request(app)
        .post(`/services/vs/start/${session_key}`)
        .send({ vs_type: "RANKED", match_handle: 1, ...body })
        .then((res) => res);
}

const lookupsBegun = (count: number) => vi.waitFor(() => expect(finishLookup).toHaveLength(count));

// Waits until a second start has either been answered or begun a rating read of its own, so the
// test does the same thing whether or not the server refuses it.
async function answeredOrLookingUp(reply: Promise<unknown>, count: number) {
    let answered = false;
    void reply.then(() => (answered = true));
    await vi.waitFor(() => expect(answered || finishLookup.length === count).toBe(true));
}

describe("a search whose player goes while it is still starting (#413)", () => {
    it.each(["RANKED", "TOURNEY"])("never joins the queue after a sign-out (%s)", async (vs_type) => {
        const { session_key } = await loginPlayer("701");
        const starting = start(session_key, { vs_type });
        await lookupsBegun(1);

        await request(app).post(`/services/auth/logout/${session_key}`);
        finishLookup[0]();

        const reply = await starting;
        expect(gameQueue).toHaveLength(0);
        expect(reply.status).toBe(409);
    });

    it("never joins the queue after the session is cleared for being quiet too long", async () => {
        const { session_key } = await loginPlayer("702");
        const starting = start(session_key);
        await lookupsBegun(1);

        sessionHandler.getSession("session_key", session_key)!.lastPollAt = Date.now() - SESSION_TTL_MS - 1000;
        reapStaleSessions();
        finishLookup[0]();

        const reply = await starting;
        expect(gameQueue).toHaveLength(0);
        expect(reply.status).toBe(409);
    });

    it("leaves only the new session's search when the player signs in again and searches", async () => {
        const old = await loginPlayer("703");
        const oldStart = start(old.session_key);
        await lookupsBegun(1);

        const fresh = await loginPlayer("703");
        const freshStart = start(fresh.session_key);
        await lookupsBegun(2);
        finishLookup[0]();
        const oldReply = await oldStart;
        expect(gameQueue).toHaveLength(0);
        expect(oldReply.status).toBe(409);

        finishLookup[1]();
        expect((await freshStart).status).toBe(200);
        expect(gameQueue.map((i) => i.session_key)).toEqual([fresh.session_key]);
    });

    // A sign-out, a second sign-in and the clear-out of quiet sessions all take the player out of
    // the queue too. This does not, so it fails if the start stops looking at the session itself.
    it("checks the session itself, not only that the search was taken out", async () => {
        const { session_key } = await loginPlayer("704");
        const starting = start(session_key);
        await lookupsBegun(1);

        sessionHandler.removeSession(session_key);
        finishLookup[0]();

        const reply = await starting;
        expect(gameQueue).toHaveLength(0);
        expect(reply.status).toBe(409);
    });
});

// The check and the join must happen in one go, so this signs the player out at each step.
describe("a sign-out in the instant the rating arrives (#413)", () => {
    it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])("leaves no search behind, %i steps after it", async (steps) => {
        const { session_key } = await loginPlayer("709");
        const starting = start(session_key);
        await lookupsBegun(1);

        finishLookup[0]();
        for (let i = 0; i < steps; i++) await Promise.resolve();
        dequeuePlayer(session_key);
        sessionHandler.removeSession(session_key);

        await starting;
        expect(gameQueue).toHaveLength(0);
    });
});

describe("two starts from one player close together (#413)", () => {
    it.each(["RANKED", "TOURNEY", "QUICK"])("leaves one search when the second is %s", async (vs_type) => {
        const { session_key } = await loginPlayer("705");
        const first = start(session_key);
        await lookupsBegun(1);
        const second = start(session_key, { vs_type });
        await answeredOrLookingUp(second, 2);

        finishLookup.forEach((finish) => finish());

        const replies = await Promise.all([first, second]);
        expect(gameQueue.map((i) => i.type)).toEqual(["RANKED"]);
        expect(replies.map((r) => r.status)).toEqual([200, 409]);
    });

    // Guards the fix, not the bug: if a finished start were not forgotten, the player could not
    // search again after their match.
    it("lets the player search again once the first search has left the queue", async () => {
        const { session_key } = await loginPlayer("706");
        lookup.mockRejectedValueOnce(new Error("database is locked"));
        expect((await start(session_key)).status).toBe(200);
        gameQueue.length = 0; // as when the search becomes a battle

        lookup.mockResolvedValueOnce({ battle_elo: 1000 } as any);
        expect((await start(session_key)).status).toBe(200);
        expect(gameQueue).toHaveLength(1);
    });
});

describe("cancelling a search that is still starting (#413)", () => {
    it("never joins the queue", async () => {
        const { session_key } = await loginPlayer("707");
        const starting = start(session_key);
        await lookupsBegun(1);

        expect((await request(app).post(`/services/vs/cancel/${session_key}`)).status).toBe(200);
        finishLookup[0]();

        const reply = await starting;
        expect(gameQueue).toHaveLength(0);
        expect(reply.status).toBe(409);
    });

    // What the game does when the player changes the kind of match mid-search: cancel, then start.
    it("keeps only the new search when the player cancels and starts again at once", async () => {
        const { session_key } = await loginPlayer("708");
        const first = start(session_key, { timer: 45 });
        await lookupsBegun(1);
        await request(app).post(`/services/vs/cancel/${session_key}`);
        const second = start(session_key, { timer: 30 });
        await lookupsBegun(2);

        finishLookup.forEach((finish) => finish());

        const replies = await Promise.all([first, second]);
        expect(gameQueue.map((i) => i.timer)).toEqual([30]);
        expect(replies.map((r) => r.status)).toEqual([409, 200]);
    });
});

// The sign-in check in app.ts passes a request on, and another request can be handled before the
// start itself runs. This ends the session right after that check has read it.
describe("a session that ends between the sign-in check and the start (#413)", () => {
    it.each(["QUICK", "FRIEND", "RANKED"])("never joins the queue (%s)", async (vs_type) => {
        const { session_key } = await loginPlayer("710");
        lookup.mockReset().mockResolvedValue({ battle_elo: 1000 } as any);
        const getSession = sessionHandler.getSession;
        const spy = vi.spyOn(sessionHandler, "getSession").mockImplementationOnce((key, value) => {
            const session = getSession(key, value);
            dequeuePlayer(session_key);
            sessionHandler.removeSession(session_key);
            return session;
        });

        const reply = await start(session_key, { vs_type });
        spy.mockRestore();

        expect(gameQueue).toHaveLength(0);
        expect(reply.status).toBe(409);
    });
});
