import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    matchmaking,
    gameQueue,
    QueueItem,
    stopMatchmakerPump,
    processMatches,
    checkForceMatch,
    sharedTurnTimer,
    getQueue,
    setDebugMatchDelay,
    expireStaleSearches,
    dequeuePlayer,
} from "./queue";
import { GameModes } from "../const";
import { Session } from "./auth/auth";

// Replace battleHandler.addBattle with a spy so matchmaking() can call it
// without actually creating a Battle (which would push data to real sessions).
vi.mock("./battle/Battle", () => ({
    battleHandler: {
        addBattle: vi.fn(),
    },
}));

// Helper: build a minimal fake Session with only the fields matchmaking() uses.
// We cast to Session so TypeScript doesn't complain about missing EventEmitter methods.
// accountData is included so calculateLevel() returns 0 deterministically — required
// because tryCreateBattle calls calculateLevel for the power-recompute fix.
function fakeSession(account_id: number, session_key: string): Session {
    return {
        account_id,
        session_key,
        user_id: account_id,
        battle_id: undefined,
        accountData: { roster_json: [], party_ids_json: [] },
        // notifyQueueUpdate calls pushData after a successful match.
        pushData: () => {},
    } as unknown as Session;
}

// Helper: build a QueueItem. New M2 fields (elo, threshold_*, tourney_id) are
// populated to the same initial values createQueueItem in queue.ts assigns
// at /vs/start time — so on-entry matching behaves the same as a real
// POST-driven entry.
function queueItem(
    account_id: number,
    type: GameModes,
    power: number,
    session_key: string,
    // #205: who this entry asked to play (0 = anybody) and the map it asked for.
    // Defaulted so every pre-existing caller keeps describing an open-queue entry.
    forcematch: number = 0,
    scene: string = "",
    // #213: seconds per turn, as this player asked for it. Defaulted to the value the
    // game sends from the Great Hall so pre-existing callers describe an ordinary match.
    timer: number = 45
): QueueItem {
    const eloWindow = type === GameModes.RANKED || type === GameModes.TOURNEY;
    return {
        account_id,
        type,
        power,
        session_key,
        queuedAt: new Date(),
        elo: 0,
        threshold_power: 0,
        threshold_elo: eloWindow ? 4 : Number.MAX_SAFE_INTEGER,
        threshold_power_max: 4,
        tourney_id: 0,
        forcematch,
        scene,
        timer,
    };
}

// Stop the 5s auto-pump so it doesn't fire mid-test and splice the queue
// under us. Tests that need pump behavior call processMatches() directly.
stopMatchmakerPump();

beforeEach(async () => {
    // Clear the shared queue and reset the addBattle spy between tests
    gameQueue.length = 0;
    const { battleHandler } = await import("./battle/Battle");
    vi.mocked(battleHandler.addBattle).mockClear();
});

afterEach(() => {
    // Defensive: keep the pump stopped even if a test restarted it.
    stopMatchmakerPump();
    // The test-only match delay is module state shared by every test in this file, so a
    // test that sets one must not be able to leave it on for the next.
    setDebugMatchDelay(null);
});

describe("matchmaking()", () => {
    it("matches two players with the same type and power", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const opponent = fakeSession(1, "key-opponent");
        const challenger = fakeSession(2, "key-challenger");

        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-opponent"));

        // The new tryCreateBattle looks up BOTH sessions via sessionHandler
        // (pre-M2 the challenger was passed in directly). Mock returns both.
        vi.spyOn(await import("./auth/auth"), "sessionHandler", "get").mockReturnValue({
            getSession: (_k: string, v: any) => {
                if (v === "key-opponent") return opponent;
                if (v === "key-challenger") return challenger;
                return undefined;
            },
            getSessions: () => [],
            addSession: vi.fn(),
            removeSession: vi.fn(),
        } as any);

        const item = queueItem(2, GameModes.QUICK, 0, "key-challenger");
        gameQueue.push(item);

        matchmaking(item, challenger);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    it("does not match players with different power", async () => {
        const { battleHandler } = await import("./battle/Battle");

        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-opponent"));

        const challenger = fakeSession(2, "key-challenger");
        const item = queueItem(2, GameModes.QUICK, 5, "key-challenger"); // power 5 ≠ 0
        gameQueue.push(item);

        matchmaking(item, challenger);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });

    it("does not match players with different vs_type", async () => {
        const { battleHandler } = await import("./battle/Battle");

        gameQueue.push(queueItem(1, GameModes.RANKED, 0, "key-opponent"));

        const challenger = fakeSession(2, "key-challenger");
        const item = queueItem(2, GameModes.QUICK, 0, "key-challenger"); // QUICK ≠ RANKED
        gameQueue.push(item);

        matchmaking(item, challenger);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });

    it("does not match a player against themselves", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const challenger = fakeSession(1, "key-solo");
        const item = queueItem(1, GameModes.QUICK, 0, "key-solo");
        gameQueue.push(item);

        matchmaking(item, challenger);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });
});

