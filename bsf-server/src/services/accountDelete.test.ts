import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// The delete page's own steps (#412). The database lookup and the erase are replaced:
// src/db/accountLookup.integration.test.ts and src/db/accountErasure.integration.test.ts test
// them on a real database. Steam and Discord are replaced by stubbed answers.
vi.mock("../db/accountLookup", () => ({ findAccountToDelete: vi.fn() }));
vi.mock("./accountErasure", () => ({ eraseAccountUnlessSignedIn: vi.fn() }));

import app from "../app";
import { findAccountToDelete } from "../db/accountLookup";
import { accountNumberFor } from "../db/accountNumbers";
import { eraseAccountUnlessSignedIn } from "./accountErasure";
import { PAGE_ORIGIN } from "./auth/discord";
import { STEAM_OPENID_URL } from "./auth/steamOpenId";
import { waitingForTest } from "./accountDelete";

const STEAM_ID = "76561198000000012";
const DISCORD_ID = "1100000000000000000";
const ERASED = { erased: true, accountRow: true, unlocks: 1, ranking: 2, battles: 3 } as const;

beforeEach(() => {
    waitingForTest.steamStates.clear();
    waitingForTest.passes.clear();
    waitingForTest.deleted.clear();
    vi.mocked(findAccountToDelete).mockReset().mockResolvedValue({ kind: "found", accountId: 12, username: "Alice" });
    vi.mocked(eraseAccountUnlessSignedIn).mockReset().mockReturnValue(ERASED);
    vi.mocked(accountNumberFor).mockClear();
    vi.unstubAllGlobals();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

// Every Set-Cookie line of a reply, as a list whether there was one line or several.
const setCookies = (res: request.Response): string[] => {
    const raw: unknown = res.headers["set-cookie"];
    if (Array.isArray(raw)) return raw.map(String);
    return typeof raw === "string" ? [raw] : [];
};
const cookieValue = (res: request.Response, name: string): string =>
    setCookies(res)
        .map((c) => c.match(new RegExp(`^${name}=([^;]*)`))?.[1])
        .find((v) => v !== undefined) ?? "";
const setCookieLine = (res: request.Response, name: string): string =>
    setCookies(res).find((c) => c.startsWith(`${name}=`)) ?? "";

// Step 1: open the page; returns the form token (cookie and field carry the same value).
async function openPage(): Promise<string> {
    const page = await request(app).get("/account/delete");
    expect(page.status).toBe(200);
    const form = cookieValue(page, "__Host-bsf_delete_form");
    expect(page.text).toContain(`name="form" value="${form}"`);
    return form;
}

// ── Steam ────────────────────────────────────────────────────────────────────

async function startSteam(): Promise<string> {
    const form = await openPage();
    const res = await request(app)
        .post("/account/delete/steam")
        .type("form")
        .set("Cookie", `__Host-bsf_delete_form=${form}`)
        .send({ form });
    expect(res.status).toBe(303);
    return cookieValue(res, "__Host-bsf_delete_state");
}

function steamReply(state: string, overrides: Record<string, string> = {}): Record<string, string> {
    return {
        state,
        "openid.ns": "http://specs.openid.net/auth/2.0",
        "openid.mode": "id_res",
        "openid.op_endpoint": STEAM_OPENID_URL,
        "openid.claimed_id": `https://steamcommunity.com/openid/id/${STEAM_ID}`,
        "openid.identity": `https://steamcommunity.com/openid/id/${STEAM_ID}`,
        "openid.return_to": `${PAGE_ORIGIN}/account/delete/steam-return?state=${state}`,
        "openid.response_nonce": "2026-12-20T00:00:00Zabc",
        "openid.assoc_handle": "1234567890",
        "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
        "openid.sig": "c2lnbmF0dXJl",
        ...overrides,
    };
}

function stubSteam(answer: string) {
    const fetchStub = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => answer });
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
}

const steamReturn = (state: string, reply = steamReply(state), cookieState = state) =>
    request(app)
        .get("/account/delete/steam-return")
        .query(reply)
        .set("Cookie", `__Host-bsf_delete_state=${cookieState}`);

