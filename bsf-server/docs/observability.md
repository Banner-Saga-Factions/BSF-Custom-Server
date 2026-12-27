# Observability & Runbooks

How to read what the server prints to its logs, and what to do about the three
problems it's known to run into. There are no dashboards or automatic alerts
yet, so the logs are your main tool (see [Metrics & alerts](#metrics--alerts-future) for what's planned).

The server prints its logs as plain text to the console. Almost every line
begins with a name in square brackets — a **channel** like `[BATTLE]`, `[QUEUE]`,
or `[GAME-POLL]` — telling you which part of the server wrote it. On the live
server (Google Cloud) the operating system collects these lines; when you run
locally they appear in the `start-server.bat` / `yarn dev` console. To focus on
one part of the server, search the log for its channel name (e.g. search for
`[QUEUE]`).

## Log channels

| Prefix | Emitted by | Example line | What it tells you |
|---|---|---|---|
| `[BOOT]` | `src/index.ts` | `[BOOT] NODE_ENV=production trust_proxy=1` | Process started; which environment, and whether it believes the address a proxy of ours forwards (#284). The `1` is Express's count of proxies in front, not the value of the setting, and it proves the setting rather than the result: it says nothing about whether a proxy is really there. `false` means the server counts whoever connected, which behind a proxy is the proxy — so every player shares one cap. **No `[BOOT]` line at all** means the process never started: it refuses to when the signing key is missing or the proxy setting is unrecognised, and that refusal happens before this line is printed. It can also mean the log has rolled past it: the logs are capped at 10 MB x 5 files, and a busy server can push the start-up line out. |
| `[FATAL]` | `src/index.ts` | `[FATAL] unhandledRejection: …` | A promise rejection / uncaught throw was swallowed so the process *doesn't* exit. The **process** survived; whatever was waiting did not necessarily get an answer. Since #176 a failing request handler produces `[UNCAUGHT]` and a reply instead, so a bare `[FATAL]` now means something that was not a request. Should be rare — investigate every one. |
| `[UNCAUGHT]` | `src/app.ts` | `[UNCAUGHT] POST /services/roster/unit/hire/… - name (account_id=…) - <message>` | A request handler failed and the catch-all answered for it, so the player got a refusal rather than silence. Carries the stack on the next line. A body the server could not read shows `unreadable body (<kind>)` and no stack instead, because its message can quote the body, and the address is logged without its `?…` part (#251). Investigate every one. |
| `[AUTH]` | `src/services/auth/auth.ts` | `[AUTH] Steam ID precision loss: received "…" stored as …` | Login/auth issues: static-data load failures, Steam-ID precision warnings, and Steam sign-ins turned away (`Steam sign-in refused for <id>: <reason>`; since #391 `Steam sign-in could not be checked for <id>: unreachable` or `key-rejected`). For remembered computers (#397): `Remembered sign-in refused: <reason>`, never the token or whose it is, and the database failures `Remembered sign-in DB error`, `Could not remember a computer` and `Could not confirm a remembered computer`. |
| `[LOGIN]` | `src/services/auth/auth.ts` | `[LOGIN] DB error during upsertAccount: …` | The account upsert on login failed. |
| `[SESSION]` | `src/services/auth/auth.ts` | `[SESSION] Evicted stale session user_id=… mid-battle; surrendered to user_id=…` | The background job that drops a session once its game has not asked for messages for 30 minutes (the *session reaper*) removed one. The `mid-battle` variant is the orphan-battle safeguard firing. The same line starts `Replaced session (signed in again)` when a player signs in again, or `Signed out` on a sign-out, and each `mid-battle` variant means that battle was ended as the leaver's surrender (#224). A plain `Signed out user_id=…` means the player was no longer in a battle, and `… (battle=… already over)` that their battle had already ended. |
| `[DISCORD]` | `src/services/auth/discord.ts` | `[DISCORD] OAuth callback error: …` | Discord sign-in path (missing secret, malformed id, callback errors; `Discord step finished for <id>` when the browser half succeeds; `[AUTH] Discord sign-in refused: <reason>` when the game's sign-in with a hand-off is refused — never the key or the code, #251). `Sign-in refused for … belongs to a steam player` (at the Discord step) or `[AUTH] Discord sign-in refused for … belongs to a steam player` (at sign-in) is a Discord id a Steam player already holds (#375); `DB error during upsertAccount` is a Discord sign-in's database failure (from a remembered computer, the same line starts `[REMEMBERED]`, #397); `[AUTH] Steam sign-in refused for … belongs to a discord player` is the same in the other direction. |
| `[ACCOUNT]` | `src/services/account.ts` | `[ACCOUNT] DB error marking tutorial complete: …` | A tutorial-complete write failed, or the colour unlocks could not be read. |
| `[ACCOUNT]` | `src/services/accountErasure.ts`, `src/services/accountDelete.ts` | `[ACCOUNT] Account erase failed` | A player deleting their account on the web page (#412). `Account erased: …` gives counts only. `Account erase failed` and `Account lookup for deleting failed` leave out who and why on purpose; nothing was deleted. |
| `[ACCOUNT]` | `src/services/accountComputers.ts` | `[ACCOUNT] Remembered sign-ins forgotten: 2, game signed out: yes` | A Discord player forgetting every remembered computer on the web page (#397). It never says who, but when a game was signed out, the usual `[SESSION] Signed out user_id=…` line comes just before it. `Remembered sign-ins could not be listed` changed nothing; `Forgetting remembered sign-ins failed` may have done part of the work, and the player was asked to press again. |
| `[ACCOUNT_INFO]` | `src/services/account.ts` | `[ACCOUNT_INFO] account=… roster_size=… ranks=[…]` | A client fetched `/account/info`; shows roster size and per-unit ranks. |
| `[ROSTER]` | `src/services/roster.ts` | `[ROSTER] DB error during unit/promote: …` | A roster mutation (arrange/promote/rename/retire/hire/stats/unlock/variation) hit a DB error. One line is not an error: `[ROSTER] retire: … not in roster` is a retire for a unit already gone, answered OK with nothing changed. |
| `[LOBBY]` | `src/services/lobby.ts` | `[LOBBY] invite dropped — lobby … already has invitee …` | A lobby invite was rejected (the one-invitee-per-lobby cap). |
| `[MATCHMAKING]` | `src/services/queue.ts` | `[MATCHMAKING] Creating battle between … (power=…, elo=…) and …` | A pair was matched and a battle is being created. |
| `[QUEUE]` | `src/services/queue.ts` | `[QUEUE] account=… vs_type=… power=… breakdown=[…]` | Queue entry/exit: enqueue (with power breakdown), 5-min timeouts, Elo-snapshot failures. |
| `[BATTLE]` | `src/services/battle/Battle.ts` | `[BATTLE] endgame: winner=… (… kills) loser=… (… kills), ended by: …` | Battle lifecycle: create, unit-select, turn-deadline surrender, kill reports, endgame, DB writes. |
| `[BATTLE-LOAD]` | `src/services/battle/Battle.ts` | `[BATTLE-LOAD] … ready …s after the match (battle …)` | A player's game reported ready, or had not 30 or 90 seconds after the match. See [A battle never starts](#a-battle-never-starts--a-matched-players-game-never-reports-ready). |
| `[BATTLE-DEPLOY]` | `src/services/battle/Battle.ts` | `[BATTLE-DEPLOY] … deployed … tiles → opponent` | A deploy message was relayed to the opponent. |
| `[BATTLE-SYNC]` | `src/services/battle/Battle.ts` | `[BATTLE-SYNC] … turn=… hash=… entity=…` | A turn-sync message carrying each client's state fingerprint — a short value both sides compute identically to confirm they still agree (the *DJB hash*). A `the two games disagree at turn=…` warning means they did not, so the battle adds nothing to any unit's Battles number (#416). |
| `[BATTLE-ACTION]` | `src/services/battle/Battle.ts` | `[BATTLE-ACTION] MOVE: … → opponent (pushing to queue)` | A move/action was relayed to the opponent. |
| `[GAME]` | `src/services/game.ts` | `[GAME] leaderboards build failed; serving static fallback: …` | The DB-driven leaderboard build failed and fell back to `data/lboard.json`. |
| `[GAME-POLL]` | `src/services/game.ts` | `[GAME-POLL] START: … begins polling (will wait up to 5s)` | The long-poll lifecycle: start, immediate flush, data-arrived, 429 (a prior poll still held), errors. |
| `[GAME-KEEP-ALIVE]` | `src/services/game.ts` | `[GAME-KEEP-ALIVE] … refreshed after …ms` | A long-poll returned empty after the 5 s hold; the client will re-poll. |
| `[STATS]` | `src/services/activityStats.ts` | `[STATS] 2026-09-16 13:00 UTC sign_ins=12 daily_players=9 new=2 returning=1 find_match=14 challenges=4 find_match_matched=10 challenges_matched=4 timeouts=3 peak_online=6` | Shortly after a UTC hour ends, that hour's player numbers; an hour around a restart can be missing — see [Player numbers](#player-numbers). A `[STATS] could not count …` line means one statistic failed to save; the sign-in or search it belongs to still went through. |
| `[DB]` | `src/db/…` | `[DB] applied migration 001_ranking_and_battle.sql` | Migrations applied at startup; WAL-mode warnings; a saved party that could not be read when its player listed them (#395). `[DB] Account numbers: stored N, M moved …` appears on any start that finds accounts with no stored number (#140), which is every existing account at the first start after migration `006`; it names each account moved off a shared or unusable number, and any id skipped for not being made of digits. `[DB] forgot N remembered computer(s) unused for 90 days` comes from the clean-up at start-up and once a day (#397); `[DB] could not delete expired remembered computers` is that clean-up failing. |
| `[LEADERBOARD]` | `src/db/leaderboard.ts` | `[LEADERBOARD] Failed to load data/lboard.json baseline: …` | The historical leaderboard baseline file failed to load. |
| `[CHAT]` | `src/services/auth/auth.ts`, `src/services/chat.ts` | `[CHAT] could not read the busy hours: …` | The chat line with the player numbers after a sign-in (#337) hit an error. Either the busy hours could not be read, and the player still got the count, or the line could not be sent at all. The sign-in itself is never affected. `dropped a line from account=…` (1.3.0) is a chat line the server did not pass on: the player number and the reason, never the line. |
| `[MOTD]` | `src/services/messageOfTheDay.ts` | `[MOTD] message of the day is now: Battle Hour is Saturday` | The message of the day (#269), read from GitHub at start-up and every 10 minutes. Printed at start-up and whenever the message changes; `no message of the day` when there is none. `could not read … keeping the last one` means GitHub did not answer (or refused, such as a `403`, or sent something that was not a list) and players still get the last message read. `could not send the message of the day:` means a sign-in could not be given the message, and `could not clear the message of the day notice:` that the red notice could not be cleared 30 seconds later; neither affects the sign-in. How to set it: [`Deployment.md`](Deployment.md#the-message-of-the-day). |
| `[DOWNLOAD-PAGE]` | `src/services/downloadPage.ts` | `[DOWNLOAD-PAGE] src/installerRelease.ts: sha256 is not 64 hex characters. …` | At start-up: the installer's details have a mistake in them, so the page at `/download` says the installer is not out (#465); or `data/download-page.html` could not be read, and the page answers `503`. |
| `[DEBUG]` | `src/app.ts` | `[DEBUG] party limit set to 1` | A dev-only `/debug/*` route was used. Never appears in production (`NODE_ENV` gate). |

> **Keep this table honest.** If you add or rename a log prefix, update the row here. To list every prefix actually in the tree:
> `grep -rhoE "\[[A-Z][A-Z0-9_-]+\]" src | sort -u`

## What to do when something breaks

### Orphan battles — finished or abandoned battles that never get cleaned up

**Symptom.** The classic report is "matches freeze / fail to load," usually after the server has been up a while — the surviving player's screen hangs on the battle view, and the server's memory use keeps climbing and never drops until it runs out of memory and restarts (the machine is small: a 1 GB Google Cloud `e2-micro`).

**Grep.** `[SESSION]` (evictions) and `[BATTLE]` (endgame + turn-deadline).

**Root cause.** A `Battle` used to be freed only when *both* clients sent `/exit`. If one client vanished (alt-F4, network drop) it was never removed — see the [2026-05-11 perf audit](audits/2026-05-11-perf-audit.md), findings #1/#2/#5.

**Current mitigations (shipped — verify they're firing).**
- The session reaper now treats an in-battle eviction as a **surrender**: look for `[SESSION] Evicted stale session user_id=… mid-battle; surrendered to user_id=…`. The survivor is told and the battle is freed.
- Signing in again, or signing out, in the middle of a battle does the same (#224): `[SESSION] Replaced session (signed in again) user_id=… mid-battle; surrendered to user_id=…` and `[SESSION] Signed out user_id=… mid-battle; …`. Signing in again is the usual move after a crash.
- A **per-turn deadline** surrenders a stalled player: `[BATTLE] turn deadline expired after Ns: … surrenders, … wins`. The deadline is the battle's turn length plus 60 seconds, so `N` varies by battle. The server waits on whoever did not send the last battle message, which can be the wrong player (after a move, or when the two games' turn-start messages arrive in the other order), so when that player's game is still asking for messages and the other's is not, the silent one surrenders instead. The line gives how long ago each game asked (#224).
- In a battle with **no** clock nobody is surrendered for thinking. Once a minute the server checks whether both games are still asking for messages, which a running game does every few seconds even while its player thinks: `[BATTLE] no-clock check: both still here (…'s game asked for messages Ns ago, …'s game asked for messages Ns ago), leaving battle … alone`. Seeing this line repeat for one battle is normal; seeing it repeat for hours means somebody is sitting in a match they never finished. **Each `N` is how long ago that game last asked, sampled once a minute** — so far the only look at the game's requests during battle turns, so a large one is worth noting.
- A no-clock player whose game has been silent for more than five minutes is surrendered, so a crash is noticed within about five to six minutes (#224): `[BATTLE] no-clock check: … has gone (…), so … surrenders and … wins (battle …)`. A Steam Deck put to sleep for that long counts as gone too. If both games have gone, `both games have gone (…), so battle … is cleared with no result`.
- `[BATTLE] turn deadline: session(s) gone for battle …, sweeping registry` means a deadline or check found a player's session already deleted, and removed the battle without telling anyone. Since #224 every way a session ends finishes its battle first, so this is a rare safety net; seeing it means some path deleted a session mid-battle without finishing the battle.
- Thirty seconds after any battle finalizes it's **force-removed** whether or not clients sent `/exit`.

**Healthy end-of-battle sequence.** `[BATTLE] endgame: winner=…` → `[BATTLE] endgame: DB writes complete for battle …`, and the battle leaves the registry within 30 s. If you see endgame start but never "DB writes complete," a DB write is failing (check `[BATTLE] endgame DB persistence failed`).

**How the battle ended.** The first of those lines finishes with `ended by:` and one of: `last unit`; `surrender`; `left the battle`; `turn deadline`; `game went quiet` (the no-clock check); `session ended` (the session timed out, or the player signed in again or signed out) (#408). A game closed mid-battle sends a surrender, a leave and a sign-out without waiting between them, so the same act can show as `surrender`, `left the battle` or `session ended`.

### A battle never starts — a matched player's game never reports ready

**Symptom.** Two players are matched and the battle never reaches unit placement. Reported as a freeze while a battle loads (Banner-Saga-Factions/BSF-Client#87, Banner-Saga-Factions/BSF-Client#56).

**Grep.** `[BATTLE-LOAD]`, then the battle id.

**The lines.**
- `[BATTLE-LOAD] … ready Ns after the match (battle …)`: that player's game has brought up the battle screen and told the server so. One line per player.
- `[BATTLE-LOAD] … has not reported ready 30s after the match; their game asked for messages Ns ago (battle …)`: written 30 and again 90 seconds after the match, for each player who is still not ready.

**Reading them.**
- **A 30-second warning followed by that player's ready line is a slow load, not a fault.** Measured on 2026-11-14 (two copies of the shipped game on one PC, local server): both games were warned at 30 seconds and both reported ready at 76. One game per PC has not been measured.
- **At 30 seconds a large "asked for messages" number is normal.** In that run both games had last asked 28 seconds before the warning, and an earlier run measured 24.5 seconds between requests on the loading screen ([Why "online" is not "signed in"](#why-online-is-not-signed-in)). That gap is why the first check is no earlier than 30.
- **At 90 seconds the number is the useful one.** Close to 90 means the game has asked for nothing since about the time of the match. A small number means the game is still asking, so it is running and has not brought up the battle. No real freeze has been logged yet, so this reading is a prediction.
- **These are log lines only.** Nothing is sent to a player and no battle is ended by them. The server sets no deadline before the first turn.

*Technical:* `markReady`, `startLoadChecks`, `clearLoadChecks`, `LOAD_CHECK_SECONDS` and `BattleEndReason` in `src/services/battle/Battle.ts`; tests in `src/services/battle/Battle.loadCheck.test.ts`. The game sends `/battle/ready` from `BattleStateInit`, when `ScenePage` calls `setReady`, before unit placement. #408.

### Stuck matchmaking queue

**Symptom.** Two players click Find Match and never get paired, or one sits in the queue indefinitely.

**Grep.** `[QUEUE]` (enqueue + timeout) and `[MATCHMAKING]` (pairing).

**Root cause — usually power, not a bug.** On enqueue the server logs `[QUEUE] account=… power=N breakdown=[…]`. Matching requires both sides to fall inside a window that starts near-equal on power and widens with wait time; RANKED/TOURNEY also gate on Elo. If the two `power` values differ and never converge inside the window, no match is made. A short `party_ids_json` or an unresolved unit id (which understates `power`) is the most common real cause — see [`FAQ.md` → Matchmaking](FAQ.md#matchmaking) for the full explanation, and `bsf-client/docs/data-model.md` §5 "Your account and roster" ([local](../../bsf-client/docs/data-model.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/data-model.md)) for how the client models the same roster.

**What to check.**
1. Compare the two `[QUEUE] … power=…` lines — are the players actually the same power?
2. A 5-second pump re-tries matches; after 5 minutes an entry is dropped with `[QUEUE] Timed out player … after 5 min`. Seeing that means the window never overlapped.
3. `[QUEUE] Elo snapshot failed …` means a ranking read failed and the entry fell back to a default Elo — usually benign.

Matchmaking math lives in [`ARCHITECTURE.md`](ARCHITECTURE.md) (see *Queue Service*).

### A player stops getting updates (the held-open request gets stuck)

The client keeps one request open at a time and the server holds it — up to 5 seconds — until it has something to send; this held-open request is the **long-poll**.

**Symptom.** A client stops getting battle/lobby updates; its `/services/game` polls come back as `429` repeatedly.

**Grep.** `[GAME-POLL]` and `[GAME-KEEP-ALIVE]`.

**Healthy cycle.** `[GAME-POLL] START: … (will wait up to 5s)` → either `[GAME-POLL] ⚡ DATA ARRIVED …` (something was pushed) or `[GAME-KEEP-ALIVE] … refreshed after …ms` (the 5 s hold elapsed with nothing to send, client re-polls). One poll is in flight per session at a time.

**Root cause.** A poll sets a busy flag (`pollingActive`) while it holds the connection open; the next poll that arrives before the first finishes gets `[GAME-POLL] 429 for …: prior poll held …ms`. An occasional 429 is normal (a client double-polled). **Repeated** 429s for the same session mean that busy flag never got cleared — historically an error while packaging the outgoing data (a *serialization* failure) could leave it stuck on (perf audit finding #7, since wrapped in `try/finally`). If you see a session wedged on 429, it clears on the next push to that session, or when the session is evicted (30-min idle timeout).

**What to check.** Confirm the session is still alive (`[SESSION]` hasn't evicted it) and that something is actually being pushed to it (a matching `[BATTLE]`/`[MATCHMAKING]` event). No pushes + steady keep-alives = simply nothing to send, not a deadlock.

## Player numbers

The server counts what players do, so we can tell whether anything we try brings them back (#267). It keeps **one row of totals per hour, in UTC**, in the database table `activity_hourly`. That table is the record: the database carries over from one deploy to the next and is in the nightly backup. The hourly `[STATS]` line is a convenience copy. Only totals are stored, never who.

**To see the last week**, run the database inspection script with `--numbers`. That prints the player numbers and nothing else, so the output is safe to paste into an issue or onto Discord.

On the live server (its bash shell, in the folder holding `docker-compose.yml`):

```bash
docker compose cp deploy/inspect-db.mjs app:/tmp/
docker compose exec -T app node /tmp/inspect-db.mjs --numbers
```

On your own PC (PowerShell or bash, in the `bsf-server` folder):

```
node deploy/inspect-db.mjs --numbers data/bsf.db
```

**Do not share what the script prints without `--numbers`.** Without it, the script is a check for restored backups: it prints a list of every account, with its Steam or Discord id and username, first, and the numbers only after it. A mistyped switch, such as `--number`, prints how to run the script and stops, so a typo cannot print the accounts by accident (#283).

It covers the last 7 days the file holds — counted back from its newest hour, so an old backup shows its own final week — and ends with the five hours of the day with the highest average peak online.

| Number | What it counts |
|---|---|
| `hours` | Hours of that day the server recorded, which is roughly how long it was running. |
| `sign_ins` | Every successful sign-in, including a second one the same day. |
| `players` | Different people who signed in that UTC day. **The one to watch for "how many people played".** |
| `new_players` | Accounts signing in for the first time. |
| `returning_players` | Players whose previous sign-in was 14 or more days earlier. |
| `peak_online` | The most players online at once, checked once a minute. |
| `find_match` / `challenges` | Searches accepted into the queue: ones that named no opponent, and challenges that named one. |
| `matched` / `challenges_matched` | Of those, the searches that became a battle. |
| `timeouts` | Searches dropped after about five minutes with nobody found. |

**Before drawing conclusions:**

- **Days and hours are UTC**, not local time. A player counts toward the day they signed in, even if they play on past midnight.
- **Sign-ins jump after every deploy or restart.** A restart ends every session, so everyone still playing has to sign in again. `players` barely moves, because a second sign-in the same UTC day is not counted twice.
- **Nobody counts as returning for 13 days after this was first deployed.** Accounts that already existed were dated 24 hours before the deploy, and every account created since has a newer sign-in than that, so no 14-day gap can end sooner. That is deliberate: it never claims a comeback that did not happen.
- **A friend match counts twice**, once for each player, in both searches and matches — so `matched` divided by `find_match`, and `challenges_matched` divided by `challenges`, are true rates.
- **Compare whole days, not single hours.** A search started at 13:59 and matched at 14:01 is started in one hour and matched in the next, so one hour can show more matches than searches.
- **These are searches, not people.** Cancelling and searching again is two searches.
- **Searches minus matches minus timeouts** is everything else: searches cancelled, abandoned by signing out or signing in again, lost when the server restarted, or still waiting.

### What players see in chat

Players already in the game get the numbers too, as lines in the game's chat (#337). That matters because with few players, a match needs two people online at the same time:

- **The player signing in** gets `3 players online. Busiest hours: 19:00 to 22:00 UTC.`
- **Everyone else online, including players in a battle,** gets `3 players online now.` It appears under the game's own "<name> has logged in" line, which the game writes by itself.

The rules:

- **Online** means the player's game has asked for messages within the last minute, as [explained below](#why-online-is-not-signed-in). The count includes the player signing in.
- **Busiest hours** are the hours of the day, in UTC, with the most days in the past four weeks on which two or more players were online together. One player alone cannot get a match, so an hour with one player does not count. The line names at most three hours and joins neighbouring hours into ranges. With less history it uses what there is. With none, the busy-hours part is left out.
- **At most one line a minute goes to everyone else**, so a restart, when everyone signs back in at once, does not flood the chat. A line held back is dropped, not sent later. A sign-in with nobody else online does not use up the minute, and a game that stopped asking for messages more than a minute ago does not count as somebody online, even before its session is cleared away. The player signing in always gets their own line.
- **Numbers only, never a name.**
- **A line that arrives while a chat panel is open plays the game's chat sound,** as any chat message does. One that arrived before the panel opened, such as the sign-in line, is shown silently once it opens, and so is any line shown again.
- **Old lines come back.** The game keeps the last 100 lines of global chat and shows them again each time a chat panel opens, so an old count can appear beside a newer one.

Measured on 2026-10-14, in the shipped game with two players in one window: a line sent at sign-in, before the chat panel has opened, is shown once it opens, and long lines wrap rather than being cut off.

*Technical:* `getBusyHourDays` in `src/db/activity.ts`; the wording, the busy-hours choice and the once-a-minute limit in `src/services/playerNumbers.ts`; sent by `sendPlayerNumbers` in `src/services/auth/auth.ts` from every sign-in, as a `tbs.srv.chat.ChatMsg` to room `global` from `[server]`.

### Why "online" is not "signed in"

A player counts as online only while their own game keeps asking the server for messages: its last request (`lastPollAt`) must be no more than a minute old. Messages the server **sends** do not count, including the Find Match queue updates it sends to every player not in a battle. Until #246 the session clean-up did count them, so a crashed game stayed signed in for as long as other people kept searching. Counted from the game's own requests, a crashed game stops counting as online a minute after its last request, and its session is cleared 30 to 35 minutes after it (#246). Both battle checks, with a clock and without, read the same time (#224).

**Measured once, on 2026-09-17 UTC** (the shipped game, two players in one window, against a local server). The longest time between one game's requests was **24.5 seconds, on the battle loading screen**, and a minimised window kept asking every 6 seconds or so — so the one-minute window has room to spare, while a 20-second one could count players as offline while a battle loads. The same run ended the game process two minutes before the hour was up: the finished hour's `[STATS]` line showed both players, and the next hour's `peak_online` was **0**, although neither session had been cleared. Turns were not measured, because the battle stuck at its opening screen (the sound-library hang tracked in Banner-Saga-Factions/BSF-Client#7).

*Technical:* table `activity_hourly` and column `accounts.last_sign_in_at` (migration `005`); SQL in `src/db/activity.ts`; the recorders, the hourly `[STATS]` line and the once-a-minute sampler in `src/services/activityStats.ts` (started from `src/index.ts`); `Session.lastPollAt`, `ONLINE_WINDOW_MS` and `countOnlinePlayers` in `src/services/auth/auth.ts`, refreshed only in `src/services/game.ts`; reader `deploy/inspect-db.mjs` (`--numbers`), tested by `test/deploy/inspect-db.test.ts`.

## Metrics & alerts (future)

Not built yet, apart from the hourly [Player numbers](#player-numbers) above, which nothing alerts on. When added, this section should cover request-rate / error-rate / event-loop-lag metrics, heap-usage alerting (the orphan-battle leak above is a memory-growth signal), and queue-depth / active-battle gauges. Two pending features will feed it:

- **#30 (battle event log)** — a structured JSONL event stream that a metrics sink can tail.
- **M5 (system messages + admin)** — an admin surface whose operations should be logged/audited here.

Until then, memory pressure is the signal that matters most on the 1 GB box; the [perf audit](audits/2026-05-11-perf-audit.md) is the reference for what leaks and why.

---

See also: [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`error-handling.md`](error-handling.md) · [`FAQ.md`](FAQ.md) · [the changelog archive](changelog-archive/CHANGELOG-2026-H1.md) (the May 2026 entries, released as 0.5.0).
