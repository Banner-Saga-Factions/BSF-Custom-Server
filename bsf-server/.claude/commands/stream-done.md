Complete the post-stream workflow in strict order. Do not skip or reorder steps.

## Step 1: Hand Off the Code Review

Ask: "Do you want a review before the pull request opens?"

If yes, follow the `bsf-review` skill (`.claude/skills/bsf-review/SKILL.md` at the top of the repository). If this chat wrote the work, the skill ends the chat here with a line for the user to paste into a new one. If this chat started from that line, the answer is already yes: finish the review and the fixes the skill describes before Step 2. If the changes do not alter how the game or server behaves, say so, and say whether any further testing is needed.

## Step 2: Ask for a Manual Test, Only When One Is Needed

If the build and tests passed through `scripts/verify-and-commit.ps1` and nothing needs checking by hand, say so in one line and go on. Ask the user only when something can be settled only by hand, such as launching the game to see a screen or play a battle: "These changes need a manual test: <what to try>. Describe what you tested and confirm it passed before we continue." Then wait for that confirmation.

## Step 3: Surface What Changed

Run `git diff origin/HEAD..HEAD --stat` and `git diff HEAD --stat` to show all committed-but-not-pushed and uncommitted changes. Summarize in plain language what code areas changed and what each change does.

## Step 4: Draft CHANGELOG Entry

Read `CHANGELOG.md` to understand the current format and find the insertion point (after the most recent stream section).

Draft a new CHANGELOG section covering all changes from Step 3. Follow the existing format:
- Use an emoji header matching the stream type (🔑 auth, ⚔️ battle, 🔧 fix, 🗄️ DB, etc.)
- Bullet points explaining what changed and why — focus on the "what was wrong / what it does now" not just "changed X to Y"
- Group related changes under bold subheadings if there are many

Show the draft to the user and ask for approval before writing anything.

## Step 5: Write Documentation

After user approves the draft, write it to `CHANGELOG.md`.

## Step 6: Commit

Stage all modified source and doc files (exclude `.claude/settings*.json` — the personal one is git-ignored now and will not be staged anyway). Create a commit with this format:

```
<type>: <short description>

<2-3 sentence summary of what changed and why>

Co-Authored-By: Claude <model name> <noreply@anthropic.com>
```

Show the commit message to the user for approval before committing.

## Step 7: Offer to Push

Ask if the user wants to push to origin.

## Step 8: Update the Plan

If this work came from a plan, run `/plan-status` for it. It checks the real pull-request state, updates the plan's Status table and its row in `%USERPROFILE%\Code\Readme.md`. If there is no plan, say so and stop. This step runs before the pull request merges, so it can only record `in progress` or `in review`; run `/plan-status` again after the merge.
