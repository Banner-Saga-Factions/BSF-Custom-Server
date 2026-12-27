import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import request from "supertest";
import app from "../app";
import { sessionHandler } from "./auth/auth";
import { clearHandoffsForTest } from "./auth/discordHandoff";
import { battleHandler } from "./battle/Battle";
import { gameQueue } from "./queue";
import { rememberComputer, useComputer } from "../db/rememberedComputers";
import { inTransaction } from "../db/connection";
import { ServerClasses } from "../const";
import { waitingForTest } from "./accountComputers";
import { flushEndgame } from "../../test/helpers";
import { everythingStored, useRealDatabase } from "../../test/realDatabase";

// The page that forgets every remembered computer (#397), end to end: the browser's pages, the
// game's requests and a real in-memory database. Only Discord itself is a stand-in.

// test/setup.ts swaps this module for one that never touches the database.
vi.unmock("../db/accountNumbers");

const PLAYER = "1122976027140956221";
const OTHER = "1100000000000000000";
const PAGE = "/account/computers";
const FIVE_MINUTES = 5 * 60 * 1000;

let db: DatabaseSync;

beforeEach(() => {
    db = useRealDatabase();
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    battleHandler.getBattles().forEach((b) => battleHandler.removeBattle(b.battle_id));
    gameQueue.length = 0;
    clearHandoffsForTest();
    waitingForTest.forms.clear();
    waitingForTest.passes.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

// Discord's two answers: the token swap, then who the player is.
function stubDiscord(id: string, username = "alice") {
    vi.stubGlobal(
        "fetch",
        vi
            .fn()
            .mockResolvedValueOnce({ status: 200, json: async () => ({ access_token: "tok", token_type: "Bearer" }) })
            .mockResolvedValueOnce({ status: 200, json: async () => ({ id, username }) })
    );
}

const setCookies = (res: request.Response): string[] => {
    const raw: unknown = res.headers["set-cookie"];
    return Array.isArray(raw) ? raw.map(String) : [];
};
const field = (res: request.Response, name: string): string =>
    res.text.match(new RegExp(`name="${name}" value="([a-f0-9]{32})"`))?.[1] ?? "";
const stateOf = (res: request.Response): string => new URL(res.headers.location).searchParams.get("state") ?? "";
const post = (path: string, cookie: string, fields: Record<string, string>) =>
    request(app).post(path).type("form").set("Cookie", cookie).send(fields);
const backFromDiscord = (state: string, query = "code=ok") =>
    request(app)
        .get(`/login/discord/oauth-callback?${query}&state=${state}`)
        .set("Cookie", `__Host-bsf_oauth_state=${state}`);

// The browser half of signing in to the game; returns the key the game then signs in with.
async function browserHalf(id: string, name: string, remember: boolean): Promise<string> {
    const { code, key } = (await request(app).post("/login/discord/handoff").send({ remember })).body;
    const confirm = field(await request(app).get(`/login/discord/?code=${code}`), "confirm");
    const start = await post("/login/discord/start", `__Host-bsf_confirm=${confirm}`, {
        code,
        confirm,
        ...(remember ? { remember: "yes" } : {}),
    });
    stubDiscord(id, name);
    expect((await backFromDiscord(stateOf(start))).status).toBe(200);
    return key;
}

const login = (password: string) =>
    request(app).post("/services/auth/login/11").send({ username: "x", steam_id: "", password });

type SignedIn = { session_key: string; user_id: number; remember_token?: string };

// A player signed in to the game through Discord.
async function signInToGame(id = PLAYER, name = "Alette", remember = true): Promise<SignedIn> {
    const res = await login(`discord:${await browserHalf(id, name, remember)}`);
    expect(res.status).toBe(200);
    return res.body;
}

const poll = (key: string) => request(app).post(`/services/game/location/${key}`).send({ location: "loc_strand" });

async function startPage(): Promise<string> {
    const form = field(await request(app).get(PAGE), "form");
    return stateOf(await post(`${PAGE}/discord`, `__Host-bsf_computers_form=${form}`, { form }));
}

// Up to the list, proven as this Discord id.
async function provenList(id = PLAYER): Promise<request.Response> {
    const state = await startPage();
    stubDiscord(id);
    return backFromDiscord(state);
}

async function provenPass(id = PLAYER): Promise<string> {
    const list = await provenList(id);
    expect(list.status).toBe(200);
    return field(list, "pass");
}

const forgetAll = (pass: string, cookiePass = pass) =>
    post(`${PAGE}/forget`, `__Host-bsf_computers_pass=${cookiePass}`, { pass });

const owners = () =>
    (db.prepare("SELECT external_id FROM remembered_computer").all() as { external_id: string }[]).map(
        (r) => r.external_id
    );

const brokenDatabase = () =>
    vi.mocked(inTransaction).mockImplementationOnce(() => {
        throw new Error(`boom ${PLAYER}`);
    });

describe("GET /account/computers", () => {
    it("says what it does before anything happens, and offers Discord only", async () => {
        const page = await request(app).get(PAGE);
        expect(page.status).toBe(200);
        expect(page.text).toContain(`action="${PAGE}/discord"`);
        expect(page.text).not.toContain(`action="${PAGE}/steam"`);
        expect(page.text).toMatch(/signs you out of the game/i);
        expect(page.text).toMatch(/battle in progress counts as a surrender/i);
        expect(page.text).toContain('href="/privacy"');
    });

    it("answers 'too busy' once 10,000 buttons are waiting, and stores nothing more", async () => {
        const later = Date.now() + 60_000;
        for (let i = 0; i < 10_000; i++) waitingForTest.forms.set(`filler${i}`, later);
        const res = await request(app).get(PAGE);
        expect(res.status).toBe(429);
        expect(setCookies(res)).toEqual([]);
        expect(waitingForTest.forms.size).toBe(10_000);
    });
});

describe("Signing in to Discord", () => {
    it("refuses a form sent by another site, a made-up value and a second use", async () => {
        const form = field(await request(app).get(PAGE), "form");
        const made = "c".repeat(32);
        for (const [cookie, sent] of [
            ["", form],
            [`__Host-bsf_computers_form=${made}`, made],
            // The first try above used the value up.
            [`__Host-bsf_computers_form=${form}`, form],
        ]) {
            const res = await post(`${PAGE}/discord`, cookie, { form: sent });
            expect(res.status).toBe(400);
            expect(res.headers.location).toBeUndefined();
        }
    });

    it("refuses a button older than five minutes", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const form = field(await request(app).get(PAGE), "form");
        vi.setSystemTime(Date.now() + FIVE_MINUTES + 1);
        const res = await post(`${PAGE}/discord`, `__Host-bsf_computers_form=${form}`, { form });
        expect(res.status).toBe(400);
    });

    it("points back to this page when the player says no at Discord", async () => {
        const res = await backFromDiscord(await startPage(), "error=access_denied");
        expect(res.status).toBe(400);
        expect(res.text).toContain(`href="${PAGE}"`);
        expect(res.text).toContain("Nothing has changed.");
        expect(res.text).not.toContain("/account/delete");
        expect(res.text).not.toMatch(/back to the game/i);
    });

    it("names this page when a Discord return has expired", async () => {
        const state = await startPage();
        stubDiscord(PLAYER);
        await backFromDiscord(state);
        const again = await backFromDiscord(state);
        expect(again.status).toBe(410);
        expect(again.text).toContain(`href="${PAGE}"`);
    });

    it("counts against the game's own per-address cap", async () => {
        // The caps are off under NODE_ENV=test. A fresh copy of the server starts them at zero.
        vi.resetModules();
        const { default: freshApp } = await import("../app");
        vi.stubEnv("NODE_ENV", "development");
        const start = () => request(freshApp).post(`${PAGE}/discord`).type("form").send({ form: "x" });
        for (let i = 0; i < 10; i++) expect((await start()).status).toBe(400);
        expect((await start()).status).toBe(429);
        expect((await request(freshApp).get("/login/discord/")).status).toBe(429);
    });
});

describe("The list", () => {
    it("shows the dates of this player's remembered sign-ins, newest use first, and changes nothing", async () => {
        const { session_key } = await signInToGame(PLAYER, "Alette", false);
        const old = rememberComputer(PLAYER, Date.parse("2026-10-01T23:30:00Z"));
        useComputer(old, Date.parse("2026-11-05T01:00:00Z"));
        rememberComputer(PLAYER, Date.parse("2026-12-03T10:00:00Z"));
        rememberComputer(OTHER, Date.parse("2026-09-09T10:00:00Z"));

        const list = await provenList();

        expect(list.status).toBe(200);
        expect(list.text).toContain("<strong>Alette</strong>");
        expect(list.text).toContain(
            "<li>Added 2026-12-03, last used 2026-12-03</li><li>Added 2026-10-01, last used 2026-11-05</li>"
        );
        expect(list.text).not.toContain("2026-09-09");
        expect(list.text).toMatch(/battle in progress counts as a surrender/i);
        expect(owners()).toHaveLength(3);
        expect(sessionHandler.getSession("session_key", session_key)).toBeDefined();
    });

    // One PC can be in the list more than once: every tick of the box adds an entry.
    it("never gives a number of computers", async () => {
        await signInToGame();
        await signInToGame();
        const list = await provenList();
        expect(list.text).toContain("One computer can be listed more than once");
        expect(list.text).not.toMatch(/\d+ (remembered )?computers?/i);
    });

    it("still offers the button with nothing remembered: it also signs the game out", async () => {
        await signInToGame(PLAYER, "Alette", false);
        const list = await provenList();
        expect(list.text).toContain("No sign-ins are remembered");
        expect((await forgetAll(field(list, "pass"))).status).toBe(200);
        expect(sessionHandler.getSessions()).toEqual([]);
    });

    it("shows a name holding HTML as plain text", async () => {
        await signInToGame();
        db.prepare("UPDATE accounts SET username = ?").run("<img src=x>");
        const list = await provenList();
        expect(list.text).toContain("&lt;img src=x&gt;");
        expect(list.text).not.toContain("<img");
    });

    it("tells a stranger there is nothing to forget, and leaves no row", async () => {
        const before = everythingStored(db);
        const res = await provenList("1099999999999999999");
        expect(res.status).toBe(404);
        expect(res.text).toMatch(/nothing to forget/i);
        expect(res.text).not.toContain(`${PAGE}/forget`);
        expect(setCookies(res)).toEqual([]);
        expect(everythingStored(db)).toBe(before);
    });

    it("gives no pass for an id a Steam player holds (#375)", async () => {
        await signInToGame(PLAYER, "Alette", false);
        db.exec("UPDATE account_numbers SET provider = 'steam'");
        const res = await provenList();
        expect(res.status).toBe(404);
        expect(waitingForTest.passes.size).toBe(0);
        expect(sessionHandler.getSessions()).toHaveLength(1);
    });

    it("answers 'too busy' once 10,000 passes are waiting, and gives no pass", async () => {
        await signInToGame();
        const filler = { externalId: "1", expiry: Date.now() + 60_000, done: false };
        for (let i = 0; i < 10_000; i++) waitingForTest.passes.set(`filler${i}`, filler);
        const res = await provenList();
        expect(res.status).toBe(429);
        expect(setCookies(res)).toEqual([]);
        expect(waitingForTest.passes.size).toBe(10_000);
    });

    it("on a failed lookup, says so and logs only that it failed", async () => {
        await signInToGame();
        const logged = vi.spyOn(console, "error").mockClear();
        const state = await startPage();
        stubDiscord(PLAYER);
        brokenDatabase();
        const res = await backFromDiscord(state);
        expect(res.status).toBe(500);
        expect(logged.mock.calls).toEqual([["[ACCOUNT] Remembered sign-ins could not be listed"]]);
    });
});

describe("Forget all", () => {
    it("forgets every one of this player's computers and nobody else's", async () => {
        const mine = await signInToGame();
        const theirs = await signInToGame(OTHER, "Oddleif");
        rememberComputer(PLAYER);

        const res = await forgetAll(await provenPass());

        expect(res.status).toBe(200);
        expect(res.text).toContain("Every remembered sign-in has been forgotten");
        expect(owners()).toEqual([OTHER]);
        expect((await login(`discord-remembered:${mine.remember_token}`)).status).toBe(401);
        expect((await poll(theirs.session_key)).status).toBe(200);
        expect((await login(`discord-remembered:${theirs.remember_token}`)).status).toBe(200);
    });

    it("signs the running game out, so its next request is told to sign in again", async () => {
        const { session_key } = await signInToGame();
        expect((await poll(session_key)).status).toBe(200);
        await forgetAll(await provenPass());
        expect((await poll(session_key)).status).toBe(401);
    });

    it("ends a battle in progress as a surrender, and tells the opponent they won", async () => {
        const me = await signInToGame();
        const them = await signInToGame(OTHER, "Oddleif");
        for (const { session_key } of [me, them]) {
            await request(app).post(`/services/vs/start/${session_key}`).send({ vs_type: "QUICK", match_handle: 1 });
        }
        const [battle] = battleHandler.getBattles();
        expect(Object.keys(battle.parties).sort()).toEqual([me.session_key, them.session_key].sort());
        const opponent = sessionHandler.getSession("session_key", them.session_key);

        await forgetAll(await provenPass());
        await flushEndgame();

        expect(opponent?.data).toContainEqual(
            expect.objectContaining({ class: ServerClasses.BATTLE_SURRENDER_DATA, user_id: me.user_id })
        );
        expect(battle.winner).toBe(them.user_id);
        expect(battleHandler.getBattle(battle.battle_id)).toBeUndefined();
        expect(opponent?.battle_id).toBeUndefined();
    });

    it("takes the player out of the match search and greys them on friends screens", async () => {
        const me = await signInToGame();
        await request(app).post(`/services/vs/start/${me.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });
        expect(gameQueue).toHaveLength(1);
        const friend = sessionHandler.addSession(5, "5", 5);
        friend.data = [];

        await forgetAll(await provenPass());

        expect(gameQueue).toHaveLength(0);
        expect(friend.data).toContainEqual(expect.objectContaining({ account_id: me.user_id, online: false }));
    });

    // The game has up to five minutes to pick up a sign-in finished in the browser. Left alone, it
    // would add a computer just after the player was told that all were forgotten.
    it("drops a sign-in the browser has finished and the game has not picked up, and nobody else's", async () => {
        await signInToGame(PLAYER, "Alette", false);
        const mine = await browserHalf(PLAYER, "Alette", true);
        const theirs = await browserHalf(OTHER, "Oddleif", true);

        await forgetAll(await provenPass());

        expect((await login(`discord:${mine}`)).status).toBe(401);
        expect(owners()).toEqual([]);
        expect(sessionHandler.getSessions()).toEqual([]);
        expect((await login(`discord:${theirs}`)).status).toBe(200);
    });

    it("refuses a form from another site: the cookie and the field must match", async () => {
        const { session_key } = await signInToGame();
        const pass = await provenPass();
        for (const cookie of ["", "0".repeat(32)]) {
            const res = await forgetAll(pass, cookie);
            expect(res.status).toBe(400);
        }
        expect(owners()).toEqual([PLAYER]);
        expect(sessionHandler.getSession("session_key", session_key)).toBeDefined();
    });

    it("refuses a made-up pass and one older than five minutes, without claiming what is remembered", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        await signInToGame();
        const pass = await provenPass();
        vi.setSystemTime(Date.now() + FIVE_MINUTES + 1);
        for (const sent of ["f".repeat(32), pass]) {
            const res = await forgetAll(sent);
            expect(res.status).toBe(410);
            expect(res.text).toContain("This press changed nothing.");
            expect(res.text).toContain(`href="${PAGE}"`);
            expect(res.text).not.toMatch(/(nothing|not) (was |been )?forgotten/i);
        }
        expect(owners()).toEqual([PLAYER]);
        expect(sessionHandler.getSessions()).toHaveLength(1);
    });
});

// A double-click sends the form twice, and the browser shows the second answer (#494).
describe("Pressing the button twice", () => {
    it("says 'forgotten' both times, even when the pass runs out in between", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        await signInToGame();
        const pass = await provenPass();
        vi.setSystemTime(Date.now() + FIVE_MINUTES - 1);
        const first = await forgetAll(pass);
        // Clearing the cookie would refuse a second press sent just after this answer.
        expect(setCookies(first)).toEqual([]);
        vi.setSystemTime(Date.now() + 1000);
        const second = await forgetAll(pass);
        expect(second.status).toBe(200);
        expect(second.text).toBe(first.text);
    });

    it("works once: a second press leaves a later sign-in alone", async () => {
        await signInToGame();
        const pass = await provenPass();
        await forgetAll(pass);
        const { session_key } = await signInToGame();
        expect((await forgetAll(pass)).status).toBe(200);
        expect(owners()).toEqual([PLAYER]);
        expect(sessionHandler.getSession("session_key", session_key)).toBeDefined();
    });

    it("tries again after a failure, and logs only that it failed", async () => {
        const { session_key } = await signInToGame();
        const pass = await provenPass();
        const logged = vi.spyOn(console, "error").mockClear();
        brokenDatabase();
        const failed = await forgetAll(pass);
        expect(failed.status).toBe(500);
        expect(failed.text).not.toContain("has been forgotten");
        expect(logged.mock.calls).toEqual([["[ACCOUNT] Forgetting remembered sign-ins failed"]]);
        expect(owners()).toEqual([PLAYER]);

        expect((await forgetAll(pass)).status).toBe(200);
        expect(owners()).toEqual([]);
        expect(sessionHandler.getSession("session_key", session_key)).toBeUndefined();
    });

    it("does not say all is done when the game could not be signed out", async () => {
        await signInToGame();
        const pass = await provenPass();
        const broken = vi.spyOn(sessionHandler, "removeSession").mockImplementationOnce(() => {
            throw new Error("boom");
        });
        expect((await forgetAll(pass)).status).toBe(500);
        broken.mockRestore();
        expect((await forgetAll(pass)).status).toBe(200);
        expect(sessionHandler.getSessions()).toEqual([]);
    });
});

describe("What is kept and logged", () => {
    it("forgets expired buttons and passes within a minute", async () => {
        vi.resetModules();
        vi.useFakeTimers({ toFake: ["Date", "setInterval"] });
        const { waitingForTest: fresh } = await import("./accountComputers");
        const gone = Date.now() - 1;
        const later = Date.now() + FIVE_MINUTES;
        fresh.forms.set("expired", gone).set("live", later);
        fresh.passes
            .set("expired", { externalId: "1", expiry: gone, done: true })
            .set("live", { externalId: "1", expiry: later, done: false });
        vi.advanceTimersByTime(60 * 1000);
        expect([...fresh.forms.keys()]).toEqual(["live"]);
        expect([...fresh.passes.keys()]).toEqual(["live"]);
    });

    it("never writes the Discord id, a pass or a token to the log", async () => {
        const { remember_token = "" } = await signInToGame();
        // The game's own Discord sign-in does log the id, so listen only from here.
        const spies = (["log", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockClear());
        const pass = await provenPass();
        await forgetAll(pass);
        await forgetAll(pass);
        const written = spies.flatMap((s) => s.mock.calls.map((args) => args.join(" "))).join("\n");
        expect(written).toContain("[ACCOUNT] Remembered sign-ins forgotten: 1, game signed out: yes");
        for (const secret of [PLAYER, pass, ...remember_token.split(".")]) expect(written).not.toContain(secret);
    });
});
