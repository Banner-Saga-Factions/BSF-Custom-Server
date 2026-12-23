import { describe, it, expect, vi, afterEach } from "vitest";
import { checkSteamOpenIdReply, steamSignInUrl, STEAM_OPENID_URL } from "./steamOpenId";

// Checking Steam's browser sign-in reply (#412). Steam itself is replaced by a stub; each test
// says what Steam would have answered.

const RETURN_TO = "https://bsf.example/account/delete/steam-return?state=abc";
const STEAM_ID = "76561198000000012";

function reply(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        state: "abc",
        "openid.ns": "http://specs.openid.net/auth/2.0",
        "openid.mode": "id_res",
        "openid.op_endpoint": STEAM_OPENID_URL,
        "openid.claimed_id": `https://steamcommunity.com/openid/id/${STEAM_ID}`,
        "openid.identity": `https://steamcommunity.com/openid/id/${STEAM_ID}`,
        "openid.return_to": RETURN_TO,
        "openid.response_nonce": "2026-12-20T00:00:00Zabc",
        "openid.assoc_handle": "1234567890",
        "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
        "openid.sig": "c2lnbmF0dXJl",
        ...overrides,
    };
}

function stubSteam(answer: string, status = 200) {
    const fetchStub = vi.fn().mockResolvedValue({ ok: status === 200, status, text: async () => answer });
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("steamSignInUrl", () => {
    it("asks Steam to pick the account and send the browser back to our address", () => {
        const url = new URL(steamSignInUrl(RETURN_TO, "https://bsf.example"));
        expect(url.origin + url.pathname).toBe(STEAM_OPENID_URL);
        expect(url.searchParams.get("openid.mode")).toBe("checkid_setup");
        expect(url.searchParams.get("openid.return_to")).toBe(RETURN_TO);
        expect(url.searchParams.get("openid.realm")).toBe("https://bsf.example");
    });
});

describe("checkSteamOpenIdReply", () => {
    it("accepts a reply Steam confirms, and gives the Steam number", async () => {
        stubSteam("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n");
        expect(await checkSteamOpenIdReply(reply(), RETURN_TO)).toEqual({ kind: "ok", steamId: STEAM_ID });
    });

    it("posts the reply back to Steam's fixed address, as a check, without our own fields", async () => {
        const fetchStub = stubSteam("is_valid:true");
        await checkSteamOpenIdReply(reply(), RETURN_TO);

        expect(fetchStub).toHaveBeenCalledTimes(1);
        const [url, init] = fetchStub.mock.calls[0];
        expect(url).toBe(STEAM_OPENID_URL);
        expect(init.method).toBe("POST");
        expect(init.redirect).toBe("error");
        const body = init.body as URLSearchParams;
        expect(body.get("openid.mode")).toBe("check_authentication");
        expect(body.get("openid.sig")).toBe("c2lnbmF0dXJl");
        expect(body.has("state")).toBe(false);
    });

    it("refuses a reply Steam says is not genuine (a forged one)", async () => {
        stubSteam("ns:http://specs.openid.net/auth/2.0\nis_valid:false\n");
        expect(await checkSteamOpenIdReply(reply(), RETURN_TO)).toEqual({ kind: "refused" });
    });

    it("refuses an answer that only contains the right words inside another line", async () => {
        stubSteam("note:is_valid:true\nis_valid:false");
        expect(await checkSteamOpenIdReply(reply(), RETURN_TO)).toEqual({ kind: "refused" });
    });

    // Each of these is refused without asking Steam at all.
    it.each([
        ["names another site as the one to ask", { "openid.op_endpoint": "https://evil.example/openid" }],
        ["was sent back to a different address", { "openid.return_to": "https://evil.example/steam-return" }],
        ["was meant for a different sign-in", { "openid.return_to": RETURN_TO.replace("abc", "xyz") }],
        [
            "claims one account and names another",
            { "openid.identity": "https://steamcommunity.com/openid/id/76561198000000099" },
        ],
        [
            "has an account address of the wrong shape",
            {
                "openid.claimed_id": "https://steamcommunity.com/openid/id/123",
                "openid.identity": "https://steamcommunity.com/openid/id/123",
            },
        ],
        [
            "has an account address on another site",
            {
                "openid.claimed_id": `https://evil.example/openid/id/${STEAM_ID}`,
                "openid.identity": `https://evil.example/openid/id/${STEAM_ID}`,
            },
        ],
        [
            "leaves the return address unsigned",
            { "openid.signed": "signed,op_endpoint,claimed_id,identity,response_nonce" },
        ],
        ["leaves the account unsigned", { "openid.signed": "signed,op_endpoint,return_to,response_nonce" }],
        ["is not a sign-in answer", { "openid.mode": "cancel" }],
        ["sends a field twice", { "openid.claimed_id": [`https://steamcommunity.com/openid/id/${STEAM_ID}`, "x"] }],
        ["sends a field as an object", { "openid.signed": { toString: "x" } }],
        // A field no other check reads, so only the "plain text only" rule can refuse it.
        ["sends a field nothing else checks twice", { "openid.assoc_handle": ["1234567890", "x"] }],
    ])("refuses a reply that %s", async (_what, overrides) => {
        const fetchStub = stubSteam("is_valid:true");
        expect(await checkSteamOpenIdReply(reply(overrides), RETURN_TO)).toEqual({ kind: "refused" });
        expect(fetchStub).not.toHaveBeenCalled();
    });

    it("reports Steam as unreachable when it fails or answers an error", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
        expect(await checkSteamOpenIdReply(reply(), RETURN_TO)).toEqual({ kind: "unreachable" });
        stubSteam("", 503);
        expect(await checkSteamOpenIdReply(reply(), RETURN_TO)).toEqual({ kind: "unreachable" });
    });

    it("gives up on Steam after 5 seconds", async () => {
        vi.useFakeTimers();
        // Like the real fetch: never answers, and fails when its signal is cancelled.
        const fetchStub = vi.fn(
            (_url: string, init: { signal: AbortSignal }) =>
                new Promise((_resolve, reject) =>
                    init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
                )
        );
        vi.stubGlobal("fetch", fetchStub);
        const answer = checkSteamOpenIdReply(reply(), RETURN_TO);
        await vi.advanceTimersByTimeAsync(4_999);
        expect(fetchStub.mock.calls[0][1].signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(fetchStub.mock.calls[0][1].signal.aborted).toBe(true);
        expect(await answer).toEqual({ kind: "unreachable" });
    });
});
