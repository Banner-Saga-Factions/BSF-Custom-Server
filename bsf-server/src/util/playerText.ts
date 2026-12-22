// One rule for any text a player writes that other players' games will show: chat lines, names,
// and a friend lobby's name and message.
//
// The game shows these as formatted text (a small subset of web-page markup), and guards at most
// the first `<` and the first `>` of a chat line, and nothing at all in a name. So the server
// keeps plain text only, which protects every copy of the game, including the stock one.

// In this order:
// 1. Remove every invisible format character first (Unicode category Cf, such as a zero-width
//    space or a soft hyphen), so one cannot hide inside a numeric code. Remove every lone half of
//    a two-part character too (category Cs), so step 2 cannot join two halves into a new one.
// 2. Remove every `<` and `>`.
// 3. Turn every control character into a space.
// 4. Turn every numeric character code (`&#60;`, `&#x3c;`) into a space, with or without its
//    closing `;`: whether the game's text engine accepts a code with no `;` is not known, so the
//    rule does not depend on it. This comes after steps 1-3, so removing something earlier can
//    never build a new code, and the space keeps the two sides from joining into one.
// 5. Collapse every run of white space into one space, and trim the ends.
// A named code such as `&lt;` stays: the game shows it as the character, not as markup.
export function stripMarkup(text: string): string {
    return text
        .replace(/[\p{Cf}\p{Cs}]/gu, "")
        .replace(/[<>]/g, "")
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
        .replace(/&#x?[0-9a-f]+;?/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

export const MAX_DISPLAY_NAME_CHARS = 32;

// The server itself sends chat under the name "[server]" (Battle.ts, playerNumbers.ts), so no
// player may start their name with it, in any mix of capitals and spaces. Only this one is
// refused: Steam names often start with a clan tag in square brackets. This is cosmetic: letters
// that only look alike still pass, so anything that must be trusted goes by the sender's number
// (0 for the server), never by the name.
function isReservedName(name: string): boolean {
    return name.toLowerCase().replace(/\s/g, "").startsWith("[server]");
}

// A player's name, ready to show, or undefined when there is none to use (the caller then uses
// the default, "Player <number>"). Text only: anything else is ignored, never read with
// toString(), which a crafted object can replace (#382). Plain text first, then cut to 32 whole
// characters (Array.from, so an emoji is never cut in half), so the cut cannot leave half a
// numeric code behind. A name that was all markup, or that is reserved, counts as no name.
export function cleanDisplayName(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const name = Array.from(stripMarkup(value)).slice(0, MAX_DISPLAY_NAME_CHARS).join("").trim();
    if (!name || isReservedName(name)) return undefined;
    return name;
}

// The name used when a player has none: their player number, which every player already sees.
// Never their Steam number.
export function defaultDisplayName(account_id: number): string {
    return `Player ${account_id}`;
}