// Wire sessionHandler so processMatches and tryCreateBattle can look up
// both sides. Returns the spy so the caller can restore it via vi.restoreAllMocks.
async function installSessionMock(sessions: Session[]) {
    const handler = {
        getSession: (k: string, v: any) => {
            if (k === "session_key") return sessions.find((s) => s.session_key === v);
            if (k === "user_id") return sessions.find((s) => s.user_id === v);
            return undefined;
        },
        getSessions: () => sessions,
        addSession: vi.fn(),
        removeSession: vi.fn(),
    };
    return vi.spyOn(await import("./auth/auth"), "sessionHandler", "get").mockReturnValue(handler as any);
}

// Build a session with a roster that yields a specific power via calculateLevel.
// power = sum of (RANK - 1) across party units. To get power=N: one unit at RANK=N+1.
function powerSession(account_id: number, session_key: string, power: number): Session {
    const unitId = `unit-${account_id}`;
    return {
        account_id,
        session_key,
        user_id: account_id,
        battle_id: undefined,
        accountData: {
            roster_json: [{ id: unitId, stats: [{ stat: "RANK", value: power + 1 }] }],
            party_ids_json: [unitId],
        },
        // notifyQueueUpdate calls pushData on every queued session after a
        // successful match. Provide a no-op so it doesn't blow up.
        pushData: () => {},
    } as unknown as Session;
}

describe("processMatches() — bracket widening over wait-time", () => {
    it("two QUICK players one power apart do not match on entry but match after threshold widens", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 2);
        await installSessionMock([p1, p2]);

        // Queue both at t=0 with initial threshold_power=0 — power gap of 2
        // exceeds either threshold, so no match yet.
        const baseTime = new Date("2026-05-20T00:00:00Z");
        const item1 = { ...queueItem(1, GameModes.QUICK, 0, "key-a"), queuedAt: baseTime };
        const item2 = { ...queueItem(2, GameModes.QUICK, 2, "key-b"), queuedAt: baseTime };
        gameQueue.push(item1, item2);

        processMatches(baseTime.getTime());
        expect(battleHandler.addBattle).not.toHaveBeenCalled();

        // After 60s, bumpThreshold widens both entries' threshold_power:
        //   trunc(4 * 60000 / 90000) = trunc(2.66) = 2.
        // First call bumps thresholds (no match yet since the bump happens
        // AFTER findBestMatch fails for both entries). Second call finds
        // them within the now-widened windows.
        processMatches(baseTime.getTime() + 60_000);
        processMatches(baseTime.getTime() + 60_001);
        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    it("RANKED players one power apart never match — equalPower locks threshold_power at 0", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 1);
        await installSessionMock([p1, p2]);

        const baseTime = new Date("2026-05-20T00:00:00Z");
        // Construct RANKED entries with the matching threshold_elo init that
        // createQueueItem assigns (eloWindow=true → 4) — otherwise the elo
        // check would fail and obscure the power-check rejection we're testing.
        const item1 = { ...queueItem(1, GameModes.RANKED, 0, "key-a"), queuedAt: baseTime, elo: 1000 };
        const item2 = { ...queueItem(2, GameModes.RANKED, 1, "key-b"), queuedAt: baseTime, elo: 1000 };
        gameQueue.push(item1, item2);

        // Even at +10 minutes the power threshold stays at 0 for RANKED.
        processMatches(baseTime.getTime() + 10 * 60_000);
        processMatches(baseTime.getTime() + 10 * 60_000 + 1);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });

    it("drops a queued entry whose session has disappeared (no battle, no crash)", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const p1 = powerSession(1, "key-a", 0);
        // p2's session is never registered — only p1 in the mock.
        await installSessionMock([p1]);

        const baseTime = new Date("2026-05-20T00:00:00Z");
        const item1 = { ...queueItem(1, GameModes.QUICK, 0, "key-a"), queuedAt: baseTime };
        const itemGhost = { ...queueItem(2, GameModes.QUICK, 0, "key-ghost"), queuedAt: baseTime };
        gameQueue.push(item1, itemGhost);

        processMatches(baseTime.getTime());

        // Ghost evicted; p1 stays put.
        expect(gameQueue).toHaveLength(1);
        expect(gameQueue[0]).toBe(item1);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });
});

