import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

// Runs the real script the way CI and the review skill do, but with the changed files named
// directly instead of read from git. The list it sorts by is .github/review-tiers.json.
const script = resolve(__dirname, "../../scripts/review-tier.js");

// The script reads two things from its surroundings: the pull-request description, and (on GitHub's
// runners) a file to write its answer to. A test run must control the first and never touch the second.
function surroundings(body?: string) {
    const env = { ...process.env };
    delete env.GITHUB_OUTPUT;
    delete env.PR_BODY;
    if (body !== undefined) env.PR_BODY = body;
    return env;
}
const runWithBody = (body: string | undefined, ...files: string[]) =>
    execFileSync(process.execPath, [script, "--files", ...files], { encoding: "utf8", env: surroundings(body) });
const run = (...files: string[]) => runWithBody(undefined, ...files);
const tierOf = (...files: string[]) => /^Review tier: \*\*(\d)\*\*/m.exec(run(...files))?.[1];

const risky = "bsf-server/src/services/lobby.ts";
const record = [
    "## Review record",
    "- Tier: 2 by path (services), rounds: 1",
    "- Checker: 3 findings, 3 fixed, 0 dismissed",
    "- Refuter: 4 claims, 1 refuted, 3 survived, 0 unresolved",
    "- Acceptance criteria (#344): 5 of 5 met",
    "- Left open: none",
];

describe("the review tier a set of changed files lands in", () => {
    it.each([
        ["a file that answers the game", ["bsf-server/src/services/lobby.ts"], "2"],
        ["sign-in", ["bsf-server/src/services/auth/auth.ts"], "2"],
        ["battle", ["bsf-server/src/services/battle/Battle.ts"], "2"],
        ["the gate every request passes", ["bsf-server/src/app.ts"], "2"],
        ["the wire format", ["bsf-server/src/util/serialization.ts"], "2"],
        ["the shape of stored data", ["bsf-server/src/db/migrations/005_activity_totals.sql"], "2"],
        ["the code that creates the tables at start-up", ["bsf-server/src/db/connection.ts"], "2"],
        ["the code that applies stored-data upgrades", ["bsf-server/src/db/migrations.ts"], "2"],
        ["the written-out copy of the first table", ["bsf-server/src/db/schema.sql"], "2"],
        ["a deploy script at the top of the server folder", ["bsf-server/deploy-production.ps1"], "2"],
        ["a file the live server runs", ["bsf-server/deploy/install.sh"], "2"],
        ["a helper the deploy scripts share", ["bsf-server/scripts/deploy-common.ps1"], "2"],
        ["the recipe the server's image is built from", ["bsf-server/Dockerfile"], "2"],
        ["the list of what runs on the live machine", ["bsf-server/docker-compose.yml"], "2"],
        ["the settings of the web proxy in front of the server", ["bsf-server/Caddyfile"], "2"],
        ["the same path written with Windows slashes", ["bsf-server\\src\\services\\queue.ts"], "2"],
        ["a test of a risky file, on its own", ["bsf-server/src/services/battle/Battle.test.ts"], "1"],
        ["database query code", ["bsf-server/src/db/account.ts"], "1"],
        ["a guide that is loaded into every session", ["bsf-server/CLAUDE.md"], "1"],
        ["the review skill itself", [".claude/skills/bsf-review/SKILL.md"], "1"],
        ["the tier list itself", [".github/review-tiers.json"], "2"],
        ["the script that sorts by it", ["bsf-server/scripts/review-tier.js"], "2"],
        ["a CI workflow", [".github/workflows/ci.yml"], "2"],
        ["the commit script", ["bsf-server/scripts/verify-and-commit.ps1"], "2"],
        ["the word-cap check", ["bsf-server/scripts/check-word-caps.js"], "2"],
        ["the size check", ["bsf-server/scripts/check-pr-size.js"], "2"],
        ["the ESLint rules both sides are linted with", ["bsf-server/eslint.config.mjs"], "2"],
        ["the layout rules", ["bsf-server/.prettierrc"], "2"],
        ["the files the layout check skips", ["bsf-server/.prettierignore"], "2"],
        ["the package list, which names what each check runs", ["bsf-server/package.json"], "2"],
        ["which commands ask first, at the top", [".claude/settings.json"], "2"],
        ["which commands ask first, in the server folder", ["bsf-server/.claude/settings.json"], "2"],
        ["the rules Antigravity follows, at the top", ["AGENTS.md"], "2"],
        ["the rules Antigravity follows, in the server folder", ["bsf-server/AGENTS.md"], "2"],
        ["the list of skills Antigravity loads", [".agents/skills.json"], "2"],
        ["a rules file for Antigravity below the top", ["bsf-server/.agents/rules/safety.md"], "2"],
        ["the other rules file name Antigravity reads", ["bsf-server/GEMINI.md"], "2"],
        ["another folder name Antigravity reads", [".agent/rules/safety.md"], "2"],
        ["another folder name Antigravity reads, below the top", ["bsf-server/docs/_agents/skills.json"], "2"],
        ["the last folder name Antigravity reads", ["bsf-server/_agent/rules/x.md"], "2"],
        ["a settings file someone keeps for themselves", [".claude/settings.local.json"], "1"],
        ["the pull-request template, which holds the record's heading", [".github/pull_request_template.md"], "1"],
        ["the changelog alone", ["bsf-server/CHANGELOG.md"], "0"],
        ["documents only", ["bsf-server/docs/idea-triage.md", "README.md"], "0"],
        ["a README inside a risky folder", ["bsf-server/src/services/battle/README.md"], "0"],
        ["documents plus one risky file", ["bsf-server/docs/idea-triage.md", "bsf-server/src/services/roster.ts"], "2"],
        ["documents plus one ordinary file", ["bsf-server/CHANGELOG.md", "bsf-server/src/db/account.ts"], "1"],
    ])("%s", (_name, files, expected) => {
        expect(tierOf(...files)).toBe(expected);
    });

    it("names the file that set the tier, and why", () => {
        const out = run("bsf-server/CHANGELOG.md", "bsf-server/src/services/roster.ts");
        expect(out).toMatch(/`bsf-server\/src\/services\/roster\.ts`: answers the game/);
        expect(out).not.toMatch(/`bsf-server\/CHANGELOG\.md`/);
    });

    it("says it did not run when it is given no files, instead of calling that the lowest tier", () => {
        const out = run();
        expect(out).toMatch(/TOOL DID NOT RUN/);
        expect(out).not.toMatch(/Review tier:/);
    });
});

