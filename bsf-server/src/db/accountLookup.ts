import { queryOne } from "./connection";
import type { AccountProvider } from "../services/auth/accountId";

// Finding a player's account from the id their Steam or Discord sign-in proved, for the delete page
// (#412) and the remembered computers page (#397). Reads only: it never creates a row. That matters
// because both pages are open to anyone, and accountNumberFor (accountNumbers.ts) gives a number to
// every id it has not seen, so a stranger proving an id there would leave a row behind.

export type AccountToDelete =
    // Nothing is stored for this id.
    | { kind: "none" }
    // The id is stored, but filed under the other sign-in route: an early Discord id from before
    // August 2015 filed as Steam (docs/security.md, #375). The pages cannot prove those; the
    // delete page sends the player to GitHub or the community Discord (#428).
    | { kind: "other-route" }
    // `username` is null when there is a number but no account row, which the Discord browser
    // step can leave behind.
    | { kind: "found"; accountId: number; username: string | null };

export async function findAccountToDelete(provider: AccountProvider, externalId: string): Promise<AccountToDelete> {
    const number = await queryOne<{ provider: AccountProvider; account_id: number }>(
        "SELECT provider, account_id FROM account_numbers WHERE external_id = ?",
        [externalId]
    );
    if (!number) return { kind: "none" };
    if (number.provider !== provider) return { kind: "other-route" };
    const account = await queryOne<{ username: string }>("SELECT username FROM accounts WHERE user_id = ?", [
        externalId,
    ]);
    return { kind: "found", accountId: Number(number.account_id), username: account?.username ?? null };
}