describe("processMatches() — power-recompute closes the snapshot race", () => {
    it("uses the fresh power from accountData, not the queue-entry snapshot", async () => {
        const { battleHandler } = await import("./battle/Battle");

        // p1 starts at power=0, p2 starts at power=8. With initial
        // threshold_power=0 they cannot match. Then p1 promotes a unit
        // to power=8 mid-queue — fresh recompute should let them pair.
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 8);
        await installSessionMock([p1, p2]);

        const baseTime = new Date("2026-05-20T00:00:00Z");
        const item1 = { ...queueItem(1, GameModes.QUICK, 0, "key-a"), queuedAt: baseTime };
        const item2 = { ...queueItem(2, GameModes.QUICK, 8, "key-b"), queuedAt: baseTime };
        gameQueue.push(item1, item2);

        // No match yet — power gap of 8 vastly exceeds initial threshold_power=0.
        processMatches(baseTime.getTime());
        expect(battleHandler.addBattle).not.toHaveBeenCalled();

        // Player 1 promotes a unit (in-memory accountData mutation, the same
        // path /roster/unit/promote takes). Power recomputes to 8 on next tick.
        const u = p1.accountData!.roster_json[0] as any;
        u.stats.find((s: any) => s.stat === "RANK").value = 9;

        processMatches(baseTime.getTime() + 1);
        // After recompute, both entries are at power=8 — exact match.
        expect(battleHandler.addBattle).toHaveBeenCalledOnce();

        // Verify the per-side perSide array reflects the recomputed power.
        const callArgs = vi.mocked(battleHandler.addBattle).mock.calls[0];
        const perSide = callArgs[2];
        expect(perSide).toEqual([
            { power: expect.any(Number), elo: 0 },
            { power: expect.any(Number), elo: 0 },
        ]);
        // Both sides ended at power=8 (p1 after promotion, p2 unchanged).
        expect(perSide[0].power).toBe(8);
        expect(perSide[1].power).toBe(8);
    });
});

describe("the test-only match delay (BSF-Client #7)", () => {
    const baseTime = new Date("2026-05-20T00:00:00Z");

    it("a delay of zero is today's behaviour — two players pair the moment the second one queues", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 0);
        await installSessionMock([p1, p2]);

        setDebugMatchDelay(0);
        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));
        const item = queueItem(2, GameModes.QUICK, 0, "key-b");
        gameQueue.push(item);

        matchmaking(item, p2);
        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    it("with a delay set, nobody is paired the moment they queue", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 0);
        await installSessionMock([p1, p2]);

        setDebugMatchDelay(10_000);
        // queuedAt defaults to now, so both entries are far younger than the delay.
        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));
        const item = queueItem(2, GameModes.QUICK, 0, "key-b");
        gameQueue.push(item);

        matchmaking(item, p2);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();
        expect(gameQueue).toHaveLength(2);
    });

    it("a tick inside the delay pairs nobody; the first tick at the end of it does", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 0);
        await installSessionMock([p1, p2]);

        setDebugMatchDelay(10_000);
        gameQueue.push(
            { ...queueItem(1, GameModes.QUICK, 0, "key-a"), queuedAt: baseTime },
            { ...queueItem(2, GameModes.QUICK, 0, "key-b"), queuedAt: baseTime }
        );

        processMatches(baseTime.getTime() + 5_000);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();

        // One millisecond short of the delay is still too soon.
        processMatches(baseTime.getTime() + 9_999);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();

        processMatches(baseTime.getTime() + 10_000);
        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    // The two tests below are a pair, and the power gap is what makes them mean anything.
    // Powers 0 and 8 are further apart than the brackets can ever open (threshold_power_max is
    // 4), so the ordinary path can never pair these two and ONLY naming each other can. An
    // earlier version of the first test used two power-0 entries, which checkWindows admits
    // anyway — so it passed whether or not force-matching was reached, and proved nothing.
    it("holds a pair who named each other too — a hold a developer switched on holds everyone", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 8);
        await installSessionMock([p1, p2]);

        setDebugMatchDelay(10_000);
        // Each names the other, which normally pairs them before any window is consulted.
        gameQueue.push(
            { ...queueItem(1, GameModes.QUICK, 0, "key-a", 2), queuedAt: baseTime },
            { ...queueItem(2, GameModes.QUICK, 8, "key-b", 1), queuedAt: baseTime }
        );

        processMatches(baseTime.getTime() + 5_000);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();

        processMatches(baseTime.getTime() + 10_000);
        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    it("the same two, having named nobody, are never paired — so the test above really does ride on force-match", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 8);
        await installSessionMock([p1, p2]);

        setDebugMatchDelay(10_000);
        gameQueue.push(
            { ...queueItem(1, GameModes.QUICK, 0, "key-a"), queuedAt: baseTime },
            { ...queueItem(2, GameModes.QUICK, 8, "key-b"), queuedAt: baseTime }
        );

        // Well past the hold, so the hold is not what is stopping them.
        processMatches(baseTime.getTime() + 60_000);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();
        expect(gameQueue).toHaveLength(2);
    });

    it("caps a very long hold, so it can never outlast the five-minute search timeout", () => {
        // Asking for ten minutes would otherwise leave every search in the queue long enough
        // for expireStaleSearches to drop it and record a real matchmaking timeout (#267).
        expect(setDebugMatchDelay(10 * 60_000)).toBe(60_000);
        expect(setDebugMatchDelay(Infinity)).toBe(60_000);
        // Anything at or under the cap is applied exactly as asked.
        expect(setDebugMatchDelay(10_000)).toBe(10_000);
        // And everything that is not a positive number turns it off.
        expect(setDebugMatchDelay(0)).toBe(0);
        expect(setDebugMatchDelay(-1)).toBe(0);
        expect(setDebugMatchDelay(NaN)).toBe(0);
        expect(setDebugMatchDelay(null)).toBe(0);
    });
});

