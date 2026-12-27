import { inTransaction } from "./connection";
import type { TransactionSteps } from "./transaction";
import type { AccountProvider } from "../services/auth/accountId";

// Erasing a player's account (#412), as one all-or-nothing unit.
//
// The tables have no links between them that the database would follow on its own, so each
// table that holds player data is listed here by hand. Tables holding player data, from
// src/db/migrations/ (re-listed 2026-12-26): accounts, unlocks, account_numbers, ranking,
// saved_party, remembered_computer, battle. activity_hourly holds counts only. A new table
// holding player data must join this list, and docs/privacy-data-map.md.
//
// Old matches are kept, because they are the opponent's history too. Only the erased side's
// player number and names are emptied; its scores stay, and the opponent's side is untouched.
//
// This file does not check whether the player is signed in: src/services/accountErasure.ts
// does, so that a future operator tool can use this file without loading the sign-in code.

export type ErasureResult =
    | { erased: false; reason: "not-found" }
    | {
          erased: true;
          // False when there was a player number but no account row, which the Discord
          // browser step can leave behind.
          accountRow: boolean;
          unlocks: number;
          ranking: number;
          battles: number;
      };

type BattleSides = {
    battle_id: string;
    winner_account_id: number | null;
    loser_account_id: number | null;
    battle_victor_team: string | null;
    parties_json: string | null;
};

// Finds the account by how the player proved who they are: a Steam proof only reaches a Steam
// account, and a Discord proof only a Discord account. Anything else is "not-found", with
// nothing changed.
//
// Never waits, so a caller can check for a session and erase with nothing in between.
export function eraseAccount(provider: AccountProvider, externalId: string): ErasureResult {
    return inTransaction((tx) => {
        const owner = tx.get<{ provider: string; account_id: number }>(
            "SELECT provider, account_id FROM account_numbers WHERE external_id = ?",
            [externalId]
        );
        if (!owner || owner.provider !== provider) return { erased: false, reason: "not-found" } as const;
        const accountId = Number(owner.account_id);

        const accountRow = tx.run("DELETE FROM accounts WHERE user_id = ?", [externalId]) > 0;
        const unlocks = tx.run("DELETE FROM unlocks WHERE user_id = ?", [externalId]);
        const ranking = tx.run("DELETE FROM ranking WHERE account_id = ?", [accountId]);
        // Before the number is freed: whoever is given it next would otherwise own these (#395).
        tx.run("DELETE FROM saved_party WHERE account_id = ?", [accountId]);
        // Or the game would go on signing in from those computers (#397).
        tx.run("DELETE FROM remembered_computer WHERE external_id = ?", [externalId]);
        const battles = clearFromBattles(tx, accountId);
        tx.run("DELETE FROM account_numbers WHERE external_id = ?", [externalId]);

        return { erased: true, accountRow, unlocks, ranking, battles } as const;
    });
}

// Empties the player's side of every match they played. Returns how many matches changed.
function clearFromBattles(tx: TransactionSteps, accountId: number): number {
    const numberText = String(accountId);
    // The text search finds every match whose recorded parties mention the number, but also
    // any that mention a longer number containing it (12 inside 123), so each party is
    // compared exactly below.
    const rows = tx.all<BattleSides>(
        `SELECT battle_id, winner_account_id, loser_account_id, battle_victor_team, parties_json
           FROM battle
          WHERE winner_account_id = ? OR loser_account_id = ? OR battle_victor_team = ?
             OR instr(parties_json, ?) > 0`,
        [accountId, accountId, numberText, numberText]
    );

    let changed = 0;
    for (const row of rows) {
        const winner = row.winner_account_id === null ? null : Number(row.winner_account_id);
        const loser = row.loser_account_id === null ? null : Number(row.loser_account_id);
        const newWinner = winner === accountId ? null : winner;
        const newLoser = loser === accountId ? null : loser;
        const newVictor = row.battle_victor_team === numberText ? null : row.battle_victor_team;
        const parties = clearFromParties(row.parties_json, accountId);

        const touched =
            newWinner !== winner || newLoser !== loser || newVictor !== row.battle_victor_team || parties.touched;
        if (!touched) continue;
        tx.run(
            `UPDATE battle
                SET winner_account_id = ?, loser_account_id = ?, battle_victor_team = ?, parties_json = ?
              WHERE battle_id = ?`,
            [newWinner, newLoser, newVictor, parties.json, row.battle_id]
        );
        changed++;
    }
    return changed;
}

// In the recorded parties, empties the player's name, number and team, and the name of every
// unit in their party. Nothing marks a unit name as one the player chose, so all of them go.
// A record that cannot be read stops the whole erasure (and undoes it) rather than leave the
// player's names behind unnoticed.
function clearFromParties(partiesJson: string | null, accountId: number): { json: string | null; touched: boolean } {
    if (partiesJson === null) return { json: null, touched: false };
    let parties: unknown;
    try {
        parties = JSON.parse(partiesJson);
    } catch {
        // The parser's own message quotes the record, which can hold a player's name (#412).
        throw new Error("eraseAccount: a match's recorded parties cannot be read");
    }
    if (!Array.isArray(parties)) throw new Error("eraseAccount: a match's recorded parties are not a list");

    let touched = false;
    for (const party of parties) {
        if (!isPartyOf(party, accountId)) continue;
        party.display_name = null;
        party.user = null;
        party.team = null;
        clearUnitNames(party.defs);
        touched = true;
    }
    return { json: touched ? JSON.stringify(parties) : partiesJson, touched };
}

// Exact comparison: the search that found the match also finds longer numbers containing this one.
function isPartyOf(party: unknown, accountId: number): party is Record<string, unknown> {
    if (!party || typeof party !== "object") return false;
    const { user, team } = party as { user?: unknown; team?: unknown };
    if (user !== null && user !== undefined && Number(user) === accountId) return true;
    return team !== null && team !== undefined && String(team) === String(accountId);
}

function clearUnitNames(defs: unknown): void {
    if (!Array.isArray(defs)) return;
    for (const unit of defs) {
        if (unit && typeof unit === "object" && "name" in unit) (unit as { name: unknown }).name = null;
    }
}
