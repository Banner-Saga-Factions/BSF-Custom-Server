// What the battle relays (/deploy, /sync, /move, /action, /killed) may pass on to the opponent.
//
// The opponent's game reads every waiting message in one piece, so a value it cannot take must
// never reach its list. Every relayed field the shipped game sends is a plain value (client
// BattleTxn*Send.as, BattleActionData.as, BattleMoveVars.as, TileLocationVars.as), so anything
// else is refused with 400, which the game treats as final (no re-send). A field that is missing
// is allowed: the relay passes on only the fields it names, and what was missing stays missing.

// Text, a finite number, true/false or null. (JSON can carry an infinite number, as 1e999.)
export function isPlainValue(value: unknown): boolean {
    return (
        value === null ||
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
    );
}

// Every named field is either missing or a plain value.
export function fieldsArePlain(body: unknown, fields: readonly string[]): boolean {
    if (body === null || typeof body !== "object") return true;
    const record = body as Record<string, unknown>;
    return fields.every((field) => record[field] === undefined || isPlainValue(record[field]));
}

// A list of tiles, each an object (the game sends {x, y}) whose own values are all plain.
export function tilesArePlain(tiles: unknown): tiles is Record<string, unknown>[] {
    return (
        Array.isArray(tiles) &&
        tiles.every(
            (tile) =>
                tile !== null &&
                typeof tile === "object" &&
                !Array.isArray(tile) &&
                Object.values(tile).every(isPlainValue)
        )
    );
}

// Missing, or a list of plain values (the game sends the targets' ids as text).
export function targetIdsArePlain(targetIds: unknown): boolean {
    return targetIds === undefined || (Array.isArray(targetIds) && targetIds.every(isPlainValue));
}
