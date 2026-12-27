import { GameRouter } from "./services/game";
import express, { NextFunction, Request, Response } from "express";
import { asyncRouter, wrapAsync } from "./http/asyncRouter";
import { AuthRouter, confirmReplyArrived, sessionHandler } from "./services/auth/auth";
import { ChatRouter } from "./services/chat";
import { BattleRouter, setDebugFastTimer, setDebugPartyLimit } from "./services/battle/Battle";
import { QueueRouter, setDebugMatchDelay } from "./services/queue";
import { DownloadRouter } from "./services/download";
import { config } from "dotenv";
import { AccountRouter, renownMessage } from "./services/account";
import { RosterRouter } from "./services/roster";
import { LobbyRouter } from "./services/lobby";
import { DiscordLoginRouter } from "./services/auth/discord";
import { PrivacyRouter } from "./services/privacy";
import { AccountDeleteRouter } from "./services/accountDelete";
import { AccountComputersRouter } from "./services/accountComputers";
import { downloadPageRouter } from "./services/downloadPage";
import { INSTALLER } from "./installerRelease";
import { addRenown } from "./db/account";
import { trustProxy } from "./const";

config();

// Fail fast at startup if required secrets are absent. Nothing reads JWT_SECRET since #251
// removed the Discord token route; the requirement stays until its own change retires it from
// the deployment guides and the production settings together.
if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET environment variable is required");
}

const app = express();

// #284: believe the address our own proxy forwards, so the sign-in cap counts each
// player rather than counting everybody as Caddy. Called here, after config() above,
// because the setting is read from the environment at the moment it is asked for.
//
// The number 1 -- never `true`. 1 means "one hop in front", so the address used is the
// rightmost one in the forwarded list: the one written by whoever actually connected to
// us. Anything further left in the list is never reached. `true` would trust the whole
// chain and hand back the leftmost entry instead, which is precisely the one a player
// can choose. The rate-limit library notices `true` and logs an error naming it
// (ERR_ERL_PERMISSIVE_TRUST_PROXY) -- but only to stderr, and only on the first request
// of each process, so that is a hint, never a guard.
//
// What makes this safe is the proxy, not the 1. Reached without Caddy in front, a
// forwarded address is just a header anyone can write, and 1 is as forgeable as `true`.
// That is why this is a setting, off by default, and why turning it on belongs to
// docker-compose.yml -- the file that puts Caddy there in the first place.
if (trustProxy()) app.set("trust proxy", 1);

app.use((_req, res, next) => {
    res.socket?.setNoDelay(true);
    next();
});

const ServiceRouter = asyncRouter();

app.disable("etag");
app.use(express.json());

app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: Math.floor(process.uptime()) });
});

app.use("/services", ServiceRouter);
app.use("/login/discord", DiscordLoginRouter);
// #377: the privacy policy, for anyone, so outside the session gate.
app.use("/privacy", PrivacyRouter);
// #465: the official download page, for anyone. It links the installer on GitHub and never sends it.
app.use("/download", downloadPageRouter(INSTALLER));
// #412: deleting an account. The player proves who they are by signing in with Steam or Discord
// in the browser, not with a game session, so this sits outside the gate too.
app.use("/account/delete", AccountDeleteRouter);
// #397: forgetting every remembered computer. Proved the same way, with Discord.
app.use("/account/computers", AccountComputersRouter);

