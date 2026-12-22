import { describe, it, expect } from "vitest";
import { stripMarkup, cleanDisplayName } from "./playerText";

// The one text rule for anything a player shows to another player. Test inputs use harmless
// formatting only (bold, font colour, a numeric code for "<").
describe("stripMarkup", () => {
    it("removes every < and >, not just the first of each", () => {
        expect(stripMarkup("<b>a</b> <b>b</b>")).toBe("ba/b bb/b");
    });

    it("turns a control character and a line break into one space", () => {
        expect(stripMarkup("a\u0007b")).toBe("a b");
        expect(stripMarkup("a\r\n\tb")).toBe("a b");
        expect(stripMarkup("a\u2028b")).toBe("a b");
    });

    it.each([
        ["decimal", "x&#60;y"],
        ["hex", "x&#x3c;y"],
        ["upper-case hex", "x&#X3C;y"],
        ["decimal with no closing ;", "x&#60y"],
        ["hex with no closing ;", "x&#x3cy"],
    ])("turns a %s numeric code into a space", (_label, text) => {
        expect(stripMarkup(text)).toBe("x y");
    });

    it("keeps a named code such as &lt;, which shows as the character itself", () => {
        expect(stripMarkup("a &lt; b")).toBe("a &lt; b");
    });

    it("cannot build a numeric code by removing a < or >", () => {
        expect(stripMarkup("&#<60;")).not.toMatch(/&#x?[0-9a-f]/i);
        expect(stripMarkup("&#>x3c;")).not.toMatch(/&#x?[0-9a-f]/i);
    });

    it("cannot build a numeric code by removing an invisible character", () => {
        expect(stripMarkup("&#\u200b60;")).not.toMatch(/&#x?[0-9a-f]/i);
        expect(stripMarkup("&\u00ad#60;")).not.toMatch(/&#x?[0-9a-f]/i);
    });

    it("removes invisible format characters", () => {
        expect(stripMarkup("a\u200bb\u00adc\ufeffd")).toBe("abcd");
    });

    // An emoji, or a rare invisible character, is stored as two halves. Kept apart by a "<", the
    // halves must not join into one character once the "<" is gone.
    it("cannot build an invisible character by removing a < between its two halves", () => {
        expect(stripMarkup("a\udb40<\udc01b")).toBe("ab");
        expect(stripMarkup("a\udb40\u200b\udc01b")).toBe("ab");
    });

    it("leaves ordinary text alone, accents and emoji included", () => {
        expect(stripMarkup("Bolverk the Mender 😀 é")).toBe("Bolverk the Mender 😀 é");
    });

    it("leaves nothing of a text that was only markup and spaces", () => {
        expect(stripMarkup("<> \n <>")).toBe("");
    });
});

describe("cleanDisplayName", () => {
    it("ignores anything that is not text", () => {
        expect(cleanDisplayName(42)).toBeUndefined();
        expect(cleanDisplayName(["Name"])).toBeUndefined();
        expect(cleanDisplayName({ toString: "x" })).toBeUndefined();
    });

    it("strips first, then cuts to 32 whole characters", () => {
        // 40 characters before the strip; the cut happens on what is left.
        const name = "<b>" + "a".repeat(30) + "</b>" + "c".repeat(3);
        expect(cleanDisplayName(name)).toBe("b" + "a".repeat(30) + "/");
    });

    it("cannot leave half a numeric code at the cut", () => {
        expect(cleanDisplayName("a".repeat(30) + "&#60;")).toBe("a".repeat(30));
    });

    it.each(["[server]", "[Server]", "[ server ]x", "[SERVER] admin", "[ser\u200bver]", "[ser\udb40<\udc01ver]"])(
        "treats %s as no name, because the server itself uses that name",
        (name) => {
            expect(cleanDisplayName(name)).toBeUndefined();
        }
    );

    it("keeps other names in square brackets, such as clan tags", () => {
        expect(cleanDisplayName("[BSF] Name")).toBe("[BSF] Name");
    });

    it("treats a name that was all markup as no name", () => {
        expect(cleanDisplayName("<<>>")).toBeUndefined();
    });
});
