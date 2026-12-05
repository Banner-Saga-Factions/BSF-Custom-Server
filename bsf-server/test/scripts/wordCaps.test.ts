import { describe, it, expect } from "vitest";
import { spawnSync } from "child_process";
import { writeFileSync } from "fs";
import { join, resolve } from "path";
import { cleanEnv, throwawayRepo } from "./throwawayRepo";

// Runs the real script with a pull-request description supplied, comparing HEAD with itself so the
// changelog half has nothing to report. Only the description's word count is under test here.
const script = resolve(__dirname, "../../scripts/check-word-caps.js");
const serverFolder = resolve(__dirname, "../..");
const check = (body: string) => {
    const run = spawnSync(process.execPath, [script, "HEAD"], {
        encoding: "utf8",
        cwd: serverFolder,
        env: { ...cleanEnv(), PR_BODY: body },
    });
    const line = run.stdout.split("\n").find((l) => l.includes("Pull-request body")) ?? run.stdout;
    return { line, status: run.status };
};
const bodyLine = (body: string) => check(body).line;

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
const record = [
    "## Review record",
    "- Tier: 2 by path (services/auth), rounds: 2",
    "- Checker: 7 findings, 5 fixed, 2 dismissed",
    "- Refuter: 9 claims, 2 refuted, 7 survived, 0 unresolved",
    "- Acceptance criteria (#246): 4 of 4 met",
    "- Left open: none",
];

describe("the word count of a pull-request description", () => {
    it("counts ordinary prose", () => {
        expect(bodyLine(`## Summary\n${words(40)}`)).toMatch(/: 42 words/);
    });

    it("leaves out the template's hidden comments", () => {
        expect(bodyLine(`## Summary\n<!--\n${words(300)}\n-->\n${words(40)}`)).toMatch(/: 42 words/);
    });

    it("counts words between comment marks shown as `code`, which the page shows", () => {
        expect(bodyLine(`## Summary\nstart \`<!--\` ${words(300)} end \`-->\``)).toMatch(/306 words, cap 250/);
    });

    it("counts words between comment marks inside a ``` fence", () => {
        expect(bodyLine(`## Summary\n\`\`\`\n<!--\n${words(40)}\n-->\n\`\`\``)).toMatch(/: 46 words/);
    });

    it.each([
        ["a ~~~ fence", `~~~\n<!--\n~~~\n${words(300)}\n-->`],
        ["a fence that never closes", `\`\`\`\n<!--\n${words(300)}`],
        ["a double-backtick span", `\`\`<!--\`\` ${words(300)} -->`],
    ])("counts the words after comment marks inside %s", (_name, body) => {
        expect(bodyLine(body)).toMatch(/30\d words, cap 250/);
    });

    it("leaves out everything after a line that opens a comment and never closes it, as the page does", () => {
        expect(bodyLine(`## Summary\n${words(40)}\n<!-- forgot\n${words(300)}`)).toMatch(/: 42 words/);
    });

    it("leaves out the review record's heading and five lines, and resumes at the next heading", () => {
        const body = ["## Summary", words(40), ...record, "## Dependencies", words(5)];
        expect(bodyLine(body.join("\r\n"))).toMatch(/: 49 words/);
    });

    it("counts anything else written under the review record's heading", () => {
        const body = ["## Summary", words(40), ...record, words(300)];
        expect(bodyLine(body.join("\n"))).toMatch(/342 words, cap 250/);
    });

    it("counts a record line's words past the 25th", () => {
        const body = ["## Review record", `- Tier: ${words(123)}`];
        expect(bodyLine(body.join("\n"))).toMatch(/: 100 words/);
    });

    it("frees each of the five lines once, so repeating one does not hide prose", () => {
        const body = ["## Review record", ...Array.from({ length: 10 }, () => `- Tier: ${words(20)}`)];
        expect(bodyLine(body.join("\n"))).toMatch(/: 198 words/);
    });

    it("reads a ### heading and other capitals as the record too", () => {
        const body = ["### review Record", ...record.slice(1)];
        expect(bodyLine(body.join("\n"))).toMatch(/: 0 words/);
    });
});

describe("whether the check fails", () => {
    it("fails a description over the cap", () => {
        const { line, status } = check(`## Summary\n${words(260)}`);
        expect(line).toMatch(/262 words, cap 250/);
        expect(status).toBe(1);
    });

    it("passes a description at the cap", () => {
        expect(check(`## Summary\n${words(248)}`).status).toBe(0);
    });

    it("fails a new changelog entry over its cap, and says what to do", () => {
        // A throwaway repository whose second commit adds a 130-word entry.
        const repo = throwawayRepo("word-caps-");
        try {
            const top = "# Changelog\n\n## [Unreleased]\n\n";
            repo.git("init", "-q");
            writeFileSync(join(repo.dir, "CHANGELOG.md"), `${top}## [1.0.0]\n`);
            repo.git("add", ".");
            repo.git("commit", "-qm", "base");
            writeFileSync(join(repo.dir, "CHANGELOG.md"), `${top}### Too long\n\n${words(130)}\n\n## [1.0.0]\n`);
            repo.git("commit", "-qam", "entry");
            const run = repo.runScript(script, ["HEAD~1"]);
            expect(run.stdout).toMatch(/Changelog entry "Too long": 130 words, cap 120\.\*\* Shorten it/);
            expect(run.status).toBe(1);
        } finally {
            repo.remove();
        }
    });

    it("fails, saying it did not run, when it cannot compare with the base", () => {
        const run = spawnSync(process.execPath, [script, "no-such-branch"], {
            encoding: "utf8",
            cwd: serverFolder,
            env: { ...process.env, PR_BODY: "Short." },
        });
        expect(run.stdout).toMatch(/TOOL DID NOT RUN/);
        expect(run.status).toBe(2);
    });
});
