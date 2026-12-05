// Fails a pull request whose new prose is longer than the guide allows (issues #343, #347).
//
// The cap exists because errors track the number of words written (bsf-server/CLAUDE.md, "Write
// shorter"): 120 words for a CHANGELOG entry (the *Technical:* paragraph does not count) and 250 for
// a pull-request body.
//
// Limits: it reads git's diff, so an entry that was only moved may or may not count as new; a
// *Technical:* note must be one paragraph (a second paragraph counts as prose); only entries under
// "## [Unreleased]" are measured, and it says so when changed lines fall anywhere else.
//
// Usage: node scripts/check-word-caps.js [base-ref]     (base-ref defaults to origin/main)
// The pull-request body comes from the PR_BODY environment variable; with none, that part is skipped.
// Its hidden comments, the review record's heading and the first 25 words of each of its five lines
// are not counted.
// Prints Markdown for the job summary. Exits 1 when something is over its cap, 2 when it could not run.
const { execFileSync } = require("child_process");
const fs = require("fs");

const CHANGELOG_CAP = 120;
const PR_BODY_CAP = 250;
const base = process.argv[2] || "origin/main";

const countWords = (text) => text.split(/\s+/).filter(Boolean).length;

// Line numbers (in the new file) that the pull request added to the changelog.
function addedLineNumbers() {
    const diff = execFileSync("git", ["diff", "-U0", `${base}...HEAD`, "--", "CHANGELOG.md"], { encoding: "utf8" });
    const added = new Set();
    for (const hunk of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
        const start = Number(hunk[1]);
        const length = hunk[2] === undefined ? 1 : Number(hunk[2]);
        for (let n = start; n < start + length; n++) added.add(n);
    }
    return added;
}

// Each "### " entry under "## [Unreleased]", with its line range and the words that count.
function unreleasedEntries(lines) {
    const entries = [];
    let inUnreleased = false;
    let current = null;
    lines.forEach((line, index) => {
        const lineNumber = index + 1;
        if (/^## /.test(line)) {
            inUnreleased = /^## \[Unreleased\]/i.test(line);
            current = null;
        } else if (inUnreleased && /^### /.test(line)) {
            current = { title: line.replace(/^### /, "").trim(), first: lineNumber, last: lineNumber, body: [] };
            entries.push(current);
        } else if (inUnreleased && current) {
            current.last = lineNumber;
            current.body.push(line);
        }
    });
    return entries;
}

// Drops the *Technical:* paragraph (it runs to the next blank line), which has no cap. Older entries
// also write it as _Technical:_ or as one italic paragraph starting *Technical: ...*.
function proseOf(bodyLines) {
    const prose = [];
    let inTechnical = false;
    for (const line of bodyLines) {
        if (/^\s*[*_]Technical:/.test(line)) inTechnical = true;
        else if (line.trim() === "") inTechnical = false;
        if (!inTechnical) prose.push(line);
    }
    return prose.join("\n");
}

// Drops what GitHub hides: an HTML comment, and everything after a line that opens one and never
// closes it. Comment marks inside `code` or a ``` or ~~~ fence show on the page as text, so they stay.
// The same function is copied in check-pr-size.js and review-tier.js (that file says why).
const stripHidden = (body) =>
    body.replace(
        /((?:^|\n) {0,3}(`{3,}|~{3,})[\s\S]*?(?:\n {0,3}\2|$)|``[^\n]*?``|`[^`\n]+`)|<!--[\s\S]*?-->|(?:^|\n) {0,3}<!--(?![\s\S]*-->)[\s\S]*$/g,
        (match, code) => code ?? ""
    );

// The review record (issue #344): five fixed lines of counts, not prose. review-tier.js reads the
// heading the same way.
const RECORD_LINES = ["Tier:", "Checker:", "Refuter:", "Acceptance criteria", "Left open:"];
const RECORD_HEADING = /^#{2,3} +review record\s*$/i;
const RECORD_LINE_WORDS = 25;

// The part of a pull-request body the cap applies to. Left out: the hidden comments, which nobody
// reads on the page, and the record's heading and its five lines, up to 25 words each. Anything else
// under that heading counts, so the heading cannot hide prose (#347).
function bodyProse(body) {
    const prose = [];
    let inRecord = false;
    const free = new Set(RECORD_LINES);
    for (const line of stripHidden(body).split(/\r?\n/)) {
        if (/^#{1,3} /.test(line)) {
            inRecord = RECORD_HEADING.test(line);
            if (inRecord) continue;
        }
        const label = inRecord ? [...free].find((l) => line.startsWith(`- ${l}`)) : undefined;
        if (label) {
            free.delete(label);
            prose.push(line.split(/\s+/).filter(Boolean).slice(RECORD_LINE_WORDS).join(" "));
        } else {
            prose.push(line);
        }
    }
    return prose.join("\n");
}

function main() {
    const out = [];
    let over = false;
    const lines = fs.readFileSync("CHANGELOG.md", "utf8").split(/\r?\n/);
    const added = addedLineNumbers();
    const entries = unreleasedEntries(lines);
    const touched = entries.filter((e) => [...added].some((n) => n >= e.first && n <= e.last));
    const outside = [...added].filter((n) => !entries.some((e) => n >= e.first && n <= e.last));

    out.push(`Checked ${touched.length} new or changed changelog entr${touched.length === 1 ? "y" : "ies"}.`);
    for (const entry of touched) {
        const words = countWords(proseOf(entry.body));
        if (words > CHANGELOG_CAP) {
            over = true;
            out.push(
                `- **Changelog entry "${entry.title}": ${words} words, cap ${CHANGELOG_CAP}.** ` +
                    "Shorten it, or move the detail to the issue."
            );
        }
    }

    if (outside.length > 0) {
        out.push(`${outside.length} changed changelog line(s) are outside the Unreleased entries, so their length was not checked.`);
    }

    if (process.env.PR_BODY === undefined) {
        out.push("No pull-request body was supplied, so its length was not checked.");
    } else {
        const words = countWords(bodyProse(process.env.PR_BODY));
        if (words > PR_BODY_CAP) over = true;
        out.push(
            words > PR_BODY_CAP
                ? `- **Pull-request body: ${words} words, cap ${PR_BODY_CAP}.** Anything longer goes on the issue. Editing the description runs this check again.`
                : `Pull-request body: ${words} words (cap ${PR_BODY_CAP}).`
        );
    }
    console.log(out.join("\n"));
    return over ? 1 : 0;
}

try {
    process.exitCode = main();
} catch (error) {
    console.log(`TOOL DID NOT RUN: ${error.message}`);
    process.exitCode = 2;
}
