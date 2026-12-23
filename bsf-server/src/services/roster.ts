import type { Response } from "express";
import { asyncRouter } from "../http/asyncRouter";
import { Session } from "./auth/auth";
import { PURCHASABLE_UNITS, renownMessage } from "./account";
import {
    AccountRow,
    saveRoster,
    saveParty,
    saveRosterAndSpendRenown,
    saveRosterAndAddRenown,
    expandBarracks,
    MAX_ROSTER_ROWS,
    UNITS_PER_ROW,
} from "../db/account";
import { deleteSavedParty, getSavedParties, putSavedParty, type SavedParty } from "../db/savedParties";
import { partyPower } from "./queue";
import { appearanceCountFor } from "../const";
import { classDefFor, promotionCost, promotionRenownSpent } from "../classRanks";
import { statsForClass, withAbilityRanks } from "../unitStats";

export const RosterRouter = asyncRouter();

const MAX_NAME_LEN = 32;
const MAX_PARTY_UNITS = 6;
const SAVED_PARTY_SLOTS = 5;
const MAX_PARTY_NAME_LEN = 24;

// The id the game gives a unit it hires. The game makes it itself ("archer_0") and keeps using it
// on screen for the rest of the session, so we store it exactly as sent (#304).
const HIRE_ID_RULE = /^[A-Za-z0-9_]{1,64}$/;

// Refund the renown spent PROMOTING the unit (20 for rank 1→2, 80 for 2→3, 160 for 3→4) —
// never the hire cost. See the note in /unit/retire (#95): refunding the hire cost let a
// cheap-variant hire→retire cycle mint renown, and the original game refunded nothing
// on retire anyway. A rank-4 unit refunds 260; a rank-1 unit refunds 0. The prices are the
// same list /unit/promote charges from, so the two cannot drift apart.
function computeRetireRefund(rank: number): number {
    return promotionRenownSpent(rank);
}

// Say no, and put the game's renown counter right (#317). The game takes the price of a
// promotion or a rename off its counter BEFORE it asks, and never puts it back when the answer
// is no, so the player would see less renown than they have until they next signed in. The
// balance here is unchanged; sending it only corrects the screen. It does not undo a rank or a
// name the game has already changed on screen.
function refuseAndSendBalance(session: Session, res: Response, status: number, error?: string): void {
    const balance = session.accountData?.renown;
    if (typeof balance === "number") session.pushData(renownMessage(session.account_id, balance));
    if (error) res.status(status).json({ error });
    else res.sendStatus(status);
}

// The two rules a promotion applies to a unit's numbers, statsForClass and withAbilityRanks, live
// in src/unitStats.ts, where the one-time repair of units saved before #410 reuses them (#409).

// Every handler below walks these two as arrays. They come straight off the account row, so a
// row written wrong -- or written by an older version of this server -- makes .find() or
// .includes() throw on a line with no try around it. Until the catch-all in app.ts that meant
// the request got no reply at all and the game waited for ever (#176). One clear refusal is
// better than the net catching it.
function accountShapeOk(acc: AccountRow, res: Response): boolean {
    if (Array.isArray(acc.roster_json) && Array.isArray(acc.party_ids_json)) return true;
    console.error(
        "[ROSTER] stored account data is not shaped as expected: " +
            `roster_json is ${typeof acc.roster_json}, party_ids_json is ${typeof acc.party_ids_json}`
    );
    // 409, not 500: a second attempt reads the same broken row, and the game re-sends anything
    // >= 500 every 1-2 s for ever. See docs/client-contract.md -> R10.
    res.sendStatus(409);
    return false;
}

// The ids that are not units in the roster, in the order given.
function idsNotInRoster(ids: string[], roster: any[]): string[] {
    const owned = new Set(roster.map((u: any) => u.id));
    return ids.filter((id) => !owned.has(id));
}

// What is wrong with a party a player sent, or null when it may be stored. Changing the active
// party and saving a named one both ask here, so the two cannot come to differ (#395).
function partyProblem(party: unknown, roster: any[]): { error: string; ids?: string[] } | null {
    if (!Array.isArray(party)) return { error: "party is not a list" };
    if (party.length > MAX_PARTY_UNITS) return { error: `party has more than ${MAX_PARTY_UNITS} units` };
    if (!party.every((id: any) => typeof id === "string" && id.length > 0)) {
        return { error: "party has an empty unit name" };
    }
    const unknown = idsNotInRoster(party, roster);
    if (unknown.length > 0) return { error: "unknown unit IDs", ids: unknown };
    return null;
}

