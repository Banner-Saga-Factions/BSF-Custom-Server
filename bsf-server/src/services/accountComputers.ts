import crypto from "crypto";
import express, { Response } from "express";
import rateLimit from "express-rate-limit";
import { asyncRouter } from "../http/asyncRouter";
import { cookieLine, escapeHtml, readCookie, sendPage } from "./webPage";
import { discordStartLimiter, startDiscordForPage } from "./auth/discord";
import { forgetHandoffsOf } from "./auth/discordHandoff";
import { endSession, sessionHandler } from "./auth/auth";
import { AccountToDelete, findAccountToDelete } from "../db/accountLookup";
import { forgetAllComputers, listComputers, RememberedSignIn } from "../db/rememberedComputers";

// The page where a Discord player forgets every computer they asked us to remember, and is signed
// out of the game (#397), at /account/computers. Built like the account delete page
// (accountDelete.ts), whose header explains the button values and the pass.
//
// 1. GET /account/computers says what it does and offers one button: Discord.
// 2. Discord sends the player back to the game's sign-in return address (discord.ts), which hands
//    the proven id to this file.
// 3. A list shows when each remembered sign-in was added and last used, with one button.
// 4. POST /account/computers/forget forgets them all and ends the game session.
//
// Discord only: a Steam player has nothing to forget. The lookup only reads, so a stranger signing
// in leaves no trace.
// NEVER log a Discord id, a pass or a thrown error's text here.

export const AccountComputersRouter = asyncRouter();

const PASS_TTL_MS = 5 * 60 * 1000;
// A ceiling on what is held at once, whatever the number of addresses asking (#301).
const MAX_WAITING = 10_000;
const PAGE = "/account/computers";

// Values handed out with the Discord button, and when each expires. Each works once.
const forms = new Map<string, number>();
// Proven players. `done` marks a pass that has been used: a second press of the button is told the
// same as the first, and does nothing more.
type Pass = { externalId: string; expiry: number; done: boolean };
const passes = new Map<string, Pass>();

setInterval(() => {
    const now = Date.now();
    for (const [form, expiry] of forms) if (now > expiry) forms.delete(form);
    for (const [pass, { expiry }] of passes) if (now > expiry) passes.delete(pass);
}, 60 * 1000).unref();

// Used only by the tests, to empty, count and fill them.
export const waitingForTest = { forms, passes };

// Per-address caps, skipped under NODE_ENV=test. Starting a Discord sign-in uses the game's own cap
// instead, as the delete page does.
const limiter = (max: number) =>
    rateLimit({
        windowMs: 60 * 1000,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Too many tries. Try again in a minute." },
        skip: () => process.env.NODE_ENV === "test",
    });

const newToken = (): string => crypto.randomBytes(16).toString("hex");
const textOrEmpty = (value: unknown): string => (typeof value === "string" ? value : "");

const START_AGAIN = `<p><a href="${PAGE}">Start again</a>.</p>`;
const WHAT_IT_DOES =
    `<p>Forgetting them also <strong>signs you out of the game</strong>, on whichever computer it is running. ` +
    `<strong>A battle in progress counts as a surrender.</strong></p>`;

const tooBusy = (res: Response): void =>
    sendPage(res, 429, "Too busy", `<p>Too many people are using this page. Try again in a minute.</p>${START_AGAIN}`);

// ── Step 1: the page ─────────────────────────────────────────────────────────

AccountComputersRouter.get("/", limiter(30), (_req, res) => {
    if (forms.size >= MAX_WAITING) return tooBusy(res);
    const form = newToken();
    forms.set(form, Date.now() + PASS_TTL_MS);
    res.append("Set-Cookie", cookieLine("bsf_computers_form", form, PASS_TTL_MS / 1000));
    sendPage(
        res,
        200,
        "Forget your remembered computers",
        `<p>If you play Banner Saga Factions with Discord, you can ask the server to remember a computer, so the ` +
            `game signs in there without the browser. This page forgets all of them at once. After that, each ` +
            `computer needs the browser again.</p>` +
            WHAT_IT_DOES +
            `<p>Sign in with the Discord account you play with. You will see what is remembered before anything ` +
            `happens.</p>` +
            `<form method="post" action="${PAGE}/discord">` +
            `<input type="hidden" name="form" value="${form}">` +
            `<button type="submit">Sign in with Discord</button></form>` +
            `<p>The server never remembers a computer for a Steam sign-in, so Steam players have nothing to forget.</p>`
    );
});

// ── Step 2: signing in ───────────────────────────────────────────────────────

const notOpenedUsually = (res: Response): void =>
    sendPage(res, 400, "Please start again", `<p>This page was not opened the usual way.</p>${START_AGAIN}`);

AccountComputersRouter.post("/discord", discordStartLimiter, express.urlencoded({ extended: false }), (req, res) => {
    // Used up whatever the answer.
    const sent = textOrEmpty(req.body?.form);
    const expiry = forms.get(sent);
    forms.delete(sent);
    if (!sent || sent !== readCookie(req, "bsf_computers_form") || expiry === undefined || Date.now() > expiry) {
        return notOpenedUsually(res);
    }
    if (!startDiscordForPage("computers", res, showList)) tooBusy(res);
});

