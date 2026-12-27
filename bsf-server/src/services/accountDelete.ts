import crypto from "crypto";
import express, { Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { asyncRouter } from "../http/asyncRouter";
import { cookieLine, escapeHtml, readCookie, sendPage } from "./webPage";
import { discordStartLimiter, PAGE_ORIGIN, startDiscordForPage } from "./auth/discord";
import { checkSteamOpenIdReply, steamSignInUrl } from "./auth/steamOpenId";
import { AccountToDelete, findAccountToDelete } from "../db/accountLookup";
import { eraseAccountUnlessSignedIn } from "./accountErasure";
import type { AccountProvider } from "./auth/accountId";

// The page where a player deletes their own account (#412), at /account/delete.
//
// 1. GET /account/delete explains what deleting does and offers two buttons: Steam or Discord.
// 2. The player signs in there. Steam sends them back to GET /account/delete/steam-return;
//    Discord sends them back to the game's sign-in return address (discord.ts), which hands the
//    proven id to this file.
// 3. A confirm page shows which account will be deleted, with a tick box and a Delete button.
// 4. POST /account/delete/confirm erases it, unless the player is signed in to the game.
//
// There is no browser session. Proving an account gives a one-time pass, valid for five minutes,
// held in memory and tied to that one Steam or Discord id. The pass is both a cookie and a hidden
// field on the confirm form, and both must match ("double-submit"): a form another site sends in
// the player's name carries neither. A Steam proof only reaches a Steam account and a Discord
// proof only a Discord account; that rule is in the database step (accountErasure.ts) too.
//
// Nothing here creates a row: the lookup only reads, so a stranger signing in leaves no trace.
// NEVER log a Steam or Discord id, a player number, a pass or a thrown error's text here.

export const AccountDeleteRouter = asyncRouter();

const PASS_TTL_MS = 5 * 60 * 1000;
// A ceiling on what is held at once, whatever the number of addresses asking (#301).
const MAX_WAITING = 10_000;
const STEAM_RETURN_PATH = "/account/delete/steam-return";

const GITHUB_ISSUES = "https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues";
const COMMUNITY_DISCORD = "https://discord.gg/Jf3FNpV8gv";
const ASK_US =
    `<p>Ask us on <a href="${GITHUB_ISSUES}">GitHub</a> or on the ` +
    `<a href="${COMMUNITY_DISCORD}">community Discord</a>. Do not post private details there; ` +
    `we will tell you how to prove the account is yours.</p>`;
const START_AGAIN = `<p><a href="/account/delete">Start again</a>.</p>`;

// Values handed out with the page's two buttons, and when each expires. A button works only with a
// value found here, once (#438), the rule Continue has had since #385.
const forms = new Map<string, number>();
// Steam sign-ins under way: the one-time state in our return address, and when it expires.
const steamStates = new Map<string, number>();
// Proven accounts waiting for the player to press Delete.
type Pass = { provider: AccountProvider; externalId: string; label: string; expiry: number };
const passes = new Map<string, Pass>();
// Passes that did delete an account, and when each may be forgotten, so a second press of Delete is
// told so (#494). Never whose account it was: the player just asked us to forget that. No ceiling:
// each one needs a successful erase.
const deleted = new Map<string, number>();

setInterval(() => {
    const now = Date.now();
    for (const [form, expiry] of forms) if (now > expiry) forms.delete(form);
    for (const [state, expiry] of steamStates) if (now > expiry) steamStates.delete(state);
    for (const [pass, { expiry }] of passes) if (now > expiry) passes.delete(pass);
    for (const [pass, expiry] of deleted) if (now > expiry) deleted.delete(pass);
}, 60 * 1000).unref();

// Used only by the tests, to empty, count and fill them.
export const waitingForTest = { forms, steamStates, passes, deleted };

// Per-address caps, like the Discord pages' (#301). Skipped under NODE_ENV=test, as theirs are.
// Starting a Discord sign-in uses the game's own cap instead (discordStartLimiter), because both
// fill the same list of waiting sign-ins: two caps would let one address fill it twice as fast.
const limiter = (max: number) =>
    rateLimit({
        windowMs: 60 * 1000,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Too many tries. Try again in a minute." },
        skip: () => process.env.NODE_ENV === "test",
    });
const pageLimiter = limiter(30);
const steamStartLimiter = limiter(10);
const returnLimiter = limiter(10);
const confirmLimiter = limiter(10);

const newToken = (): string => crypto.randomBytes(16).toString("hex");

const textOrEmpty = (value: unknown): string => (typeof value === "string" ? value : "");

const PROVIDER_NAME: Record<AccountProvider, string> = { steam: "Steam", discord: "Discord" };

// The name Steam's sign-in page shows the player ("Sign into <this>"): our address without its
// port (seen on Steam's page, 2026-12-20).
const SITE_NAME = new URL(PAGE_ORIGIN).hostname;

// Every step says which account is meant: an owner test (2026-12-20) read "delete your account",
// beside Steam's own sign-in page, as deleting their Steam account.
const notAffected = (name: string): string => `Your ${name} account is not affected.`;

// ── Step 1: the page ─────────────────────────────────────────────────────────

AccountDeleteRouter.get("/", pageLimiter, (_req, res) => {
    if (forms.size >= MAX_WAITING) return tooBusy(res);
    // Both buttons carry the same value as this cookie, so another site cannot start a sign-in
    // in the player's name.
    const form = newToken();
    forms.set(form, Date.now() + PASS_TTL_MS);
    res.append("Set-Cookie", cookieLine("bsf_delete_form", form, PASS_TTL_MS / 1000));
    const button = (provider: AccountProvider) =>
        `<form method="post" action="/account/delete/${provider}">` +
        `<input type="hidden" name="form" value="${form}">` +
        `<button type="submit">Sign in with ${PROVIDER_NAME[provider]}</button></form>`;
    sendPage(
        res,
        200,
        "Delete your Banner Saga Factions account",
        `<p>This page deletes your account in <strong>Banner Saga Factions</strong> on the community server: ` +
            `your units, progress and ranking in this game. ` +
            `<strong>It does not delete or change your Steam or Discord account.</strong></p>` +
            `<p>To prove the game account is yours, sign in with the same Steam or Discord account you play ` +
            `with. Steam's page will ask you to sign in to <strong>${escapeHtml(SITE_NAME)}</strong>, and ` +
            `Discord's will ask you to authorize our Discord app: both mean this ` +
            `server. You will see which game account will be ` +
            `deleted before anything happens.</p>` +
            `<p><strong>Close the game first.</strong> An account cannot be deleted while it is signed in. ` +
            `If the game crashed, the server lets go of it after about 35 minutes.</p>` +
            `<p>Deleting removes your account, units, saved parties, progress, unlocks, ranking, player number and remembered computers, and your ` +
            `number and names from your past matches. It cannot be undone. ` +
            `The <a href="/privacy">privacy policy</a> says what it cannot reach.</p>` +
            button("steam") +
            `<p></p>` +
            button("discord") +
            `<p>If you played with a made-up number rather than Steam or Discord, there is no way to prove ` +
            `the account is yours here.</p>` +
            ASK_US
    );
});

// Uses up the value sent, whatever the answer.
function takeFormToken(req: Request): boolean {
    const sent = textOrEmpty(req.body?.form);
    const expiry = forms.get(sent);
    forms.delete(sent);
    return sent !== "" && sent === readCookie(req, "bsf_delete_form") && expiry !== undefined && Date.now() <= expiry;
}

const notOpenedUsually = (res: Response): void =>
    sendPage(res, 400, "Please start again", `<p>This page was not opened the usual way.</p>${START_AGAIN}`);

const wentWrong = (res: Response): void =>
    sendPage(res, 500, "Something went wrong", `<p>Nothing was deleted. Try again later.</p>${START_AGAIN}`);

// The link is for a player who pressed a sign-in button: it is already used up.
const tooBusy = (res: Response): void =>
    sendPage(
        res,
        429,
        "Too busy",
        `<p>Too many people are signing in at once. Try again in a minute.</p>${START_AGAIN}`
    );

// ── Step 2: signing in ───────────────────────────────────────────────────────

const steamReturnTo = (state: string): string => `${PAGE_ORIGIN}${STEAM_RETURN_PATH}?state=${state}`;

AccountDeleteRouter.post("/steam", steamStartLimiter, express.urlencoded({ extended: false }), (req, res) => {
    if (!takeFormToken(req)) return notOpenedUsually(res);
    if (steamStates.size >= MAX_WAITING) return tooBusy(res);
    const state = newToken();
    steamStates.set(state, Date.now() + PASS_TTL_MS);
    res.append("Set-Cookie", cookieLine("bsf_delete_state", state, PASS_TTL_MS / 1000));
    res.redirect(303, steamSignInUrl(steamReturnTo(state), PAGE_ORIGIN));
});

AccountDeleteRouter.post("/discord", discordStartLimiter, express.urlencoded({ extended: false }), (req, res) => {
    if (!takeFormToken(req)) return notOpenedUsually(res);
    if (!startDiscordForPage("delete", res, (discordId, res) => showConfirm("discord", discordId, res))) tooBusy(res);
});

AccountDeleteRouter.get("/steam-return", returnLimiter, async (req, res) => {
    const state = textOrEmpty(req.query.state);
    const expiry = steamStates.get(state);
    if (!state || state !== readCookie(req, "bsf_delete_state") || !expiry || Date.now() > expiry) {
        sendPage(res, 410, "This sign-in has expired", START_AGAIN);
        return;
    }
    // One use only, before Steam is asked, so a reply sent twice is refused the second time.
    steamStates.delete(state);
    res.append("Set-Cookie", cookieLine("bsf_delete_state", "", 0));

    const answer = await checkSteamOpenIdReply(req.query as Record<string, unknown>, steamReturnTo(state));
    if (answer.kind === "unreachable") {
        sendPage(res, 502, "Not signed in", `<p>We could not reach Steam. Nothing was deleted.</p>${START_AGAIN}`);
        return;
    }
    if (answer.kind === "refused") {
        sendPage(
            res,
            400,
            "Not signed in",
            `<p>Steam did not confirm who you are. Nothing was deleted.</p>${START_AGAIN}`
        );
        return;
    }
    await showConfirm("steam", answer.steamId, res);
});

// ── Step 3: which account, and are you sure ──────────────────────────────────

async function showConfirm(provider: AccountProvider, externalId: string, res: Response): Promise<void> {
    let found: AccountToDelete;
    try {
        found = await findAccountToDelete(provider, externalId);
    } catch {
        // Caught here so the error's text never reaches the log, as with the erase below.
        console.error("[ACCOUNT] Account lookup for deleting failed");
        return wentWrong(res);
    }
    if (found.kind === "none") {
        sendPage(
            res,
            404,
            "No game account found",
            `<p>This ${PROVIDER_NAME[provider]} account has no Banner Saga Factions account on this server, so ` +
                `there is nothing to delete. If you play with your other sign-in, start again and choose ` +
                `that one.</p>${START_AGAIN}`
        );
        return;
    }
    if (found.kind === "other-route") {
        // An early Discord id filed under Steam (accountLookup.ts). It cannot be proven here.
        sendPage(
            res,
            409,
            "We cannot delete this one here",
            `<p>Your Banner Saga Factions account was stored in a way this page cannot check, so it cannot be ` +
                `deleted here.</p>` +
                ASK_US
        );
        return;
    }
    if (passes.size >= MAX_WAITING) return tooBusy(res);
    const label = found.username === null ? `player number ${found.accountId}` : found.username;
    const pass = newToken();
    passes.set(pass, { provider, externalId, label, expiry: Date.now() + PASS_TTL_MS });
    res.append("Set-Cookie", cookieLine("bsf_delete_pass", pass, PASS_TTL_MS / 1000));
    confirmPage(res, 200, pass, label, provider, "");
}

function confirmPage(
    res: Response,
    status: number,
    pass: string,
    label: string,
    provider: AccountProvider,
    note: string
): void {
    sendPage(
        res,
        status,
        "Delete this Banner Saga Factions account?",
        note +
            `<p>Signed in with ${PROVIDER_NAME[provider]}. This will delete the Banner Saga Factions account ` +
            `<strong>${escapeHtml(label)}</strong> on the community server, for good. ` +
            `${notAffected(PROVIDER_NAME[provider])}</p>` +
            `<form method="post" action="/account/delete/confirm">` +
            `<input type="hidden" name="pass" value="${pass}">` +
            `<p><label><input type="checkbox" name="understood" value="yes"> ` +
            `I understand this deletes my Banner Saga Factions account and cannot be undone.</label></p>` +
            `<button type="submit">Delete my Banner Saga Factions account</button></form>` +
            `<p>If this is not your account, or you changed your mind, close this page. Nothing has been deleted yet.</p>`
    );
}

// ── Step 4: delete ───────────────────────────────────────────────────────────

const deletedPage = (res: Response, name: string): void =>
    sendPage(
        res,
        200,
        "Game account deleted",
        `<p>Your Banner Saga Factions account has been deleted from the community server. ` +
            `${notAffected(name)} If you sign in to the game again, you will start a new ` +
            `game account from the beginning.</p>`
    );

AccountDeleteRouter.post("/confirm", confirmLimiter, express.urlencoded({ extended: false }), (req, res) => {
    const sent = textOrEmpty(req.body?.pass);
    if (!sent || sent !== readCookie(req, "bsf_delete_pass")) return notOpenedUsually(res);
    // A double-click sends the form twice, and the browser shows the second answer.
    if (deleted.has(sent)) return deletedPage(res, "Steam or Discord");
    const pass = passes.get(sent);
    if (!pass || Date.now() > pass.expiry) {
        passes.delete(sent);
        sendPage(res, 410, "This page has expired", `<p>Nothing was deleted.</p>${START_AGAIN}`);
        return;
    }
    if (textOrEmpty(req.body?.understood) !== "yes") {
        const note = `<p><strong>Tick the box to confirm.</strong></p>`;
        confirmPage(res, 400, sent, pass.label, pass.provider, note);
        return;
    }

    let result: ReturnType<typeof eraseAccountUnlessSignedIn>;
    try {
        result = eraseAccountUnlessSignedIn(pass.provider, pass.externalId);
    } catch {
        // The erase undoes itself on failure. Log only that it failed: an error's text could one
        // day quote stored data (Wave 3 review, 2026-12-19).
        passes.delete(sent);
        console.error("[ACCOUNT] Account erase failed");
        return wentWrong(res);
    }

    if (!result.erased && result.reason === "signed-in") {
        // The pass stays good until it expires, so the player can close the game and press again.
        // After a crash the wait outlasts the pass, so that player signs in here again.
        const note =
            `<p><strong>This account is signed in to the game.</strong> Close the game, then press Delete again. ` +
            `If the game crashed, the server lets go of it after about 35 minutes: ` +
            `<a href="/account/delete">start again</a> then.</p>` +
            (pass.provider === "discord"
                ? `<p>You can also <a href="/account/computers">sign it out yourself</a>, wherever it is running.</p>`
                : "");
        confirmPage(res, 409, sent, pass.label, pass.provider, note);
        return;
    }
    passes.delete(sent);
    if (!result.erased) {
        res.append("Set-Cookie", cookieLine("bsf_delete_pass", "", 0));
        sendPage(res, 404, "No game account found", `<p>There is no longer a game account to delete.</p>`);
        return;
    }
    // Counted from now, not from when the pass was given, so it outlasts the browser's cookie. The
    // cookie is not cleared: a second press sent just after this answer would arrive without it.
    deleted.set(sent, Date.now() + PASS_TTL_MS);
    deletedPage(res, PROVIDER_NAME[pass.provider]);
});