RosterRouter.post("/party/arrange/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { party } = req.body;
    const problem = partyProblem(party, acc.roster_json);
    if (problem) {
        res.status(400).json(problem);
        return;
    }

    try {
        await saveParty(session.external_id_str, party);
        acc.party_ids_json = party;
        res.send();
    } catch (err) {
        console.error("[ROSTER] DB error during party/arrange:", err);
        res.sendStatus(500);
    }
});

// Saved parties (#395): up to five named parties beside the active one. There is no route to load
// one: that is left to the game, through /party/arrange.
//
// None of the three changes session.accountData or the /account/info reply. A refusal is never a
// 404, and deleting an empty slot succeeds (docs/client-contract.md -> R10).
function isPartySlot(slot: unknown): slot is number {
    return Number.isInteger(slot) && (slot as number) >= 0 && (slot as number) < SAVED_PARTY_SLOTS;
}

// The database reads text back only as far as a null character, so a name may not hold one.
function isPartyName(name: unknown): name is string {
    return typeof name === "string" && name.length > 0 && name.length <= MAX_PARTY_NAME_LEN && !name.includes("\0");
}

const SLOT_ERROR = { error: `slot must be a whole number from 0 to ${SAVED_PARTY_SLOTS - 1}` };

RosterRouter.get("/parties/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    let saved: SavedParty[];
    try {
        saved = await getSavedParties(session.account_id);
    } catch (err) {
        console.error("[ROSTER] DB error during parties list:", err);
        res.sendStatus(500);
        return;
    }
    // Outside the try, so that a damaged roster gets the catch-all's 409 in app.ts, not a 500.
    // A unit retired since the party was saved stays in `party`, is named in `missing`, and
    // counts for nothing in `power`.
    const parties = saved.map((p) => ({
        ...p,
        power: partyPower(acc.roster_json, p.party),
        missing: idsNotInRoster(p.party, acc.roster_json),
    }));
    res.json({ parties });
});

RosterRouter.post("/parties/save/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { slot, name, party } = req.body;
    if (!isPartySlot(slot)) {
        res.status(400).json(SLOT_ERROR);
        return;
    }
    if (!isPartyName(name)) {
        res.status(400).json({ error: `name must be 1 to ${MAX_PARTY_NAME_LEN} characters, with no null character` });
        return;
    }
    const problem = partyProblem(party, acc.roster_json);
    if (problem) {
        res.status(400).json(problem);
        return;
    }

    try {
        await putSavedParty(session.account_id, { slot, name, party });
        res.send();
    } catch (err) {
        console.error("[ROSTER] DB error during parties/save:", err);
        res.sendStatus(500);
    }
});

RosterRouter.post("/parties/delete/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    if (!session.accountData) {
        res.sendStatus(401);
        return;
    }

    const { slot } = req.body;
    if (!isPartySlot(slot)) {
        res.status(400).json(SLOT_ERROR);
        return;
    }

    try {
        await deleteSavedParty(session.account_id, slot);
        res.send();
    } catch (err) {
        console.error("[ROSTER] DB error during parties/delete:", err);
        res.sendStatus(500);
    }
});

type PromotionPlan =
    { ok: true; cost: number; classId: string; stats: any[] } | { ok: false; status: 400 | 402; error?: string };

// Decide whether a promotion is allowed and what it costs, changing nothing. These are the
// checks the 2013 server made (UnitPromoteSvc.java), against the game's own class data in
// src/classRanks.ts. A promotion is one of two things:
//   - the unit's own class named: one rank up, refused at the class's highest rank;
//   - a different class named: allowed only when that class grows out of the unit's own.
// A class the table does not list is refused either way.
function planPromotion(unit: any, classId: string, renown: number): PromotionPlan {
    const rankStat = Array.isArray(unit.stats) ? unit.stats.find((s: any) => s?.stat === "RANK") : undefined;
    if (!rankStat) return { ok: false, status: 400 };
    const rank = rankStat.value;

    const currentClass = classDefFor(unit.entityClass);
    const newClass = classDefFor(classId);
    if (!currentClass || !newClass) return { ok: false, status: 400, error: "unknown class" };

    const changesClass = newClass.id !== currentClass.id;
    if (changesClass && newClass.parent !== currentClass.id) {
        return { ok: false, status: 400, error: "class is not a direct advancement" };
    }
    const cost = promotionCost(rank);
    if (cost === undefined || rank >= newClass.maxRank) {
        return { ok: false, status: 400, error: "unit already at max rank" };
    }
    if (renown < cost) return { ok: false, status: 402, error: "insufficient renown" };

    const raised = unit.stats.map((s: any) => (s === rankStat ? { ...s, value: rank + 1 } : s));
    const inClass = changesClass ? statsForClass(raised, newClass) : raised;
    const newRank = inClass.find((s: any) => s?.stat === "RANK").value; // statsForClass may have clamped it
    return { ok: true, cost, classId: newClass.id, stats: withAbilityRanks(inClass, newClass, newRank) };
}

