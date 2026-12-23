import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import app from "../../src/app";
import { sessionHandler } from "../../src/services/auth/auth";
import { gameQueue } from "../../src/services/queue";
import { battleHandler } from "../../src/services/battle/Battle";
import { addRenown, saveRoster, upsertAccount } from "../../src/db/account";
import { ServerClasses } from "../../src/const";
import { confirmKill, flushEndgame, loginPlayer } from "../helpers";

// upsertAccount returns user_id=Number(steam_id) so each player gets a distinct
// account_id — required for aliveUnits and killedparty/killerparty to make sense.
vi.mock("../../src/db/account", () => ({
    upsertAccount: vi.fn().mockImplementation(async (steam_id: string) => ({
        user_id: Number(steam_id),
        username: `player_${steam_id}`,
        renown: 100,
        daily_login_streak: 1,
        login_count: 5,
        completed_tutorial: true,
        roster_rows: 2,
        roster_json: [
            { id: "unit1", entityClass: "Archer", stats: [{ stat: "RANK", value: 1 }] },
            { id: "unit2", entityClass: "Warrior", stats: [{ stat: "RANK", value: 2 }] },
        ],
        party_ids_json: ["unit1", "unit2"],
    })),
    addRenown: vi.fn().mockResolvedValue(undefined),
    saveParty: vi.fn().mockResolvedValue(undefined),
    saveRoster: vi.fn().mockResolvedValue(undefined),
    saveRosterAndSpendRenown: vi.fn().mockResolvedValue(undefined),
    saveRosterAndParty: vi.fn().mockResolvedValue(undefined),
    expandBarracks: vi.fn().mockResolvedValue(true),
    getAccountByUserId: vi.fn().mockResolvedValue(null),
    getAccountById: vi.fn().mockResolvedValue(null),
    parseRow: vi.fn(),
}));

beforeEach(() => {
    sessionHandler.getSessions().forEach((s) => sessionHandler.removeSession(s.session_key));
    gameQueue.length = 0;
    battleHandler.getBattles().forEach((b) => battleHandler.removeBattle(b.battle_id));
});

// Logs in two players with distinct steam_ids and queues both so matchmaking
// creates a battle. Returns session login data plus the live Battle object.
async function createMatch() {
    const a = await loginPlayer("501");
    const b = await loginPlayer("502");

    await request(app).post(`/services/vs/start/${a.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });

    await request(app).post(`/services/vs/start/${b.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });

    const battle = battleHandler.getBattles().find((b) => a.session_key in b.parties)!;
    return { a, b, battle };
}

describe("POST /battle/killed/:session_key", () => {
    it("removes the killed unit from aliveUnits only once both players confirm it (#18)", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        const body = {
            battle_id: battle.battle_id,
            entity: "unit1",
            turn: 0,
            ordinal: 0,
            killedparty: bSession.account_id,
            killer: "unit1",
            killerparty: aSession.account_id,
        };

        // One report alone must NOT remove the unit — a single client can't
        // unilaterally fake the opponent's death (mutual confirmation).
        const res = await request(app).post(`/services/battle/killed/${a.session_key}`).send(body);
        expect(res.status).toBe(200);
        expect(battle.aliveUnits[String(bSession.account_id)]).toContain("unit1");

        // The victim's own client reporting the same death confirms it → removed.
        await request(app).post(`/services/battle/killed/${b.session_key}`).send(body);
        expect(battle.aliveUnits[String(bSession.account_id)]).not.toContain("unit1");
    });

    it("a confirmed final kill sets battle.winner to the surviving party (server-derived)", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        // Backdate startedAt past the EXPERT timer (30s) so the asserted total
        // doesn't depend on test wall-clock variance across CI machines.
        battle.startedAt = new Date(Date.now() - 60_000);

        // Both players confirm each of b's units dying. The winner is derived from
        // who still has units, not from the client-supplied killerparty (#19).
        const kill = (entity: string) =>
            confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: a.session_key,
                victimSessionKey: b.session_key,
                killerparty: aSession.account_id,
                killedparty: bSession.account_id,
                entity,
            });
        await kill("unit1");
        await kill("unit2");

        expect(battle.winner).toBe(aSession.account_id);

        // Let endgame's Promise.allSettled (ranking) + Promise.all (writes) chain
        // settle so BATTLE_FINISHED_DATA reaches the winner's session.data buffer.
        await flushEndgame();

        const finished = aSession.data.find((m: any) => m.class === ServerClasses.BATTLE_FINISHED_DATA);
        expect(finished).toBeDefined();
        // M1.5 Java values: winner KILLS=2 (× 1) + WIN=5 = 7. Loser killed nothing.
        // UNDERDOG=0 (both parties have equal power here), STREAK=0 (mocked DB returns
        // win_streak=0 and party power=1<6), EXPERT=0 (startedAt backdated above).
        expect(finished.total_renown).toBe(7);
        expect(finished.victoriousTeam).toBe(String(aSession.account_id));
    });

    // Was 404, which the game re-sends for ever (#164). A battle we do not hold now gets an
    // empty 200 (the 2013 server answered 200 too); see the "no longer hold" block below.
    it("answers an empty 200 when battle_id names no battle we hold", async () => {
        const { a } = await createMatch();

        const res = await request(app).post(`/services/battle/killed/${a.session_key}`).send({
            battle_id: "no-such-battle",
            entity: "unit1",
            turn: 0,
            ordinal: 0,
            killedparty: 502,
            killer: "unit1",
            killerparty: 501,
        });

        expect(res.status).toBe(200);
        expect(res.text).toBe("");
    });

    it("returns 410 when opponent has disconnected", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        sessionHandler.removeSession(b.session_key);

        const res = await request(app).post(`/services/battle/killed/${a.session_key}`).send({
            battle_id: battle.battle_id,
            entity: "unit1",
            turn: 0,
            ordinal: 0,
            killedparty: bSession.account_id,
            killer: "unit1",
            killerparty: aSession.account_id,
        });

        expect(res.status).toBe(410);
        // Middleware blocked the request — aliveUnits must not have been mutated
        expect(battle.aliveUnits[String(bSession.account_id)]).toContain("unit1");
    });
});

