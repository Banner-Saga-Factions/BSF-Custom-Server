// Proving a Steam account in a web browser (#412), for the account delete page.
//
// The game proves a Steam player with a ticket (steamTicket.ts), but a browser has no ticket.
// Instead Steam's own sign-in page ("OpenID") sends the browser back to us with a signed note
// saying which Steam account signed in. The note arrives through the browser, so anyone can write
// one: we believe it only after posting it back to Steam's fixed address and Steam answering
// that it is genuine. That address is written here, never taken from the note itself.
//
// NEVER log the note or the Steam number it carries.

import { STEAM_TIMEOUT_MS } from "./steamTicket";

export const STEAM_OPENID_URL = "https://steamcommunity.com/openid/login";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
// A Steam account's address on Steam's side: the 17-digit Steam number at the end.
const STEAM_ID_SHAPE = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
// Fields Steam must have signed, or a forger could change them without breaking the signature.
const MUST_BE_SIGNED = ["claimed_id", "identity", "return_to", "response_nonce", "op_endpoint"];

// The address of Steam's sign-in page. `returnTo` and `realm` come from our own configured
// address, never from the request, so nobody can send the reply elsewhere.
export function steamSignInUrl(returnTo: string, realm: string): string {
    const url = new URL(STEAM_OPENID_URL);
    url.searchParams.set("openid.ns", OPENID_NS);
    url.searchParams.set("openid.mode", "checkid_setup");
    url.searchParams.set("openid.return_to", returnTo);
    url.searchParams.set("openid.realm", realm);
    url.searchParams.set("openid.identity", IDENTIFIER_SELECT);
    url.searchParams.set("openid.claimed_id", IDENTIFIER_SELECT);
    return url.toString();
}

// "refused": the note is malformed, not ours, or Steam says it is not genuine.
// "unreachable": Steam gave no usable answer.
export type SteamOpenIdResult = { kind: "ok"; steamId: string } | { kind: "refused" } | { kind: "unreachable" };

// The reply's openid.* fields, or null when any of them is not plain text: the address parser
// turns `openid.identity[x]=1` into an object and a repeated field into a list.
function openIdFields(query: Record<string, unknown>): Map<string, string> | null {
    const fields = new Map<string, string>();
    for (const [name, value] of Object.entries(query)) {
        if (!name.startsWith("openid.")) continue;
        if (typeof value !== "string") return null;
        fields.set(name, value);
    }
    return fields;
}

// Everything we can check without asking Steam. Returns the Steam number the reply claims, or null.
function claimedSteamId(fields: Map<string, string>, expectedReturnTo: string): string | null {
    const field = (name: string): string => fields.get(`openid.${name}`) ?? "";
    if (field("ns") !== OPENID_NS || field("mode") !== "id_res") return null;
    if (field("op_endpoint") !== STEAM_OPENID_URL) return null;
    if (field("return_to") !== expectedReturnTo) return null;
    const claimed = field("claimed_id");
    const match = STEAM_ID_SHAPE.exec(claimed);
    if (!match || field("identity") !== claimed) return null;
    const signed = field("signed").split(",");
    if (!MUST_BE_SIGNED.every((name) => signed.includes(name))) return null;
    return match[1];
}

// `query` is the reply's address fields as the server parsed them; `expectedReturnTo` is the exact
// return address we sent, one-time state included. The caller checks the state itself first.
export async function checkSteamOpenIdReply(
    query: Record<string, unknown>,
    expectedReturnTo: string
): Promise<SteamOpenIdResult> {
    const fields = openIdFields(query);
    const steamId = fields && claimedSteamId(fields, expectedReturnTo);
    if (!fields || !steamId) return { kind: "refused" };

    // Ask Steam: the same fields, with the mode changed to "check".
    const body = new URLSearchParams();
    for (const [name, value] of fields) body.set(name, value);
    body.set("openid.mode", "check_authentication");

    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(), STEAM_TIMEOUT_MS);
    try {
        // redirect: "error" -- the answer must come from this address and nowhere else.
        const res = await fetch(STEAM_OPENID_URL, {
            method: "POST",
            body,
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            signal: giveUp.signal,
            redirect: "error",
        });
        if (!res.ok) {
            console.warn(`[STEAM] browser sign-in check answered HTTP ${res.status}`);
            return { kind: "unreachable" };
        }
        // Steam answers in lines of "name:value". Only an exact "is_valid:true" line counts.
        const lines = (await res.text()).split("\n").map((line) => line.trim());
        if (!lines.includes("is_valid:true")) return { kind: "refused" };
        return { kind: "ok", steamId };
    } catch (err) {
        console.warn(`[STEAM] browser sign-in check failed: ${err instanceof Error ? err.name : "unknown error"}`);
        return { kind: "unreachable" };
    } finally {
        clearTimeout(timer);
    }
}