RosterRouter.post("/unit/promote/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    // Every refusal below is a 400 or a 402, never a 404 or a 5xx: the game re-sends those for
    // ever (docs/client-contract.md -> R10). Each also sends the unchanged balance (#317).
    const { unit_id, name, class_id } = req.body;
    if (!unit_id || typeof name !== "string" || name.length === 0 || name.length > MAX_NAME_LEN) {
        refuseAndSendBalance(session, res, 400);
        return;
    }
    if (typeof class_id !== "string" || class_id.length === 0 || class_id.length > MAX_NAME_LEN) {
        refuseAndSendBalance(session, res, 400);
        return;
    }

    const unit = acc.roster_json.find((u: any) => u.id === unit_id);
    if (!unit) {
        refuseAndSendBalance(session, res, 400);
        return;
    }

    // A repeat of this request is accepted and promotes again, as the 2013 server did: nothing in
    // it tells a re-send from a second click. See docs/client-contract.md -> R19.
    const plan = planPromotion(unit, class_id, acc.renown);
    if (!plan.ok) {
        refuseAndSendBalance(session, res, plan.status, plan.error);
        return;
    }
    const { cost } = plan;

    // Mutate in-memory first so saveRosterAndSpendRenown gets the updated roster.
    // Save old values to restore if the DB write fails.
    const oldStats = unit.stats;
    const oldName = unit.name;
    const oldClass = unit.entityClass;
    unit.stats = plan.stats;
    unit.name = name;
    unit.entityClass = plan.classId;

    try {
        await saveRosterAndSpendRenown(session.external_id_str, acc.roster_json, cost);
        acc.renown -= cost;
        // The game has already lowered its own counter before sending this, so the new
        // balance only confirms it -- as the original server did after every renown change.
        session.pushData(renownMessage(session.account_id, acc.renown));
        res.send();
    } catch (err) {
        unit.stats = oldStats;
        unit.name = oldName;
        unit.entityClass = oldClass;
        // No balance here, unlike the refusals above: the game re-sends a promotion that could
        // not be saved, and takes the price off its counter only once.
        console.error("[ROSTER] DB error during unit/promote:", err);
        res.sendStatus(500);
    }
});

RosterRouter.post("/unit/rename/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    // Each refusal sends the unchanged balance (#317): the game took the 10 off its counter
    // before asking.
    const { unit_id, name } = req.body;
    if (!unit_id || typeof name !== "string" || name.length === 0 || name.length > MAX_NAME_LEN) {
        refuseAndSendBalance(session, res, 400);
        return;
    }
    if (acc.renown < 10) {
        refuseAndSendBalance(session, res, 402, "insufficient renown");
        return;
    }

    const unit = acc.roster_json.find((u: any) => u.id === unit_id);
    if (!unit) {
        refuseAndSendBalance(session, res, 404);
        return;
    }

    const oldName = unit.name;
    unit.name = name;

    try {
        await saveRosterAndSpendRenown(session.external_id_str, acc.roster_json, 10);
        acc.renown -= 10;
        // Same as promotion: the game lowered its counter before sending.
        session.pushData(renownMessage(session.account_id, acc.renown));
        res.send();
    } catch (err) {
        unit.name = oldName;
        console.error("[ROSTER] DB error during unit/rename:", err);
        // Unlike a promotion, the game never re-sends a rename, so nothing else would put its
        // counter right.
        refuseAndSendBalance(session, res, 500);
    }
});

