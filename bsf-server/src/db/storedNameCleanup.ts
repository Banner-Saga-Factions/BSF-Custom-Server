// Puts every stored player name through the name rule once, at start-up.
//
// Names reach other players' games as formatted text (the friends list, the leaderboard, a
// friend's "has logged in" line), and the leaderboard reads names from this table. Before the
// name rule existed, a name kept whatever the game sent, so names stored then may carry markup.
// accounts.username is the only stored copy of a name: lobbies and sessions live in memory and
// are cleared by the restart that runs this.
//
// A name the rule leaves empty, or that is reserved, becomes "Player <number>", as does the old
// default name made from the Steam number (player_<digits>), which showed every player that
// number. (Sign-in does not refuse that old form, so a game that sends it gets it back until the
// next start-up.) Only rows that change are written, so a second run does nothing. The log line gives the
// count only, never a name.
//
// Takes the database itself, like seedAccountNumbers, because connection.ts calls it while it is
// still setting the database up. Runs after seedAccountNumbers, which gives every account the
// number the default name needs.

import { DatabaseSync } from "node:sqlite";
import { cleanDisplayName, defaultDisplayName } from "../util/playerText";

const OLD_DEFAULT_NAME = /^player_\d+$/;

export function cleanStoredNames(db: DatabaseSync): number {
    const rows = db
        .prepare(
            `SELECT a.user_id, a.username, n.account_id
             FROM accounts a LEFT JOIN account_numbers n ON n.external_id = a.user_id`
        )
        .all() as { user_id: string; username: string; account_id: number | null }[];

    const changes: { user_id: string; username: string }[] = [];
    for (const row of rows) {
        const kept = OLD_DEFAULT_NAME.test(row.username) ? undefined : cleanDisplayName(row.username);
        // An account with no stored number cannot sign in (its id is not plain digits, see
        // seedAccountNumbers), so a plain "Player" is enough for it.
        const name = kept ?? (row.account_id != null ? defaultDisplayName(row.account_id) : "Player");
        if (name !== row.username) changes.push({ user_id: row.user_id, username: name });
    }

    if (changes.length > 0) {
        const update = db.prepare("UPDATE accounts SET username = ? WHERE user_id = ?");
        db.exec("BEGIN");
        try {
            for (const c of changes) update.run(c.username, c.user_id);
            db.exec("COMMIT");
        } catch (err) {
            db.exec("ROLLBACK");
            throw err;
        }
    }
    console.log(`[DB] start-up name clean: ${changes.length} stored player name(s) changed`);
    return changes.length;
}
