import { describe, it, expect, vi, beforeEach } from "vitest";

// The database step is replaced: src/db/accountErasure.integration.test.ts tests it for real.
vi.mock("../db/accountErasure", () => ({
    eraseAccount: vi.fn(() => ({ erased: true, accountRow: true, unlocks: 0, ranking: 0, battles: 0 })),
}));

import { eraseAccount } from "../db/accountErasure";
import { sessionHandler } from "./auth/auth";
import { eraseAccountUnlessSignedIn } from "./accountErasure";

const STEAM_ID = "76561198000000012";

beforeEach(() => {
    vi.mocked(eraseAccount).mockClear();
    for (const s of sessionHandler.getSessions()) sessionHandler.removeSession(s.session_key);
});

describe("eraseAccountUnlessSignedIn (#412)", () => {
    it("refuses, and erases nothing, while the player is signed in", () => {
        sessionHandler.addSession(Number(STEAM_ID), STEAM_ID, 12);

        expect(eraseAccountUnlessSignedIn("steam", STEAM_ID)).toEqual({ erased: false, reason: "signed-in" });
        expect(eraseAccount).not.toHaveBeenCalled();
    });

    it("erases once the player has signed out", () => {
        const session = sessionHandler.addSession(Number(STEAM_ID), STEAM_ID, 12);
        sessionHandler.removeSession(session.session_key);

        expect(eraseAccountUnlessSignedIn("steam", STEAM_ID)).toMatchObject({ erased: true });
        expect(eraseAccount).toHaveBeenCalledWith("steam", STEAM_ID);
    });

    it("logs counts only, never the player's id or number", () => {
        const log = vi.spyOn(console, "log").mockImplementation(() => {});
        try {
            expect(eraseAccountUnlessSignedIn("steam", STEAM_ID)).toMatchObject({ erased: true });
            const written = log.mock.calls.map((args) => args.join(" ")).join("\n");
            expect(written).toMatch(/Account erased/);
            expect(written).not.toContain(STEAM_ID);
            expect(written).not.toMatch(/\b12\b/);
        } finally {
            log.mockRestore();
        }
    });

    it("is not blocked by somebody else being signed in", () => {
        sessionHandler.addSession(76561198000000123, "76561198000000123", 123);

        expect(eraseAccountUnlessSignedIn("steam", STEAM_ID)).toMatchObject({ erased: true });
    });
});