describe("BSF_MATCHMAKER_LEGACY=true — instant rollback path", () => {
    let priorEnv: string | undefined;

    beforeEach(() => {
        priorEnv = process.env.BSF_MATCHMAKER_LEGACY;
        process.env.BSF_MATCHMAKER_LEGACY = "true";
    });

    afterEach(() => {
        if (priorEnv === undefined) delete process.env.BSF_MATCHMAKER_LEGACY;
        else process.env.BSF_MATCHMAKER_LEGACY = priorEnv;
    });

    it("matchmaking still pairs exact-power-equal players (pre-M2 behavior)", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const opponent = fakeSession(1, "key-opponent");
        const challenger = fakeSession(2, "key-challenger");
        await installSessionMock([opponent, challenger]);

        gameQueue.push(queueItem(1, GameModes.QUICK, 3, "key-opponent"));
        const item = queueItem(2, GameModes.QUICK, 3, "key-challenger");
        gameQueue.push(item);

        matchmaking(item, challenger);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    it("processMatches is a no-op in legacy mode (no bracket widening)", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 2);
        await installSessionMock([p1, p2]);

        const baseTime = new Date("2026-05-20T00:00:00Z");
        const item1 = { ...queueItem(1, GameModes.QUICK, 0, "key-a"), queuedAt: baseTime };
        const item2 = { ...queueItem(2, GameModes.QUICK, 2, "key-b"), queuedAt: baseTime };
        gameQueue.push(item1, item2);

        // Even an hour later — legacy mode never widens.
        processMatches(baseTime.getTime() + 60 * 60_000);
        processMatches(baseTime.getTime() + 60 * 60_000 + 1);
        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// #205 — friend matches. Two people who arranged a match in the friend lobby each
// send the other's id, and the pair has to be made on that basis rather than on
// how evenly matched their parties are.
// ---------------------------------------------------------------------------

describe("checkForceMatch()", () => {
    // Written as a table because the rule is four cases and reads better as four
    // rows than as four near-identical tests. Same style as the other ported
    // helpers in matchmaker.test.ts.
    const A = 111;
    const B = 222;
    const C = 333;

    const cases: Array<[string, number, number, string]> = [
        ["neither asked for anyone → ordinary matchmaking", 0, 0, "ALLOWED"],
        ["they asked for each other → pair them", B, A, "REQUIRED"],
        ["one asked, the other has no preference → pair them", B, 0, "REQUIRED"],
        ["the other asked, this one has no preference → pair them", 0, A, "REQUIRED"],
        ["this one is holding out for somebody else → keep them apart", C, A, "FORBIDDEN"],
        ["the other is holding out for somebody else → keep them apart", B, C, "FORBIDDEN"],
        ["both holding out for third parties → keep them apart", C, C, "FORBIDDEN"],
    ];

    for (const [name, aWants, bWants, expected] of cases) {
        it(name, () => {
            expect(checkForceMatch({ account_id: A, forcematch: aWants }, { account_id: B, forcematch: bWants })).toBe(
                expected
            );
        });
    }
});

describe("friend matches (#205)", () => {
    it("pairs two friends whose parties are further apart than the window ever opens", async () => {
        const { battleHandler } = await import("./battle/Battle");

        // Power 0 against power 9. threshold_power starts at 0 and only ever grows to
        // 4, so nothing here could pair through the ordinary route — which is exactly
        // why the force-match check has to run BEFORE the windows.
        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 9);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.FRIEND, 0, "key-a", 2, "beach"));
        const item = queueItem(2, GameModes.FRIEND, 9, "key-b", 1, "beach");
        gameQueue.push(item);

        matchmaking(item, b);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
        const [, mode, , opts] = vi.mocked(battleHandler.addBattle).mock.calls[0];
        expect(mode).toBe(GameModes.FRIEND);
        expect(opts).toEqual({ friendly: true, scene: "beach", timer: 45 });
    });

    it("leaves both entries in the queue when the person named is not there", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const a = powerSession(1, "key-a", 0);
        const stranger = powerSession(3, "key-c", 0);
        await installSessionMock([a, stranger]);

        // A stranger is waiting on equal power, so without the force-match rule the
        // ordinary matchmaker would happily pair these two.
        gameQueue.push(queueItem(3, GameModes.QUICK, 0, "key-c"));
        const item = queueItem(1, GameModes.FRIEND, 0, "key-a", 2, "beach");
        gameQueue.push(item);

        matchmaking(item, a);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
        expect(gameQueue).toHaveLength(2);
    });

    it("refuses to pair two people who each named somebody else", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.FRIEND, 0, "key-a", 9, "beach"));
        const item = queueItem(2, GameModes.FRIEND, 0, "key-b", 8, "beach");
        gameQueue.push(item);

        matchmaking(item, b);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });

    // The behaviour chosen over the alternative on 2026-08-27: naming someone who is
    // waiting in the open queue does pull them into your battle, as the original
    // server did. The battle is NOT friendly, because they never asked for one — so
    // it pays renown and moves rating like any other, and the map they never chose is
    // not applied to them.
    it("pulls in someone waiting in the open queue, but that battle is not friendly", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const a = powerSession(1, "key-a", 0);
        const openPlayer = powerSession(2, "key-b", 7);
        await installSessionMock([a, openPlayer]);

        gameQueue.push(queueItem(2, GameModes.QUICK, 7, "key-b"));
        const item = queueItem(1, GameModes.FRIEND, 0, "key-a", 2, "beach");
        gameQueue.push(item);

        matchmaking(item, a);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
        const [, , , opts] = vi.mocked(battleHandler.addBattle).mock.calls[0];
        expect(opts).toEqual({ friendly: false, scene: "", timer: 45 });
    });

    it("leaves people who named an opponent out of the waiting-player counts", () => {
        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));
        gameQueue.push(queueItem(2, GameModes.QUICK, 0, "key-b", 1));

        const report = getQueue(GameModes.QUICK, 0);

        // One waiting player reported, not two: the second is holding out for
        // somebody specific, so nobody reading this count could match with them.
        expect(report.powers).toEqual([0]);
        expect(report.counts).toEqual([1]);
    });
});