describe("the review record in a pull-request description", () => {
    it("is found when all five lines are there, with the line endings GitHub's website sends", () => {
        const out = runWithBody(["## Summary", "Text.", "", ...record, "", "## Test plan"].join("\r\n"), risky);
        expect(out).toMatch(/Review record: found/);
    });

    it("is reported missing on a tier-2 change that has none", () => {
        expect(runWithBody("## Summary\nText.", risky)).toMatch(
            /\*\*No review record, so this tier-2 pull request fails\.\*\*/
        );
    });

    it("tells a description that never saw the template what to add, heading and all", () => {
        // `gh pr create --body`, `--fill` and /ship all skip the template.
        const out = runWithBody("Fixes the queue count.", risky);
        expect(out).toMatch(/`## Review record`/);
        expect(out).toMatch(/`- Tier:`, `- Checker:`, `- Refuter:`, `- Acceptance criteria`, `- Left open:`/);
    });

    it("is found under a ### heading or in other capitals", () => {
        const body = ["### review Record", ...record.slice(1)].join("\n");
        expect(runWithBody(body, risky)).toMatch(/Review record: found/);
    });

    it("is not found in an untouched template, whose example sits inside a comment", () => {
        const untouched = ["## Review record", "", "<!--", ...record.slice(1), "-->", "", "## Dependencies"].join("\n");
        expect(runWithBody(untouched, risky)).toMatch(/\*\*No review record/);
    });

    it("is not found after a line that opens a comment and never closes it, which hides the rest", () => {
        const hidden = ["## Summary", "<!-- forgot to close", ...record].join("\n");
        expect(runWithBody(hidden, risky)).toMatch(/\*\*No review record/);
    });

    it("is not found after an unclosed comment, even with a stray ``` before and after it", () => {
        const hidden = ["intro ```", "<!--", ...record, "```"].join("\n");
        expect(runWithBody(hidden, risky)).toMatch(/\*\*No review record/);
    });

    it("is found when the description shows comment marks as `code`", () => {
        const body = ["## Summary", "Drops `<!--` comments.", ...record, "Ends at `-->`."].join("\n");
        expect(runWithBody(body, risky)).toMatch(/Review record: found/);
    });

    it("names the lines that are missing from a partial one", () => {
        const out = runWithBody(record.slice(0, 3).join("\n"), risky);
        expect(out).toMatch(/incomplete/);
        expect(out).toMatch(/"Refuter:", "Acceptance criteria", "Left open:"/);
    });

    it("does not count lines that sit under a different heading", () => {
        const elsewhere = ["## Summary", ...record.slice(1), "", "## Review record", ""].join("\n");
        expect(runWithBody(elsewhere, risky)).toMatch(/\*\*No review record/);
    });

    it("is not demanded below tier 2", () => {
        const out = runWithBody("## Summary\nText.", "bsf-server/CHANGELOG.md");
        expect(out).toMatch(/Review record: none/);
        expect(out).not.toMatch(/\*\*No review record/);
    });

    it("is not mentioned when no description was supplied", () => {
        expect(run(risky)).not.toMatch(/[Rr]eview record/);
    });
});

// The workflow fails a tier-2 pull request by reading these two answers, so they are tested as written.
describe("the answer the workflow reads", () => {
    const answers = (body: string | undefined, ...files: string[]) => {
        const folder = mkdtempSync(join(tmpdir(), "review-tier-"));
        const file = join(folder, "output");
        writeFileSync(file, "");
        try {
            execFileSync(process.execPath, [script, "--files", ...files], {
                encoding: "utf8",
                env: { ...surroundings(body), GITHUB_OUTPUT: file },
            });
            return readFileSync(file, "utf8");
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    };

    it.each([
        ["a full record", record.join("\n"), "record=complete"],
        ["three of the five lines", record.slice(0, 3).join("\n"), "record=incomplete"],
        ["no record", "## Summary\nText.", "record=none"],
    ])("gives the tier and the record's state for %s", (_name, body, state) => {
        expect(answers(body, risky)).toBe(`tier=2\n${state}\n`);
    });

    it("gives only the tier when no description was supplied", () => {
        expect(answers(undefined, risky)).toBe("tier=2\n");
    });
});
