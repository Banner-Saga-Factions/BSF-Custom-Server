import { describe, it, expect } from "vitest";
import { spawnSync } from "child_process";
import { mkdirSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { cleanEnv, throwawayRepo } from "./throwawayRepo";

// Runs the real script with the counts named directly, so only the alarm and the reason are tested.
const script = resolve(__dirname, "../../scripts/check-pr-size.js");
const check = (files: number, lines: number, body?: string) => {
    const env = cleanEnv();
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

    it.each([
        ["four words", "Over the size alarm: one route, many tests.", 1],
        ["five words", "Over the size alarm: one route and its tests.", 0],
        ["a heading", "## Over the size alarm: one route and its tests", 0],
        ["a numbered line", "1. Over the size alarm: one route and its tests", 0],
        ["bold after a number", "1. **Over the size alarm:** one route and its tests", 0],
        ["a task-list item", "- [ ] Over the size alarm: one route and its tests", 0],
        ["underscore bold", "__Over the size alarm__: one route and its tests", 0],
        ["a longer word that only starts the same", "Over the size alarmingly big, one route and tests", 1],
    ])("with a reason of %s", (_name, body, status) => {
        expect(check(17, 722, body).status).toBe(status);
    });

    it("accepts a reason the page shows, after comment marks written as `code`", () => {
        const body = "Drops `<!--` comments.\nOver the size alarm: one route and its tests.\nEnds at `-->`.";
        expect(check(17, 722, body).status).toBe(0);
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

    it("counts files and lines over the whole repository, leaving out every yarn.lock", () => {
        // Run from a subfolder, as CI runs it from bsf-server.
        const repo = throwawayRepo("pr-size-");
        try {
            mkdirSync(join(repo.dir, "server"));
            writeFileSync(join(repo.dir, "README.md"), "start\n");
            repo.git("init", "-q");
            repo.git("add", ".");
            repo.git("commit", "-qm", "base");
            const lock = Array.from({ length: 500 }, (_, i) => `line ${i}`).join("\n");
            writeFileSync(join(repo.dir, "yarn.lock"), lock);
            writeFileSync(join(repo.dir, "server", "yarn.lock"), lock);
            writeFileSync(join(repo.dir, "server", "a.js"), "one\ntwo\n");
            writeFileSync(join(repo.dir, "README.md"), "start\nmore\n");
            repo.git("add", ".");
            repo.git("commit", "-qm", "change");
            const run = repo.runScript(script, ["HEAD~1"], join(repo.dir, "server"));
            expect(run.stdout).toMatch(/^2 files changed, 3 lines added or removed/);
            expect(run.status).toBe(0);
        } finally {
            repo.remove();
        }
    });

    it("fails, saying it did not run, when it cannot compare with the base", () => {
        const run = spawnSync(process.execPath, [script, "no-such-branch"], { encoding: "utf8" });
        expect(run.stdout).toMatch(/TOOL DID NOT RUN/);
        expect(run.status).toBe(2);
    });
});