describe("POST /battle/exit/:session_key", () => {
    it("returns success when both players are present", async () => {
        const { a, battle } = await createMatch();

        const res = await request(app)
            .post(`/services/battle/exit/${a.session_key}`)
            .send({ battle_id: battle.battle_id });

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty("status", "success");
    });

    it("returns 200 when opponent has already disconnected", async () => {
        const { a, b, battle } = await createMatch();
        sessionHandler.removeSession(b.session_key);

        const res = await request(app)
            .post(`/services/battle/exit/${a.session_key}`)
            .send({ battle_id: battle.battle_id });

        expect(res.status).toBe(200);
    });

    it("notifies the survivor with BattleSurrenderData before BattleFinishedData", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        await request(app).post(`/services/battle/exit/${a.session_key}`).send({ battle_id: battle.battle_id });

        // endgame() is async; flush microtasks so BattleFinishedData also lands.
        await flushEndgame();

        const surrenderIdx = bSession.data.findIndex((m: any) => m.class === ServerClasses.BATTLE_SURRENDER_DATA);
        const finishedIdx = bSession.data.findIndex((m: any) => m.class === ServerClasses.BATTLE_FINISHED_DATA);

        expect(surrenderIdx).toBeGreaterThanOrEqual(0);
        expect(finishedIdx).toBeGreaterThan(surrenderIdx);
        expect(bSession.data[surrenderIdx].user_id).toBe(aSession.account_id);
    });
});

// ──────────────────────────────────────────────
// Bug 4 — participant guard
// ──────────────────────────────────────────────
describe("BattleRouter participant guard", () => {
    it("returns 403 on /exit when the requester is not in the battle", async () => {
        const { battle } = await createMatch();
        const outsider = await loginPlayer("999");

        const res = await request(app)
            .post(`/services/battle/exit/${outsider.session_key}`)
            .send({ battle_id: battle.battle_id });

        expect(res.status).toBe(403);
    });

    it("returns 403 on /move when the requester is not in the battle", async () => {
        const { battle } = await createMatch();
        const outsider = await loginPlayer("998");

        const res = await request(app)
            .post(`/services/battle/move/${outsider.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0, tiles: [] });

        expect(res.status).toBe(403);
    });

    it("does not corrupt battle.winner when a non-participant hits /exit", async () => {
        const { battle } = await createMatch();
        const outsider = await loginPlayer("997");

        await request(app).post(`/services/battle/exit/${outsider.session_key}`).send({ battle_id: battle.battle_id });

        expect(battle.winner).toBeNull();
    });
});

// ──────────────────────────────────────────────
// Bug 2 — Steam ID precision loss
// ──────────────────────────────────────────────
describe("POST /battle/surrender/:session_key", () => {
    it("finalizes the battle with the surrendering player as loser", async () => {
        const { a, b, battle } = await createMatch();
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        const res = await request(app)
            .post(`/services/battle/surrender/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        expect(res.status).toBe(200);
        expect(battle.endgameStarted).toBe(true);
        expect(battle.winner).toBe(bSession.account_id);
        // Player A's party stays — /surrender does NOT delete it (the client follows up with /exit)
        expect(a.session_key in battle.parties).toBe(true);
    });

    it("notifies the winner with BattleSurrenderData before BattleFinishedData", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        await request(app)
            .post(`/services/battle/surrender/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        // endgame() is async; let DB writes settle so BattleFinishedData also lands
        await flushEndgame();

        const surrenderIdx = bSession.data.findIndex(
            (m: any) => m.class === "tbs.srv.battle.data.client.BattleSurrenderData"
        );
        const finishedIdx = bSession.data.findIndex(
            (m: any) => m.class === "tbs.srv.battle.data.client.BattleFinishedData"
        );

        expect(surrenderIdx).toBeGreaterThanOrEqual(0);
        expect(finishedIdx).toBeGreaterThanOrEqual(0);
        // Surrender message must arrive before finished — that's what triggers
        // the winner's FSM transition to BattleStateFinish.
        expect(surrenderIdx).toBeLessThan(finishedIdx);
        // user_id on the surrender message identifies the surrendering party
        expect(bSession.data[surrenderIdx].user_id).toBe(aSession.account_id);
    });

    it("is a no-op on a second concurrent surrender call (endgameStarted guard)", async () => {
        const { a, b, battle } = await createMatch();
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        vi.mocked(addRenown).mockClear();

        await request(app)
            .post(`/services/battle/surrender/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });
        await request(app)
            .post(`/services/battle/surrender/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        await flushEndgame();

        expect(battle.winner).toBe(bSession.account_id);
        // addRenown is called once per player — 2 total. A second surrender must not double it.
        expect(vi.mocked(addRenown).mock.calls.length).toBe(2);
    });

    it("returns 200 when opponent has already disconnected", async () => {
        const { a, b, battle } = await createMatch();
        sessionHandler.removeSession(b.session_key);

        const res = await request(app)
            .post(`/services/battle/surrender/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        expect(res.status).toBe(200);
        // No opponent → finalizeSurrender bails before setting winner
        expect(battle.winner).toBeNull();
    });
});

