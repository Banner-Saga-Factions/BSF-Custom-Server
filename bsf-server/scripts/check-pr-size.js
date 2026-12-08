// Fails a pull request that is over the size alarm and does not say why it cannot be split (#347).
//
// The alarm: more than 12 changed files or 400 changed lines, counted over the whole repository with
// yarn.lock files left out (one added package rewrites a thousand lines of one).
// The reason: a line of the description, outside hidden comments, that starts "Over the size alarm"
// (bold, a heading, a list, numbered or task item, or plain) and goes on for at least five more
// words. Big is allowed; unexplained is not.
//
// Usage: node scripts/check-pr-size.js [base-ref]          (base-ref defaults to origin/main)
//        node scripts/check-pr-size.js --counts FILES LINES (for tests: skips git)
// The description comes from the PR_BODY environment variable; with none, the reason is not checked.
// Prints Markdown for the job summary. Exits 1 when over with no reason, 2 when it could not run.
const { execFileSync } = require("child_process");

const MAX_FILES = 12;
const MAX_LINES = 400;
const REASON_WORDS = 5;

function counts(base) {
    const stats = execFileSync(
        "git",
        // "top" makes the exclusion reach the whole repository, not only the folder this runs in.
        ["diff", "--numstat", `${base}...HEAD`, "--", ":/", ":(top,exclude,glob)**/yarn.lock"],
        { encoding: "utf8" }
    );
    const rows = stats.split("\n").filter(Boolean);
    // A binary file shows "-" for its lines: it counts as a file, not as lines.
    const lines = rows.reduce((n, row) => {
        const [added, removed] = row.split("\t");
        return added === "-" ? n : n + Number(added) + Number(removed);
    }, 0);
    return { files: rows.length, lines };
}

// Drops what GitHub hides: an HTML comment, and everything after a line that opens one and never
// closes it. Comment marks inside `code` or a ``` or ~~~ fence show on the page as text, so they stay.
// The same function is copied in check-word-caps.js and review-tier.js (that file says why).
const stripHidden = (body) =>
    body.replace(
        /((?:^|\n) {0,3}(`{3,}|~{3,})[\s\S]*?(?:\n {0,3}\2|$)|``[^\n]*?``|`[^`\n]+`)|<!--[\s\S]*?-->|(?:^|\n) {0,3}<!--(?![\s\S]*-->)[\s\S]*$/g,
        (match, code) => code ?? ""
    );

function hasReason(body) {
    return stripHidden(body)
        .split(/\r?\n/)
        .some((line) => {
            const match = /^[\s>*_#+-]*(?:\d+[.)]\s*)?(?:\[[ x]\]\s*)?[*_]*over the size alarm(?![a-z0-9])(.*)$/i.exec(line);
            if (!match) return false;
            const words = match[1].split(/\s+/).filter((w) => /[a-z]/i.test(w));
            return words.length >= REASON_WORDS;
        });
}

function main() {
    const args = process.argv.slice(2);
    const size = args[0] === "--counts" ? { files: Number(args[1]), lines: Number(args[2]) } : counts(args[0] || "origin/main");
    if (!Number.isFinite(size.files) || !Number.isFinite(size.lines)) throw new Error("no file or line count");

    console.log(`${size.files} files changed, ${size.lines} lines added or removed (yarn.lock files left out).`);
    if (size.files <= MAX_FILES && size.lines <= MAX_LINES) return 0;

    const alarm = `over the alarm (${MAX_FILES} files or ${MAX_LINES} lines)`;
    if (process.env.PR_BODY === undefined) {
        console.log(`\nThis is ${alarm}. No description was supplied, so its reason was not checked.`);
        return 0;
    }
    if (hasReason(process.env.PR_BODY)) {
        console.log(`\nThis is ${alarm}, and the description says why.`);
        return 0;
    }
    console.log(
        `\n**This is ${alarm}, and the description does not say why it cannot be split, so this fails.** ` +
            `Add a line starting "Over the size alarm:" and give the reason in ${REASON_WORDS} words or more. ` +
            "Editing the description runs this check again."
    );
    return 1;
}

try {
    process.exitCode = main();
} catch (error) {
    console.log(`TOOL DID NOT RUN: ${error.message}`);
    process.exitCode = 2;
}