// Steps 1-3 through Steam; returns the pass the confirm page carries.
async function provenBySteam(): Promise<string> {
    const state = await startSteam();
    stubSteam("is_valid:true");
    const res = await steamReturn(state);
    expect(res.status).toBe(200);
    const pass = cookieValue(res, "__Host-bsf_delete_pass");
    expect(res.text).toContain(`name="pass" value="${pass}"`);
    return pass;
}

const confirm = (pass: string, fields: Record<string, string> = { pass, understood: "yes" }, cookiePass = pass) =>
    request(app)
        .post("/account/delete/confirm")
        .type("form")
        .set("Cookie", `__Host-bsf_delete_pass=${cookiePass}`)
        .send(fields);

describe("GET /account/delete", () => {
    it("offers Steam and Discord, and warns to close the game", async () => {
        const page = await request(app).get("/account/delete");
        expect(page.text).toContain('action="/account/delete/steam"');
        expect(page.text).toContain('action="/account/delete/discord"');
        expect(page.text).toMatch(/close the game first/i);
        // An owner test (2026-12-20) read the page as deleting their Steam account.
        expect(page.text).toContain("It does not delete or change your Steam or Discord account.");
        expect(page.text).toContain(`sign in to <strong>${new URL(PAGE_ORIGIN).hostname}</strong>`);
        expect(page.text).toContain("https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues");
        expect(page.text).not.toMatch(/e-?mail/i);
        expect(setCookieLine(page, "__Host-bsf_delete_form")).toMatch(/HttpOnly; Secure; SameSite=Lax; Path=\/;/);
    });
});

describe("Starting a sign-in", () => {
    it("sends the browser to Steam with our own return address", async () => {
        const form = await openPage();
        const res = await request(app)
            .post("/account/delete/steam")
            .type("form")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        const to = new URL(res.headers.location);
        expect(to.origin + to.pathname).toBe(STEAM_OPENID_URL);
        const state = cookieValue(res, "__Host-bsf_delete_state");
        expect(to.searchParams.get("openid.return_to")).toBe(
            `${PAGE_ORIGIN}/account/delete/steam-return?state=${state}`
        );
        expect(to.searchParams.get("openid.realm")).toBe(PAGE_ORIGIN);
        expect(setCookieLine(res, "__Host-bsf_delete_state")).toMatch(/HttpOnly; Secure; SameSite=Lax; Path=\/;/);
    });

    it("ignores a Host header: the return address comes from our settings", async () => {
        const form = await openPage();
        const res = await request(app)
            .post("/account/delete/steam")
            .type("form")
            .set("Host", "evil.example")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        expect(new URL(res.headers.location).searchParams.get("openid.return_to")).toMatch(
            new RegExp(`^${PAGE_ORIGIN}/`)
        );
    });

    it("refuses a form sent without the page's token, as another site would send it", async () => {
        for (const provider of ["steam", "discord"]) {
            const noCookie = await request(app).post(`/account/delete/${provider}`).type("form").send({ form: "abc" });
            expect(noCookie.status).toBe(400);
            const mismatched = await request(app)
                .post(`/account/delete/${provider}`)
                .type("form")
                .set("Cookie", "__Host-bsf_delete_form=abc")
                .send({ form: "def" });
            expect(mismatched.status).toBe(400);
        }
        expect(waitingForTest.steamStates.size).toBe(0);
    });

    it("sends the browser to Discord with the game's return address and sets the state cookie", async () => {
        const form = await openPage();
        const res = await request(app)
            .post("/account/delete/discord")
            .type("form")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        expect(res.status).toBe(303);
        expect(res.headers.location).toMatch(/^https:\/\/discord\.com\/api\/v10\/oauth2\/authorize\?/);
        expect(new URL(res.headers.location).searchParams.get("redirect_uri")).toMatch(
            /\/login\/discord\/oauth-callback$/
        );
        expect(setCookieLine(res, "__Host-bsf_oauth_state")).toMatch(/Secure; SameSite=Lax; Path=\/;/);
    });

    it("answers 'too busy' once 10,000 Steam sign-ins are waiting, and stores nothing more", async () => {
        const later = Date.now() + 60_000;
        for (let i = 0; i < 10_000; i++) waitingForTest.steamStates.set(`filler${i}`, later);
        const form = await openPage();
        const res = await request(app)
            .post("/account/delete/steam")
            .type("form")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        expect(res.status).toBe(429);
        expect(waitingForTest.steamStates.size).toBe(10_000);
    });

    it("answers 'too busy' once 10,000 Discord sign-ins are waiting, the game's included", async () => {
        // A fresh copy of the server, so the full list does not reach the tests after this one.
        vi.resetModules();
        const { default: freshApp } = await import("../app");
        const fresh = await import("./auth/discord");
        for (let i = 0; i < 10_000; i++) fresh.getDiscordOAuthURL();
        const page = await request(freshApp).get("/account/delete");
        const form = cookieValue(page, "__Host-bsf_delete_form");
        const res = await request(freshApp)
            .post("/account/delete/discord")
            .type("form")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        expect(res.status).toBe(429);
        expect(fresh.pendingStateCount()).toBe(10_000);
    });

    it("counts a Discord start against the game's own per-address cap", async () => {
        // The caps are off under NODE_ENV=test. A fresh copy of the server starts them at zero.
        vi.resetModules();
        const { default: freshApp } = await import("../app");
        vi.stubEnv("NODE_ENV", "development");
        const start = () => request(freshApp).post("/account/delete/discord").type("form").send({ form: "x" });
        for (let i = 0; i < 10; i++) expect((await start()).status).toBe(400);
        expect((await start()).status).toBe(429);
        expect((await request(freshApp).get("/login/discord/")).status).toBe(429);
    });
});

