import { query } from "./connection";

// A player's named parties (#395). See src/db/migrations/007_saved_party.sql.
//
// Every function takes the 32-bit account_id (session.account_id), not the provider id string
// the accounts and unlocks tables use.

export type SavedParty = {
    slot: number;
    name: string;
    party: string[];
};

// The stored list of unit ids, or null when it is not one.
function readParty(party_ids_json: string): string[] | null {
    try {
        const party = JSON.parse(party_ids_json);
        return Array.isArray(party) && party.every((id) => typeof id === "string") ? party : null;
    } catch {
        return null;
    }
}

// A row whose party cannot be read is logged and left out, so that it does not hide the others.
export async function getSavedParties(account_id: number): Promise<SavedParty[]> {
    const rows = await query<{ slot: number; name: string; party_ids_json: string }>(
        "SELECT slot, name, party_ids_json FROM saved_party WHERE account_id = ? ORDER BY slot",
        [account_id]
    );
    return rows.flatMap((r) => {
        const party = readParty(r.party_ids_json);
        if (party) return [{ slot: r.slot, name: r.name, party }];
        console.error(`[DB] saved_party slot ${r.slot} of account ${account_id} is not a list of unit ids`);
        return [];
    });
}

// Replaces whatever the slot held, so a repeat is safe.
export async function putSavedParty(account_id: number, { slot, name, party }: SavedParty): Promise<void> {
    await query(
        `INSERT INTO saved_party (account_id, slot, name, party_ids_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(account_id, slot) DO UPDATE SET
             name = excluded.name,
             party_ids_json = excluded.party_ids_json,
             updated_at = excluded.updated_at`,
        [account_id, slot, name, JSON.stringify(party)]
    );
}

export async function deleteSavedParty(account_id: number, slot: number): Promise<void> {
    await query("DELETE FROM saved_party WHERE account_id = ? AND slot = ?", [account_id, slot]);
}
