import { describe, it, expect, vi } from "vitest";
import { packageMessages } from "./serialization";

// A value nested this deep makes JSON.stringify throw (too much recursion).
function tooDeep(): unknown {
    let v: unknown = "x";
    for (let i = 0; i < 20_000; i++) v = [v];
    return v;
}

describe("packageMessages", () => {
    it("packages an empty list as []", () => {
        expect(packageMessages([], "p")).toBe("[]");
    });

    it("gives the same text as JSON.stringify for ordinary messages", () => {
        const messages = [
            { class: "a", n: 1 },
            { class: "b", s: "x", list: [1, 2] },
        ];
        expect(packageMessages(messages, "p")).toBe(JSON.stringify(messages));
    });

    it("skips a message that cannot be packaged, and the rest still arrive", () => {
        const good1 = { class: "first", msg: "hi" };
        const good2 = { class: "second", msg: "there" };
        const text = packageMessages([good1, { class: "bad", deep: tooDeep() }, good2], "p");

        expect(JSON.parse(text)).toEqual([good1, good2]);
    });

    it("skips a message that packages as nothing", () => {
        const text = packageMessages([undefined, { class: "ok" }], "p");
        expect(JSON.parse(text)).toEqual([{ class: "ok" }]);
    });

    it("leaves player text that looks like the old placeholder unchanged", () => {
        const message = { class: "chat", msg: "__RAWINT_01__" };
        const text = packageMessages([message], "p");

        expect(JSON.parse(text)).toEqual([message]);
    });

    it("logs the class and the error name of a skipped message, never its content", () => {
        // test/setup.ts already silences console.error with a spy.
        const error = vi.mocked(console.error);
        error.mockClear();
        packageMessages([{ class: "bad", secret: "do-not-log", deep: tooDeep() }], "someone");

        const logged = error.mock.calls.map((c) => c.join(" ")).join("\n");
        expect(logged).toContain("class=bad");
        expect(logged).toContain("RangeError");
        expect(logged).not.toContain("do-not-log");
    });
});