// Debug-only: blocked in production (C-3 — unauthenticated, game-integrity risk)
if (process.env.NODE_ENV !== "production") {
    app.post("/debug/party-limit", (req, res) => {
        const limit = req.body?.limit;
        setDebugPartyLimit(typeof limit === "number" ? limit : null);
        console.log(`[DEBUG] party limit set to ${limit ?? "none"}`);
        res.send();
    });

    app.post("/debug/match-delay", (req, res) => {
        const ms = req.body?.ms;
        // Log what was applied, not what was asked for — the setter caps the value, so the two
        // differ whenever somebody asks for a very long hold.
        const applied = setDebugMatchDelay(typeof ms === "number" ? ms : null);
        console.log(`[DEBUG] match delay ${applied > 0 ? `${applied}ms` : "off"}`);
        res.send();
    });

    app.post("/debug/fast-timer", (req, res) => {
        const enabled = req.body?.enabled === true;
        setDebugFastTimer(enabled);
        console.log(`[DEBUG] fast timer ${enabled ? "ON" : "OFF"}`);
        res.send();
    });

    app.post(
        "/debug/renown",
        wrapAsync(async (req, res) => {
            const { session_key, account_id, amount } = req.body ?? {};
            if (typeof amount !== "number") {
                res.status(400).json({ error: "amount must be a number" });
                return;
            }
            const keyOk = session_key === undefined || typeof session_key === "string";
            const idOk = account_id === undefined || typeof account_id === "number" || typeof account_id === "string";
            if (!keyOk || !idOk) {
                res.status(400).json({ error: "session_key must be text; account_id a number or text" });
                return;
            }
            const session = session_key
                ? sessionHandler.getSession("session_key", session_key)
                : sessionHandler.getSession("account_id", Number(account_id));
            if (!session || !session.accountData) {
                res.status(404).json({
                    error: "session not found — provide session_key or account_id of a logged-in player",
                });
                return;
            }
            await addRenown(session.external_id_str, amount);
            session.accountData.renown += amount;
            // So a tester sees the new balance on the game's counter straight away.
            session.pushData(renownMessage(session.account_id, session.accountData.renown));
            console.log(
                `[DEBUG] renown for account_id=${session.account_id} → ${session.accountData.renown} (delta ${amount > 0 ? "+" : ""}${amount})`
            );
            res.json({ renown: session.accountData.renown });
        })
    );
}

// Issue #55: only the exact captured shape is allowed to skip auth.
// Form: /session/steam/overlay/<session_key>/<true|false> (Steam overlay open/close).
// Express strips /services before this middleware, so the regex anchors on /session/...
const STEAM_OVERLAY_RE = /^\/session\/steam\/overlay\/[A-Za-z0-9]+\/(true|false)$/;

// The one address that reaches a route with no session: signing in, which happens before the
// player has a key (#193). Form: /auth/login/<protocol version>. The game asks for
// /auth/login/11, and "11" there is its protocol version, not a session key. Any version of up
// to three digits gets through, where the 2013 server turned away everything but 11
// (LoginSvc.login), so a game built with a later version can still sign in (#167). This is
// about which address needs no session, not about where a key sits, so it is not one of the
// per-route exceptions counted below.
const LOGIN_RE = /^\/auth\/login\/\d{1,3}$/;

// Two routes put something after the session key; this is the one that reaches this read (the
// Steam overlay is answered by the allowlist above). Without this the read below would otherwise
// take its trailing lobby id and find no session for a perfectly healthy player (#188, and
// docs/client-contract.md -> R5). Same trick as the Steam overlay above: match the exact shape
// and nothing else. Anchored at both ends, so it can only ever match this seven-segment form,
// and anything that does not match falls back to the ordinary last-segment read below --
// every other route keeps its existing behaviour exactly.
//
// This is now the SECOND per-route exception in this gate. A third should prompt the question
// of whether to find the key by shape instead of by position; that generalisation was
// considered and deliberately not taken here, because it would change how every request in
// the server is authenticated in order to fix one route. See docs/idea-triage.md.
const VARIATION_RE = /^\/roster\/unit\/variation\/([^/]+)\/[^/]+\/\d+\/\d+$/;

// A real session key is 32 hex characters (auth.ts -> crypto.randomBytes(16)). The gate needs
// to tell "a session we no longer know" apart from "the last path segment was never a session
// key", because those two deserve different answers -- see the fallthrough below.
const SESSION_KEY_RE = /^[0-9a-f]{32}$/;

ServiceRouter.use("/", (req, res, next) => {
    if (STEAM_OVERLAY_RE.test(req.path)) {
        res.send();
        return;
    }

    const sessionKey = VARIATION_RE.exec(req.path)?.[1] ?? req.path.substring(req.path.lastIndexOf("/") + 1);
    const session = sessionHandler.getSession("session_key", sessionKey);

    if (!session && !LOGIN_RE.test(req.path)) {
        // 401 is the one answer the game reads as "you are logged out": it abandons the
        // request, marks itself offline, shows a "Disconnected From Server" dialog and, once the
        // player clicks OK, re-acquires credentials -- signing straight back in when it holds a
        // Steam ticket, and showing the login screen when it does not (measured 2026-08-25).
        // 403 reaches no branch there at all, so the game treats it as an ordinary failure:
        // after a restart the player sat behind a network-problem banner for ever, with every
        // button dead (#180).
        //
        // Which is exactly why we may only say it when a session key was actually presented.
        // Keep 403 for anything that was never a session key at all: it still trips the
        // connection-health banner like any other failure, but it never signs anyone out.
        // (The unit-variation route used to land here by accident, because its key is not the
        // last segment -- VARIATION_RE above now reads it from the right place, #188.)
        res.sendStatus(SESSION_KEY_RE.test(sessionKey) ? 401 : 403);
        return;
    }

    if (session) confirmReplyArrived(session);
    (req as any).session = session;
    app._router.handle(req, res, next);
});