// When a match is made both players leave the queue, so both of their match kinds need
// a fresh count sent out. Announcing only one used to be harmless-ish; once friend
// matches stopped being announced at all it stopped being harmless, because a player
// pulled out of the open queue BY a friend request left no announcement behind and went
// on showing as waiting on everybody else's screen. Found by review, 2026-08-27.
describe("waiting-player counts after a match (#205)", () => {
    // Every session that is not in a battle gets the announcement pushed to it.
    async function watcher() {
        const pushed: any[] = [];
        const s = powerSession(99, "key-watch", 0);
        (s as any).pushData = (...items: any[]) => pushed.push(...items);
        return { session: s, pushed };
    }

    it("announces the open queue when a friend request pulls someone out of it", async () => {
        const w = await watcher();
        const friend = powerSession(1, "key-a", 0);
        const openPlayer = powerSession(2, "key-b", 7);
        await installSessionMock([friend, openPlayer, w.session]);

        gameQueue.push(queueItem(2, GameModes.QUICK, 7, "key-b"));
        const item = queueItem(1, GameModes.FRIEND, 0, "key-a", 2, "beach");
        gameQueue.push(item);

        matchmaking(item, friend);

        // The QUICK count must go out, so nobody is left showing as waiting.
        const quickReports = w.pushed.filter((m) => m?.type === GameModes.QUICK);
        expect(quickReports.length).toBeGreaterThan(0);
        expect(quickReports[quickReports.length - 1].counts).toEqual([]);

        // And no friend-match count is ever announced.
        expect(w.pushed.some((m) => m?.type === GameModes.FRIEND)).toBe(false);
    });

    it("announces once, not twice, when both players asked for the same kind", async () => {
        const w = await watcher();
        const p1 = powerSession(1, "key-a", 0);
        const p2 = powerSession(2, "key-b", 0);
        await installSessionMock([p1, p2, w.session]);

        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));
        const item = queueItem(2, GameModes.QUICK, 0, "key-b");
        gameQueue.push(item);

        matchmaking(item, p2);

        expect(w.pushed.filter((m) => m?.type === GameModes.QUICK)).toHaveLength(1);
    });
});

