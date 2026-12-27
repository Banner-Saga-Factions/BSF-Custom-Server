import { describe, it, expect, afterAll, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";

// #284. The sign-in cap counts by network address. Behind our Caddy web server every
// request arrives carrying Caddy's address, so unless the server is told there is a
// proxy in front, one cap is shared by everybody: five sign-ins a minute for the whole
// server, and the sixth is refused.
//
// Nothing here can run against the app the other route tests import. The cap switches
// itself off entirely when NODE_ENV is "test" -- deliberately, because the suite would
// otherwise exhaust it -- so each case rebuilds the app under a different environment,
// the way test/routes/debug.test.ts does. "development" rather than "production"
// because it flips the cap and nothing else; production would also unmount the debug
// routes and change the battle timer, for no benefit here.
//
// Rebuilding also hands each case its own empty counter, so neither can see the other's.

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_TRUST_PROXY = process.env.TRUST_PROXY;

afterAll(() => {
    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
    process.env.TRUST_PROXY = ORIGINAL_TRUST_PROXY;
    vi.resetModules();
});

async function appWithTrustProxy(setting: string): Promise<Express> {
    vi.resetModules();
    process.env.NODE_ENV = "development";
    process.env.TRUST_PROXY = setting;
    const { default: app } = await import("../../src/app");
    return app;
}

// The addresses come from 203.0.113.0/24 and 198.51.100.0/24, the ranges set aside for
// documentation, so nothing here resembles a real player. The value below is the whole
// X-Forwarded-For header, so it may be a list. They have to be addresses the server
// can parse: the rate-limit library rejects anything that is not one, swallows the
// complaint, and would then quietly count every request under the same junk -- a test
// that passes for the wrong reason.
//
// The body is empty on purpose. The cap counts a request before the sign-in handler
// ever runs, so an empty body is refused for bad input with a 400 and still fills the
// bucket. That keeps this test clear of the account database, the session store, and
// everything else that would have to be pretended into existence to reach a real 200.
async function attemptSignInFrom(app: Express, forwardedFor: string): Promise<number> {
    const res = await request(app).post("/services/auth/login/11").set("X-Forwarded-For", forwardedFor).send({});
    return res.status;
}

describe("the sign-in cap of five a minute (#284)", () => {
    it("counts every player together when the server is not told about its proxy", async () => {
        const app = await appWithTrustProxy("false");

        const statuses: number[] = [];
        for (let i = 1; i <= 6; i++) {
            statuses.push(await attemptSignInFrom(app, `203.0.113.${i}`));
        }

        // Six different people, six different addresses, and the sixth is still turned
        // away. This is what the live server does today.
        expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    });

    it("gives each player their own cap once the server is told about its proxy", async () => {
        const app = await appWithTrustProxy("true");

        const first: number[] = [];
        for (let i = 0; i < 5; i++) {
            first.push(await attemptSignInFrom(app, "203.0.113.1"));
        }
        expect(first).toEqual([400, 400, 400, 400, 400]);

        // A second player, arriving after the first has used the whole cap, is not
        // affected by them at all. This is the case that cannot even be written until
        // the setting exists.
        expect(await attemptSignInFrom(app, "203.0.113.2")).toBe(400);

        // And the first player is still capped, so the cap has not simply stopped
        // working -- it has started counting the right thing.
        expect(await attemptSignInFrom(app, "203.0.113.1")).toBe(429);
    });

    it("says what it is refusing, so a refusal cannot be confused with the long-poll one", async () => {
        const app = await appWithTrustProxy("true");

        for (let i = 0; i < 5; i++) {
            await attemptSignInFrom(app, "203.0.113.3");
        }
        const res = await request(app).post("/services/auth/login/11").set("X-Forwarded-For", "203.0.113.3").send({});

        expect(res.status).toBe(429);
        expect(res.body).toHaveProperty("error");
        expect(res.body.error).toMatch(/login/i);
    });

    // The whole security argument of this change is "the number 1, never true", and none
    // of the cases above can tell those two apart: each sends ONE forwarded entry, where
    // the leftmost and the rightmost are the same address. This one sends two that differ
    // only on the left -- the half a player can write for themselves.
    //
    // Reading the rightmost, all six are the same player, so the sixth is refused. Set to
    // true the server would read the leftmost instead, the six would fall into six
    // different buckets, and the cap would never fire at all. Change the 1 in src/app.ts
    // to true and this is the only case that goes red -- the library's own complaint about
    // true is one line on stderr, once per process, and test/setup.ts mocks console.error
    // away, so nothing else in the suite would notice.
    it("does not let a player pick their own cap by writing an address of their own", async () => {
        const app = await appWithTrustProxy("true");

        const statuses: number[] = [];
        for (let i = 1; i <= 6; i++) {
            statuses.push(await attemptSignInFrom(app, `198.51.100.${i}, 203.0.113.9`));
        }

        expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    });
});

// #301. The page a player opens to start signing in with Discord had no cap at all. It gets its
// own ten a minute, counted separately from the Steam sign-ins above.
describe("the Discord start page cap of ten a minute (#301)", () => {
    async function openStartPageFrom(app: Express, forwardedFor: string): Promise<number> {
        const res = await request(app).get("/login/discord/").set("X-Forwarded-For", forwardedFor);
        return res.status;
    }

    // Opened without a code, the page answers "expired" (410, #251); what counts here is that the
    // eleventh visit is refused before the page is even looked at.
    it("answers ten visits a minute and refuses the eleventh", async () => {
        const app = await appWithTrustProxy("true");

        const statuses: number[] = [];
        for (let i = 0; i < 11; i++) {
            statuses.push(await openStartPageFrom(app, "203.0.113.20"));
        }

        expect(statuses).toEqual([...Array(10).fill(410), 429]);

        // Another address is not affected by the first one's visits.
        expect(await openStartPageFrom(app, "203.0.113.21")).toBe(410);
    });
});

// #251, #397. The game's three Discord routes: asking for a hand-off, asking whether it has
// finished, and asking to forget the computer.
describe("the Discord hand-off caps (#251)", () => {
    it("gives ten hand-offs a minute to one address and refuses the eleventh", async () => {
        const app = await appWithTrustProxy("true");

        const statuses: number[] = [];
        for (let i = 0; i < 11; i++) {
            const res = await request(app).post("/login/discord/handoff").set("X-Forwarded-For", "203.0.113.30");
            statuses.push(res.status);
        }

        expect(statuses).toEqual([...Array(10).fill(200), 429]);
    });

    it("answers 300 checks a minute from one address and refuses the 301st", async () => {
        const app = await appWithTrustProxy("true");

        const statuses: number[] = [];
        for (let i = 0; i < 301; i++) {
            const res = await request(app)
                .post("/login/discord/handoff/poll")
                .set("X-Forwarded-For", "203.0.113.31")
                .send({ key: "0".repeat(32) });
            statuses.push(res.status);
        }

        expect(statuses).toEqual([...Array(300).fill(200), 429]);
    });

    it("lets one address ask ten times a minute to forget a computer and refuses the eleventh (#397)", async () => {
        const app = await appWithTrustProxy("true");

        const statuses: number[] = [];
        for (let i = 0; i < 11; i++) {
            // Not a token, so the route answers without the database.
            const res = await request(app)
                .post("/login/discord/forget")
                .set("X-Forwarded-For", "203.0.113.32")
                .send({ token: "x" });
            statuses.push(res.status);
        }

        expect(statuses).toEqual([...Array(10).fill(200), 429]);
    });
});