RosterRouter.post("/unit/retire/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { unit_id } = req.body;
    // The game always sends text. Anything else is refused here, before the log line below: a list
    // nested thousands deep would make printing it fail.
    if (typeof unit_id !== "string" || !unit_id) {
        res.sendStatus(400);
        return;
    }

    // Already gone: almost always a re-send of a retire whose reply was lost. Answer OK and change
    // nothing, as the 2013 server did (UnitRetireSvc deletes by id); a 404 would be re-sent for
    // ever (docs/client-contract.md -> R10). The log line is the only trace if the game and the
    // server ever disagree about a unit.
    const idx = acc.roster_json.findIndex((u: any) => u.id === unit_id);
    if (idx === -1) {
        console.log(
            `[ROSTER] retire: unit ${JSON.stringify(unit_id).slice(0, 100)} not in roster -- answering OK, nothing changed`
        );
        res.send();
        return;
    }
    const unit = acc.roster_json[idx];

    // Refund only the renown spent PROMOTING this unit (rank-up costs) — never the
    // original hire cost. The original game refunded nothing on retire (UnitRetireSvc
    // just deletes the unit); bsf-server's hire-cost refund was an addition, and because
    // a class has several hire prices (archer 10 / archer_exp 25 / archer_vet 0) it let
    // "hire the cheap variant, then retire" mint renown (#95). The fixed promotion costs
    // are provably paid, so refunding only those can never net positive.

    // A unit with no stats at all is treated as rank 1, so it refunds nothing.
    const rank = unit.stats?.find((s: any) => s.stat === "RANK")?.value ?? 1;
    const refund = computeRetireRefund(rank);

    // Build new arrays without mutating acc until after the DB write succeeds. Note where that
    // window actually ends: the in-memory copy below is updated AFTER the write, so adding anything
    // that can pause (an await, a log flush, an outbound call) just past a successful write puts it
    // INSIDE the double-refund hazard, not safely past it. See issue #144.
    const newRoster = acc.roster_json.filter((_: any, i: number) => i !== idx);
    const partyChanged = acc.party_ids_json.includes(unit_id);
    const newParty = partyChanged ? acc.party_ids_json.filter((id: string) => id !== unit_id) : acc.party_ids_json;

    try {
        await saveRosterAndAddRenown(session.external_id_str, newRoster, refund, partyChanged ? newParty : undefined);
        acc.roster_json = newRoster;
        if (partyChanged) acc.party_ids_json = newParty;
        acc.renown += refund;
        // Keeps the hire route's list no bigger than the barracks.
        session.hiredIds.delete(unit_id);
        // Push the new absolute total so the on-screen renown counter refreshes immediately
        // (AS3 GameFsm.handleOneMessage assigns rm.total to legend.renown — not a delta).
        session.pushData(renownMessage(session.account_id, acc.renown));
        res.send();
    } catch (err) {
        console.error("[ROSTER] DB error during unit/retire:", err);
        res.sendStatus(500);
    }
});