// #210: every way a search leaves the queue has to tell the other players, or the one who
// left goes on showing as waiting on their screens. Several paths used to announce nothing; the
// announcement now lives inside the removal itself, as it did in the original server
// (VsWorker.java:670-681).
describe("every way of leaving the queue is announced (#210)", () => {
    async function watcher() {
        const pushed: any[] = [];
        const s = powerSession(99, "key-watch", 0);
        (s as any).pushData = (...items: any[]) => pushed.push(...items);
        return { session: s, pushed };
    }
    const reportsOf = (pushed: any[], type: GameModes) => pushed.filter((m) => m?.type === type);

    it("announces a player dropped mid-pairing because their game has gone", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const w = await watcher();
        const p1 = powerSession(1, "key-a", 0);
        // The ghost's session is never registered: their game went away while they waited.
        await installSessionMock([p1, w.session]);

        gameQueue.push(queueItem(2, GameModes.QUICK, 0, "key-ghost"));
        const item = queueItem(1, GameModes.QUICK, 0, "key-a");
        gameQueue.push(item);

        matchmaking(item, p1);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
        expect(gameQueue).toEqual([item]);
        const quick = reportsOf(w.pushed, GameModes.QUICK);
        expect(quick).toHaveLength(1);
        // Only the player still waiting is counted.
        expect(quick[0].counts).toEqual([1]);
    });

    it("announces a player the five-second sweep drops because their game has gone", async () => {
        const w = await watcher();
        await installSessionMock([w.session]);

        gameQueue.push(queueItem(2, GameModes.QUICK, 0, "key-ghost"));

        processMatches();

        expect(gameQueue).toHaveLength(0);
        const quick = reportsOf(w.pushed, GameModes.QUICK);
        expect(quick).toHaveLength(1);
        expect(quick[0].counts).toEqual([]);
    });

    it("announces a pairing made by the rollback matchmaker, once per kind", async () => {
        const original = process.env.BSF_MATCHMAKER_LEGACY;
        process.env.BSF_MATCHMAKER_LEGACY = "true";
        try {
            const { battleHandler } = await import("./battle/Battle");
            const w = await watcher();
            const a = powerSession(1, "key-a", 0);
            const b = powerSession(2, "key-b", 0);
            await installSessionMock([a, b, w.session]);

            gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));
            const item = queueItem(2, GameModes.QUICK, 0, "key-b");
            gameQueue.push(item);

            matchmaking(item, b);

            expect(battleHandler.addBattle).toHaveBeenCalledOnce();
            const quick = reportsOf(w.pushed, GameModes.QUICK);
            expect(quick).toHaveLength(1);
            expect(quick[0].counts).toEqual([]);
        } finally {
            if (original === undefined) delete process.env.BSF_MATCHMAKER_LEGACY;
            else process.env.BSF_MATCHMAKER_LEGACY = original;
        }
    });

    it("announces a player the rollback matchmaker drops because their game has gone", async () => {
        const original = process.env.BSF_MATCHMAKER_LEGACY;
        process.env.BSF_MATCHMAKER_LEGACY = "true";
        try {
            const { battleHandler } = await import("./battle/Battle");
            const w = await watcher();
            const p1 = powerSession(1, "key-a", 0);
            // The ghost's session is never registered: their game went away while they waited.
            await installSessionMock([p1, w.session]);

            gameQueue.push(queueItem(2, GameModes.QUICK, 0, "key-ghost"));
            const item = queueItem(1, GameModes.QUICK, 0, "key-a");
            gameQueue.push(item);

            matchmaking(item, p1);

            expect(battleHandler.addBattle).not.toHaveBeenCalled();
            expect(gameQueue).toEqual([item]);
            const quick = reportsOf(w.pushed, GameModes.QUICK);
            expect(quick).toHaveLength(1);
            // Only the player still waiting is counted.
            expect(quick[0].counts).toEqual([1]);
        } finally {
            if (original === undefined) delete process.env.BSF_MATCHMAKER_LEGACY;
            else process.env.BSF_MATCHMAKER_LEGACY = original;
        }
    });

    it("announces a timed-out search even when that player's game has gone, once per kind", async () => {
        const w = await watcher();
        // Neither timed-out player has a session any more; the announcement is for the watcher.
        await installSessionMock([w.session]);

        const longAgo = new Date("2026-05-20T00:00:00Z");
        gameQueue.push(
            { ...queueItem(1, GameModes.QUICK, 0, "key-gone-1"), queuedAt: longAgo },
            { ...queueItem(2, GameModes.QUICK, 3, "key-gone-2"), queuedAt: longAgo }
        );

        expireStaleSearches(longAgo.getTime() + 6 * 60_000);

        expect(gameQueue).toHaveLength(0);
        const quick = reportsOf(w.pushed, GameModes.QUICK);
        expect(quick).toHaveLength(1);
        expect(quick[0].counts).toEqual([]);
    });

    it("announces a player taken out by dequeuePlayer, the call sign-out and a lost session make", async () => {
        const w = await watcher();
        await installSessionMock([w.session]);
        gameQueue.push(queueItem(1, GameModes.RANKED, 0, "key-a"));

        dequeuePlayer("key-a");

        expect(gameQueue).toHaveLength(0);
        expect(reportsOf(w.pushed, GameModes.RANKED)).toHaveLength(1);
    });

    // #413: a cancel used to take out one search only, so a second one could still be matched.
    it("takes out every search a player has, not just the first", async () => {
        const w = await watcher();
        await installSessionMock([w.session]);
        gameQueue.push(
            queueItem(1, GameModes.RANKED, 0, "key-a"),
            queueItem(2, GameModes.RANKED, 0, "key-b"),
            queueItem(1, GameModes.RANKED, 0, "key-a")
        );

        dequeuePlayer("key-a");

        expect(gameQueue.map((i) => i.session_key)).toEqual(["key-b"]);
        const ranked = reportsOf(w.pushed, GameModes.RANKED);
        expect(ranked).toHaveLength(1);
        expect(ranked[0].counts).toEqual([1]);
    });

    it("announces nothing for a player who was not in the queue", async () => {
        const w = await watcher();
        await installSessionMock([w.session]);
        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));

        dequeuePlayer("key-somebody-else");

        expect(gameQueue).toHaveLength(1);
        expect(w.pushed).toEqual([]);
    });

    // The announcement must still never name a friend match: the game has no counter for one,
    // throws on it, and stops asking for messages altogether (.claude/rules/gotchas.md).
    it("still never announces a friend search, on any of the new paths", async () => {
        const w = await watcher();
        await installSessionMock([w.session]);
        const longAgo = new Date("2026-05-20T00:00:00Z");

        gameQueue.push(queueItem(1, GameModes.FRIEND, 0, "key-ghost-1", 50));
        processMatches();
        gameQueue.push({ ...queueItem(2, GameModes.FRIEND, 0, "key-ghost-2", 50), queuedAt: longAgo });
        expireStaleSearches(longAgo.getTime() + 6 * 60_000);
        gameQueue.push(queueItem(3, GameModes.FRIEND, 0, "key-ghost-3", 50));
        dequeuePlayer("key-ghost-3");

        expect(gameQueue).toHaveLength(0);
        expect(w.pushed).toEqual([]);
    });
});

