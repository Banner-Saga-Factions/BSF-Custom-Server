import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// #438: the cookies the browser pages use (Discord sign-in, account delete and, since #397,
// remembered computers) carry a name
// only our own https address can set, and the server believes nothing else. The journeys
// themselves are tested in auth/discord.test.ts, accountDelete.test.ts and accountComputers.test.ts.
vi.mock("../db/accountLookup", () => ({ findAccountToDelete: vi.fn() }));
vi.mock("./accountErasure", () => ({ eraseAccountUnlessSignedIn: vi.fn() }));

import app from "../app";
import { findAccountToDelete } from "../db/accountLookup";
import { eraseAccountUnlessSignedIn } from "./accountErasure";
import { clearHandoffsForTest } from "./auth/discordHandoff";
import { waitingForTest } from "./accountDelete";

type App = typeof app;
const DISCORD_ID = "1100000000000000000";

beforeEach(() => {
    clearHandoffsForTest();
    waitingForTest.forms.clear();
    waitingForTest.steamStates.clear();
    waitingForTest.passes.clear();
    vi.mocked(findAccountToDelete).mockReset().mockResolvedValue({ kind: "found", accountId: 12, username: "Alice" });
    vi.mocked(eraseAccountUnlessSignedIn)
        .mockReset()
        .mockReturnValue({ erased: true, accountRow: true, unlocks: 0, ranking: 0, battles: 0 });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

const setCookies = (res: request.Response): string[] => {
    const raw: unknown = res.headers["set-cookie"];
    return Array.isArray(raw) ? raw.map(String) : [];
};
const fieldValue = (res: request.Response, field: string): string =>
    res.text.match(new RegExp(`name="${field}" value="([a-f0-9]{32})"`))?.[1] ?? "";
const post = (to: App, path: string, cookie: string, fields: Record<string, string>) =>
    request(to).post(path).type("form").set("Cookie", cookie).send(fields);

// Discord's two answers: the token swap, then who the player is.
function stubDiscord() {
    vi.stubGlobal(
        "fetch",
        vi
            .fn()
            .mockResolvedValueOnce({ status: 200, json: async () => ({ access_token: "tok", token_type: "Bearer" }) })
            .mockResolvedValueOnce({ status: 200, json: async () => ({ id: DISCORD_ID, username: "alice" }) })
    );
}

// A step that reads a cookie, ready to be sent with any Cookie header. The value is taken from the
// page or the address, never from the cookie, so these tests say nothing about the cookie's name.
type Step = { value: string; send: (cookie: string) => request.Test };

async function continueStep(to: App = app): Promise<Step> {
    const { code } = (await request(to).post("/login/discord/handoff")).body as { code: string };
    const confirm = fieldValue(await request(to).get(`/login/discord/?code=${code}`), "confirm");
    return { value: confirm, send: (cookie) => post(to, "/login/discord/start", cookie, { code, confirm }) };
}

async function discordReturnStep(): Promise<Step> {
    const { value, send } = await continueStep();
    const start = await send(`__Host-bsf_confirm=${value}`);
    const state = new URL(start.headers.location).searchParams.get("state") ?? "";
    stubDiscord();
    return {
        value: state,
        send: (cookie) => request(app).get(`/login/discord/oauth-callback?code=c&state=${state}`).set("Cookie", cookie),
    };
}

const deleteStartStep = (provider: "steam" | "discord") => async (): Promise<Step> => {
    const form = fieldValue(await request(app).get("/account/delete"), "form");
    return { value: form, send: (cookie) => post(app, `/account/delete/${provider}`, cookie, { form }) };
};

async function steamReturnStep(): Promise<Step> {
    const { value, send } = await deleteStartStep("steam")();
    const start = await send(`__Host-bsf_delete_form=${value}`);
    const returnTo = new URL(start.headers.location).searchParams.get("openid.return_to") ?? "";
    const state = new URL(returnTo).searchParams.get("state") ?? "";
    return {
        value: state,
        send: (cookie) => request(app).get(`/account/delete/steam-return?state=${state}`).set("Cookie", cookie),
    };
}

async function deletePressStep(): Promise<Step> {
    const { value, send } = await deleteStartStep("discord")();
    const start = await send(`__Host-bsf_delete_form=${value}`);
    const state = new URL(start.headers.location).searchParams.get("state") ?? "";
    stubDiscord();
    const page = await request(app)
        .get(`/login/discord/oauth-callback?code=c&state=${state}`)
        .set("Cookie", `__Host-bsf_oauth_state=${state}`);
    const pass = fieldValue(page, "pass");
    return {
        value: pass,
        send: (cookie) => post(app, "/account/delete/confirm", cookie, { pass, understood: "yes" }),
    };
}

async function computersStartStep(): Promise<Step> {
    const form = fieldValue(await request(app).get("/account/computers"), "form");
    return { value: form, send: (cookie) => post(app, "/account/computers/discord", cookie, { form }) };
}

async function computersForgetStep(): Promise<Step> {
    const { value, send } = await computersStartStep();
    const start = await send(`__Host-bsf_computers_form=${value}`);
    const state = new URL(start.headers.location).searchParams.get("state") ?? "";
    stubDiscord();
    const page = await request(app)
        .get(`/login/discord/oauth-callback?code=c&state=${state}`)
        .set("Cookie", `__Host-bsf_oauth_state=${state}`);
    const pass = fieldValue(page, "pass");
    return { value: pass, send: (cookie) => post(app, "/account/computers/forget", cookie, { pass }) };
}

// `ok` is the answer once the cookie is accepted. For Steam's return that is 400, not 410: these
// tests send no reply from Steam, which is only looked at after the cookie has passed.
const STEPS = [
    { step: "Continue", name: "bsf_confirm", ready: continueStep, ok: 303, refused: 400 },
    { step: "back from Discord", name: "bsf_oauth_state", ready: discordReturnStep, ok: 200, refused: 410 },
    {
        step: "delete page, Steam button",
        name: "bsf_delete_form",
        ready: deleteStartStep("steam"),
        ok: 303,
        refused: 400,
    },
    {
        step: "delete page, Discord button",
        name: "bsf_delete_form",
        ready: deleteStartStep("discord"),
        ok: 303,
        refused: 400,
    },
    { step: "delete page, back from Steam", name: "bsf_delete_state", ready: steamReturnStep, ok: 400, refused: 410 },
    { step: "delete page, Delete button", name: "bsf_delete_pass", ready: deletePressStep, ok: 200, refused: 400 },
    {
        step: "computers page, Discord button",
        name: "bsf_computers_form",
        ready: computersStartStep,
        ok: 303,
        refused: 400,
    },
    {
        step: "computers page, Forget button",
        name: "bsf_computers_pass",
        ready: computersForgetStep,
        ok: 200,
        refused: 400,
    },
];

describe.each(STEPS)("$step ($name)", ({ name, ready, ok, refused }) => {
    it("accepts the protected cookie once, among any others the browser sends", async () => {
        const { value, send } = await ready();
        expect(value).toMatch(/^[a-f0-9]{32}$/);
        expect((await send(`theme=dark; __Host-${name}=${value}; other=1`)).status).toBe(ok);
    });

    it("refuses the right value under the old, unprotected name", async () => {
        const { value, send } = await ready();
        expect((await send(`${name}=${value}`)).status).toBe(refused);
    });

    it("refuses the cookie sent twice, whichever comes first and even with the same value", async () => {
        const other = "0".repeat(32);
        for (const pair of [(v: string) => [v, v], (v: string) => [v, other], (v: string) => [other, v]]) {
            const { value, send } = await ready();
            const header = pair(value)
                .map((v) => `__Host-${name}=${v}`)
                .join("; ");
            expect((await send(header)).status).toBe(refused);
        }
    });

    it("refuses a name that is not exactly the protected one", async () => {
        // As bytes on the wire: 0xA0, a tab, and the UTF-8 forms of U+00A0, U+2000 and U+FEFF.
        for (const before of ["\xa0", "\t", "\xc2\xa0", "\xe2\x80\x80", "\xef\xbb\xbf", "x"]) {
            const { value, send } = await ready();
            expect((await send(`a=1; ${before}__Host-${name}=${value}`)).status).toBe(refused);
        }
        const { value, send } = await ready();
        expect((await send(`__host-${name}=${value}`)).status).toBe(refused);
    });
});

// Every cookie line of all three whole journeys, the ones that clear a cookie included.
async function everyCookieLine(to: App, headers: Record<string, string> = {}): Promise<string[]> {
    const lines: string[] = [];
    const keep = async (sending: request.Test): Promise<request.Response> => {
        const res = await sending.set(headers);
        lines.push(...setCookies(res));
        return res;
    };
    const { code } = (await request(to).post("/login/discord/handoff")).body as { code: string };
    const confirm = fieldValue(await keep(request(to).get(`/login/discord/?code=${code}`)), "confirm");
    await keep(post(to, "/login/discord/start", `__Host-bsf_confirm=${confirm}`, { code, confirm }));

    const steamForm = fieldValue(await keep(request(to).get("/account/delete")), "form");
    const steam = await keep(
        post(to, "/account/delete/steam", `__Host-bsf_delete_form=${steamForm}`, { form: steamForm })
    );
    const returnTo = new URL(steam.headers.location).searchParams.get("openid.return_to") ?? "";
    const steamState = new URL(returnTo).searchParams.get("state") ?? "";
    await keep(
        request(to)
            .get(`/account/delete/steam-return?state=${steamState}`)
            .set("Cookie", `__Host-bsf_delete_state=${steamState}`)
    );

    const form = fieldValue(await keep(request(to).get("/account/delete")), "form");
    const start = await keep(post(to, "/account/delete/discord", `__Host-bsf_delete_form=${form}`, { form }));
    const state = new URL(start.headers.location).searchParams.get("state") ?? "";
    stubDiscord();
    const back = await keep(
        request(to)
            .get(`/login/discord/oauth-callback?code=c&state=${state}`)
            .set("Cookie", `__Host-bsf_oauth_state=${state}`)
    );
    const pass = fieldValue(back, "pass");
    await keep(post(to, "/account/delete/confirm", `__Host-bsf_delete_pass=${pass}`, { pass, understood: "yes" }));

    const button = fieldValue(await keep(request(to).get("/account/computers")), "form");
    const toDiscord = await keep(
        post(to, "/account/computers/discord", `__Host-bsf_computers_form=${button}`, { form: button })
    );
    const third = new URL(toDiscord.headers.location).searchParams.get("state") ?? "";
    stubDiscord();
    const list = await keep(
        request(to)
            .get(`/login/discord/oauth-callback?code=c&state=${third}`)
            .set("Cookie", `__Host-bsf_oauth_state=${third}`)
    );
    const proof = fieldValue(list, "pass");
    await keep(post(to, "/account/computers/forget", `__Host-bsf_computers_pass=${proof}`, { pass: proof }));
    return lines;
}

// A browser accepts a __Host- name only over https (or on this computer), with Secure, Path=/ and
// no Domain. A line that broke one of those would be dropped, and the sign-in would stop working.
function expectAllProtected(lines: string[]) {
    const names = lines.map((line) => line.split("=")[0]);
    expect(names.sort()).toEqual([
        "__Host-bsf_computers_form",
        "__Host-bsf_computers_pass", // set, and left to run out after the press
        "__Host-bsf_confirm", // set, then cleared
        "__Host-bsf_confirm",
        "__Host-bsf_delete_form", // one for each button
        "__Host-bsf_delete_form",
        "__Host-bsf_delete_pass", // set, and left to run out after a delete (#494)
        "__Host-bsf_delete_state", // set, then cleared
        "__Host-bsf_delete_state",
        "__Host-bsf_oauth_state", // the game's, the delete page's and the computers page's
        "__Host-bsf_oauth_state",
        "__Host-bsf_oauth_state",
    ]);
    for (const line of lines) {
        expect(line).toMatch(
            /^__Host-bsf_[a-z_]+=([a-f0-9]{32})?; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=(0|300)$/
        );
    }
}

describe("Every cookie of all three journeys", () => {
    it("has a name only our own https address can set, and what browsers ask of such a name", async () => {
        expectAllProtected(await everyCookieLine(app));
    });

    it("stays protected behind a proxy with an https address, whatever the request says about how it came", async () => {
        vi.resetModules();
        vi.stubEnv("TRUST_PROXY", "true");
        vi.stubEnv("DISCORD_REDIRECT_URI", "https://play.example/login/discord/oauth-callback");
        const { default: live } = await import("../app");
        const lookup = await import("../db/accountLookup");
        vi.mocked(lookup.findAccountToDelete).mockResolvedValue({ kind: "found", accountId: 12, username: "Alice" });
        const erasure = await import("./accountErasure");
        vi.mocked(erasure.eraseAccountUnlessSignedIn).mockReturnValue({
            erased: true,
            accountRow: true,
            unlocks: 0,
            ranking: 0,
            battles: 0,
        });
        const plain = { "X-Forwarded-Proto": "http", Forwarded: "proto=http", "X-Forwarded-Host": "localhost" };
        expectAllProtected(await everyCookieLine(live, plain));

        const { value, send } = await continueStep(live);
        expect((await send(`bsf_confirm=${value}`).set(plain)).status).toBe(400);
    });
});

describe("A browser still holding cookies from before the names changed", () => {
    it("is told to start again, then signs in on the second try", async () => {
        const old = "a".repeat(32);
        const { code } = (await request(app).post("/login/discord/handoff")).body as { code: string };
        const stale = await post(app, "/login/discord/start", `bsf_confirm=${old}`, { code, confirm: old });
        expect(stale.status).toBe(400);
        expect(stale.text).toContain("Go back to the game and press Retry.");
        const back = await request(app)
            .get(`/login/discord/oauth-callback?code=c&state=${old}`)
            .set("Cookie", `bsf_oauth_state=${old}`);
        expect(back.status).toBe(410);
        expect(back.text).toContain("This sign-in has expired");

        const { value, send } = await continueStep();
        expect((await send(`bsf_confirm=${old}; bsf_oauth_state=${old}; __Host-bsf_confirm=${value}`)).status).toBe(
            303
        );
    });

    it("is told to start again on the delete page, then gets through", async () => {
        const old = "a".repeat(32);
        const stale = await post(app, "/account/delete/steam", `bsf_delete_form=${old}`, { form: old });
        expect(stale.status).toBe(400);
        expect(stale.text).toContain('href="/account/delete"');
        const { value, send } = await deleteStartStep("steam")();
        expect((await send(`bsf_delete_form=${old}; __Host-bsf_delete_form=${value}`)).status).toBe(303);
    });
});

// The rule Continue has had since #385, now for the delete page's two buttons too.
describe("The delete page's start form", () => {
    it.each(["steam", "discord"] as const)("%s: refuses a made-up value even when the cookie matches", async (to) => {
        const made = "c".repeat(32);
        const res = await post(app, `/account/delete/${to}`, `__Host-bsf_delete_form=${made}`, { form: made });
        expect(res.status).toBe(400);
        expect(res.headers.location).toBeUndefined();
    });

    it.each(["steam", "discord"] as const)("%s: accepts a value once only", async (to) => {
        const { value, send } = await deleteStartStep(to)();
        expect((await send(`__Host-bsf_delete_form=${value}`)).status).toBe(303);
        expect((await send(`__Host-bsf_delete_form=${value}`)).status).toBe(400);
    });

    it("uses the value up even when the press is refused", async () => {
        const { value, send } = await deleteStartStep("steam")();
        expect((await send(`__Host-bsf_delete_form=${"0".repeat(32)}`)).status).toBe(400);
        expect((await send(`__Host-bsf_delete_form=${value}`)).status).toBe(400);
    });

    it("forgets expired values within a minute, so unused ones do not hold their places", async () => {
        vi.resetModules();
        vi.useFakeTimers({ toFake: ["Date", "setInterval"] });
        const { waitingForTest: fresh } = await import("./accountDelete");
        fresh.forms.set("expired", Date.now() - 1);
        fresh.forms.set("live", Date.now() + 5 * 60 * 1000);
        vi.advanceTimersByTime(60 * 1000);
        expect([...fresh.forms.keys()]).toEqual(["live"]);
    });

    it("refuses a value after five minutes", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const { value, send } = await deleteStartStep("steam")();
        vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
        expect((await send(`__Host-bsf_delete_form=${value}`)).status).toBe(400);
    });

    it("stores nothing more once 10,000 values are waiting, and answers 429", async () => {
        const later = Date.now() + 60_000;
        for (let i = 0; i < 10_000; i++) waitingForTest.forms.set(`filler${i}`, later);
        const res = await request(app).get("/account/delete");
        expect(res.status).toBe(429);
        expect(res.text).toContain('href="/account/delete"');
        expect(setCookies(res)).toEqual([]);
        expect(waitingForTest.forms.size).toBe(10_000);
    });
});