RosterRouter.post("/unit/hire/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { purchasable_unit_id, new_unit_id, new_unit_name } = req.body;
    // Check the type first: a pattern test turns ["archer_0"] into "archer_0", which would let a
    // list through to be stored as the unit's id.
    if (typeof purchasable_unit_id !== "string" || typeof new_unit_id !== "string" || !HIRE_ID_RULE.test(new_unit_id)) {
        res.sendStatus(400);
        return;
    }
    if (typeof new_unit_name !== "string" || new_unit_name.length === 0 || new_unit_name.length > MAX_NAME_LEN) {
        res.sendStatus(400);
        return;
    }

    // 400, not 404: the game re-sends a 404 for ever, and a 400 shows its own "Hiring Failed" box.
    const template = PURCHASABLE_UNITS.units.find((u: any) => u.def.id === purchasable_unit_id);
    if (!template) {
        res.sendStatus(400);
        return;
    }

    // A unit with this id already exists. It is a re-send of a hire whose reply was lost only if
    // this session hired exactly this id and it is still that class: answer OK and charge nothing.
    // There is no time limit, because the game keeps re-sending for as long as a failure lasts.
    // This comes before the renown and space checks, because the first hire may have used the last
    // of either. Any other clash is refused, as the 2013 server did ("already have unit"). Why not
    // also compare the name: every hire of one class sends the same name.
    const existing = acc.roster_json.find((u: any) => u.id === new_unit_id);
    if (existing) {
        const isRepeat = session.hiredIds.has(new_unit_id) && existing.entityClass === template.def.entityClass;
        if (isRepeat) {
            res.send();
            return;
        }
        res.status(400).json({ error: "unit ID already exists in roster" });
        return;
    }

    if (acc.renown < template.cost) {
        res.status(402).json({ error: "insufficient renown" });
        return;
    }
    if (acc.roster_json.length >= acc.roster_rows * UNITS_PER_ROW) {
        res.status(400).json({ error: "barracks full" });
        return;
    }

    // Build the new roster without touching acc — assign only after DB succeeds.
    // A full copy: promote and stat purchase change a unit's stats in place, so a unit that shared
    // the template's stats would change the template, and every later hire, for every player.
    const newUnit = { ...structuredClone(template.def), id: new_unit_id, name: new_unit_name };
    const newRoster = [...acc.roster_json, newUnit];

    try {
        await saveRosterAndSpendRenown(session.external_id_str, newRoster, template.cost);
        acc.roster_json = newRoster;
        acc.renown -= template.cost;
        session.hiredIds.add(new_unit_id);
        // Deliberately NO renown message here, unlike every other route that changes renown.
        // The game takes the hire cost off its counter only when this reply arrives
        // (FactionsLegend.finishPurchaseRosterUnit), and a pushed message can reach it first --
        // when the game has a poll waiting, pushData answers it before res.send() below -- so the
        // cost would come off twice on screen. Promotion and rename lower the counter BEFORE
        // sending, which is why they can push. A test in roster.test.ts guards this. What staying
        // silent costs: docs/idea-triage.md -> "Sending the renown balance after a hire".
        res.send();
    } catch (err) {
        console.error("[ROSTER] DB error during unit/hire:", err);
        res.sendStatus(500);
    }
});

// Known limitation: renown cost for stat upgrades is client-computed and not available
// server-side. For MVP, server validates delta bounds only. Future stream: add cost table.
RosterRouter.post("/unit/stats/purchase/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { unit_id, stats, deltas } = req.body;
    if (!unit_id || !Array.isArray(stats) || !Array.isArray(deltas)) {
        res.sendStatus(400);
        return;
    }
    if (stats.length !== deltas.length || stats.length === 0) {
        res.sendStatus(400);
        return;
    }

    // Reject duplicate stat names — would multiply the delta in a single request.
    if (new Set(stats).size !== stats.length) {
        res.sendStatus(400);
        return;
    }

    // 400, not 404: the game re-sends a 404 for ever. See docs/client-contract.md -> R10.
    const unit = acc.roster_json.find((u: any) => u.id === unit_id);
    if (!unit) {
        res.sendStatus(400);
        return;
    }

    // A repeat of this request is accepted and applies the changes again, as the 2013 server did:
    // it carries only the changes, so nothing in it tells a re-send from a second purchase. See
    // docs/client-contract.md -> R19.
    //
    // Validate all before mutating any — prevents partial in-memory corruption
    // when a multi-stat request mixes valid and invalid deltas.
    //
    // Per-delta bounds — the AS3 client batches every "+"/"-" click into one
    // delta per stat at Confirm time (GuiCharacterStats.purchaseStats:405-421).
    //
    // POSITIVE: an old cap of 5 rejected legitimate batched purchases (e.g. a
    // 6-point STRENGTH upgrade), and the client desynced — it already mutated
    // locally, then /account/info wiped the change (issue #71). 20 is a generous
    // absolute backstop.
    //
    // NEGATIVE: the stat panel decrements on right-click
    // (GuiCharacterStats.buttonRightClickHandler), so reallocating points OUT of
    // a stat sends a negative delta (issue #118). The original server
    // (UnitStatsSvc.java:88-118) never checks the delta's sign — it validates the
    // RESULTING value against the per-stat StatRange. Those range tables aren't
    // ported server-side yet, so we approximate with a symmetric ±20 magnitude
    // cap plus a "result can't go below 0" floor below; the real per-stat min/max
    // is enforced client-side by StatRange (FactionsLegend.as:252-260).
    //
    // Delta=0 is tolerated and ignored (skipped in the mutate loop below) — the
    // client adds stat names to changedStats on any interaction; a "+1 then -1"
    // before confirm yields delta=0 for that stat. Rejecting would 400 the batch.
    // TODO: port StatRange tables so bounds become per-stat instead of ±20 / ≥0.
    for (let i = 0; i < stats.length; i++) {
        if (typeof deltas[i] !== "number" || !Number.isInteger(deltas[i])) {
            res.status(400).json({ error: `invalid delta for ${stats[i]}` });
            return;
        }
        if (deltas[i] < -20 || deltas[i] > 20) {
            // symmetric magnitude backstop (see above)
            res.status(400).json({ error: `invalid delta for ${stats[i]}` });
            return;
        }
        const cur = unit.stats?.find((s: any) => s.stat === stats[i]);
        if (!cur) {
            res.status(400).json({ error: `unknown stat: ${stats[i]}` });
            return;
        }
        if (cur.value + deltas[i] < 0) {
            // never store a negative stat value
            res.status(400).json({ error: `invalid delta for ${stats[i]}` });
            return;
        }
    }

    // Resolve each stat object once, now the loop above has proved every one of them exists.
    // Running find() three more times meant three more chances to throw -- and the copy inside
    // the catch below could throw while already handling a failure, which threw away the real
    // database error and left the request with no reply at all (#176).
    const targets: any[] = stats.map((statName: string) => unit.stats.find((s: any) => s.stat === statName));
    const oldValues: number[] = targets.map((t: any) => t.value);

    for (let i = 0; i < stats.length; i++) {
        if (deltas[i] === 0) continue; // no-op (client sent change-then-revert in same confirm)
        targets[i].value += deltas[i];
    }

    try {
        await saveRoster(session.external_id_str, acc.roster_json);
        res.send();
    } catch (err) {
        for (let i = 0; i < stats.length; i++) targets[i].value = oldValues[i];
        console.error("[ROSTER] DB error during unit/stats/purchase:", err);
        res.sendStatus(500);
    }
});