describe("BattleFinishedData.rewards indexed by party_index (#33)", () => {
    it("a winner at party_index 1 gets their renown at rewards[1], not rewards[0]", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        // a queued first → party_index 0; b queued second → party_index 1 (earlier-queued
        // entry takes slot 0, per the rewards-ordering invariant in
        // docs/dataStructures.md → BattleFinishedData).
        const aIndex = battle.parties[a.session_key].party_index;
        const bIndex = battle.parties[b.session_key].party_index;
        expect(aIndex).toBe(0);
        expect(bIndex).toBe(1);

        // Backdate past the EXPERT (sub-30s) bonus so the winner total is deterministic.
        battle.startedAt = new Date(Date.now() - 60_000);

        // b (party_index 1) kills both of a's units → b is the winner at slot 1.
        // Both players confirm each death (mutual confirmation).
        const kill = (entity: string) =>
            confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: b.session_key,
                victimSessionKey: a.session_key,
                killerparty: bSession.account_id,
                killedparty: aSession.account_id,
                entity,
            });
        await kill("unit1");
        await kill("unit2");

        await flushEndgame();

        const finished = bSession.data.find((m: any) => m.class === ServerClasses.BATTLE_FINISHED_DATA);
        expect(finished).toBeDefined();
        expect(battle.winner).toBe(bSession.account_id);
        // Winner b sits at party_index 1: WIN(5)+KILLS(2)=7 must land in slot 1, and the
        // loser's 0 in slot 0 — proving index-by-party_index, not winner-first.
        expect(finished.rewards[bIndex].total_renown).toBe(7);
        expect(finished.rewards[aIndex].total_renown).toBe(0);
    });
});

