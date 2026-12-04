import { describe, it, expect } from "vitest";
import { spawnSync } from "child_process";
import { resolve } from "path";

// Runs the real script with the counts named directly, so only the alarm and the reason are tested.
const script = resolve(__dirname, "../../scripts/check-pr-size.js");
const check = (files: number, lines: number, body?: string) => {
    const env = { ...process.env };
    delete env.PR_BODY;
    if (body !== undefined) env.PR_BODY = body;
    const run = spawnSync(process.execPath, [script, "--counts", String(files), String(lines)], {
        encoding: "utf8",
        env,
    });
    return { out: run.stdout, status: run.status };
};

describe("the size alarm", () => {
    it.each([
        ["12 files and 400 lines", 12, 400, 0],
        ["13 files", 13, 10, 1],
        ["401 lines", 2, 401, 1],
    ])("with %s and no reason", (_name, files, lines, status) => {
        expect(check(files, lines, "## Summary\nA change.").status).toBe(status);
    });

    it("passes a big change whose description says why", () => {
        const body =
            "## Summary\nA change.\n\n**Over the size alarm** (17 files): the skill and its list describe one process.";
        expect(check(17, 722, body)).toMatchObject({ status: 0 });
    });

    it("accepts the reason in plain text, with any capitals", () => {
        expect(check(17, 722, "over the size alarm: most of it is tests for one route").status).toBe(0);
    });

    it("does not accept the phrase with no reason after it", () => {
        expect(check(17, 722, "Over the size alarm: yes.").status).toBe(1);
    });

    it("does not accept a reason hidden in a comment", () => {
        expect(check(17, 722, "<!--\nOver the size alarm: the template's example sits in here.\n-->").status).toBe(1);
    });

    it("says how to fix it, for a description that never saw the template", () => {
        expect(check(17, 722, "Fixes the queue.").out).toMatch(/Add a line starting "Over the size alarm:"/);
    });

    it("does not fail when no description was supplied, and says the reason was not checked", () => {
        const { out, status } = check(17, 722);
        expect(out).toMatch(/not checked/);
        expect(status).toBe(0);
    });

    it("fails, saying it did not run, when it cannot compare with the base", () => {
        const run = spawnSync(process.execPath, [script, "no-such-branch"], { encoding: "utf8" });
        expect(run.stdout).toMatch(/TOOL DID NOT RUN/);
        expect(run.status).toBe(2);
    });
});
