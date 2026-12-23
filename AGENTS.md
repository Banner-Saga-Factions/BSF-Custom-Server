For Antigravity, which loads this file. Claude Code reads `CLAUDE.md` instead. **Antigravity enforces neither `.claude/settings.json` file, so keep these rules yourself:**

**First, open the guides for the part you are asked about. A chat opened at the top of the repository is not given them, so do this even for a question that edits nothing, before you read any other file there or answer:**

| The task names | Read in full first |
|---|---|
| anything in `bsf-server/` | `bsf-server/CLAUDE.md` |
| its `src/`, `test/`, `data/` or any `.env*` | also `bsf-server/.claude/rules/gotchas.md` |
| its `src/db/` or `src/tools/` | also `bsf-server/.claude/rules/db.md` |
| its `deploy/`, `scripts/`, `docs/Deployment.md`, `Dockerfile`, `docker-compose.yml`, any `.ps1`, `.bat` or `.sh`, or a command someone will paste | also `bsf-server/.claude/rules/ops.md` |
| anything in `bsf-client/` | `bsf-client/CLAUDE.md` |

**What to ask about, and what to leave alone:**

- **Without asking, reach past this PC only to read GitHub:** plain `git fetch` or `git fetch origin`; `gh issue`, `gh pr`, `gh run` or `gh release` with `view` or `list`; `gh pr diff`; `gh pr checks`; `gh search`.
- **Before anything else that reaches past this PC, say what it does and what it makes public, then wait for the user's `y`.** That covers every `git push`, every other `gh` command (any `gh api`, even a read), `gsutil`, `cloudflared`, `ssh`, `scp`, and any script or browser page that does the same. `curl`, `Invoke-RestMethod` and `Invoke-WebRequest` always ask, even for localhost.
- **Leave these to Claude Code; stop and say so:** the live and test servers, deploys, `gcloud`, secrets, and any `CLAUDE.md`, `AGENTS.md`, `.claude/` or `.agents/` file. Never open a `.env` file (`.env.example` is fine).
- **Before editing, run `node bsf-server/scripts/review-tier.js --files <paths>` in the top folder of the repository, each path written from there.** Tier 2 is built in Claude Code: stop, and hand over what is committed. Do the same if no tier is printed, or for a `bsf-client/` change to what the game sends or reads, which the script does not know.
- **Reviews run in Claude Code.** From the `bsf-review` skill do only section 1, the handoff, and name Antigravity and your model in it.

A `/command` named in a guide is `bsf-server/.claude/commands/<command>.md`: read it and follow it. If there is no such file, say so.

@[CLAUDE.md](CLAUDE.md)