describe("Coming back from Steam", () => {
    it("shows which account will be deleted, and deletes nothing yet", async () => {
        const state = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(state);
        expect(res.status).toBe(200);
        expect(res.text).toContain("<strong>Alice</strong>");
        expect(findAccountToDelete).toHaveBeenCalledWith("steam", STEAM_ID);
        expect(eraseAccountUnlessSignedIn).not.toHaveBeenCalled();
        expect(setCookieLine(res, "__Host-bsf_delete_pass")).toMatch(/HttpOnly; Secure; SameSite=Lax; Path=\/;/);
    });

    it("shows the player number when there is no name", async () => {
        vi.mocked(findAccountToDelete).mockResolvedValue({ kind: "found", accountId: 40, username: null });
        const state = await startSteam();
        stubSteam("is_valid:true");
        expect((await steamReturn(state)).text).toContain("player number 40");
    });

    it("shows a name holding HTML as plain text", async () => {
        const username = `<img src=x onerror="alert(1)">`;
        vi.mocked(findAccountToDelete).mockResolvedValue({ kind: "found", accountId: 12, username });
        const state = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(state);
        expect(res.text).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
        expect(res.text).not.toContain("<img");
    });

    it("says so when Steam cannot be reached, and looks nothing up", async () => {
        const state = await startSteam();
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
        const res = await steamReturn(state);
        expect(res.status).toBe(502);
        expect(res.text).toContain("We could not reach Steam. Nothing was deleted.");
        expect(findAccountToDelete).not.toHaveBeenCalled();
    });

    it("answers 'too busy' once 10,000 passes are waiting, and gives no pass", async () => {
        const filler = { provider: "steam", externalId: "1", label: "x", expiry: Date.now() + 60_000 } as const;
        for (let i = 0; i < 10_000; i++) waitingForTest.passes.set(`filler${i}`, filler);
        const state = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(state);
        expect(res.status).toBe(429);
        expect(cookieValue(res, "__Host-bsf_delete_pass")).toBe("");
        expect(waitingForTest.passes.size).toBe(10_000);
    });

    it("on a failed lookup, says nothing was deleted and logs only that it failed", async () => {
        vi.mocked(findAccountToDelete).mockRejectedValue(new Error(`boom ${STEAM_ID}`));
        const logged = vi.spyOn(console, "error").mockClear();
        const state = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(state);
        expect(res.status).toBe(500);
        expect(res.text).toContain("Nothing was deleted.");
        expect(logged.mock.calls).toEqual([["[ACCOUNT] Account lookup for deleting failed"]]);
    });

    it("refuses a forged reply: Steam says it is not genuine", async () => {
        const state = await startSteam();
        stubSteam("is_valid:false");
        const res = await steamReturn(state);
        expect(res.status).toBe(400);
        expect(findAccountToDelete).not.toHaveBeenCalled();
        expect(cookieValue(res, "__Host-bsf_delete_pass")).toBe("");
    });

    it("refuses a replayed reply, without asking Steam again", async () => {
        const state = await startSteam();
        const fetchStub = stubSteam("is_valid:true");
        expect((await steamReturn(state)).status).toBe(200);
        const again = await steamReturn(state);
        expect(again.status).toBe(410);
        expect(fetchStub).toHaveBeenCalledTimes(1);
    });

    it("refuses a reply carried to another browser (state cookie missing or different)", async () => {
        const state = await startSteam();
        const fetchStub = stubSteam("is_valid:true");
        expect((await steamReturn(state, steamReply(state), "")).status).toBe(410);
        expect((await steamReturn(state, steamReply(state), "0".repeat(32))).status).toBe(410);
        expect(fetchStub).not.toHaveBeenCalled();
    });

    it("refuses a reply made for another sign-in of ours", async () => {
        const mine = await startSteam();
        const theirs = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(mine, { ...steamReply(theirs), state: mine });
        expect(res.status).toBe(400);
        expect(findAccountToDelete).not.toHaveBeenCalled();
    });

    it("refuses a state after five minutes", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const state = await startSteam();
        vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
        stubSteam("is_valid:true");
        expect((await steamReturn(state)).status).toBe(410);
    });

    it("tells a stranger there is no account, offers no delete, and creates no number", async () => {
        vi.mocked(findAccountToDelete).mockResolvedValue({ kind: "none" });
        const state = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(state);
        expect(res.status).toBe(404);
        expect(res.text).not.toContain("/account/delete/confirm");
        expect(cookieValue(res, "__Host-bsf_delete_pass")).toBe("");
        expect(accountNumberFor).not.toHaveBeenCalled();
    });

    it("sends an account filed under the other route to GitHub or the Discord, never email", async () => {
        vi.mocked(findAccountToDelete).mockResolvedValue({ kind: "other-route" });
        const state = await startSteam();
        stubSteam("is_valid:true");
        const res = await steamReturn(state);
        expect(res.status).toBe(409);
        expect(res.text).toContain("https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues");
        expect(res.text).toContain("https://discord.gg/Jf3FNpV8gv");
        expect(res.text).not.toMatch(/e-?mail/i);
        expect(res.text).not.toContain("/account/delete/confirm");
    });
});