// ── Step 3: what is remembered ───────────────────────────────────────────────

async function showList(externalId: string, res: Response): Promise<void> {
    let found: AccountToDelete;
    let remembered: RememberedSignIn[];
    try {
        found = await findAccountToDelete("discord", externalId);
        remembered = listComputers(externalId);
    } catch {
        console.error("[ACCOUNT] Remembered sign-ins could not be listed");
        sendPage(res, 500, "Something went wrong", `<p>Nothing has changed. Try again later.</p>${START_AGAIN}`);
        return;
    }
    // An id filed under Steam ("other-route") cannot sign in through Discord, and its session is a
    // Steam player's, so it gets no pass either.
    if (found.kind !== "found") {
        sendPage(
            res,
            404,
            "Nothing to forget",
            `<p>This Discord account does not sign in to Banner Saga Factions on this server, so there is ` +
                `nothing to forget.</p>${START_AGAIN}`
        );
        return;
    }
    if (passes.size >= MAX_WAITING) return tooBusy(res);
    const pass = newToken();
    passes.set(pass, { externalId, expiry: Date.now() + PASS_TTL_MS, done: false });
    res.append("Set-Cookie", cookieLine("bsf_computers_pass", pass, PASS_TTL_MS / 1000));
    const label = found.username ?? `player number ${found.accountId}`;
    sendPage(
        res,
        200,
        "Forget every remembered sign-in?",
        `<p>Signed in as <strong>${escapeHtml(label)}</strong>.</p>` +
            listHtml(remembered) +
            WHAT_IT_DOES +
            `<form method="post" action="${PAGE}/forget">` +
            `<input type="hidden" name="pass" value="${pass}">` +
            `<button type="submit">Forget all and sign out of the game</button></form>` +
            `<p>If you changed your mind, close this page. Nothing has changed yet.</p>`
    );
}

// Dates, never a count of computers: every tick of the box adds an entry, on a computer we already
// remember too.
function listHtml(remembered: RememberedSignIn[]): string {
    if (remembered.length === 0) return `<p>No sign-ins are remembered for this account.</p>`;
    const day = (time: string): string => escapeHtml(time.slice(0, 10));
    const items = remembered.map((r) => `<li>Added ${day(r.addedAt)}, last used ${day(r.lastUsedAt)}</li>`);
    return (
        `<p>Remembered sign-ins (dates in UTC):</p><ul>${items.join("")}</ul>` +
        `<p>One computer can be listed more than once. We do not keep any computer's name.</p>`
    );
}

// ── Step 4: forget ───────────────────────────────────────────────────────────

const forgottenPage = (res: Response): void =>
    sendPage(
        res,
        200,
        "All forgotten",
        `<p>Every remembered sign-in has been forgotten, and your account has been signed out of the game. ` +
            `The next time you play with Discord, you sign in through the browser.</p>`
    );

// Nothing here waits, so no sign-in can come in between the steps. Returns what to log.
function forgetEverything(externalId: string): string {
    const forgotten = forgetAllComputers(externalId);
    // A sign-in finished in the browser but not yet picked up by the game could still add a computer.
    forgetHandoffsOf(externalId);
    // addSession allows one session per id text, so this finds it.
    const session = sessionHandler.getSession("external_id_str", externalId);
    if (session) endSession(session);
    return `${forgotten}, game signed out: ${session ? "yes" : "no"}`;
}

AccountComputersRouter.post("/forget", limiter(10), express.urlencoded({ extended: false }), (req, res) => {
    const sent = textOrEmpty(req.body?.pass);
    if (!sent || sent !== readCookie(req, "bsf_computers_pass")) return notOpenedUsually(res);
    const pass = passes.get(sent);
    if (!pass || Date.now() > pass.expiry) {
        // Says only what this press did: an earlier one may have worked (#494).
        sendPage(
            res,
            410,
            "This page has expired",
            `<p>This press changed nothing. To see what is still remembered, start again.</p>${START_AGAIN}`
        );
        return;
    }
    // A double-click sends the form twice, and the browser shows the second answer.
    if (pass.done) return forgottenPage(res);
    try {
        console.log(`[ACCOUNT] Remembered sign-ins forgotten: ${forgetEverything(pass.externalId)}`);
    } catch {
        // Part of it may have worked, so the page claims neither. The pass stays good: every step
        // is safe to repeat.
        console.error("[ACCOUNT] Forgetting remembered sign-ins failed");
        sendPage(
            res,
            500,
            "Something went wrong",
            `<p>We could not finish. Go back and press the button again, or start again to see what is still ` +
                `remembered.</p>${START_AGAIN}`
        );
        return;
    }
    // Counted from now, so it outlasts the browser's cookie. The cookie is not cleared: a second
    // press sent just after this answer would arrive without it.
    passes.set(sent, { externalId: "", expiry: Date.now() + PASS_TTL_MS, done: true });
    forgottenPage(res);
});
