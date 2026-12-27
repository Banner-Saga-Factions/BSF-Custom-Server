import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { everythingStored, useRealDatabase } from "../../test/realDatabase";
import { inTransaction } from "./connection";
import {
    confirmComputer,
    deleteExpiredComputers,
    forgetAllComputers,
    forgetComputer,
    listComputers,
    MAX_COMPUTERS,
    rememberComputer,
    startExpiredComputerCleanup,
    UNUSED_LIMIT_MS,
    useComputer,
} from "./rememberedComputers";
import { eraseAccount } from "./accountErasure";

// Remembered computers (#397) against a real in-memory database.

const PLAYER = "1122976027140956221";
const OTHER = "1100000000000000000";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-26T12:00:00.000Z");

let db: DatabaseSync;

beforeEach(() => {
    db = useRealDatabase();
    addPlayer(PLAYER, 7, "Alette");
});

afterEach(() => {
    vi.useRealTimers();
});

function addPlayer(id: string, number: number, name: string, provider = "discord"): void {
    db.prepare("INSERT INTO account_numbers (external_id, provider, account_id) VALUES (?, ?, ?)").run(
        id,
        provider,
        number
    );
    db.prepare("INSERT INTO accounts (user_id, username) VALUES (?, ?)").run(id, name);
}

const rows = () => db.prepare("SELECT * FROM remembered_computer ORDER BY created_at").all() as Record<string, any>[];

// Uses a token that must be accepted.
function use(token: string, now = NOW) {
    const used = useComputer(token, now);
    if ("refused" in used) throw new Error(`refused: ${used.refused}`);
    return used;
}

describe("remembering a computer", () => {
    it("hands out a token of two random parts and stores neither part's text", () => {
        const token = rememberComputer(PLAYER, NOW);
        expect(token).toMatch(/^[0-9a-f]{32}\.[0-9a-f]{64}$/);
        const [id, secret] = token.split(".");
        expect(rows()).toHaveLength(1);
        expect(rows()[0]).toMatchObject({
            provider: "discord",
            external_id: PLAYER,
            previous_token_hash: null,
            created_at: "2026-12-26T12:00:00.000Z",
            last_used_at: "2026-12-26T12:00:00.000Z",
        });
        expect(everythingStored(db)).toContain(PLAYER);
        expect(everythingStored(db)).not.toContain(id);
        expect(everythingStored(db)).not.toContain(secret);
    });

    it("forgets the computer unused for longest when an eleventh is added, and nobody else's", () => {
        addPlayer(OTHER, 8, "Oddleif");
        rememberComputer(OTHER, NOW - 50 * DAY);
        const tokens = Array.from({ length: MAX_COMPUTERS }, (_, i) => rememberComputer(PLAYER, NOW + i));
        // The first one added is used again, so the second is now the one unused for longest.
        const first = use(tokens[0], NOW + 1000);

        const eleventh = rememberComputer(PLAYER, NOW + 2000);

        expect(MAX_COMPUTERS).toBe(10);
        expect(rows().filter((r) => r.external_id === PLAYER)).toHaveLength(10);
        expect(rows().filter((r) => r.external_id === OTHER)).toHaveLength(1);
        expect(useComputer(tokens[1], NOW + 3000)).toEqual({ refused: "unknown" });
        for (const kept of [first.token, ...tokens.slice(2), eleventh]) use(kept, NOW + 3000);
    });

    it("has a table that refuses a Steam player's row", () => {
        const add = (provider: string) =>
            db
                .prepare(
                    `INSERT INTO remembered_computer
                         (computer_hash, provider, external_id, token_hash, created_at, last_used_at)
                     VALUES (?, ?, '1', 'h', 't', 't')`
                )
                .run(`hash-${provider}`, provider);
        expect(() => add("discord")).not.toThrow();
        expect(() => add("steam")).toThrow(/CHECK constraint/);
    });
});

