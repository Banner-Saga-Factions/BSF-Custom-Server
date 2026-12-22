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

export async function getSavedParties(account_id: number): Promise<SavedParty[]> {
    const rows = await query<{ slot: number; name: string; party_ids_json: string }>(
        "SELECT slot, name, party_ids_json FROM saved_party WHERE account_id = ? ORDER BY slot",
        [account_id]
    );
    return rows.map((r) => ({ slot: r.slot, name: r.name, party: JSON.parse(r.party_ids_json) }));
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