describe("Coming back from Discord", () => {
    async function startDiscord(): Promise<string> {
        const form = await openPage();
        const res = await request(app)
            .post("/account/delete/discord")
            .type("form")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        return cookieValue(res, "__Host-bsf_oauth_state");
    }
    function stubDiscord(id: string) {
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce({
                    status: 200,
                    json: async () => ({ access_token: "tok", token_type: "Bearer" }),
                })
                .mockResolvedValueOnce({ status: 200, json: async () => ({ id, username: "alice" }) })
        );
    }
    const callback = (state: string, query = "code=valid_code") =>
        request(app)
            .get(`/login/discord/oauth-callback?${query}&state=${state}`)
            .set("Cookie", `__Host-bsf_oauth_state=${state}`);

    it("shows the confirm page for a Discord account, without giving the id a number", async () => {
        const state = await startDiscord();
        stubDiscord(DISCORD_ID);
        const res = await callback(state);
        expect(res.status).toBe(200);
        expect(res.text).toContain("Delete this Banner Saga Factions account?");
        expect(res.text).toContain("Your Discord account is not affected.");
        expect(findAccountToDelete).toHaveBeenCalledWith("discord", DISCORD_ID);
        expect(accountNumberFor).not.toHaveBeenCalled();

        const pass = cookieValue(res, "__Host-bsf_delete_pass");
        expect((await confirm(pass)).status).toBe(200);
        expect(eraseAccountUnlessSignedIn).toHaveBeenCalledWith("discord", DISCORD_ID);
    });

    it("shows a signed-in Discord player where to sign the game out (#397)", async () => {
        vi.mocked(eraseAccountUnlessSignedIn).mockReturnValueOnce({ erased: false, reason: "signed-in" });
        const state = await startDiscord();
        stubDiscord(DISCORD_ID);
        const res = await confirm(cookieValue(await callback(state), "__Host-bsf_delete_pass"));
        expect(res.status).toBe(409);
        expect(res.text).toContain('href="/account/computers"');
    });

    it("sends an early Discord id filed under Steam to GitHub or the Discord", async () => {
        vi.mocked(findAccountToDelete).mockResolvedValue({ kind: "other-route" });
        const state = await startDiscord();
        stubDiscord("3000000000");
        const res = await callback(state);
        expect(res.status).toBe(409);
        expect(res.text).toContain("https://discord.gg/Jf3FNpV8gv");
        expect(findAccountToDelete).toHaveBeenCalledWith("discord", "3000000000");
    });

    it("says 'start again here', not 'go back to the game', when the player says no on Discord", async () => {
        const state = await startDiscord();
        const res = await callback(state, "error=access_denied");
        expect(res.status).toBe(400);
        expect(res.text).toContain('href="/account/delete"');
        expect(res.text).not.toMatch(/back to the game/i);
    });

    it("refuses an id that is not a Discord id, and looks nothing up", async () => {
        const state = await startDiscord();
        stubDiscord("0");
        const res = await callback(state);
        expect(res.status).toBe(400);
        expect(res.text).toContain("This Discord account cannot be used here.");
        expect(findAccountToDelete).not.toHaveBeenCalled();
    });

    it("logs only the kind of error when Discord's answer cannot be read", async () => {
        const logged = vi.spyOn(console, "error").mockClear();
        const state = await startDiscord();
        const unreadable = new SyntaxError(`Unexpected token in {"id":"${DISCORD_ID}"`);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, json: () => Promise.reject(unreadable) }));
        expect((await callback(state)).status).toBe(502);
        expect(logged.mock.calls).toEqual([["[DISCORD] OAuth callback error:", "SyntaxError"]]);
    });

    it("refuses a replayed Discord return", async () => {
        const state = await startDiscord();
        stubDiscord(DISCORD_ID);
        expect((await callback(state)).status).toBe(200);
        expect((await callback(state)).status).toBe(410);
        expect(findAccountToDelete).toHaveBeenCalledTimes(1);
    });
});

