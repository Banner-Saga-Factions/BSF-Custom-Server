# Development Guide

## Local Setup

### Prerequisites
- Node.js 24+ ([Download](https://nodejs.org/))
- Yarn or npm
- Banner Saga Factions game (Steam)
- Fiddler Classic (optional, for protocol debugging)

### Installation

```powershell
# Clone repository
git clone https://github.com/Banner-Saga-Factions/BSF-Custom-Server.git
cd BSF-Custom-Server

# Install dependencies
yarn install
# or
npm install

# Create and fill .env file (REQUIRED — server throws at startup without JWT_SECRET)
Copy-Item .env.example .env
```

### Database Setup

No setup needed. The server uses **SQLite** via Node's built-in `node:sqlite` module. On first startup, `src/db/connection.ts` automatically creates `data/bsf.db` and all tables.

Fill in `DB_PATH` (optional — defaults to `./data/bsf.db`) and `JWT_SECRET` in `.env`.

### Run Server

```powershell
# Compile then start (recommended)
yarn build
.\start-server.bat

# Development mode (auto-restart on file changes, no .env preflight)
yarn dev
```

Server runs on `http://localhost:8082`

---

## Testing

### Automated Tests

The test suite uses [vitest](https://vitest.dev/) + supertest. All tests mock the DB layer — no database connection needed.

```powershell
yarn test           # Run all tests once
yarn test:watch     # Watch mode — re-runs on save
yarn test:coverage  # Tests + HTML coverage report in coverage/
yarn test:ci        # Verbose output + coverage (used in CI)
```

**Test layout:**

| File | What it tests |
|------|--------------|
| `src/const.test.ts` | Protocol string constants |
| `src/db/account.test.ts` | `parseRow()` JSON parsing |
| `src/services/auth/auth.test.ts` | Session shape, sessionHandler CRUD, `getInitialData()` |
| `src/services/queue.test.ts` | Matchmaking pairing logic |
| `src/services/battle/Battle.test.ts` | Constructor, aliveUnits, `setReliableMessageData()` |
| `test/routes/auth.test.ts` | Login, logout, session middleware |
| `test/routes/account.test.ts` | Account info and colour unlocks, tutorial completion, the removed roster address |
| `test/routes/saved-parties.test.ts` | Saving, listing and deleting named parties, against a real in-memory database |
| `test/routes/queue.test.ts` | Queue join, duplicate guard, vs_type validation |
| `test/routes/battle.test.ts` | Kill recording, endgame winner, exit flow |

Coverage thresholds (enforced): 70% lines, 70% functions, 60% branches.

### When a test worker crashes

On Windows, a test run sometimes ends with **"Worker exited unexpectedly"** and no failed test ([#358](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/358)). Vitest runs each test file in its own helper process (a *worker*); one of them died, so the tests it hadn't finished are missing from the count. Retry once. Before you retry, read the `FAIL` lines: a test that ran out of time is a real failure, not this crash.

**What we know (measured 2026-11-06, Node 24.15, Windows 11, 20 runs per case).**

- **Node itself stops the worker.** It exits with Windows code `0xC0000409` and prints nothing of its own. It does not exit through JavaScript, and it is not Node running out of memory, which exits with 134 instead. Windows keeps no crash record of it.
- **Most crashes come from the JavaScript engine's optimising compilers.** These are the parts that turn busy code into machine code while the tests run: Maglev and Turbofan. Since #358 they are switched off for the test workers (`execArgv` in `vitest.config.ts`).
- **The database library (`node:sqlite`) was not the cause,** though the settings file used to say so. The crashing files all use a stand-in database, and the files that open a real one never crashed.
- **It has not been seen on Linux.** The last 60 runs of the automatic checks on GitHub (CI), on Node 24, all passed.
- **A rarer crash remains.** It cut short 3 full runs out of 40 with the two compilers off, and 1 in 20 with `--jitless`, which makes no machine code at all. It hits small route files before their first test finishes. Its cause is unknown ([#400](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/400)).

| Case | permanent-no alone | battle alone | roster alone | Whole suite |
|---|---|---|---|---|
| Before (no change) | 7 | 2 | 2 | 7 |
| Maglev off | 0 | 0 | 0 | 10 of 40 |
| Maglev and Turbofan off (**what we use**) | 0 | 0 | 0 | 3 of 40 |
| No machine code at all (`--jitless`) | 0 | | | 1 |

Crashed runs out of 20 unless marked. The file names are `test/protocol/permanent-no.test.ts`, `test/routes/battle.test.ts` and `test/routes/roster.test.ts`. The whole-suite runs after "Before" were made with `-Diagnose` (below), except the first 20 of "Maglev off"; the "Before" runs were not. None of the single-file runs in the table used it.

**Ruled out** (permanent-no alone, crashes in 20): replacing the console with functions that discard every message (4), one test server per file instead of one per request (7), and running each file in a fresh sandbox inside the worker (the `vmForks` pool, 8). Running files as threads of one process (the `threads` pool) is worse: it crashed 5 of 8 runs, and each time it took the whole run down with it. With the two compilers off it cannot run at all, because Node refuses those settings in threads.

**To measure it again**, run `scripts/repeat-test.ps1` from `bsf-server` in `powershell.exe`. It repeats a run, keeps every run's output in `logs/`, and prints only a tally of crashed, failed, clean and did-not-run. With `-Diagnose`, it also records each worker's exit code through `scripts/worker-exit-probe.cjs`, because vitest's own message leaves the code out.

```powershell
powershell.exe -ExecutionPolicy Bypass -File scripts\repeat-test.ps1 -Label battle -Files test/routes/battle.test.ts
powershell.exe -ExecutionPolicy Bypass -File scripts\repeat-test.ps1 -Label full -Diagnose -VitestArgs --reporter=verbose
```

To measure the "Before" case, save these two lines as `logs/before.config.mjs` and add `-VitestArgs --config=logs/before.config.mjs`. Use a `.mjs` name: a `.ts` file left in `logs/` breaks `yarn build` ([#401](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/401)).

```js
import base from "../vitest.config.ts";
export default { ...base, test: { ...base.test, execArgv: [] } };
```

*Technical:* the verbose reporter names each finished test, so comparing a crashed run's per-file counts with a clean run's shows which file the dead worker was in.

### Tests that make their own git repository

Two tests of the pull-request check scripts build a small git repository in the temp folder and commit to it. A plain `git commit` here first runs the commit hook (a step git runs before every commit), which builds the server and runs every test. In a worktree (a second checkout folder), git hands that hook two settings, `GIT_DIR` and `GIT_INDEX_FILE`, holding full paths to the real repository. A test that passes them on to its own `git` commands commits into the real branch instead of the throwaway one. In a main checkout git passes only `GIT_INDEX_FILE`, as a relative path, which is why this stayed hidden.

The #347 review found it on 2026-12-04 by running those tests with a worktree's settings: the branch gained stray commits. `test/scripts/throwawayRepo.ts` now gives such tests an environment with every `GIT_*` setting left out, turns commit signing and hooks off, and stops the test with git's own message if a setup command fails. Use it for any new test of this kind.

### Manual Testing

> **Path note for contributors:** Commands in this section use `$env:USERPROFILE\Code\BSF\bsf-server` as the server root. If you cloned elsewhere, replace that part with your actual path (e.g. `C:\Users\yourname\projects\bsf-server`).

> **to add renown to accounts for testing**
   sqlite3 $env:USERPROFILE\Code\BSF\bsf-server\data\bsf.db "UPDATE accounts SET renown=1000 WHERE user_id='76561198354572136'; SELECT user_id, username,renown, roster_rows FROM accounts WHERE user_id='76561198354572136';"

   sqlite3 $env:USERPROFILE\Code\BSF\bsf-server\data\bsf.db "UPDATE accounts SET renown=100;"

To test the game against the custom server:
- Launch the game from the banner saga factions directory using the following commands. They start the original game from Steam.
- To start **our rebuilt game** instead, see `bsf-client/README.md` → "How to launch the rebuilt game" ([local](../../bsf-client/README.md#how-to-launch-the-rebuilt-game) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/README.md#how-to-launch-the-rebuilt-game)).

### Which screen a launch command lands on

Six of the game's launch options write the same single setting — `--run_mode`, `--kiosk`, `--beta`,
`--developer`, `--factions` and `--versus_start`. Each one overwrites it, nothing on screen says so,
and **whichever of the six comes last is the one that counts.** Where you arrive follows from that:

(One exception to "last one wins": `--run_mode` takes a name, and an unrecognised one — a misspelling,
or lower case — makes the game stop before it starts rather than fall back to anything. None of the
commands here use it.)

| Last run-mode option on the line | Where you land |
| --- | --- |
| `--factions` | the town |
| `--versus_start` | the match search, already queued — it **skips the town** |
| `--developer`, or none of the six | the main menu |

**One exception, in our rebuilt game from setup file 1.14.0 on:** started with no options at all, and none in a
`tbs_config.ini`, it goes to the **live** community server and lands in the town. With other options
but none of these six, it still stops at the main menu. The original game stops there both ways. (BSF-Client #135)

**The main menu is not a dead end.** Clicking the combat option there carries on to wherever the line
would have gone anyway — the town, or the match search if a match was asked for. So ending on
`--developer` costs one click, and buys developer mode: every unit class unlocked for hire and
promotion, and the debug console's on-screen button.

**`--versus_start` sets two things, and only one of them can be taken back.** It sets the run mode
*and* asks for a match, and that second half is never cleared afterwards. So a line with
`--versus_start` early and `--developer` last keeps **both** — developer privileges, and the match
search one click from the main menu. That is the combination a two-client developer test needs.
*(Measured in the running game on 2026-09-05: the main menu appeared, and one click on the combat option reached the match search.)*

Two more things before copying any line below. The game reads only `--flag` and `--flag value` —
never `--flag=value`, and never a bare `key=value`. And while it logs every word it is given, it
never says which ones it failed to recognise — those are simply skipped, so the command still runs,
just not as intended. That is how `--quickload`, which exists nowhere in the game, survived in seven
of the commands below for years.

*Technical: `GameMainAir.as:422-546` parses the six run-mode flags; `:724` sets `startInFactions` on
an exact `runMode == RunMode.FACTIONS` test; `ReadyState` enters `FactionsState` only when that is
true; `MainMenuPage.combatClickHandler` is the one click out. Complete flag table:
`bsf-client/docs/architecture.md` → "Boot sequence"
([local](../../bsf-client/docs/architecture.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/architecture.md)).*

### Single Client Test

```powershell
# Terminal 1: Start server
cd $env:USERPROFILE\Code\BSF\bsf-server
yarn dev

# Terminal 2: Launch game
cd "C:\Program Files (x86)\Steam\steamapps\common\The Banner Saga Factions\win32"

# Single player (localhost) — --developer is the last run-mode option, so this lands at the MAIN
# MENU with developer mode on. One click on the combat option reaches the town from there.
# See "Which screen a launch command lands on" above.
& '.\The Banner Saga Factions.exe' --server http://localhost:8082/ --debug --factions --developer --steam false --steam_id 123456 --username test

# 2-player match (localhost) — --versus_start is the last run-mode option, so this goes straight
# to the MATCH SEARCH and queues, skipping the town, and cancels --developer along the way: no
# developer privileges. --sound false is needed whenever two copies share one PC. This line does
# NOT turn on the server's pairing wait, so prefer launch-game-2p.ps1, which does
# (see § Two-Player Local Test below).
& '.\The Banner Saga Factions.exe' --server http://localhost:8082/ --debug --factions --developer --steam false --username test,Pieloaf --steam_id 123456,293850 --sound false --versus_start --versus_countdown 0

# Same, with a real Steam id for the second player. Also goes straight to the MATCH SEARCH;
# --developer is cancelled by the later --versus_start. A server with STEAM_WEB_API_KEY set
# refuses this one: see "Localhost 2-player match with long steamid" below.
& '.\The Banner Saga Factions.exe' --server http://localhost:8082/ --factions --developer --debug --steam false --username test,ElTaino --steam_id 123456,76561198354572136 --sound false --versus_start --versus_countdown 0

# Remote server — requires https:// prefix and --steam true (bare hostname or http:// will fail)
& '.\The Banner Saga Factions.exe' --server https://your.domain.here/ --steam true --factions
```


### Internet Multiplayer Testing

Use the `/internet-test` skill to open a Cloudflare tunnel, then paste one of these into Steam Launch Options.

In all four lines below `--versus_start` is the last run-mode option, so it cancels the `--developer`
before it and no launch here has developer privileges. The first three go straight to the match
search and queue, skipping the town. The fourth does not get that far — see the note under it. See
[Which screen a launch command lands on](#which-screen-a-launch-command-lands-on) above.

The three two-player lines pass `--sound false`, which two copies of the game sharing one PC need.
None of them turns on the server's pairing wait, so one half can still stick on the "found an
opponent" screen; `launch-game-2p.ps1` handles that too. See
[Two-Player Local Test](#two-player-local-test-same-machine).

#### Localhost 2-player match
```
--server http://localhost:8082/ --debug --factions --developer --steam false --username test,Pieloaf --steam_id 123456,293850 --sound false --versus_start --versus_countdown 0
```

#### Localhost 2-player match with long steamid
```
--server http://localhost:8082/ --debug --factions --developer --steam false --username Gandalf,Dumbeldore --steam_id 76561198354575555,76561198077635554 --sound false --versus_start --versus_countdown 0
```

**This works only on a server with no Steam key.** A number typed after `--steam_id` comes with no
real proof that you own it, so a server whose `.env` sets `STEAM_WEB_API_KEY` refuses any number in
the real Steam range: the shipped game shows "Login failed: Unauthorized" (#326) and our patched
game asks whether to sign in with Discord instead. To use this example
locally, put a `#` in front of that line in `.env` and restart the server. Small made-up numbers
such as `123456` are never checked and work either way.

#### CF tunnel — 2-player match (replace URL with tunnel URL from `/internet-test`)
```
--server https://<tunnel-url>/ --debug --factions --developer --steam false --username test,Pieloaf --steam_id 123456,293850 --sound false --versus_start --versus_countdown 0
```

#### CF tunnel — single player (needs a player id adding, see below)
```
--server https://<tunnel-url>/ --debug --factions --developer --steam false --versus_start --versus_countdown 0
```

> **This one passes no player identity, so it never gets past signing in** — Steam is off and, unlike
> the three lines above, there is no `--steam_id`. Add `--steam_id 123456` (any number from 1 to 2147483647) and it behaves
> like the others.

To connect to the production GCP server instead of a tunnel, see [Deployment.md](Deployment.md) → Connecting Game Clients.

#### The test machine

`launch-game-test-server.ps1` plays against the standing test machine rather than a tunnel. The machine's address changes every time it restarts, so the script looks it up first (from `deploy-targets.local.psd1`, the same settings the deploy scripts use), checks that it answers, and then starts one of three runs:

```powershell
.\launch-game-test-server.ps1 -Mode TwoPlayer   # two players side by side, queued against each other
.\launch-game-test-server.ps1 -Mode Queue       # one player queued; the opponent joins from another machine
.\launch-game-test-server.ps1 -Mode VsAI        # our recompiled game at camp; press Ctrl+Shift+A for a practice battle
```

The test machine runs in production mode, so it cannot hold pairing for ten seconds the way a local server can. Expect to relaunch a two-player run now and then, when one half sticks on the "found an opponent" screen. If the address does not answer, the likely cause is the machine's firewall: it admits only the addresses it was given, and yours may have changed.

---

### Two-Player Local Test (Same Machine)

> **Use the launch script, not just the flags.** Two copies of the game in one window hit two
> separate faults, and `launch-game-2p.ps1` works around both. With those workarounds, five launches
> in a row started a battle on 2026-09-18. Without them, five launches in a row on 2026-09-16 started
> none.

**The two faults, and what the script does about each.**

1. **The half with sound never finished loading the battle.** Loading the 22 MB battle music, the
   call into the sound engine runs out of memory and fails in a way the game does not expect, so that
   half never finishes loading and never tells the server it is ready. The script passes
   `--sound false`, which silences **both** halves and skips that load altogether. Three of the five
   failing launches ended this way. Tracked as
   [BSF-Client#49](https://github.com/Banner-Saga-Factions/BSF-Client/issues/49).
2. **A half could sit on the "found an opponent" screen for ever.** That screen starts its countdown
   only if it has finished drawing at the moment the match arrives, and `--versus_start` makes both
   halves start searching the instant the game opens — so sometimes the match wins that race. The
   script asks the server to wait ten seconds before pairing anyone (`/debug/match-delay`, in
   *Debug Routes* below) and clears that again when the game closes. The other two failing launches
   ended this way. Tracked as
   [BSF-Client#50](https://github.com/Banner-Saga-Factions/BSF-Client/issues/50).

`--versus_start --versus_countdown 0` stay, because together they skip the town and drop you straight
into the match search with no countdown to sit through. They do **not** prevent either fault: all five
failing launches passed them. Two players on separate machines have not been seen to hit either one.

**A hand-typed launch is not the same test.** The command lines in this file pass `--sound false`, so
they avoid the first fault — but only the script turns on the pairing wait, so the second one can
still catch them. For a two-player test you want to trust, use the script. The copy in
`data/client-README.txt` stays a hand-typed line on purpose: it is for players who do not have this
repo, and it tells them to relaunch if a half sticks.

Both faults are in the game and need it rebuilt to fix properly, which is why they are worked around
from the outside here. See [BSF-Client#7](https://github.com/Banner-Saga-Factions/BSF-Client/issues/7)
for the investigation, including why the 15-second patch drafted there was not applied.

*Technical.* Stall 1: `FmodSoundDriver.loadFSB` throws `Error #3503` out of
`FmodFsbResource.internalOnLoadComplete`; `Resource.onLoadComplete` has no `try`/`catch`, so `loaded`
is never set, `GamePage.monitor` never empties and `ScenePage.doInitReady` never reaches `setReady()`.
`--sound false` sets `GameOptions.soundEnabled`, which makes `FmodSoundSystem.init` fall through to
`NullSoundDriver` for every view — look for `FmodSoundSystemConfigDef.init creating NullSoundDriver`
in both client logs, and for no `FmodSoundDriver.loadFSB` line at all. Stall 2: the countdown starts
only in `GuiVersus.setOpponent`, whose sole caller is `VersusPage.fsmCurrentHandler`, which returns
early while `fullScreenMc` is still null; `handleLoaded` never calls it. Server side, the wait is
`setDebugMatchDelay` in `src/services/queue.ts`, applied in `findBestMatch`.

**Option A — use the launch script (recommended)**:

```powershell
# Terminal 1: Start server
cd $env:USERPROFILE\Code\BSF\bsf-server ; .\start-server.bat
```

```powershell
# Terminal 2: Launch 2-player game (6 units per side)
cd $env:USERPROFILE\Code\BSF\bsf-server ; .\launch-game-2p.ps1

# 1 unit per player (quick battle)
cd $env:USERPROFILE\Code\BSF\bsf-server ; .\launch-game-2p-quickbattle.ps1
```

**Option B — headless API smoke test** (no game client needed):
```powershell
cd $env:USERPROFILE\Code\BSF\bsf-server ; .\test-2p-match.bat
```

Expected output (passing):
```
[1/6] Checking server is reachable on port 8082...
[OK]   Server is up.
[2/6] Login Player 1 (test / steam_id=123456)...
[OK]   P1 session_key = <hex>
[3/6] Login Player 2 (Pieloaf / steam_id=293850)...
[OK]   P2 session_key = <hex>
[4/6] Queueing Player 1 for QUICK match...
[OK]   Player 1 queued.
[4/6] Queueing Player 2 (triggers matchmaking)...
[OK]   Player 2 queued. Matchmaking should have fired.
[5/6] Polling Player 1 for BATTLE_CREATE_DATA...
[OK]   Battle created! battle_id = <hex>
[6/6] Polling Player 2 for BATTLE_CREATE_DATA...
[OK]   Player 2 confirmed same battle_id = <hex>

RESULT: PASS — Battle <hex> created successfully
```

If step 5 shows `[FAIL] No BATTLE_CREATE_DATA received`, the most common cause is a power-level mismatch: both accounts must have the same total `(RANK-1)` sum across their party units. Check the server console for `[MATCHMAKING]` lines.

**Option C — manual launch**:
```powershell
# Terminal 1: Start server
cd $env:USERPROFILE\Code\BSF\bsf-server ; yarn build ; .\start-server.bat

# Terminal 2: Launch both clients
cd "C:\Program Files (x86)\Steam\steamapps\common\The Banner Saga Factions\win32"

# --versus_start is the last run-mode option, so this goes straight to the MATCH SEARCH and queues,
# skipping the town, and cancels --developer. These are the same FLAGS launch-game-2p.ps1 passes, but
# not the same test: the script also switches on the server's pairing wait, which nothing typed here
# can do, so this launch is still open to a half sticking on the "found an opponent" screen (Option A
# above does both). The single-client lines earlier in this file use --steam false --steam_id
# instead, which involves Steam not at all.
# Previously written `--steam --steam_id 123456,293850 true`, which switched Steam OFF and threw both
# player ids away: --steam takes the very next word as its value, so it swallowed --steam_id.
& '.\The Banner Saga Factions.exe' --server http://localhost:8082/ --username test,Pieloaf --factions --developer --debug --steam true --steam_id 123456,293850 --sound false --versus_start --versus_countdown 0
```
**Expected Flow**:
1. Two game clients launch in same window
2. Both login (left: test, right: Pieloaf)
3. Both enter queue
4. Immediate match (type + power bracket)
5. BattleCreateData sent to both
6. Battle scene loads with 6 units visible per player
7. ✅ Both players can move and fight
8. ✅ Post-match: renown awarded, result written to the SQLite `battle` table

---

### Release-Zip Smoke Test

Validates the end-user distribution path documented in
[Client Distribution → Creating the GitHub Release Zip](#creating-the-github-release-zip).
Run this after cutting a new client zip (`BSF-Client-Stock.zip`) to confirm the
artifact actually launches against a fresh server.

```powershell
# Terminal 1: Start server
cd $env:USERPROFILE\Code\BSF\bsf-server
yarn build ; .\start-server.bat       # Windows; use ./start-server.sh on macOS/Linux
```

**Single player from the extracted zip** (Steam must be running; with it closed the game stops with a Steam error):

```powershell
cd <extracted-zip-folder>
# --developer is the last run-mode option: lands at the MAIN MENU with developer mode on, and one
# click on the combat option reaches the town.
"The Banner Saga Factions.exe" --steam true --steam_id 123456 --server http://localhost:8082/ --factions --developer
```

Replace `123456` with any unique number from 1 to 2147483647 (this is the player ID). Replace
`localhost:8082` with the server address if testing against a remote host.

**Two-player from the extracted zip** (same machine):

```powershell
# Goes straight to the MATCH SEARCH and queues, skipping the town; --versus_start cancels --developer.
"The Banner Saga Factions.exe" --steam true --steam_id 123456,293850 --server http://localhost:8082/ --factions --developer --username test,Pieloaf --sound false --versus_start --versus_countdown 0
```

**Expected flow**:
1. Game launches without an Adobe AIR install prompt (runtime is bundled)
2. Login completes against the local server
3. Both players enter the queue and match straight away
4. Battle scene loads with 6 units per side

Step 3 pairs straight away only on a server with no pairing wait set. A two-player launch script
that was interrupted leaves one behind, in which case this takes ten to fifteen seconds instead —
clear it first with the "Back to normal" command in
[`/debug/match-delay`](#debugmatch-delay--wait-before-pairing-anyone). Step 4 can also leave one
half on the "found an opponent" screen, because this is a hand-typed launch: see
[Two-Player Local Test](#two-player-local-test-same-machine).

If login fails with "Connection refused", the server isn't reachable from the
extracted folder's working directory — confirm port 8082 is free
(`netstat -ano | findstr :8082`) and that any firewall prompt was accepted.

---

## Debug Tips

### View Server Logs

The server logs important events with prefixes:

```
[BATTLE] User 123456: party has 6 unit IDs, roster has 7 units, filtered to 6 units
[MATCHMAKING] Checking power level...
[MATCHMAKING] Found opponent, creating battle...
[MATCHMAKING] Battle created between 123456 and 293850
```

**To increase verbosity**:
- Add `console.log()` statements in specific endpoints
- Restart server with `yarn dev`

### Debug Routes

Four debug-only HTTP routes are exposed at `/debug/*`. All are gated by the `NODE_ENV !== "production"` guard in `src/app.ts -> the debug-router block`, so they return 404 on the production GCP server and are reachable only when running locally (`yarn dev` or `start-server.bat`).

All examples below use `Invoke-RestMethod` because PowerShell mangles `curl -d '{\"key\": "value"}'` — the backslash-escapes are bash-only and reach the server literally.

#### `/debug/party-limit` — temporarily cap roster size

Trims every party served to the client to the first N units. Useful when reproducing single-unit or small-party bugs without editing `data/acc.json`. Pass `null` (or omit `limit`) to clear the cap.

```powershell
# Cap parties to 1 unit
Invoke-RestMethod -Uri http://localhost:8082/debug/party-limit -Method Post -ContentType "application/json" -Body '{"limit": 1}'

# Clear the cap (back to normal 6 units)
Invoke-RestMethod -Uri http://localhost:8082/debug/party-limit -Method Post -ContentType "application/json" -Body '{"limit": null}'
```

Setter: `setDebugPartyLimit()` in `src/services/battle/Battle.ts`.

#### `/debug/match-delay` — wait before pairing anyone

Keeps every new match search out of matchmaking until it is at least this many milliseconds old.
Pass `0`, or leave `ms` out, to go back to pairing two players as soon as they fit. `ms` must be a
plain number — quoting it (`"10000"`) reads as "not a number" and switches the wait **off**.

**The real wait is a little longer than you ask for.** A search that is still too young is skipped,
and the server only looks again on its five-second sweep, so a ten-second wait pairs people after
ten to fifteen seconds. Anything above one minute is capped to one minute: a search nobody is paired
with inside five minutes is dropped and counted as a genuine "nobody was found" timeout in the
player numbers, and a longer wait would manufacture those wholesale.

It exists for the two-player local test. Both halves of that launch start searching the moment the
game opens, and the game's "found an opponent" screen starts its countdown only if it has finished
drawing when the match arrives — so pairing them at once sometimes leaves one of them stuck there
for ever. `launch-game-2p.ps1` sets ten seconds before the game starts and clears it when the game
closes. See [Two-Player Local Test](#two-player-local-test-same-machine).

```powershell
# Wait 10 seconds before pairing anyone
Invoke-RestMethod -Uri http://localhost:8082/debug/match-delay -Method Post -ContentType "application/json" -Body '{"ms": 10000}'

# Back to normal
Invoke-RestMethod -Uri http://localhost:8082/debug/match-delay -Method Post -ContentType "application/json" -Body '{}'
```

It holds everybody, including two people who named each other in a friend lobby: a wait a developer
switched on should not have exceptions. A held search goes on widening its power and rating brackets
while it waits, and nothing needs undoing afterwards — those are worked out from how long the search
has been running, not stepped forward on each pass.

Setter: `setDebugMatchDelay()` in `src/services/queue.ts`, read by `findBestMatch`. It has no effect
when the matchmaker is rolled back with `BSF_MATCHMAKER_LEGACY=true`, and says so in the server log if
you set one anyway.

#### `/debug/fast-timer` — shrink per-turn timer to 15s

Shortens each player's turn to a flat 15s instead of the length they asked for. Defaults to ON in dev / OFF in production. Useful when testing the stall-surrender path or just running iterations faster.

**It deliberately leaves a request for _no_ clock alone.** A player who chose "Zero" in the friend lobby still gets no clock here, because this switch is on by default on every developer machine — including in the test run — and rewriting a zero to 15s would make issue #213 impossible to reproduce or test locally.

```powershell
# Turn fast timer ON (15s per turn, except for players who asked for no clock)
Invoke-RestMethod -Uri http://localhost:8082/debug/fast-timer -Method Post -ContentType "application/json" -Body '{"enabled": true}'

# Turn fast timer OFF (each player gets the length they asked for)
Invoke-RestMethod -Uri http://localhost:8082/debug/fast-timer -Method Post -ContentType "application/json" -Body '{"enabled": false}'
```

Setter: `setDebugFastTimer()` in `src/services/battle/Battle.ts`; the flag is read by `resolveTurnTimer()` in the same file when building `BattlePartyData.timer`.

#### `/debug/renown` — add or subtract renown for a session

Adjusts a logged-in player's renown by `amount` (positive or negative). Identify the player by either `session_key` (preferred — exact match) or `account_id` (32-bit). The session must already be active — the route returns 404 if the player isn't currently logged in.

```powershell
# Add 100 renown to the player whose session_key is shown in the login response
Invoke-RestMethod -Uri http://localhost:8082/debug/renown -Method Post -ContentType "application/json" -Body '{"session_key": "abcdef0123456789abcdef0123456789", "amount": 100}'

# Subtract 50 renown from account_id 123456 (the 32-bit BSF id, not the raw Steam id)
Invoke-RestMethod -Uri http://localhost:8082/debug/renown -Method Post -ContentType "application/json" -Body '{"account_id": 123456, "amount": -50}'
```

The response is `{"renown": <new total>}`. The new total is written to the DB and reflected in `session.accountData.renown` immediately. It also sends the player a `RenownMsg` with the new balance, so the running game's renown counter changes straight away.

### Capture Network Traffic

Use Fiddler Classic to monitor game ↔ server communication:

1. **Install Fiddler Classic**: [Download](https://www.telerik.com/fiddler/fiddler-classic)
2. **Configure game**: Add `--fiddler` or just run Fiddler before game
3. **View captured data**:
   - Right-click request → "Inspectors" tab
   - Switch to "TextView" to see JSON payloads
   - Compare with `data/game_captures/extracted/raw/*.txt` — a fresh clone holds
     only one of these; unpack the rest from the download described under
     [Official Fiddler Captures](#official-fiddler-captures)

### Common Issues & Fixes

#### Issue: "Connection refused" 
```
Error: Cannot connect to http://localhost:8082
```
**Fix**: 
- Check server is running: `yarn dev` in Terminal 1
- Verify port 8082 is not in use: `netstat -ano | findstr :8082`

#### Issue: "Invalid steam ID"
```
Error: User 123456 not found in accounts.json
```
**Fix**:
- Verify `data/accounts.json` has the test accounts:
  ```powershell
  Get-Content data\accounts.json | ConvertFrom-Json | Select-Object username, user_id
  ```
- Expected output:
  ```
  username  user_id
  --------  -------
  test       123456
  Pieloaf    293850
  ```

#### Issue: "Battle starts but game crashes"
```
Error: Cannot read property 'id' of undefined
```
**Fix**:
- Entity DEF fields missing (protocol issue)
- Check Battle.ts line 85-90: `filteredDefs` should have all 6 units
- Verify `data/acc.json` has roster with units

#### Issue: "News of the Banner" popup every session

**Which game**: the original one. Many players still use it, and it is still offered as the `client-v1.0.1` zip. Our rebuilt game no longer asks for news or opens this window (#377), so it does not need the fix below.

**Symptom**: A "News of the Banner" modal appears on the main menu every time the game launches, even for returning players.

**Cause**: The popup is purely client-side — the server sends no data to trigger or suppress it. The game reads the `news_date` property from `global_0.sol` (a Flash Local Shared Object) and shows the popup if the property is missing or if its day-of-month is earlier than the last news article's day-of-month. `Date.date` in ActionScript returns 1–31 (day of month, not a full timestamp), so any stored date whose day component is 31 suppresses the popup permanently. A fresh install or any event that resets `global_0.sol` loses `news_date` and brings the popup back. What triggers the reset is not yet known.

**Multi-client note**: SOL files are keyed by Adobe AIR wrapper index, not by user (`GameConfig.as` — `new PrefBag("global_" + param6, ...)`). Single-client launch reads `global_0.sol` only. Dual-client launch (`--username a,b`) reads `global_0.sol` for the **left** window and `global_1.sol` for the **right** window — each window needs its own patch. (An earlier troubleshooting note here claimed `global_1.sol` was unrelated to the popup; that was based on single-client testing only and was wrong.)

**Fix**: Run `bsf-server/fix-news-popup.ps1` from a PowerShell window:

```powershell
.\fix-news-popup.ps1                       # auto: use bak if available, otherwise synthetic
.\fix-news-popup.ps1 -Mode bak             # require bak; error if missing
.\fix-news-popup.ps1 -Mode synthetic       # force a hard-coded 2040-01-31 date
.\fix-news-popup.ps1 -SolName global_1     # patch the second-instance SOL (dual-client right window)
```

Modes:
- **`bak`** — extracts the real `news_date` from `global_0.sol.bak` and copies it into `global_0.sol`. Preserves the last-seen-news date the client previously stored.
- **`synthetic`** — writes a hard-coded `news_date` of `2040-01-31`. Day-of-month is 31, which is the maximum any month can have, so the client's day-of-month comparison can never trigger the popup again. Use this on a clean install where no bak exists.
- **`auto`** (default) — picks `bak` if `global_0.sol.bak` is present, otherwise falls back to `synthetic`.

The script backs up the current `global_0.sol` to `global_0.sol.bak2` before writing, so any mistake is one `Copy-Item` away from being undone. See [`fix-news-popup.ps1`](../fix-news-popup.ps1) for the AMF3 byte-layout details and the length-header rewrite logic.

---

#### Issue: "Second player can't move"
```
Action sent but no response; units frozen
```
**Fix**:
- This is a **known UI modal issue** (not server bug)
- See [Known Issues](#known-issues) section below
- Debug: Check server logs for move endpoint being called

If you see nothing wrong on the server and no errors in network traffic it can be useful to check the client logs which, on Windows, are located in %AppData%/TheBannerSagaFactions\Local Store\logs with A-0.log.txt being the most recent session logs.

#### Issue: Tutorial appears every session despite `completed_tutorial = 1` in the DB

**Cause**: `AccountInfoTxn` builds the account-info object by running the client's `EntityDefVars.fromJson()` on **every** unit it receives — both the `purchasable_units` from `data/acc.json` *and* the player's saved roster from the DB. If `fromJson()` throws an `ArgumentError` on *any* unit, `AccountInfoTxn` silently catches it, the whole entity list fails to build, and `config.accountInfo` is left at its unset default (`completed_tutorial = false`). The tutorial then fires on every login no matter what the DB says — the client never gets far enough to read the DB value. Two distinct things make `fromJson()` throw, and both look identical from the server (no server log, DB value looks correct):

- **Unknown entity class** — the unit's `entityClass` is absent from the client's class registry (`character_classes.json.z`). Error text: `no such entity class: <name>`.
- **Unknown ability id** — the class *exists*, but an ability it references in `attacks`/`actives` is absent from the ability registry (`_ability_index.json.z`). Error text: `invalid/unknown ability id <name>`, thrown from `AbilityDefFactory.fetch()` via `EntityDef.setupClassAbilities()`.

**Diagnose**: Read the client log at `%APPDATA%\TheBannerSagaFactions\Local Store\logs\A-0.log.txt`. Bad units show as `EntityListDefVars Failed to load entity def: ArgumentError: ...`, followed by `AccountInfoAction fail: Error: Failed to load entity list. Errors: N`. The `ArgumentError` text identifies which of the two causes you have; `N` is how many units are affected.

**Fix**: Depends on the error.

- *Unknown entity class* — remove the offending unit or add its class to `character_classes.json.z`. The unit can be in `acc.json`'s `purchasable_units` **or** in the player's saved DB roster — check both.
- *Unknown ability id* — register the missing ability in `_ability_index.json.z` (and ship its def file), or repoint the class's `attacks`/`actives` back to an ability that already exists.

**Worked example (2026-06-05):** the `spearman` class's `attacks` had been repointed to a custom `abl_spear_str`, but that ability was never added to `_ability_index.json.z`. Two promoted spearmen sat in the test account's **DB roster** (not `acc.json`), so the log showed `invalid/unknown ability id abl_spear_str` twice and `Errors: 2`. Registering the ability in the manifest fixed it. Editing `acc.json` would have done nothing, because the bad units were in the roster.

**A brand-new account no longer plays the tutorial at all** (#230). It is created already marked as having done it, so there is nothing to skip — the three-step procedure that used to live here is no longer needed for a fresh dev account. To get the tutorial back for new accounts, set `SKIP_TUTORIAL=false` in `.env` and restart. To watch the tutorial without changing the server at all, launch the game with its own `--tutorial` flag, which plays it whatever the server says.

**Skipping it on an account that already exists** (created before #230, or one part-way through) still needs the manual route, because the value is only ever written when the row is created:
1. From within `bsf-server/`, run: `sqlite3 data/bsf.db "UPDATE accounts SET completed_tutorial = 1"`
2. Restart the server — `session.accountData` is cached in memory for the life of the session, so a running server will keep serving the old value.

Note this is a *repair*, not a skip: if the tutorial is firing on an account whose database row already says `1`, the `UPDATE` will change nothing and the cause is the account-info build failure diagnosed above, not the flag.

---

## Build & Compile

### TypeScript Compilation

```powershell
# Build to JavaScript (outputs to build/ directory)
yarn build

# Run compiled version
node build/index.js
```

### Production Build

```powershell
# Build with optimizations (requires docker)
docker build -t bsf-server:0.1.0 .
docker run -p 8082:8082 bsf-server:0.1.0
```

---

## Client Distribution (Phase 7)

### Game Client Notes

The Steam release ships the game as a **captive Adobe AIR runtime** bundle — the `Adobe AIR/` subfolder inside `win32/` contains the runtime. End users do not need to install Adobe AIR separately.

Steam location on Windows: `C:\Program Files (x86)\Steam\steamapps\common\The Banner Saga Factions\win32\`

### Creating the GitHub Release Zip

1. Copy the **whole install folder** — `assets\`, `gui\` and `win32\`, all three, laid out as Steam lays them out, inside one top folder named `BSF-Factions-2013` (the docs and the zip's README name that path). The 2026-10-15 stock zip was built and checked that way
2. Add a `README.txt` inside with launch instructions (see below)
3. Zip it with `tar.exe -a -c -f BSF-Client-Stock.zip BSF-Factions-2013` (built into Windows; 7-Zip is not needed). Add a `SHA256SUMS.txt` beside the zip
4. Upload as a **draft** release (`gh release create <tag> <files> --draft`), open the draft and check the zip's README text and the file hashes, then publish it. **A published release cannot be fixed:** its files can be neither replaced nor deleted (measured 2026-10-15: GitHub answered "Cannot delete asset from an immutable release"), so a wrong sentence in the README means a new tag and a second 800 MB upload — `client-v1.0` had to be replaced by `client-v1.0.1` that way. The release notes stay editable

**README.txt template**:
```
Banner Saga Factions — Community Server Client

Extract anywhere and run:
  "The Banner Saga Factions.exe" --steam true --steam_id <number from 1 to 2147483647> --server http://<server-url>/ --factions --developer

That takes you to the main menu. Click the combat option there to enter the town.

For local testing (server running on same machine):
  "The Banner Saga Factions.exe" --steam true --steam_id 123456 --server http://localhost:8082/ --factions --developer

Server repo: https://github.com/Banner-Saga-Factions/BSF-Custom-Server
```

The file that actually ships is [`data/client-README.txt`](../data/client-README.txt); the block above
is an abridged copy of it. Change the launch lines in both. ("Ships" here means it goes into the
client zip you assemble by hand, from this repository — it is not part of the server, which is why
it is on the server image's exclusion list.)

---

## Project Structure

```
BSF/
├── src/
│   ├── app.ts                            # Express app, session gate, error catch-all
│   ├── index.ts                          # Process handlers and listen()
│   ├── http/asyncRouter.ts               # Routers that cannot lose an async failure
│   ├── const.ts                          # Enums (ServerClasses, GameModes)
│   ├── services/
│   │   ├── auth/
│   │   │   ├── auth.ts                   # Session class & handler
│   │   │   └── discord.ts                # Discord sign-in (hand-off, #251)
│   │   ├── battle/
│   │   │   ├── Battle.ts                 # Main battle logic
│   │   │   ├── BattlePartyData.ts        # Type definitions
│   │   │   └── BattleTurnData.ts         # Turn data types
│   │   ├── queue.ts                      # Matchmaking logic
│   │   ├── game.ts                       # Long-polling data delivery
│   │   ├── chat.ts                       # Chat service
│   │   ├── account.ts                    # Account info endpoint
│   │   └── download.ts                   # Game client downloads
│   └── build/                            # Compiled JavaScript (generated)
├── data/
│   ├── accounts.json                     # Test user accounts
│   ├── acc.json                          # User roster/party data
│   ├── game_captures/                    # Protocol reference; the recordings
│   │                                     #   themselves are a separate download
│   ├── first.json                        # Initial data on login
│   ├── lboard.json                       # Leaderboard data
│   └── build-number                      # Server version
├── docs/
│   ├── Development.md                    # This file
│   ├── CHANGELOG.md                      # (moved to repo root)
│   ├── ARCHITECTURE.md                   # System design
│   ├── dataStructures.md                 # Wire-format data structures
│   ├── gameFlow.md                       # Battle lifecycle walkthrough
│   └── serverEndpoints.md                # HTTP API reference
├── package.json
├── tsconfig.json
├── Dockerfile
├── docker-compose.yml
└── README.md                             # Project overview + quick start
```

---

## Key Files to Know

### Battle Flow Files

| File | Purpose |
|------|---------|
| `src/services/battle/Battle.ts` | Main battle class, all endpoints |
| `src/services/queue.ts` | Matchmaking algorithm |
| `src/services/game.ts` | Long-polling delivery |

### Protocol/Data Files

| File | Purpose |
|------|---------|
| `docs/dataStructures.md` | Entity/party/turn data formats |
| `docs/gameFlow.md` | Battle lifecycle |
| `docs/serverEndpoints.md` | HTTP API routes |
| `data/game_captures/extracted/raw/*.txt` | Official protocol reference — one message ships with the repo, the rest come from the [recordings download](#official-fiddler-captures) |

### Test Data

| File | Purpose |
|------|---------|
| `data/accounts.json` | Test users (test, Pieloaf) |
| `data/acc.json` | Party roster with 6 starter units |

---

## Key Gotchas for New Developers

Consolidated into [`FAQ.md`](FAQ.md) (area-tagged: build, sessions, battle, persistence, client registry, …). Symptom-specific troubleshooting with full diagnostics stays above under [Common Issues & Fixes](#common-issues--fixes) — including the "News of the Banner" popup and the "tutorial every session" registry errors.

---

## Common Commands

> All commands below assume your terminal is already in `$env:USERPROFILE\Code\BSF\bsf-server`. Adjust that path to match your local clone.

```powershell
# Development
yarn dev                          # Start with auto-reload
yarn build                        # Compile TypeScript
yarn dev --verbose               # (Note: not implemented, use server logs)

# Automated tests
yarn test                         # Run full suite (no DB needed)
yarn test:watch                   # Watch mode during development
yarn test:coverage                # Tests + coverage report

# Manual / integration testing
# Launch game (see Manual Testing section above)

# Production
docker build -t bsf-server .
docker run -p 8082:8082 bsf-server
```

---

## Debugging Workflow

### Step 1: Identify Issue

```powershell
# Check server logs for errors
cd $env:USERPROFILE\Code\BSF\bsf-server ; yarn dev
# Look for [ERROR], [CRASH], or missing [BATTLE] logs
```

### Step 2: Add Logging

Edit the relevant file and add `console.log()`:

```typescript
// Example: src/services/queue.ts
const matchmaking = (item: QueueItem, challenger: Session) => {
    console.log(`[DEBUG] matchmaking called for user ${challenger.user_id}`);
    console.log(`[DEBUG] gameQueue length: ${gameQueue.length}`);
    console.log(`[DEBUG] Queue items:`, gameQueue);
    
    // ... rest of function
}
```

### Step 3: Restart & Test

```powershell
# Ctrl+C to stop server
# Ctrl+C again or type 'quit' if ts-node-dev hangs

# Restart
cd $env:USERPROFILE\Code\BSF\bsf-server ; yarn dev

# Run test scenario again
# (Two-player battle in Terminal 2)
```

### Step 4: Read Output

```
[DEBUG] matchmaking called for user 123456
[DEBUG] gameQueue length: 2
[DEBUG] Queue items: [
  { account_id: 123456, type: 'QUICK', power: 5 },
  { account_id: 293850, type: 'QUICK', power: 5 }
]
[MATCHMAKING] Found opponent...
```

### Step 5: Fix & Commit

Once fixed:
```powershell
git add src/services/queue.ts
git commit -m 'Fix [plain-English description of what changed and why]'
git push origin <your-branch-name>
```

---

## Testing Checklist

### Local 2-Player Battle

- [ ] **Login Phase**
  - [ ] Both players login successfully
  - [ ] Sessions created with unique session_keys
  - [ ] Display names shown (test, Pieloaf)

- [ ] **Queue Phase**
  - [ ] Both join QUICK queue
  - [ ] Server finds the match (first-come-first-served) — straight away normally, or after ten to
        fifteen seconds if a pairing wait is set, which the two-player launch scripts do on purpose
        (see [`/debug/match-delay`](#debugmatch-delay--wait-before-pairing-anyone))
  - [ ] Both removed from queue

- [ ] **Battle Initialization**
  - [ ] BattleCreateData sent to both via /game long-polling
  - [ ] No client crash (protocol aligned)
  - [ ] Battle scene loads ("greathall")

- [ ] **Battle UI**
  - [ ] Both players visible in scene
  - [ ] 6 units visible per player (not 1, not blank)
  - [ ] Unit names display (Thales, Solon, etc.)
  - [ ] Unit stats visible (health, armor, etc.)

- [ ] **Deployment**
  - [ ] Player 1 can reposition units
  - [ ] Player 2 can reposition units
  - [ ] Deploy button sends BattleDeployData

- [ ] **Turn Sync**
  - [ ] After deployment, sync messages exchange
  - [ ] No desyncs or crashes
  - [ ] Turn counter increments

- [ ] **Movement** (Known to be partially broken)
  - [ ] Player 1 can move unit
  - [ ] Player 2 attempted move (blocked by UI modal)
  - [ ] Move data reaches server (check logs)

- [ ] **Battle Exit**
  - [ ] Player can exit battle
  - [ ] Returns to main menu without timeout
  - [ ] Battle cleaned up on server

---

## Known Issues

### 1. Limited Test Accounts

**Status**: 🟡 LOW  
**Symptom**: Only 2 test users (test, Pieloaf)  
**Cause**: No user registration system  
**Workaround**: Additional users can be added by logging in with a new `steam_id` — account is seeded automatically via `upsertAccount()`

### 4. Session Cleanup

**Status**: ✅ FIXED  
**Symptom**: Idle sessions were never removed  
**Fix**: A session is evicted once its game has not asked for messages for 30 minutes (#246).  

---

## Development Status

See [CHANGELOG.md](../CHANGELOG.md) for recent releases, and the [changelog archive](changelog-archive/CHANGELOG-2026-H1.md) for everything up to the 19 June 2026 update. Current open items:

- Ranked-ladder presentation (Elo rating, RANKED matchmaking, and live leaderboards already ship)
- User registration (accounts are created automatically on first Steam login)
- Discord OAuth CSRF fix and `game_id` schema (prerequisite for mobile crossplay — see [Plan-Enable-Mobile-Windows-Crossplay.md](../misc/Plan-Enable-Mobile-Windows-Crossplay.md))

---

## Useful Resources

### Official Fiddler Captures

Recordings of the real game talking to Stoic's original servers, made in 2022
before those servers were switched off. They cannot be made again, and they are
what this project's protocol was reverse-engineered from — so when you need to
know what the original server actually sent, this is the answer.

**They are a download, not part of a copy of this repository.** Three recordings
totalling 5 MB live on the [`reference-captures`
release](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/releases/tag/reference-captures)
— one complete match from start to finish, plus two longer sessions. They were
taken out of the repository because they were two thirds of every file in it and
no server code opens them.

A `.saz` file is a Fiddler session archive: a zip holding one small text file per
request and per reply, all inside a folder called `raw`. **Unpack each recording
into its own folder** under `data/game_captures/extracted/`, named after the
recording:

```
data/game_captures/
  └── extracted/
      ├── raw/
      │   └── 0058_s.txt              # kept in the repo — see the warning below
      ├── factionsTrimmed/
      │   └── raw/                    # unpacked from the download
      └── facionsagain/
          └── raw/                    # unpacked from the download
```

**Do not unpack them into `extracted/` itself, and do not unpack two of them into
the same folder.** All three number their messages inside a folder called `raw`,
and the numbers mean different things in each — so unpacking one on top of
another silently replaces thousands of files with another session's version, and
you will read the wrong message while believing you are reading the right one.
Worse, one of the three carries its own, different `raw/0058_s.txt`, which would
overwrite the copy this repository keeps and break
`src/services/matchmaker0058.test.ts` — a test failure with no obvious cause,
in a file you did not knowingly edit.

Everything unpacked under `extracted/` is git-ignored, **with one deliberate
exception**: `extracted/raw/0058_s.txt` is kept in the repository, because that
test reads it and has to work on a fresh clone with nothing downloaded. If you
do overwrite it, `git checkout -- data/game_captures/extracted/raw/0058_s.txt`
puts it back. Seventeen more messages are kept as small samples with names and ids
replaced, in `test/protocol/captures/`, for the replay tests.

The naming is `<n>_c.txt` for what the game sent, `<n>_s.txt` for the reply, and
`<n>_m.xml` for Fiddler's own notes. **Message numbers cited anywhere in these
docs — including `0058_s.txt` — refer to the recording named
`factionsTrimmed`**; it is the one the tracked message came from, and the only
one whose numbering the citations match.

### Documentation
- [ARCHITECTURE.md](ARCHITECTURE.md) - System design
- [gameFlow.md](gameFlow.md) - Battle lifecycle
- [dataStructures.md](dataStructures.md) - Data formats
- [serverEndpoints.md](serverEndpoints.md) - API routes

### Related Projects
- [JPEXS Free Flash Decompiler](https://github.com/jindrapetrik/jpexs-decompiler) - Decompile game client
- [Fiddler Classic](https://www.telerik.com/fiddler/fiddler-classic) - Network traffic capture

---

## IDE Setup (VS Code)

### Extensions (Recommended)
- TypeScript Vue Plugin (Volar)
- ESLint
- Prettier - Code formatter
- Thunder Client or REST Client (for API testing)

### Launch Configuration (.vscode/launch.json)
```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "ts-node",
      "type": "node",
      "request": "launch",
      "program": "${workspaceFolder}/src/index.ts",
      "restart": true,
      "console": "integratedTerminal",
      "internalConsoleOptions": "neverOpen",
      "preLaunchTask": "npm: build"
    }
  ]
}
```

### Debugging
1. Set breakpoint in VS Code (click line number)
2. Run Launch Configuration (F5)
3. Server will pause at breakpoint
4. Step through code (F10, F11)

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Port 8082 already in use" | `lsof -i :8082` (Mac/Linux) or `netstat -ano \| findstr :8082` (Windows) to find process, then kill |
| TypeScript errors | Run `yarn build` to see full compilation errors |
| Game client can't find server | Check firewall; ensure `http://localhost:8082` is accessible from game |
| Battle data doesn't arrive | Check GameRouter is mounted in `src/app.ts` (the `ServiceRouter.use("/game", ...)` line) |
| All units showing as blank | Check `data/acc.json` has complete EntityDef with 'name' field |

---

---

## Game Client Notes

### Adding custom developer console commands

The game client's developer console (`--developer` flag) can be extended with custom ActionScript commands.
Note that the `launch-game-*.ps1` scripts do **not** give you the console's on-screen button, nor
its two developer-only commands (`video` and `tt`): each has `--versus_start` after `--developer`,
which cancels it. The keyboard shortcut still opens the console in any run mode. See
[Which screen a launch command lands on](#which-screen-a-launch-command-lands-on).

1. Open the game client SWF in [JPEXS Free Flash Decompiler](https://github.com/jindrapetrik/jpexs-decompiler) and navigate to `scripts/game/cfg/GameConfig`.
2. On line ~906, `addShellCmds` registers commands in this format:
   ```actionscript
   this.shell.add("COMMAND_NAME", FUNCTION_TO_CALL);
   ```
3. Add your function and register it in `addShellCmds`. It will then be available in the in-game developer console.

---

---

## Continuous Integration

A GitHub Actions workflow named `build-and-test` runs on every push and pull request. It lives at the
**top of the repository**, not inside `bsf-server/` — GitHub only looks there, which is why a copy that
once sat in `bsf-server/.github/workflows/` never ran and has been deleted. It does:

1. `yarn install --frozen-lockfile`
2. `yarn build` — TypeScript compile check
3. `yarn test:ci` — full test suite with coverage

No database is required. All tests mock the DB connection layer.

**Pre-commit hook:** a pre-commit hook runs the build and the tests locally before each commit. Commit through `scripts/verify-and-commit.ps1` to run that check once instead of twice (#279). The check git runs is not the one `yarn install` writes, so a fresh clone may have none; see [the #279 comment](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/279#issuecomment-5669004363) before changing it.

If you bypass the hook with `git commit --no-verify`, CI will catch failures on push.

### Writing a PowerShell script that runs a check

The #279 review found three ways a PowerShell script can report the wrong result, each measured in a throwaway repository:

- **`$LASTEXITCODE = 0` inside a script hides failures.** It makes a local copy, and scripts it calls read that copy too. The client's compile check reported success on a failed compile whenever another script called it, but not when git ran it as its own process, so testing it one way proved nothing about the other. Reset `$global:LASTEXITCODE` instead, or run the check as a separate `powershell -File` process.
- **`$env:` changes outlive the script.** A script started from a terminal shares that terminal's environment, so a hook's off switch set inside it stayed on for every later commit there. Put the old value back in a `finally` block.
- **Windows PowerShell 5.1 can misread a script saved as UTF-8 without a byte-order mark if it contains characters such as an em dash.** One inside a double-quoted string stops that script with a parse error, such as a missing string terminator. The client's check still blocks the commit only because it sets `$ErrorActionPreference = 'Stop'`; without that line, calling a script broken this way reported success. Keep scripts to plain ASCII, and add `#Requires -Version 7.3` to scripts that pass quoted text to other programs, because 5.1 drops the quotes.

A fourth way, found later, makes a script wait for ever instead: **in a Windows PowerShell 5.1 script with `$ErrorActionPreference = 'Stop'`, a native program's first line on its error stream stops that program part-way, and `try { } catch { }` does not prevent it.** Measured 2026-11-07 on `taskkill /T /F` in `scripts/repeat-test.ps1`, where the stopped kill left the script waiting for ever (#358). Wrap the call so it can finish: `& { $ErrorActionPreference = 'Continue'; & prog.exe ... 2>&1 | Out-Null }`.

---

**Last Updated**: 2026-05-05