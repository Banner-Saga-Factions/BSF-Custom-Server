For Antigravity, which loads this file. Claude Code reads `CLAUDE.md` instead. **Antigravity enforces neither `.claude/settings.json` file, so keep these rules yourself:**

- **Without asking, reach past this PC only to read GitHub:** plain `git fetch` or `git fetch origin`; `gh issue`, `gh pr`, `gh run` or `gh release` with `view` or `list`; `gh pr diff`; `gh pr checks`; `gh search`.
- **Before anything else that reaches past this PC, say what it does and what it makes public, then wait for the user's `y`.** That covers every `git push`, every other `gh` command (any `gh api`, even a read), `gsutil`, `cloudflared`, `ssh`, `scp`, and any script or browser page that does the same. `curl`, `Invoke-RestMethod` and `Invoke-WebRequest` always ask, even for localhost.
- **Leave these to Claude Code; stop and say so:** the live and test servers, deploys, `gcloud`, secrets, and any `CLAUDE.md`, `AGENTS.md`, `.claude/` or `.agents/` file. Never open a `.env` file (`.env.example` is fine).
- **Before editing, run `node bsf-server/scripts/review-tier.js --files <paths>`, each path from the top of the repository.** Tier 2 is built in Claude Code: stop, and hand over what is committed.
- **Reviews run in Claude Code.** From the `bsf-review` skill do only section 1, the handoff, and name Antigravity and your model in it.

**Before working in `bsf-server/`, read `bsf-server/AGENTS.md` and `bsf-server/CLAUDE.md` in full; before `bsf-client/`, read `bsf-client/CLAUDE.md`.** A chat opened at the top of the repository is not given them. A `/command` named in a guide is `bsf-server/.claude/commands/<command>.md`: read it and follow it.

@[CLAUDE.md](CLAUDE.md)