// No renown refund: the symmetric /unit/stats/purchase route does not deduct renown
// server-side (see comment above it). Refunding here would mint free renown.
RosterRouter.post("/unit/stats/reset/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { unit_id } = req.body;
    if (!unit_id) {
        res.sendStatus(400);
        return;
    }

    const unit = acc.roster_json.find((u: any) => u.id === unit_id);
    if (!unit) {
        res.sendStatus(404);
        return;
    }

    // Roster units carry entityClass from the spread in /unit/hire; it, not the unit's id, names
    // the class.
    const template = PURCHASABLE_UNITS.units.find((u: any) => u.def.entityClass === unit.entityClass);
    if (!template) {
        res.sendStatus(404);
        return;
    }

    // A unit with no stats is not an error here -- the reset below gives it the class defaults.
    const oldStats = unit.stats?.map((s: any) => ({ ...s })) ?? [];
    unit.stats = template.def.stats.map((s: any) => ({ ...s }));

    try {
        await saveRoster(session.external_id_str, acc.roster_json);
        res.send();
    } catch (err) {
        unit.stats = oldStats;
        console.error("[ROSTER] DB error during unit/stats/reset:", err);
        res.sendStatus(500);
    }
});

RosterRouter.post("/unlock/:session_key?", async (req, res) => {
    const session: Session = (req as any).session;
    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    // A repeat of this request is accepted and adds another row, as the 2013 server did: it has no
    // body, so nothing in it tells a re-send from a second click. See docs/client-contract.md -> R19.
    if (acc.roster_rows >= MAX_ROSTER_ROWS) {
        res.status(400).json({ error: "barracks at max" });
        return;
    }
    if (acc.renown < 60) {
        res.status(402).json({ error: "insufficient renown" });
        return;
    }

    try {
        // expandBarracks uses AND renown >= 60 in SQL — atomic guard against race conditions.
        // Returns false if renown was insufficient at the DB level (e.g. concurrent request).
        const unlocked = await expandBarracks(session.external_id_str);
        if (!unlocked) {
            res.status(402).json({ error: "insufficient renown" });
            return;
        }
        acc.roster_rows += 1;
        acc.renown -= 60;
        // The game adds the row but leaves its renown counter alone; only this message lowers it (#306).
        session.pushData(renownMessage(session.account_id, acc.renown));
        res.send();
    } catch (err) {
        console.error("[ROSTER] DB error during unlock:", err);
        res.sendStatus(500);
    }
});

