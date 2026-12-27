import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import request from "supertest";
import { inspect } from "util";
import app from "../../app";
import { sessionHandler } from "./auth";
import { clearHandoffsForTest } from "./discordHandoff";
import { battleHandler } from "../battle/Battle";
import { inTransaction } from "../../db/connection";
import { eraseAccountUnlessSignedIn } from "../accountErasure";
import { UNUSED_LIMIT_MS } from "../../db/rememberedComputers";
import { everythingStored, useRealDatabase } from "../../../test/realDatabase";

// Signing in from a remembered computer (#397), end to end: the game's requests, the browser's
// pages and a real in-memory database. Only Discord itself is a stand-in.

// test/setup.ts swaps this module for one that never touches the database.
vi.unmock("../../db/accountNumbers");

const PLAYER = "1122976027140956221";
const PC = { remember: true };
const NO_LONGER = "This computer is no longer remembered. Sign in through your browser.";

let db: DatabaseSync;

beforeEach(() => {
    db = useRealDatabase();
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    clearHandoffsForTest();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

// Discord's two answers: the token swap, then who the player is.
function stubDiscord(id: string, username: string) {
    const fetchStub = vi
        .fn()
        .mockResolvedValueOnce({ status: 200, json: async () => ({ access_token: "tok", token_type: "Bearer" }) })
        .mockResolvedValueOnce({ status: 200, json: async () => ({ id, username }) });
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
}

const signIn = (password: string, more: Record<string, unknown> = {}) =>
    request(app)
        .post("/services/auth/login/11")
        .send({ username: "x", password, ...more });
const signInRemembered = (token: string) => signIn(`discord-remembered:${token}`);
const forget = (body: object) => request(app).post("/login/discord/forget").send(body);
// Any request with the session key.
const poll = (sessionKey: string) =>
    request(app).post(`/services/game/location/${sessionKey}`).send({ location: "loc_strand" });

type Browser = { ask?: object; tick?: string; id?: string; name?: string };

// The whole first sign-in: the game asks, the player goes through the browser, the game signs in.
async function browserSignIn({ ask = PC, tick = "yes", id = PLAYER, name = "Alette" }: Browser = {}) {
    const h = (await request(app).post("/login/discord/handoff").send(ask)).body as { code: string; key: string };
    const page = await request(app).get(`/login/discord/?code=${h.code}`);
    const confirm = page.text.match(/name="confirm" value="([a-f0-9]+)"/)?.[1] ?? "";
    const start = await request(app)
        .post("/login/discord/start")
        .type("form")
        .set("Cookie", `__Host-bsf_confirm=${confirm}`)
        .send({ code: h.code, confirm, ...(tick ? { remember: tick } : {}) });
    const state = start.headers["set-cookie"][0].match(/__Host-bsf_oauth_state=([a-f0-9]+)/)?.[1] ?? "";
    stubDiscord(id, name);
    const back = await request(app)
        .get(`/login/discord/oauth-callback?code=ok&state=${state}`)
        .set("Cookie", `__Host-bsf_oauth_state=${state}`);
    expect(back.status).toBe(200);
    vi.unstubAllGlobals();
    const res = await signIn(`discord:${h.key}`);
    expect(res.status).toBe(200);
    return { page, back, res, handoff: h };
}

// A first sign-in with the box ticked, and its token.
async function rememberedPlayer(who: Browser = {}): Promise<string> {
    const { res } = await browserSignIn(who);
    expect(res.body.remember_token).toMatch(/^[0-9a-f]{32}\.[0-9a-f]{64}$/);
    return res.body.remember_token;
}

const computers = () => db.prepare("SELECT * FROM remembered_computer").all();
const numbers = () => db.prepare("SELECT * FROM account_numbers").all();

describe("asking to be remembered", () => {
    it("shows an unticked box only when the game asked for one", async () => {
        const asked = (await browserSignIn()).page.text;
        expect(asked).toContain('<input type="checkbox" name="remember" value="yes">');
        expect(asked).toContain("Remember the computer the game is running on.");
        expect(asked).toContain("Do not tick this on a shared computer.");
        expect(asked).not.toContain("checked");

        // Today's game sends {}. Only the JSON value true counts.
        for (const ask of [{}, { remember: "true" }, { remember: 1 }, { remember: false }]) {
            const { page } = await browserSignIn({ ask });
            expect(page.text).toContain("Is this the code shown in your game?");
            expect(page.text).not.toContain("checkbox");
            expect(page.text).not.toMatch(/remember/i);
        }
    });

    it("gives a token when the box was ticked, and the token signs in without Discord", async () => {
        const token = await rememberedPlayer();
        const noDiscord = vi.fn();
        vi.stubGlobal("fetch", noDiscord);

        const res = await signInRemembered(token);

        expect(res.status).toBe(200);
        expect(res.body.session_key).toMatch(/^[0-9a-f]{32}$/);
        expect(res.body.remember_token).toMatch(/^[0-9a-f]{32}\.[0-9a-f]{64}$/);
        expect(res.body.remember_token).not.toBe(token);
        expect(noDiscord).not.toHaveBeenCalled();
        const [session] = sessionHandler.getSessions();
        expect(session.external_id_str).toBe(PLAYER);
        expect(session.account_id).toBe(res.body.user_id);
    });

    it("gives no token and stores nothing when the box was not ticked, or never offered", async () => {
        for (const choice of [{ tick: "" }, { tick: "no" }, { ask: {}, tick: "yes" }]) {
            const { res } = await browserSignIn(choice);
            expect(res.body).not.toHaveProperty("remember_token");
            expect(computers()).toEqual([]);
        }
    });

    it("links the page that forgets them only for a game that can be remembered", async () => {
        const link = 'href="/account/computers"';
        expect((await browserSignIn({ tick: "" })).back.text).toContain(link);
        expect((await browserSignIn({ ask: {} })).back.text).not.toContain(link);
    });

    it("signs the player in, not remembered, when the computer cannot be stored", async () => {
        db.exec("DROP TABLE remembered_computer");
        const { res } = await browserSignIn();
        expect(res.body.session_key).toMatch(/^[0-9a-f]{32}$/);
        expect(res.body).not.toHaveProperty("remember_token");
        expect(sessionHandler.getSession("session_key", res.body.session_key)).toBeDefined();
    });

    it("never gives a Steam sign-in a token, even when it asks", async () => {
        const res = await request(app)
            .post("/services/auth/login/11")
            .send({ steam_id: "123456", password: "kiosk", remember: true, remember_token: "x" });
        expect(res.status).toBe(200);
        expect(res.body).not.toHaveProperty("remember_token");
        expect(computers()).toEqual([]);
    });
});

describe("signing in from a remembered computer", () => {
    it("keeps the player's stored name and number, and ignores any name or Steam number sent", async () => {
        const token = await rememberedPlayer({ name: "Alette" });
        const before = numbers();
        const res = await signIn(`discord-remembered:${token}`, { steam_id: "123456", display_name: "Bolverk" });
        expect(res.body.display_name).toBe("Alette");
        expect(db.prepare("SELECT user_id, username FROM accounts").all()).toEqual([
            { user_id: PLAYER, username: "Alette" },
        ]);
        expect(numbers()).toEqual(before);
    });

    it("lets the old token work again when the reply was lost, until the new session is used", async () => {
        const token = await rememberedPlayer();
        expect((await signInRemembered(token)).status).toBe(200);
        const second = await signInRemembered(token);
        expect(second.status).toBe(200);

        // The game has the reply: it holds the session key that came with the new token.
        expect((await poll(second.body.session_key)).status).toBe(200);

        const late = await signInRemembered(token);
        expect(late.status).toBe(401);
        expect(late.text).toBe(NO_LONGER);
        // Someone holds an old copy, so the newer token stops working too.
        expect(computers()).toEqual([]);
        expect((await signInRemembered(second.body.remember_token)).status).toBe(401);
    });

    it("counts closing the game as having received the reply", async () => {
        const token = await rememberedPlayer();
        const { session_key, remember_token } = (await signInRemembered(token)).body;
        await request(app).post(`/services/auth/logout/${session_key}`).send({});
        expect(computers()).toMatchObject([{ previous_token_hash: null }]);
        // Closing the game does not forget the computer.
        expect((await signInRemembered(remember_token)).status).toBe(200);
    });

    it("tries again at the next request when the confirmation could not be saved", async () => {
        const token = await rememberedPlayer();
        const { session_key } = (await signInRemembered(token)).body;
        vi.mocked(inTransaction).mockImplementationOnce(() => {
            throw new Error("database is locked");
        });
        expect((await poll(session_key)).status).toBe(200);
        expect(computers()).not.toMatchObject([{ previous_token_hash: null }]);
        expect((await poll(session_key)).status).toBe(200);
        expect(computers()).toMatchObject([{ previous_token_hash: null }]);
    });

    it("answers 401 to every refusal, touching no session, battle or player number", async () => {
        const token = await rememberedPlayer();
        const used = (await signInRemembered(token)).body;
        await poll(used.session_key);
        const live = sessionHandler.getSession("session_key", used.session_key);
        if (!live) throw new Error("no session");
        live.battle_id = "still-going";
        const endBattle = vi.spyOn(battleHandler, "removeBattle");
        const before = numbers();

        const [id, secret] = used.remember_token.split(".");
        const refusals: [string, string][] = [
            ["unknown", `${"a".repeat(32)}.${secret}`],
            ["badly shaped", `${id}`],
            ["empty", ""],
            ["replaced", token],
            ["cancelled by the refusal before", used.remember_token],
        ];
        for (const [why, sent] of refusals) {
            const res = await signInRemembered(sent);
            expect([why, res.status, res.text]).toEqual([why, 401, NO_LONGER]);
            expect(res.headers["content-type"]).toContain("text/plain");
        }

        expect(sessionHandler.getSessions()).toEqual([live]);
        expect(live.battle_id).toBe("still-going");
        expect(endBattle).not.toHaveBeenCalled();
        expect(numbers()).toEqual(before);
        endBattle.mockRestore();
    });

    it("answers 401 once the computer has gone unused for more than 90 days", async () => {
        const token = await rememberedPlayer();
        const [live] = sessionHandler.getSessions();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(Date.now() + UNUSED_LIMIT_MS + 60_000);
        expect((await signInRemembered(token)).status).toBe(401);
        expect(computers()).toEqual([]);
        expect(sessionHandler.getSessions()).toEqual([live]);
    });

    it("answers 401 after the account was deleted, and makes no new account or number", async () => {
        const token = await rememberedPlayer();
        sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
        expect(eraseAccountUnlessSignedIn("discord", PLAYER)).toMatchObject({ erased: true });

        expect((await signInRemembered(token)).status).toBe(401);

        expect(numbers()).toEqual([]);
        expect(db.prepare("SELECT * FROM accounts").all()).toEqual([]);
        expect(sessionHandler.getSessions()).toEqual([]);
    });

    it("answers 401 for an id a Steam player holds, leaving their session alone (#375)", async () => {
        const token = await rememberedPlayer();
        sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
        db.exec("UPDATE account_numbers SET provider = 'steam'");
        const holder = sessionHandler.addSession(1, PLAYER, 777);
        expect((await signInRemembered(token)).status).toBe(401);
        expect(sessionHandler.getSessions()).toEqual([holder]);
    });

    it("answers 500, forgetting nothing, when the database fails", async () => {
        const token = await rememberedPlayer();
        const [live] = sessionHandler.getSessions();
        vi.mocked(inTransaction).mockImplementationOnce(() => {
            throw new Error("database is locked");
        });
        expect((await signInRemembered(token)).status).toBe(500);
        expect(sessionHandler.getSessions()).toEqual([live]);
        expect((await signInRemembered(token)).status).toBe(200);
    });
});

describe("POST /login/discord/forget", () => {
    it("forgets that computer only, and says 200 each time", async () => {
        const a = await rememberedPlayer();
        const b = await rememberedPlayer();
        expect((await forget({ token: a })).status).toBe(200);
        expect((await forget({ token: a })).status).toBe(200);
        expect((await signInRemembered(a)).status).toBe(401);
        expect((await signInRemembered(b)).status).toBe(200);
    });

    it("says 200, forgetting nothing, for anything that is not a token", async () => {
        await rememberedPlayer();
        for (const body of [{}, { token: 42 }, { token: "constructor" }, { token: { a: 1 } }, []]) {
            expect((await forget(body)).status).toBe(200);
        }
        expect(computers()).toHaveLength(1);
    });

    it("leaves the player signed in", async () => {
        const token = await rememberedPlayer();
        const [live] = sessionHandler.getSessions();
        expect((await forget({ token })).status).toBe(200);
        expect(computers()).toEqual([]);
        expect(sessionHandler.getSessions()).toEqual([live]);
    });

    it("answers 409, which the game does not re-send, when the database fails", async () => {
        const token = await rememberedPlayer();
        vi.mocked(inTransaction).mockImplementationOnce(() => {
            throw new Error("database is locked");
        });
        expect((await forget({ token })).status).toBe(409);
        expect(computers()).toHaveLength(1);
    });
});

describe("what is written down", () => {
    const methods = ["log", "info", "warn", "error", "debug"] as const;

    afterEach(() => {
        // test/setup.ts silences these for the whole run; keep them silent.
        for (const m of methods) vi.mocked(console[m]).mockImplementation(() => {});
    });

    it("never puts any part of a token in the log or the database, through every success and refusal", async () => {
        const lines: string[] = [];
        for (const m of methods) {
            vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
                lines.push(args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 9 }))).join(" "));
            });
        }
        const tokens: string[] = [];
        const keep = (res: request.Response) => {
            if (res.body.remember_token) tokens.push(res.body.remember_token);
            return res;
        };

        tokens.push(await rememberedPlayer());
        keep(await signInRemembered(tokens[0]));
        const third = keep(await signInRemembered(tokens[0]));
        await poll(third.body.session_key);
        await signInRemembered(`${tokens[2]}0`); // badly shaped
        // A failed database step, and a body that is not JSON.
        vi.mocked(inTransaction).mockImplementationOnce(() => {
            throw new Error("database is locked");
        });
        await signInRemembered(tokens[2]);
        await request(app)
            .post("/login/discord/forget")
            .set({ "Content-Type": "application/json" })
            .send(`{"token":z${tokens[2]}}`);
        await signInRemembered(tokens[0]); // replaced, so the computer is forgotten
        await signInRemembered(tokens[2]); // unknown
        tokens.push(await rememberedPlayer());
        const stored = everythingStored(db);
        await forget({ token: tokens[3] });

        expect(tokens).toHaveLength(4);
        expect(lines.join("\n")).toContain("Remembered sign-in refused: replaced");
        for (const part of tokens.flatMap((t) => t.split("."))) {
            expect(stored).not.toContain(part);
            // Node's message for an unreadable body quotes its start, so look for a short piece too.
            for (const line of lines) expect(line).not.toContain(part.slice(0, 12));
        }
        expect(stored).toContain(PLAYER);
    });
});