describe("using a remembered computer", () => {
    it("says who the player is and replaces the token", () => {
        const token = rememberComputer(PLAYER, NOW);
        const used = use(token, NOW + DAY);
        expect(used).toMatchObject({ externalId: PLAYER, accountId: 7, username: "Alette" });
        expect(used.token).toMatch(/^[0-9a-f]{32}\.[0-9a-f]{64}$/);
        expect(used.token).not.toBe(token);
        // The same computer, with a new secret.
        expect(used.token.split(".")[0]).toBe(token.split(".")[0]);
        expect(rows()).toHaveLength(1);
        expect(rows()[0].last_used_at).toBe("2026-12-27T12:00:00.000Z");
        expect(rows()[0].created_at).toBe("2026-12-26T12:00:00.000Z");
        for (const part of used.token.split(".")) expect(everythingStored(db)).not.toContain(part);
    });

    it("accepts the token before, again and again, until the new one is known to have arrived", () => {
        const token = rememberComputer(PLAYER, NOW);
        use(token);
        use(token);
        const third = use(token);

        confirmComputer(third.receipt);

        expect(rows()[0].previous_token_hash).toBeNull();
        use(third.token);
    });

    it("refuses the token before once the new one has arrived, and forgets the computer", () => {
        const token = rememberComputer(PLAYER, NOW);
        const used = use(token);
        confirmComputer(used.receipt);

        expect(useComputer(token, NOW)).toEqual({ refused: "replaced" });

        // Forgotten altogether: whoever holds the newer token has to use the browser too.
        expect(rows()).toEqual([]);
        expect(useComputer(used.token, NOW)).toEqual({ refused: "unknown" });
    });

    it("ignores a late confirmation for a token that has been replaced since", () => {
        const token = rememberComputer(PLAYER, NOW);
        const lost = use(token);
        use(token);
        confirmComputer(lost.receipt);
        // The newest reply may have been lost as well, so the token before must still work.
        use(token);
    });

    it("refuses a computer unused for more than 90 days, and forgets it", () => {
        expect(UNUSED_LIMIT_MS).toBe(90 * DAY);
        const token = rememberComputer(PLAYER, NOW);
        const used = use(token, NOW + 90 * DAY);
        // Counted from the last use, not from the first.
        const again = use(used.token, NOW + 180 * DAY);

        expect(useComputer(again.token, NOW + 270 * DAY + 1)).toEqual({ refused: "expired" });
        expect(rows()).toEqual([]);
    });

    it("refuses a computer it does not know, changing nothing", () => {
        rememberComputer(PLAYER, NOW);
        const before = rows();
        expect(useComputer(`${"a".repeat(32)}.${"b".repeat(64)}`, NOW)).toEqual({ refused: "unknown" });
        expect(rows()).toEqual(before);
    });

    it("refuses a badly shaped token, changing nothing", () => {
        const token = rememberComputer(PLAYER, NOW);
        const [id, secret] = token.split(".");
        const before = rows();
        const bad = ["", ".", id, `${id}.`, `.${secret}`, `${id}${secret}`, `${token}0`, ` ${token}`, `${token}\n`];
        for (const text of [...bad, token.toUpperCase(), "constructor", `${id}.${secret}.${secret}`]) {
            expect(useComputer(text, NOW)).toEqual({ refused: "malformed" });
        }
        expect(rows()).toEqual(before);
    });

    it("refuses, and forgets, a computer whose player number is gone, and makes no new number", () => {
        const token = rememberComputer(PLAYER, NOW);
        db.prepare("DELETE FROM account_numbers").run();
        expect(useComputer(token, NOW)).toEqual({ refused: "no-account" });
        expect(rows()).toEqual([]);
        expect(db.prepare("SELECT * FROM account_numbers").all()).toEqual([]);
    });

    it("refuses, and forgets, a computer whose account row is gone", () => {
        const token = rememberComputer(PLAYER, NOW);
        db.prepare("DELETE FROM accounts").run();
        expect(useComputer(token, NOW)).toEqual({ refused: "no-account" });
        expect(rows()).toEqual([]);
    });

    it("refuses, and forgets, a computer whose id a Steam player holds (#375)", () => {
        const token = rememberComputer(PLAYER, NOW);
        db.prepare("UPDATE account_numbers SET provider = 'steam'").run();
        expect(useComputer(token, NOW)).toEqual({ refused: "other-provider" });
        expect(rows()).toEqual([]);
    });
});

describe("forgetting a computer", () => {
    it("forgets one and leaves the player's other computer working", () => {
        const a = rememberComputer(PLAYER, NOW);
        const b = rememberComputer(PLAYER, NOW + 1);
        forgetComputer(a);
        forgetComputer(a);
        expect(useComputer(a, NOW)).toEqual({ refused: "unknown" });
        use(b);
    });

    it("ignores anything that is not a token", () => {
        rememberComputer(PLAYER, NOW);
        for (const other of [undefined, null, 42, {}, [], "", "x"]) forgetComputer(other);
        expect(rows()).toHaveLength(1);
    });

    it("lists and forgets all of one player's, and nobody else's", () => {
        addPlayer(OTHER, 8, "Oddleif");
        const first = rememberComputer(PLAYER, NOW);
        rememberComputer(PLAYER, NOW + DAY);
        const theirs = rememberComputer(OTHER, NOW);
        use(first, NOW + 2 * DAY);

        const day = (n: number) => new Date(NOW + n * DAY).toISOString();
        expect(listComputers(PLAYER)).toEqual([
            { addedAt: day(0), lastUsedAt: day(2) },
            { addedAt: day(1), lastUsedAt: day(1) },
        ]);
        expect(forgetAllComputers(PLAYER)).toBe(2);
        expect(listComputers(PLAYER)).toEqual([]);
        expect(forgetAllComputers(PLAYER)).toBe(0);
        use(theirs);
    });

    it("goes with the account, and no other player's does (#412)", () => {
        addPlayer(OTHER, 8, "Oddleif");
        const mine = rememberComputer(PLAYER, NOW);
        rememberComputer(PLAYER, NOW + 1);
        const theirs = rememberComputer(OTHER, NOW);

        expect(eraseAccount("discord", PLAYER)).toMatchObject({ erased: true });

        expect(rows().map((r) => r.external_id)).toEqual([OTHER]);
        expect(useComputer(mine, NOW)).toEqual({ refused: "unknown" });
        use(theirs);
    });
});

describe("the daily clean-up", () => {
    it("deletes only computers unused for more than 90 days", () => {
        rememberComputer(PLAYER, NOW - 90 * DAY - 1);
        const kept = rememberComputer(PLAYER, NOW - 90 * DAY);
        expect(deleteExpiredComputers(NOW)).toBe(1);
        expect(rows()).toHaveLength(1);
        use(kept);
    });

    it("runs at start-up and then once a day, and a failure does not stop it", () => {
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        vi.setSystemTime(NOW);
        rememberComputer(PLAYER, NOW - 91 * DAY);
        rememberComputer(PLAYER, NOW - 89.5 * DAY);
        rememberComputer(PLAYER, NOW - 88.5 * DAY);
        const stop = startExpiredComputerCleanup();
        expect(rows()).toHaveLength(2);

        vi.mocked(inTransaction).mockImplementationOnce(() => {
            throw new Error("disk full");
        });
        vi.advanceTimersByTime(DAY);
        expect(rows()).toHaveLength(2);

        vi.advanceTimersByTime(DAY);
        expect(rows()).toHaveLength(0);
        stop();
    });
});