// The rollback switch scans this queue on its own rules, which never looked at who
// anybody asked for. Once friend requests started sharing the queue that stopped being
// harmless: two people each waiting for their OWN friend, at equal power, were paired
// with each other and told it was a friendly match. Found by review, 2026-08-27.
describe("the rollback matchmaker respects who each side asked for (#205)", () => {
    const original = process.env.BSF_MATCHMAKER_LEGACY;
    beforeEach(() => {
        process.env.BSF_MATCHMAKER_LEGACY = "true";
    });
    afterEach(() => {
        if (original === undefined) delete process.env.BSF_MATCHMAKER_LEGACY;
        else process.env.BSF_MATCHMAKER_LEGACY = original;
    });

    it("does not pair two people who each named somebody else", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        // Equal power and the same match kind — everything the old rule looked at.
        gameQueue.push(queueItem(1, GameModes.FRIEND, 0, "key-a", 77, "beach"));
        const item = queueItem(2, GameModes.FRIEND, 0, "key-b", 88, "beach");
        gameQueue.push(item);

        matchmaking(item, b);

        expect(battleHandler.addBattle).not.toHaveBeenCalled();
    });

    it("still pairs two friends who named each other", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.FRIEND, 0, "key-a", 2, "beach"));
        const item = queueItem(2, GameModes.FRIEND, 0, "key-b", 1, "beach");
        gameQueue.push(item);

        matchmaking(item, b);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });

    // The control: two ordinary players with no preference still pair as they always did.
    it("leaves ordinary matchmaking alone", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a"));
        const item = queueItem(2, GameModes.QUICK, 0, "key-b");
        gameQueue.push(item);

        matchmaking(item, b);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
    });
});