ServiceRouter.use("/auth", AuthRouter);
ServiceRouter.use("/chat", ChatRouter);
ServiceRouter.use("/game", GameRouter);
ServiceRouter.use("/vs", QueueRouter);
ServiceRouter.use("/battle", BattleRouter);
ServiceRouter.use("/download", DownloadRouter);
ServiceRouter.use("/account", AccountRouter);
ServiceRouter.use("/roster", RosterRouter);
ServiceRouter.use("/lobby", LobbyRouter);

// ------------------------------------------------------------------------------------------
// An address that none of the routers above answers: a route the game knows and we have not
// built. Today that is /tourney/join and the three /iap routes.
//
// Express's own answer would be 404. The game re-sends a 404 every 2 s with no attempt cap
// for each kind of request that asks to be re-sent (HttpAction.canRetry and resendOnFail) --
// tournament join and store info among them -- so an unbuilt route used to become a request
// the game repeated for as long as it stayed open. 400 is not re-sent, and the network-problem
// banner does not count it either (it counts 0, and 401 and above except 500). The 2013 server
// answered 400 for a tournament it could not join. See docs/client-contract.md -> R10 (#164).
//
// Registered on ServiceRouter, after the session gate, so a well-formed session key we do not
// know is turned away with 401 before it gets here. Only a request with a signed-in player is
// logged, so the sign-in address cannot write to the log. A crafted address can put the key
// anywhere in the path, so every key-shaped piece is blanked out and the line is cut short.
// ------------------------------------------------------------------------------------------
ServiceRouter.use((req, res) => {
    if (typeof (req as any).session?.session_key === "string") {
        const path = `${req.baseUrl}${req.path}`.replace(/[0-9a-f]{32}/g, "<key>").slice(0, 120);
        console.warn(`[SERVICES] no route for ${req.method} ${path} - answering 400`);
    }
    res.sendStatus(400);
});

// ------------------------------------------------------------------------------------------
// Last line of defence: every request gets a reply.
//
// Registered after every route, so anything that throws -- or, now that the routers above are
// asyncRouters, anything that fails a moment later -- ends up here instead of leaving the game
// waiting on a socket that is never going to answer. Issue #176.
// ------------------------------------------------------------------------------------------

// What the log says about a failure. A body express.json() could not read carries a `type`
// such as "entity.parse.failed", and its message quotes the start of the body, which can hold
// a Discord sign-in key (#251): for those, only the kind of failure, and no stack.
function describeFailure(err: any): { what: string; stack?: string } {
    if (typeof err?.type === "string") return { what: `unreadable body (${err.type})` };
    return { what: String(err?.message ?? err), stack: err?.stack };
}

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    const session = (req as any).session;
    const who = session ? `${session.display_name} (account_id=${session.account_id})` : "no session";
    const { what, stack } = describeFailure(err);
    // The address without its "?..." part, which can hold a Discord sign-in code (#251).
    console.error(`[UNCAUGHT] ${req.method} ${req.originalUrl.split("?")[0]} - ${who} - ${what}`);
    if (stack) console.error(stack);

    // Something already replied. chat.ts sends on its first statement and keeps working
    // afterwards; game.ts clears its buffer after sending. Writing a second time throws
    // ERR_HTTP_HEADERS_SENT and loses the reply the player already had. Hand back to Express
    // instead; finalhandler destroys the socket, which is harmless once the response has been sent.
    if (res.headersSent) {
        next(err);
        return;
    }

    // Keep a status the error itself carries, so express.json()'s "malformed body" stays a 400
    // rather than quietly becoming something else. Everything else answers 409.
    //
    // Two codes are excluded from the pass-through. The game re-sends 404 and anything >= 500
    // every 1-2 s with no attempt cap, for each kind of request that asks to be re-sent
    // (HttpAction.canRetry and resendOnFail). And 401 is worse than either: it
    // signs the player out. A dependency that carries status 401 must not be able to do that
    // through a route that never looked at anyone's session key. See docs/client-contract.md -> R10.
    const carried = Number(err?.status ?? err?.statusCode);
    const status =
        Number.isInteger(carried) && carried >= 400 && carried < 500 && carried !== 404 && carried !== 401
            ? carried
            : 409;
    res.sendStatus(status);
});

export default app;