// The colour a unit wears (#72 / #119 / #98). Four things make this route unlike its neighbours,
// and all four are the game's choices rather than ours:
//
//   1. Everything arrives in the ADDRESS, not the body -- this is the only roster route that
//      reads req.params. The game sends no body at all, and no content type with it.
//   2. The session key is NOT the last part of the address; a lobby id follows it. src/app.ts
//      reads it from the right place for this one shape (#188). Ship the two together.
//   3. Nothing is charged. Every colour is granted to every player (UNIVERSAL_UNLOCK_IDS), so
//      the game asks for no payment and neither may we -- if the two disagree the player's
//      renown counter visibly springs back at the next refresh.
//   4. We never re-check the unlock ids. That is not an oversight: with every id granted the
//      check cannot fail, and the game has already applied the colour locally before it tells
//      us anything, so refusing here would only desynchronise the two.
//
// NEVER answer 404 or 5xx for a permanent refusal here. This transaction re-sends itself on
// 0/404/5xx every second with no attempt cap, and it is one of the fourteen the game never
// abandons -- so a 404 lasts the life of the process. Use 400. The original server did the same
// (UnitVariationSvc.java). See docs/client-contract.md -> R10 and .claude/rules/gotchas.md.
//
// 400 is the quietest refusal we have: it is not re-sent, and it is the only failing code that
// does not even count towards the game's "network trouble" banner (HttpCommunicator counts 0,
// and 401 and above except 500). Two consequences worth knowing. The JSON error bodies below
// are never read -- the runtime hands the game a null body on any 4xx, so they exist for our
// own logs and for anyone reading a capture. And the 500 in the catch below IS retried, which
// is deliberate: a failed write is the one failure here that might succeed next time. A
// permanently failing write would loop, which is the price of that choice and is shared with
// every other roster route.
RosterRouter.post("/unit/variation/:session_key/:unit_id/:variation/:lobby_id", async (req, res) => {
    // Unlike its neighbours this route checks the session OBJECT before using it. It was added
    // when the gate in app.ts still let "11" through without a session on any route; the gate
    // now turns that away itself (#193), so this is a second line of defence.
    const session: Session | undefined = (req as any).session;
    if (!session) {
        res.sendStatus(403);
        return;
    }

    const acc = session.accountData;
    if (!acc) {
        res.sendStatus(401);
        return;
    }
    if (!accountShapeOk(acc, res)) return;

    const { unit_id, variation } = req.params;

    // Number() rather than parseInt: parseInt("1abc") is 1, which would let a malformed
    // address through. Number("1abc") is NaN and fails the integer test below.
    const variationIndex = Number(variation);
    if (!Number.isInteger(variationIndex) || variationIndex < 0) {
        res.sendStatus(400);
        return;
    }

    // 400, not 404 -- see the note above. The original answers 400 here too.
    const unit = acc.roster_json.find((u: any) => u.id === unit_id);
    if (!unit) {
        res.status(400).json({ error: "unknown unit" });
        return;
    }

    if (variationIndex >= appearanceCountFor(unit.entityClass)) {
        res.status(400).json({ error: "no such colour for this unit class" });
        return;
    }

    // Already wearing it: succeed and write nothing. The game normally does not send this at
    // all (it returns early when the colour is unchanged), so this is the repeat of a request
    // whose answer went missing -- and a repeat has to be safe. Same shape as /account/tutorial.
    //
    // A deliberate divergence: the original answered 400 "already using variation" here
    // (UnitVariationSvc.java:57-60). Both are safe, since 400 is not re-sent either; we prefer
    // the success because the repeat has, in fact, achieved what it asked for.
    if (unit.appearance_index === variationIndex) {
        res.send();
        return;
    }

    // Mutate in memory first so saveRoster writes the updated roster; keep the old values to
    // put back if the write fails.
    //
    // Both fields matter. appearance_index is the colour being worn; appearance_acquires is the
    // set of colours this unit has unlocked, one bit each, and it is what makes a colour free
    // for ever afterwards. We have to set the bit ourselves -- the game sets it locally but has
    // no way to tell us, since this request carries no body and its reply is empty.
    const oldIndex = unit.appearance_index;
    const oldAcquires = unit.appearance_acquires;
    unit.appearance_index = variationIndex;
    unit.appearance_acquires = (unit.appearance_acquires ?? 0) | (1 << variationIndex);

    try {
        await saveRoster(session.external_id_str, acc.roster_json);
        res.send();
    } catch (err) {
        unit.appearance_index = oldIndex;
        unit.appearance_acquires = oldAcquires;
        console.error("[ROSTER] DB error during unit/variation:", err);
        res.sendStatus(500);
    }
});