describe("POST /account/delete/confirm", () => {
    it("deletes the proven account once the box is ticked", async () => {
        const pass = await provenBySteam();
        const res = await confirm(pass);
        expect(res.status).toBe(200);
        expect(res.text).toContain("Your Banner Saga Factions account has been deleted from the community server.");
        expect(res.text).toContain("Your Steam account is not affected.");
        expect(eraseAccountUnlessSignedIn).toHaveBeenCalledWith("steam", STEAM_ID);
        // Clearing the cookie here would refuse a second press sent just after this answer (#494).
        expect(setCookieLine(res, "__Host-bsf_delete_pass")).toBe("");
    });

    it("deletes nothing until the box is ticked", async () => {
        const pass = await provenBySteam();
        const res = await confirm(pass, { pass });
        expect(res.status).toBe(400);
        expect(res.text).toMatch(/tick the box/i);
        expect(eraseAccountUnlessSignedIn).not.toHaveBeenCalled();
        expect((await confirm(pass)).status).toBe(200);
    });

    // A double-click sends the form twice, and the browser shows the second answer (#494).
    it("answers a second press with 'deleted', and deletes only once", async () => {
        const pass = await provenBySteam();
        expect((await confirm(pass)).status).toBe(200);
        const second = await confirm(pass);
        expect(second.text).not.toContain("Nothing was deleted");
        expect(second.text).toContain("Your Banner Saga Factions account has been deleted from the community server.");
        expect(second.status).toBe(200);
        expect(eraseAccountUnlessSignedIn).toHaveBeenCalledTimes(1);
    });

    it("answers a second press with 'deleted' when the pass runs out between the two", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const pass = await provenBySteam();
        vi.setSystemTime(Date.now() + 5 * 60 * 1000 - 1);
        expect((await confirm(pass)).status).toBe(200);
        vi.setSystemTime(Date.now() + 1000);
        const second = await confirm(pass);
        expect(second.text).toContain("Your Banner Saga Factions account has been deleted from the community server.");
        expect(eraseAccountUnlessSignedIn).toHaveBeenCalledTimes(1);
    });

    it("tells only the browser that pressed Delete that the account was deleted", async () => {
        const pass = await provenBySteam();
        expect((await confirm(pass)).status).toBe(200);
        for (const cookie of ["", "0".repeat(32)]) {
            const other = await confirm(pass, { pass, understood: "yes" }, cookie);
            expect(other.status).toBe(400);
            expect(other.text).not.toContain("has been deleted");
        }
    });

    it("keeps only the pass and a time after a delete, not whose account it was", async () => {
        const pass = await provenBySteam();
        await confirm(pass);
        expect(waitingForTest.passes.size).toBe(0);
        expect([...waitingForTest.deleted]).toEqual([[pass, expect.any(Number)]]);
    });

    it("refuses a form from another site: the cookie and the field must match", async () => {
        const pass = await provenBySteam();
        expect((await confirm(pass, { pass, understood: "yes" }, "")).status).toBe(400);
        expect((await confirm(pass, { pass, understood: "yes" }, "0".repeat(32))).status).toBe(400);
        expect(eraseAccountUnlessSignedIn).not.toHaveBeenCalled();
    });

    it("refuses a made-up pass", async () => {
        const made = "f".repeat(32);
        const res = await confirm(made);
        expect(res.status).toBe(410);
        expect(res.text).toContain("Nothing was deleted.");
        expect(eraseAccountUnlessSignedIn).not.toHaveBeenCalled();
    });

    it("refuses a pass after five minutes", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        const pass = await provenBySteam();
        vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
        const res = await confirm(pass);
        expect(res.status).toBe(410);
        expect(res.text).toContain("Nothing was deleted.");
        expect(eraseAccountUnlessSignedIn).not.toHaveBeenCalled();
    });

    it("tells a signed-in player to close the game, and lets them press again", async () => {
        vi.mocked(eraseAccountUnlessSignedIn).mockReturnValueOnce({ erased: false, reason: "signed-in" });
        const pass = await provenBySteam();
        const res = await confirm(pass);
        expect(res.status).toBe(409);
        expect(res.text).toMatch(/close the game/i);
        expect(res.text).toMatch(/35 minutes: <a href="\/account\/delete">start again<\/a> then/);
        // Only Discord players have a page that signs the game out.
        expect(res.text).not.toContain("/account/computers");
        expect((await confirm(pass)).status).toBe(200);
    });

    it("on a failed erase, logs only that it failed: no id, no number, no error text", async () => {
        vi.mocked(eraseAccountUnlessSignedIn).mockImplementation(() => {
            throw new Error(`boom ${STEAM_ID} Alice`);
        });
        const logged = vi.spyOn(console, "error").mockClear();
        const pass = await provenBySteam();
        const res = await confirm(pass);
        expect(res.status).toBe(500);
        expect(res.text).not.toContain(STEAM_ID);
        const written = logged.mock.calls.map((args) => args.join(" ")).join("\n");
        expect(written).toContain("Account erase failed");
        expect(written).not.toContain(STEAM_ID);
        expect(written).not.toContain("boom");
    });

    it("still says nothing was deleted on a second press after a failed erase", async () => {
        vi.mocked(eraseAccountUnlessSignedIn).mockImplementationOnce(() => {
            throw new Error("boom");
        });
        const pass = await provenBySteam();
        expect((await confirm(pass)).status).toBe(500);
        const second = await confirm(pass);
        expect(second.status).toBe(410);
        expect(second.text).toContain("Nothing was deleted.");
    });
});

describe("The log", () => {
    it("never holds the Steam or Discord id across a whole delete", async () => {
        // test/setup.ts already silences these; clear what the tests before this one wrote.
        const spies = (["log", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockClear());
        await confirm(await provenBySteam());

        const form = await openPage();
        const start = await request(app)
            .post("/account/delete/discord")
            .type("form")
            .set("Cookie", `__Host-bsf_delete_form=${form}`)
            .send({ form });
        const state = cookieValue(start, "__Host-bsf_oauth_state");
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce({
                    status: 200,
                    json: async () => ({ access_token: "tok", token_type: "Bearer" }),
                })
                .mockResolvedValueOnce({ status: 200, json: async () => ({ id: DISCORD_ID, username: "alice" }) })
        );
        const back = await request(app)
            .get(`/login/discord/oauth-callback?code=c&state=${state}`)
            .set("Cookie", `__Host-bsf_oauth_state=${state}`);
        await confirm(cookieValue(back, "__Host-bsf_delete_pass"));

        const written = spies.flatMap((s) => s.mock.calls.map((args) => args.join(" "))).join("\n");
        expect(written).not.toContain(STEAM_ID);
        expect(written).not.toContain(DISCORD_ID);
    });
});
