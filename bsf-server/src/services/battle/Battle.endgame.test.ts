import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// endgame() persists renown / Elo / the battle row through the DB layer and only
// then mutates in-memory state and messages the clients. These tests mock that DB
// layer so they never touch SQLite and can force a write to fail — exercising the
// renown-desync guard (#43) — and assert the turn-log is freed afterwards (#41).
//
// A separate file (not Battle.test.ts) keeps these module mocks isolated; Battle.test.ts
// deliberately drives endgame down a no-DB early-return path and must stay un-mocked.
//
// The mocked paths (../../db/*) resolve to the exact modules Battle.ts imports.
vi.mock("../../db/account", () => ({
    addRenown: vi.fn().mockResolvedValue(undefined),
    saveRoster: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../db/battles", () => ({
    saveBattle: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../db/ranking", () => ({
    getOrCreateRanking: vi.fn().mockResolvedValue({ battle_elo: 1000, win_streak: 0 }),
    applyBattleRankingUpdate: vi.fn().mockResolvedValue(undefined),
}));

import { Battle, endgame, finalizeSurrender } from "./Battle";
import { BattleRenownAwardTypes, GameModes, ServerClasses } from "../../const";
import { Session } from "../auth/auth";
import { addRenown, saveRoster } from "../../db/account";
import { saveBattle } from "../../db/battles";
import { getOrCreateRanking, applyBattleRankingUpdate } from "../../db/ranking";

const START_RENOWN = 100;

// Minimal fake session — mirrors Battle.test.ts but adds the two fields endgame reads:
// external_id_str (used as the DB write key) and accountData.renown (the in-memory total
// it mutates only after the writes resolve).
function fakeSession(account_id: number, session_key: string, units: string[]): Session {
    return {
        account_id,
        session_key,
        user_id: account_id,
        external_id_str: String(account_id),
        display_name: `player_${account_id}`,
        match_handle: 0,
        battle_id: undefined,
        accountData: {
            renown: START_RENOWN,
            roster_json: units.map((id) => ({ id, stats: [{ stat: "RANK", value: 1 }] })),
            party_ids_json: units,
        },
        pushData: vi.fn(),
    } as unknown as Session;
}

// A finished 1v1 where s1 won: its unit is alive, s2's unit is dead. Mirrors the
// post-/killed state endgame() reads (battle.winner + aliveUnits deltas).
function finishedBattle() {
    const s1 = fakeSession(1, "key-a", ["a1"]);
    const s2 = fakeSession(2, "key-b", ["b1"]);
    const battle = new Battle([s1, s2], GameModes.QUICK, [
        { power: 0, elo: 0 },
        { power: 0, elo: 0 },
    ]);
    battle.winner = s1.account_id; // server-derived winner
    battle.aliveUnits[String(s1.account_id)] = ["a1"]; // winner intact
    battle.aliveUnits[String(s2.account_id)] = []; // loser wiped
    return { s1, s2, battle };
}

// First pushed message of a given class across all of a session's pushData calls.
function pushedClass(session: Session, cls: string): any {
    return (session.pushData as any).mock.calls.flat().find((m: any) => m?.class === cls);
}

// What this battle paid one player: their own slot in the finished message's rewards, which
// is indexed by party_index. (The message's own total_renown is both sides added together.)
function awardFor(session: Session, battle: Battle): number {
    const finished = pushedClass(session, ServerClasses.BATTLE_FINISHED_DATA);
    const party = Object.values(battle.parties).find((p: any) => p.user === session.account_id) as any;
    return finished.rewards[party.party_index].total_renown;
}