describe("endgame DB writes use external_id_str not user_id", () => {
    it("addRenown receives the exact Steam ID string, not the precision-lost number", async () => {
        // Use STEAM_ID_BASE + 17 and + 33 — neither is a multiple of 16 (ULP in this
        // range), so both lose precision when cast to Number.
        const STEAM_A = "76561197960265745"; // Number → 76561197960265744 (off by 1)
        const STEAM_B = "76561197960265761"; // Number → 76561197960265760 (off by 1)

        // Sanity check: if this fails the test IDs need updating for this engine.
        expect(String(Number(STEAM_A))).not.toBe(STEAM_A);
        expect(String(Number(STEAM_B))).not.toBe(STEAM_B);

        vi.mocked(addRenown).mockClear();

        const a = await loginPlayer(STEAM_A);
        const b = await loginPlayer(STEAM_B);
        await request(app).post(`/services/vs/start/${a.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });
        await request(app).post(`/services/vs/start/${b.session_key}`).send({ vs_type: "QUICK", match_handle: 1 });

        const battle = battleHandler.getBattles().find((bt) => a.session_key in bt.parties)!;
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        // Kill all of b's units (both players confirm each death) so endgame fires
        for (const unit of ["unit1", "unit2"]) {
            await confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: a.session_key,
                victimSessionKey: b.session_key,
                killerparty: aSession.account_id,
                killedparty: bSession.account_id,
                entity: unit,
            });
        }

        // endgame is fire-and-forget; flush so the writes (and assertions) settle
        await flushEndgame();

        // Exact external_id_str strings must be passed — not the precision-lost user_id strings
        expect(vi.mocked(addRenown)).toHaveBeenCalledWith(STEAM_A, expect.any(Number));
        expect(vi.mocked(addRenown)).toHaveBeenCalledWith(STEAM_B, expect.any(Number));
        expect(vi.mocked(addRenown)).not.toHaveBeenCalledWith(String(Number(STEAM_A)), expect.any(Number));
        expect(vi.mocked(addRenown)).not.toHaveBeenCalledWith(String(Number(STEAM_B)), expect.any(Number));
    });
});

describe("per-unit KILLS increment (#99)", () => {
    // Set a baseline KILLS value on a roster unit so a test can prove the server ADDS to it.
    function setUnitKills(session: any, id: string, value: number) {
        const unit = session.accountData.roster_json.find((u: any) => u.id === id);
        let killStat = unit.stats.find((s: any) => s.stat === "KILLS");
        if (!killStat) {
            killStat = { class: "tbs.srv.data.Stat", stat: "KILLS", value: 0 };
            unit.stats.push(killStat);
        }
        killStat.value = value;
    }
    // The roster argument saveRoster was persisted with for a given external_id_str.
    function savedRosterArg(steamId: string): any[] | undefined {
        const call = vi.mocked(saveRoster).mock.calls.find((c) => c[0] === steamId);
        return call?.[1] as any[] | undefined;
    }
    function killsOf(roster: any[] | undefined, id: string): number | undefined {
        return roster?.find((u: any) => u.id === id)?.stats.find((s: any) => s.stat === "KILLS")?.value;
    }

    it("adds a winning unit's confirmed kills onto its existing KILLS and persists them", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;

        // a's unit1 starts with 5 kills — proves the server ADDS, never overwrites.
        setUnitKills(aSession, "unit1", 5);
        vi.mocked(saveRoster).mockClear();

        // a's unit1 kills both of b's units (each death confirmed by both clients).
        for (const entity of ["unit1", "unit2"]) {
            await confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: a.session_key,
                victimSessionKey: b.session_key,
                killerparty: aSession.account_id,
                killedparty: bSession.account_id,
                entity,
                killer: "unit1",
            });
        }
        await flushEndgame();

        expect(killsOf(savedRosterArg(aSession.external_id_str), "unit1")).toBe(7); // 5 + 2
        // In-memory roster is updated too (only after the write resolved).
        expect(killsOf(aSession.accountData!.roster_json, "unit1")).toBe(7);
        // The loser scored nothing. Their units are saved for the battle itself (#416), with no kills.
        const loserRoster = savedRosterArg(bSession.external_id_str);
        expect(loserRoster).toBeDefined();
        expect(killsOf(loserRoster, "unit1")).toBeUndefined();
        expect(killsOf(loserRoster, "unit2")).toBeUndefined();
    });

    it("also credits a losing unit that scored a kill before its team was wiped", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        vi.mocked(saveRoster).mockClear();

        // b (the eventual loser) lands one kill with its unit2 first...
        await confirmKill({
            battleId: battle.battle_id,
            killerSessionKey: b.session_key,
            victimSessionKey: a.session_key,
            killerparty: bSession.account_id,
            killedparty: aSession.account_id,
            entity: "unit1",
            killer: "unit2",
        });
        // ...then a's unit2 wipes b's whole team → a wins, b loses.
        for (const entity of ["unit1", "unit2"]) {
            await confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: a.session_key,
                victimSessionKey: b.session_key,
                killerparty: aSession.account_id,
                killedparty: bSession.account_id,
                entity,
                killer: "unit2",
            });
        }
        await flushEndgame();

        expect(battle.winner).toBe(aSession.account_id);
        expect(killsOf(savedRosterArg(aSession.external_id_str), "unit2")).toBe(2); // winner scored 2
        expect(killsOf(savedRosterArg(bSession.external_id_str), "unit2")).toBe(1); // loser still credited
    });

    it("finishes cleanly and saves no kills when the killer id isn't in the roster", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        vi.mocked(saveRoster).mockClear();

        // Every kill is attributed to a unit that exists in neither roster.
        for (const entity of ["unit1", "unit2"]) {
            await confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: a.session_key,
                victimSessionKey: b.session_key,
                killerparty: aSession.account_id,
                killedparty: bSession.account_id,
                entity,
                killer: "ghost_unit",
            });
        }
        await flushEndgame();

        // Battle still finalized and the winner still got their finished message...
        expect(battle.winner).toBe(aSession.account_id);
        expect(aSession.data.find((m: any) => m.class === ServerClasses.BATTLE_FINISHED_DATA)).toBeDefined();
        // ...but no kill was saved on either side, because no real unit matched.
        for (const session of [aSession, bSession]) {
            const roster = savedRosterArg(session.external_id_str);
            expect(roster?.map((u: any) => u.id)).toEqual(["unit1", "unit2"]); // no unit invented
            expect(killsOf(roster, "unit1")).toBeUndefined();
            expect(killsOf(roster, "unit2")).toBeUndefined();
        }
    });
});

// ---------------------------------------------------------------------------
// #416: a unit's page shows how many battles it has fought. The terms are the 2013
// server's (BattleMonitor.java:809-827): every unit in the party gains one, unless the
// battle was called off, the two games fell out of step, or that player surrendered.
// ---------------------------------------------------------------------------

describe("a unit's Battles count goes up after a battle (#416)", () => {
    type Match = Awaited<ReturnType<typeof readyMatch>>;

    function statOf(roster: any[] | undefined, id: string, stat: string): number | undefined {
        return roster?.find((u: any) => u.id === id)?.stats.find((s: any) => s.stat === stat)?.value;
    }
    function savedRosters(steamId: string): any[][] {
        return vi
            .mocked(saveRoster)
            .mock.calls.filter((c) => c[0] === steamId)
            .map((c) => c[1] as any[]);
    }
    // Every Battles number written for this player, one row per save: [unit1, unit2].
    function savedBattles(steamId: string) {
        return savedRosters(steamId).map((r) => [statOf(r, "unit1", "BATTLES"), statOf(r, "unit2", "BATTLES")]);
    }

    async function sendReady(sessionKey: string, battle_id: string) {
        await request(app).post(`/services/battle/ready/${sessionKey}`).send({ battle_id });
    }
    async function sendSync(sessionKey: string, battle_id: string, turn: number, hash: number) {
        await request(app).post(`/services/battle/sync/${sessionKey}`).send({ battle_id, turn, entity: "unit1", hash });
    }

    // Both games loaded. unit1 starts at 23 on both sides, as most starting units do;
    // unit2 has no number at all, as a hired unit does.
    async function readyMatch(ready: "both" | "only b" = "both") {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        for (const session of [aSession, bSession]) {
            const unit1 = session.accountData!.roster_json.find((u: any) => u.id === "unit1") as any;
            unit1.stats.push({ class: "tbs.srv.data.Stat", stat: "BATTLES", value: 23 });
        }
        if (ready === "both") await sendReady(a.session_key, battle.battle_id);
        await sendReady(b.session_key, battle.battle_id);
        vi.mocked(saveRoster).mockClear();
        return { a, b, battle, aSession, bSession };
    }

    // a's unit1 kills both of b's units, so a wins and nobody gives up.
    async function fightToTheEnd({ a, b, battle, aSession, bSession }: Match) {
        for (const entity of ["unit1", "unit2"]) {
            await confirmKill({
                battleId: battle.battle_id,
                killerSessionKey: a.session_key,
                victimSessionKey: b.session_key,
                killerparty: aSession.account_id,
                killedparty: bSession.account_id,
                entity,
                killer: "unit1",
            });
        }
        await flushEndgame();
    }

    it("adds one to every unit on both sides, in the same save as the kills", async () => {
        const match = await readyMatch();
        await fightToTheEnd(match);

        // One save each. The loser's units, all dead, still fought the battle.
        expect(savedBattles("501")).toEqual([[24, 1]]);
        expect(savedBattles("502")).toEqual([[24, 1]]);
        expect(statOf(savedRosters("501")[0], "unit1", "KILLS")).toBe(2);
        // The copy in memory follows the save.
        expect(statOf(match.aSession.accountData!.roster_json, "unit1", "BATTLES")).toBe(24);
        expect(statOf(match.bSession.accountData!.roster_json, "unit2", "BATTLES")).toBe(1);
    });

    it("treats a unit with no number as 0", async () => {
        const match = await readyMatch();
        await fightToTheEnd(match);

        const unit2 = savedRosters("501")[0].find((u: any) => u.id === "unit2");
        expect(unit2.stats).toContainEqual({ class: "tbs.srv.data.Stat", stat: "BATTLES", value: 1 });
    });

    it("leaves a unit that stayed in the barracks alone", async () => {
        const match = await readyMatch();
        const party = match.battle.parties[match.a.session_key];
        party.defs = party.defs.filter((u: any) => u.id === "unit1");
        await fightToTheEnd(match);

        expect(savedBattles("501")).toEqual([[24, undefined]]);
    });

    // Every other ending goes through finalizeSurrender. Each of these is a different door to it.
    it.each([
        ["surrenders", (m: Match) => `/services/battle/surrender/${m.a.session_key}`],
        ["leaves the battle", (m: Match) => `/services/battle/exit/${m.a.session_key}`],
        ["signs out", (m: Match) => `/services/auth/logout/${m.a.session_key}`],
        ["signs in again", () => "/services/auth/login/11"],
    ])("counts for the other player only when one %s", async (_how, address) => {
        const match = await readyMatch();
        await request(app).post(address(match)).send({ battle_id: match.battle.battle_id, turn: 0, steam_id: "501" });
        await flushEndgame();

        expect(savedBattles("501")).toEqual([]);
        expect(savedBattles("502")).toEqual([[24, 1]]);
    });

    it("saves the kills of a player who surrenders, without a battle", async () => {
        const match = await readyMatch();
        await confirmKill({
            battleId: match.battle.battle_id,
            killerSessionKey: match.a.session_key,
            victimSessionKey: match.b.session_key,
            killerparty: match.aSession.account_id,
            killedparty: match.bSession.account_id,
            entity: "unit1",
            killer: "unit1",
        });
        await request(app)
            .post(`/services/battle/surrender/${match.a.session_key}`)
            .send({ battle_id: match.battle.battle_id, turn: 0 });
        await flushEndgame();

        expect(savedBattles("501")).toEqual([[23, undefined]]);
        expect(statOf(savedRosters("501")[0], "unit1", "KILLS")).toBe(1);
        expect(savedBattles("502")).toEqual([[24, 1]]);
    });

    // Read any earlier, the new sign-in holds the units without the kills, and saves them that
    // way after its next battle.
    it("reads the units of a player who signs in again only after their kills are saved", async () => {
        const match = await readyMatch();
        await confirmKill({
            battleId: match.battle.battle_id,
            killerSessionKey: match.a.session_key,
            victimSessionKey: match.b.session_key,
            killerparty: match.aSession.account_id,
            killedparty: match.bSession.account_id,
            entity: "unit1",
            killer: "unit1",
        });
        let killsSavedFirst: number | undefined;
        const signIn = vi.mocked(upsertAccount).getMockImplementation()!;
        vi.mocked(upsertAccount).mockImplementationOnce(async (id, name) => {
            killsSavedFirst = statOf(savedRosters("501")[0], "unit1", "KILLS");
            return signIn(id, name);
        });
        await loginPlayer("501");

        expect(killsSavedFirst).toBe(1);
    });

    it("counts a battle once when a surrender and both exits follow its end", async () => {
        const match = await readyMatch();
        await fightToTheEnd(match);
        const body = { battle_id: match.battle.battle_id, turn: 0 };
        await request(app).post(`/services/battle/surrender/${match.b.session_key}`).send(body);
        await request(app).post(`/services/battle/exit/${match.b.session_key}`).send(body);
        await request(app).post(`/services/battle/exit/${match.a.session_key}`).send(body);
        await flushEndgame();

        expect(savedBattles("501")).toEqual([[24, 1]]);
        expect(savedBattles("502")).toEqual([[24, 1]]);
    });

    // The 2013 server called such a battle off (#449). Ours still scores it, but does not count it.
    it("counts for nobody when a player leaves before their own game has loaded", async () => {
        const match = await readyMatch("only b");
        await request(app)
            .post(`/services/battle/surrender/${match.a.session_key}`)
            .send({ battle_id: match.battle.battle_id, turn: 0 });
        await flushEndgame();

        expect(match.battle.winner).toBe(match.bSession.account_id);
        expect(vi.mocked(saveRoster)).not.toHaveBeenCalled();
    });

    it("counts for nobody when the two games fell out of step", async () => {
        const match = await readyMatch();
        await sendSync(match.a.session_key, match.battle.battle_id, 1, 1111);
        await sendSync(match.b.session_key, match.battle.battle_id, 1, 2222);
        await fightToTheEnd(match);

        // The kill is still saved: only the battle goes uncounted.
        expect(savedBattles("501")).toEqual([[23, undefined]]);
        expect(savedBattles("502")).toEqual([]);
    });

    it("counts when the checksums agree, and when one is sent again", async () => {
        const match = await readyMatch();
        await sendSync(match.a.session_key, match.battle.battle_id, 1, 1111);
        await sendSync(match.b.session_key, match.battle.battle_id, 1, 1111);
        await sendSync(match.b.session_key, match.battle.battle_id, 1, 1111);
        await sendSync(match.a.session_key, match.battle.battle_id, 2, 2222);
        await fightToTheEnd(match);

        expect(savedBattles("501")).toEqual([[24, 1]]);
        expect(savedBattles("502")).toEqual([[24, 1]]);
    });

    it("counts a friend battle, which still saves no kills", async () => {
        const match = await readyMatch();
        match.battle.friendly = true;
        await fightToTheEnd(match);

        expect(savedBattles("501")).toEqual([[24, 1]]);
        expect(savedBattles("502")).toEqual([[24, 1]]);
        expect(statOf(savedRosters("501")[0], "unit1", "KILLS")).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// #213 — asking for a turn the opponent has not taken yet.
//
// The waiting game only ever sends this because its opponent's clock ran out, which
// happens in any battle where somebody uses their whole turn. Answering "not found"
// made that ordinary wait look like a broken server: the game re-sends a 404 every
// two seconds with no attempt cap AND counts each one as a network failure, and a
// run of failures spanning more than five seconds raises the network overlay.
// ---------------------------------------------------------------------------

describe("POST /battle/query/:session_key (#213)", () => {
    it("answers plainly when the opponent simply has not moved yet", async () => {
        const { a, battle } = await createMatch();

        const res = await request(app)
            .post(`/services/battle/query/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        expect(res.status).toBe(200);
    });

    // A turn number that is not a number at all cannot become valid on a retry, so it
    // keeps an answer the game does not re-send.
    it("still refuses a turn number it cannot read", async () => {
        const { a, battle } = await createMatch();

        const res = await request(app)
            .post(`/services/battle/query/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: "not-a-turn" });

        expect(res.status).toBe(400);
    });
});

// ---------------------------------------------------------------------------
// #164: a battle request that arrives after the battle has been removed.
//
// A finished battle is removed 30 s after it ends, but the game sends /exit when the
// player closes the results screen, so reading the results for longer than that made
// the exit arrive late. The gate answered 404, which the game re-sends every 2 s for as
// long as it stays open. It now answers an empty 200 (the 2013 server answered 200
// too) -- except the turn query, which gets 400 -- and removeBattle stops marking the
// players as still in the battle.
// ---------------------------------------------------------------------------

describe("A battle we no longer hold (#164)", () => {
    it("answers a late exit with an empty 200", async () => {
        const { a, battle } = await createMatch();
        battleHandler.removeBattle(battle.battle_id);

        const res = await request(app)
            .post(`/services/battle/exit/${a.session_key}`)
            .send({ battle_id: battle.battle_id });

        expect(res.status).toBe(200);
        expect(res.text).toBe("");
    });

    it("answers a surrender on a removed battle with 200", async () => {
        const { a, battle } = await createMatch();
        battleHandler.removeBattle(battle.battle_id);

        const res = await request(app)
            .post(`/services/battle/surrender/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        expect(res.status).toBe(200);
    });

    // A malformed id cannot become valid on a retry, so it gets 400, which is not re-sent.
    it("refuses a missing or non-text battle_id with 400", async () => {
        const { a } = await createMatch();

        const missing = await request(app).post(`/services/battle/exit/${a.session_key}`).send({});
        const numeric = await request(app).post(`/services/battle/exit/${a.session_key}`).send({ battle_id: 42 });

        expect(missing.status).toBe(400);
        expect(numeric.status).toBe(400);
    });

    // The game asks the turn query again 5 s after every successful answer, so a 200 here
    // would keep a stuck game asking for ever. A 400 is not a success, so it stops after one.
    it("answers a late turn query with 400", async () => {
        const { a, battle } = await createMatch();
        battleHandler.removeBattle(battle.battle_id);

        const res = await request(app)
            .post(`/services/battle/query/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        expect(res.status).toBe(400);
    });

    // The real-game check for #164 watches the server log for exactly this line, so its
    // wording is part of the contract.
    it("logs one line per late request, and never the session key", async () => {
        const { a, battle } = await createMatch();
        battleHandler.removeBattle(battle.battle_id);
        // test/setup.ts silences console.log once for the whole file, so this returns THAT spy,
        // still holding every earlier test's lines. Clear it rather than restore it: restoring
        // would switch logging back on for every test after this one.
        const log = vi.spyOn(console, "log");
        log.mockClear();

        await request(app).post(`/services/battle/exit/${a.session_key}`).send({ battle_id: battle.battle_id });
        await request(app)
            .post(`/services/battle/query/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0 });

        const lines = log.mock.calls.map((c) => String(c[0]));
        expect(lines.filter((l) => l.includes("late exit"))).toHaveLength(1);
        expect(lines.filter((l) => l.includes("late query"))).toHaveLength(1);
        expect(lines.some((l) => l.includes(a.session_key))).toBe(false);
    });

    // A crafted address with the session key straight after /battle makes the key the first
    // path segment -- the one the log line would otherwise print as the route name.
    it("keeps the session key out of the log when the address puts it first", async () => {
        const { a, battle } = await createMatch();
        battleHandler.removeBattle(battle.battle_id);
        const log = vi.spyOn(console, "log");
        log.mockClear();

        const res = await request(app).post(`/services/battle/${a.session_key}`).send({ battle_id: battle.battle_id });

        expect(res.status).toBe(200);
        const lines = log.mock.calls.map((c) => String(c[0]));
        expect(lines.filter((l) => l.includes("late (other)"))).toHaveLength(1);
        expect(lines.some((l) => l.includes(a.session_key))).toBe(false);
    });

    it("removeBattle clears battle_id on both players", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        expect(aSession.battle_id).toBe(battle.battle_id);
        expect(bSession.battle_id).toBe(battle.battle_id);

        battleHandler.removeBattle(battle.battle_id);

        expect(aSession.battle_id).toBeUndefined();
        expect(bSession.battle_id).toBeUndefined();
    });

    it("removeBattle leaves alone a player who is already in a newer battle", async () => {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        bSession.battle_id = "a-newer-battle";

        battleHandler.removeBattle(battle.battle_id);

        expect(aSession.battle_id).toBeUndefined();
        expect(bSession.battle_id).toBe("a-newer-battle");
    });
});

