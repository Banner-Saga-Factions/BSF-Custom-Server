import { eraseAccount, ErasureResult } from "../db/accountErasure";
import { sessionHandler } from "./auth/auth";
import type { AccountProvider } from "./auth/accountId";

// Erasing an account, refused while the player is signed in (#412). The delete page (Wave 4)
// calls this as its final step.
//
// Why refuse: a signed-in player's game writes their number back. Joining a ranked or
// tournament queue, and finishing a battle, recreate their ranking rows (getOrCreateRanking),
// and a finished battle records a new match with their number, name and unit names. Saving a
// party stores it under their number (#395). So the player closes the game first. A game that
// crashed keeps its session until it has been silent for SESSION_TTL_MS (auth.ts), plus the
// sweep that clears it away.
//
// Sessions only, never lobby lists: a lobby can hold a player who is not signed in, so anyone
// could use an invite to block a stranger's deletion.
//
// Nothing here waits, so no request can sign the player in between the check and the erase.

export type ErasureRequestResult = ErasureResult | { erased: false; reason: "signed-in" };

export function eraseAccountUnlessSignedIn(provider: AccountProvider, externalId: string): ErasureRequestResult {
    // addSession allows one session per id text, so this finds it.
    if (sessionHandler.getSession("external_id_str", externalId)) {
        return { erased: false, reason: "signed-in" };
    }
    const result = eraseAccount(provider, externalId);
    if (result.erased) {
        // Counts only: the log never says who was erased.
        console.log(
            `[ACCOUNT] Account erased: account row ${result.accountRow ? "yes" : "no"}, ` +
                `unlocks ${result.unlocks}, ranking ${result.ranking}, matches ${result.battles}`
        );
    }
    return result;
}