beforeEach(() => {
    // Forget which calls the previous test made. restoreAllMocks() below puts the
    // module mocks' implementations back but keeps their call history, so without
    // this a "called twice" assertion quietly reads the whole file's total and only
    // holds for whichever test happens to run first.
    vi.clearAllMocks();
    // Silence (and capture) endgame's console output.
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Re-arm the DB mocks to a clean all-resolve baseline each test. afterEach's
    // restoreAllMocks() resets their state, so test order can't leak a queued rejection.
    vi.mocked(getOrCreateRanking).mockResolvedValue({ battle_elo: 1000, win_streak: 0 } as any);
    vi.mocked(addRenown).mockResolvedValue(undefined);
    vi.mocked(saveRoster).mockResolvedValue(undefined);
    vi.mocked(saveBattle).mockResolvedValue(undefined);
    vi.mocked(applyBattleRankingUpdate).mockResolvedValue(undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("endgame() renown persistence guard (#43)", () => {
    it("applies renown to in-memory accountData exactly once, after the DB writes resolve", async () => {
        const { s1, s2, battle } = finishedBattle();

        await endgame({ session: s1, opponent: s2, battle });

        // endgame fires the writes then resolves; the renown mutation + push happen in the
        // .then() a tick later. Wait for the finished message to land.
        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        const finished = pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA);
        const award = awardFor(s1, battle);
        expect(award).toBeGreaterThan(0); // winner actually earned renown
        expect(finished.total_renown).toBeGreaterThan(0);

        // Winner's in-memory renown rose by exactly what they were told they earned —
        // applied once (not zero, not double). Measured against the award on the finished
        // message, not the renown message: that one carries the whole balance (#307).
        expect(s1.accountData!.renown).toBe(START_RENOWN + award);

        // The renown writes did fire on the success path.
        expect(addRenown).toHaveBeenCalledTimes(2); // winner + loser
        // Loser also gets a finished message (total renown for a loss may be 0).
        expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
    });

    it("leaves in-memory renown untouched and sends the zero-award fallback when a DB write fails", async () => {
        const { s1, s2, battle } = finishedBattle();
        // The winner's renown write rejects — the whole Promise.all rejects.
        vi.mocked(addRenown).mockRejectedValueOnce(new Error("db down"));

        await endgame({ session: s1, opponent: s2, battle });

        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // No desync: memory must not move when the DB didn't save.
        expect(s1.accountData!.renown).toBe(START_RENOWN);
        expect(s2.accountData!.renown).toBe(START_RENOWN);

        // Fallback is truthful: zero renown + a report-to-admin chat message, error logged.
        const finished = pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA);
        expect(finished.total_renown).toBe(0);
        expect(finished.rewards).toEqual([]);
        expect(pushedClass(s1, ServerClasses.CHAT_MESSAGE)).toBeDefined();
        expect(pushedClass(s2, ServerClasses.CHAT_MESSAGE)).toBeDefined();
        expect(console.error).toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// #307 — the game copies the renown message's `total` straight onto its renown
// counter, so it must be the player's whole balance, not what this battle paid.
// The two players start with DIFFERENT balances: with equal ones, sending each
// player the other's number would still pass.
// ---------------------------------------------------------------------------

describe("endgame() sends each player their whole renown balance (#307)", () => {
    const LOSER_START = 250;

    it("sends the balance after the award, not the award itself", async () => {
        const { s1, s2, battle } = finishedBattle();
        s2.accountData!.renown = LOSER_START;

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        const winnerMsg = pushedClass(s1, ServerClasses.RENOWN_MESSAGE);
        const loserMsg = pushedClass(s2, ServerClasses.RENOWN_MESSAGE);
        expect(awardFor(s1, battle)).toBeGreaterThan(0); // so "balance" and "award" differ

        expect(winnerMsg.total).toBe(START_RENOWN + awardFor(s1, battle));
        expect(loserMsg.total).toBe(LOSER_START + awardFor(s2, battle));
        // And it is the same number the server now holds for them.
        expect(winnerMsg.total).toBe(s1.accountData!.renown);
        expect(loserMsg.total).toBe(s2.accountData!.renown);

        expect(winnerMsg.user_id).toBe(s1.account_id);
        // The original server ended the message id with the total it carried.
        expect(winnerMsg.reliable_msg_id).toMatch(new RegExp(`_${winnerMsg.total}$`));
    });

    it("sends the unchanged balance, not zero, when saving the results fails", async () => {
        const { s1, s2, battle } = finishedBattle();
        s2.accountData!.renown = LOSER_START;
        vi.mocked(addRenown).mockRejectedValueOnce(new Error("db down"));

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        expect(pushedClass(s1, ServerClasses.RENOWN_MESSAGE).total).toBe(START_RENOWN);
        expect(pushedClass(s2, ServerClasses.RENOWN_MESSAGE).total).toBe(LOSER_START);
    });

    it("still ends the battle for a player whose account data is missing, without a balance", async () => {
        const { s1, s2, battle } = finishedBattle();
        (s2 as any).accountData = null;

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // No balance to send, so none is invented — and the other player is unaffected.
        expect(pushedClass(s2, ServerClasses.RENOWN_MESSAGE)).toBeUndefined();
        expect(pushedClass(s1, ServerClasses.RENOWN_MESSAGE).total).toBe(s1.accountData!.renown);
    });
});

// ---------------------------------------------------------------------------
// #456 — a loser who fought to the end against a stronger party is paid the
// underdog bonus. It must reach the saved balance, the battle row, the balance
// message and the loser's own row on the result screen, and be paid once.
// ---------------------------------------------------------------------------

describe("endgame() pays a weaker loser the underdog bonus (#456)", () => {
    const LOSER_START = 250;

    // The winner's party is 3 stronger; both units are still standing.
    function unevenBattle() {
        const s1 = fakeSession(1, "key-a", ["a1"]);
        const s2 = fakeSession(2, "key-b", ["b1"]);
        s2.accountData!.renown = LOSER_START;
        const battle = new Battle([s1, s2], GameModes.QUICK, [
            { power: 9, elo: 0 },
            { power: 6, elo: 0 },
        ]);
        return { s1, s2, battle };
    }

    function loserReward(s2: Session, battle: Battle) {
        const finished = pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA);
        return finished.rewards[battle.parties[s2.session_key].party_index];
    }

    it("saves it once and shows it on the loser's result screen", async () => {
        const { s1, s2, battle } = unevenBattle();
        battle.winner = s1.account_id;
        battle.aliveUnits[String(s2.account_id)] = [];

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        const loserWrites = vi.mocked(addRenown).mock.calls.filter(([id]) => id === s2.external_id_str);
        expect(loserWrites).toEqual([[s2.external_id_str, 3]]);
        expect(vi.mocked(saveBattle).mock.calls[0][0].loser_renown).toBe(3);
        expect(s2.accountData!.renown).toBe(LOSER_START + 3);
        expect(pushedClass(s2, ServerClasses.RENOWN_MESSAGE).total).toBe(LOSER_START + 3);
        expect(loserReward(s2, battle).awards).toEqual({ [BattleRenownAwardTypes.UNDERDOG]: 3 });
        expect(loserReward(s2, battle).total_renown).toBe(3);
    });

    it("pays nothing to a weaker player who gave up", async () => {
        const { s1, s2, battle } = unevenBattle();

        await finalizeSurrender({ session: s2, opponent: s1, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        const loserWrites = vi.mocked(addRenown).mock.calls.filter(([id]) => id === s2.external_id_str);
        expect(loserWrites).toEqual([[s2.external_id_str, 0]]);
        expect(vi.mocked(saveBattle).mock.calls[0][0].loser_renown).toBe(0);
        expect(loserReward(s2, battle).awards).toEqual({});
        expect(s2.accountData!.renown).toBe(LOSER_START);
    });
});

describe("endgame() prunes Battle.turns (#41)", () => {
    it("clears battle.turns after a completed battle while still delivering endgame messages", async () => {
        const { s1, s2, battle } = finishedBattle();
        // Simulate an accumulated per-turn log (what handleMove/handleAction build up).
        battle.turns = [[{ some: "turn-data" }], [{ more: "data" }]];
        expect(battle.turns.length).toBeGreaterThan(0);

        await endgame({ session: s1, opponent: s2, battle });

        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // #41: the big turn log is freed once the battle is over.
        expect(battle.turns).toEqual([]);

        // Regression: endgame messages still go out to both players.
        expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        expect(pushedClass(s2, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        expect(pushedClass(s1, ServerClasses.RENOWN_MESSAGE)).toBeDefined();
    });

    it("clears battle.turns even when the DB persistence fails", async () => {
        const { s1, s2, battle } = finishedBattle();
        battle.turns = [[{ some: "turn-data" }]];
        vi.mocked(saveBattle).mockRejectedValueOnce(new Error("db down"));

        await endgame({ session: s1, opponent: s2, battle });

        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // The failure path frees the turn log too — the battle is equally over.
        expect(battle.turns).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// #205 — what a friend match is worth. Decided 2026-08-27: it counts towards
// rating and win/loss exactly like a quick match, and pays nothing at all.
// ---------------------------------------------------------------------------

describe("endgame() for a friend match (#205)", () => {
    // Same finished 1v1 as above, but arranged between two friends, and with each
    // side's unit credited a kill so the roster write would fire if it were allowed to.
    function finishedFriendlyBattle(friendly: boolean) {
        const s1 = fakeSession(1, "key-a", ["a1"]);
        const s2 = fakeSession(2, "key-b", ["b1"]);
        const battle = new Battle(
            [s1, s2],
            friendly ? GameModes.FRIEND : GameModes.QUICK,
            [
                { power: 0, elo: 0 },
                { power: 0, elo: 0 },
            ],
            { friendly }
        );
        battle.winner = s1.account_id;
        battle.aliveUnits[String(s1.account_id)] = ["a1"];
        battle.aliveUnits[String(s2.account_id)] = [];
        battle.unitKillCounts[String(s1.account_id)] = { a1: 1 };
        return { s1, s2, battle };
    }

    it("pays nobody anything", async () => {
        const { s1, s2, battle } = finishedFriendlyBattle(true);

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // The renown message still goes out, carrying each unchanged balance (#307) — the
        // game copies it onto its counter, so a 0 here would wipe the counter.
        expect(pushedClass(s1, ServerClasses.RENOWN_MESSAGE).total).toBe(START_RENOWN);
        expect(pushedClass(s2, ServerClasses.RENOWN_MESSAGE).total).toBe(START_RENOWN);
        expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA).total_renown).toBe(0);
        // Neither player's balance moved.
        expect(s1.accountData!.renown).toBe(START_RENOWN);
        expect(s2.accountData!.renown).toBe(START_RENOWN);
    });

    it("still moves both players' rating and win/loss record", async () => {
        const { s1, s2, battle } = finishedFriendlyBattle(true);

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // One update per side — the winner recorded as a win, the loser as a loss.
        expect(applyBattleRankingUpdate).toHaveBeenCalledTimes(2);
        const wons = vi.mocked(applyBattleRankingUpdate).mock.calls.map(([u]) => u.won);
        expect(wons).toEqual(expect.arrayContaining([true, false]));
    });

    it("writes no renown at all", async () => {
        const { s1, s2, battle } = finishedFriendlyBattle(true);

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // Nobody earned anything, so nothing is written — a battle that pays nothing
        // should not be able to fail its ending on a write it never needed.
        expect(addRenown).not.toHaveBeenCalled();
    });

    it("does not advance units towards a promotion", async () => {
        const { s1, s2, battle } = finishedFriendlyBattle(true);

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        // The units are saved, because the battle itself counts (#416), but with no kill.
        const saved = vi.mocked(saveRoster).mock.calls.flatMap(([, roster]) => roster as any[]);
        expect(saved.map((u) => u.id)).toEqual(["a1", "b1"]);
        expect(saved.flatMap((u) => u.stats).filter((s: any) => s.stat === "KILLS")).toEqual([]);
    });

    // The control: the very same battle, not arranged between friends, pays out and
    // credits the kill. Without this, all three tests above would still pass if the
    // flag were ignored and the feature simply never worked.
    it("an ordinary battle with the same shape still pays and still credits the kill", async () => {
        const { s1, s2, battle } = finishedFriendlyBattle(false);

        await endgame({ session: s1, opponent: s2, battle });
        await vi.waitFor(() => {
            expect(pushedClass(s1, ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        });

        expect(awardFor(s1, battle)).toBeGreaterThan(0);
        expect(pushedClass(s1, ServerClasses.RENOWN_MESSAGE).total).toBe(START_RENOWN + awardFor(s1, battle));
        const saved = vi.mocked(saveRoster).mock.calls.flatMap(([, roster]) => roster as any[]);
        expect(saved.flatMap((u) => u.stats).filter((s: any) => s.stat === "KILLS")).toHaveLength(1);
    });
});