// ---------------------------------------------------------------------------
// #213 — each player's chosen turn length has to reach the battle, and it has to
// reach it per player. Before this the battle invented one from the seat.
// ---------------------------------------------------------------------------

describe("turn length reaches the battle (#213)", () => {
    it("gives the battle one clock, taken from what both players asked for", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a", 0, "", 30));
        const item = queueItem(2, GameModes.QUICK, 0, "key-b", 0, "", 45);
        gameQueue.push(item);

        matchmaking(item, b);

        expect(battleHandler.addBattle).toHaveBeenCalledOnce();
        const [, , , opts] = vi.mocked(battleHandler.addBattle).mock.calls[0];
        expect(opts).toEqual({ friendly: false, scene: "", timer: 30 });
    });

    // Two friends who both chose "Zero" get what they chose.
    it("carries an agreed request for no clock through to the battle", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.FRIEND, 0, "key-a", 2, "beach", 0));
        const item = queueItem(2, GameModes.FRIEND, 0, "key-b", 1, "beach", 0);
        gameQueue.push(item);

        matchmaking(item, b);

        const [, , , opts] = vi.mocked(battleHandler.addBattle).mock.calls[0];
        expect(opts?.timer).toBe(0);
    });

    // The griefing case. The server never ends a battle with no clock for slow play, so
    // if a lone request for none were honoured, one modified client could take a stranger's
    // clock away and then sit on its turn for ever.
    it("refuses to let one player take the other's clock away", async () => {
        const { battleHandler } = await import("./battle/Battle");

        const a = powerSession(1, "key-a", 0);
        const b = powerSession(2, "key-b", 0);
        await installSessionMock([a, b]);

        gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a", 0, "", 0));
        const item = queueItem(2, GameModes.QUICK, 0, "key-b", 0, "", 45);
        gameQueue.push(item);

        matchmaking(item, b);

        const [, , , opts] = vi.mocked(battleHandler.addBattle).mock.calls[0];
        expect(opts?.timer).toBe(45);
    });

    it("carries it on the rollback path too", async () => {
        const { battleHandler } = await import("./battle/Battle");
        const previous = process.env.BSF_MATCHMAKER_LEGACY;
        process.env.BSF_MATCHMAKER_LEGACY = "true";
        try {
            const a = powerSession(1, "key-a", 0);
            const b = powerSession(2, "key-b", 0);
            await installSessionMock([a, b]);

            gameQueue.push(queueItem(1, GameModes.QUICK, 0, "key-a", 0, "", 30));
            const item = queueItem(2, GameModes.QUICK, 0, "key-b", 0, "", 45);
            gameQueue.push(item);

            matchmaking(item, b);

            expect(battleHandler.addBattle).toHaveBeenCalledOnce();
            const [, , , opts] = vi.mocked(battleHandler.addBattle).mock.calls[0];
            expect(opts?.timer).toBe(30);
        } finally {
            if (previous === undefined) delete process.env.BSF_MATCHMAKER_LEGACY;
            else process.env.BSF_MATCHMAKER_LEGACY = previous;
        }
    });
});

describe("sharedTurnTimer — the rule itself (#213)", () => {
    it.each([
        // a,  b,  expected, why
        [30, 45, 30, "the stricter of two ordinary choices wins"],
        [45, 30, 30, "and it does not matter which way round they queued"],
        [60, 60, 60, "two players who agree get what they agreed"],
        [0, 0, 0, "both asked for no clock, so there is no clock"],
        [0, 45, 45, "a lone request for none cannot take the other player's clock"],
        [45, 0, 45, "in either direction"],
        [0, 30, 30, "even against the shortest ordinary clock"],
    ])("%i and %i give %i — %s", (a, b, expected) => {
        expect(sharedTurnTimer(a, b)).toBe(expected);
    });
});