// Every relayed field the shipped game sends is a plain value: text, a number, true/false or
// null (client BattleTxn*Send.as). Anything else is refused before it reaches the opponent,
// because the opponent's game reads every waiting message in one piece.
describe("battle relays refuse values the game never sends", () => {
    const nested = { a: { b: [1] } };

    async function matchWithClearedBuffers() {
        const { a, b, battle } = await createMatch();
        const aSession = sessionHandler.getSession("session_key", a.session_key)!;
        const bSession = sessionHandler.getSession("session_key", b.session_key)!;
        aSession.data = [];
        bSession.data = [];
        return { a, b, battle, aSession, bSession };
    }

    it("refuses a nested entity on /move, and the opponent receives nothing", async () => {
        const { a, battle, bSession } = await matchWithClearedBuffers();

        const res = await request(app)
            .post(`/services/battle/move/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0, ordinal: 0, entity: nested, tiles: [{ x: 1, y: 2 }] });

        expect(res.status).toBe(400);
        expect(bSession.data).toHaveLength(0);
    });

    it("refuses a nested target id on /action, and the opponent receives nothing", async () => {
        const { a, battle, bSession } = await matchWithClearedBuffers();

        const res = await request(app)
            .post(`/services/battle/action/${a.session_key}`)
            .send({
                battle_id: battle.battle_id,
                turn: 0,
                ordinal: 0,
                entity: "unit1",
                action: "abl_x",
                level: 1,
                executed_id: 1,
                terminator: false,
                target_ids: ["unit2", nested],
                tiles: [],
            });

        expect(res.status).toBe(400);
        expect(bSession.data).toHaveLength(0);
    });

    it("refuses a nested value inside a tile on /deploy, and the opponent receives nothing", async () => {
        const { a, battle, bSession } = await matchWithClearedBuffers();

        const res = await request(app)
            .post(`/services/battle/deploy/${a.session_key}`)
            .send({ battle_id: battle.battle_id, tiles: [{ x: 1, y: nested }] });

        expect(res.status).toBe(400);
        expect(bSession.data).toHaveLength(0);
    });

    it("refuses a nested killer on /killed, and the opponent receives nothing", async () => {
        const { a, battle, aSession, bSession } = await matchWithClearedBuffers();

        const res = await request(app).post(`/services/battle/killed/${a.session_key}`).send({
            battle_id: battle.battle_id,
            entity: "unit1",
            turn: 0,
            ordinal: 0,
            killedparty: bSession.account_id,
            killer: nested,
            killerparty: aSession.account_id,
        });

        expect(res.status).toBe(400);
        expect(bSession.data).toHaveLength(0);
    });

    it("refuses a nested hash on /sync, and the opponent receives nothing", async () => {
        const { a, battle, bSession } = await matchWithClearedBuffers();

        const res = await request(app)
            .post(`/services/battle/sync/${a.session_key}`)
            .send({ battle_id: battle.battle_id, turn: 0, entity: "unit1", hash: nested });

        expect(res.status).toBe(400);
        expect(bSession.data).toHaveLength(0);
    });

    // Guards: what the real game sends still goes through.
    it("still relays a real-shaped action", async () => {
        const { a, battle, bSession } = await matchWithClearedBuffers();

        const res = await request(app)
            .post(`/services/battle/action/${a.session_key}`)
            .send({
                battle_id: battle.battle_id,
                turn: 0,
                ordinal: 1,
                entity: "unit1",
                action: "abl_x",
                level: 1,
                executed_id: 3,
                terminator: true,
                target_ids: ["x"],
                tiles: [{ x: 4, y: 5 }],
            });

        expect(res.status).toBe(200);
        expect(bSession.data).toHaveLength(1);
        expect(bSession.data[0]).toMatchObject({ terminator: true, target_ids: ["x"], tiles: [{ x: 4, y: 5 }] });
    });

    it("still relays a kill with no killer", async () => {
        const { a, battle, bSession } = await matchWithClearedBuffers();

        const res = await request(app).post(`/services/battle/killed/${a.session_key}`).send({
            battle_id: battle.battle_id,
            entity: "unit1",
            turn: 0,
            ordinal: 0,
            killedparty: bSession.account_id,
            killer: null,
            killerparty: 0,
        });

        expect(res.status).toBe(200);
        expect(bSession.data).toHaveLength(1);
        expect(bSession.data[0]).toMatchObject({ killer: null });
    });
});
