# Privacy data map

The evidence behind every statement in the privacy policy (`data/privacy-policy.html`, served at `/privacy`, #377). Each row says what the policy claims and where in the code, or on the live server, that is true.

**Change the two together.** A new stored field, a new log line that prints who someone is, or a new call to an outside service needs a row here and, if it changes what a player should know, a line in the policy. Rebuilt from the code on 2026-11-20; the earlier list was lost with the chat that made it.

**How it was built:** the tables from `src/db/migrations/` (not `src/db/schema.sql`, which does not list them all), the log lines from a search of `src/` for `console.` lines that print an id, a name or an address, and the outside calls from a search of `src/` for `fetch(`.

## What is stored

| Policy says | Where it is true |
|---|---|
| A Steam or Discord number | `accounts.user_id` holds the exact id text (`002_tutorial_default_flip.sql` rebuilt the table with it as text); `account_numbers.external_id` and `provider` (`006_account_numbers.sql`) |
| The name, refreshed at every sign-in, except from a remembered computer | `accounts.username`, overwritten on every sign-in by `upsertAccount` (`src/db/account.ts`, `ON CONFLICT ... username = excluded.username`). A remembered sign-in asks Discord nothing, so it writes the stored name back unchanged (`rememberedSignIn`, `auth.ts`). Steam: the name the game sends. Discord: the `username` Discord returns (`finishDiscordStep`, `src/services/auth/discord.ts`). Both are kept to plain text and cut to 32 characters (`cleanDisplayName`, `src/util/playerText.ts`), and a player with no usable name is "Player" and their player number; stored names went through the same rule at start-up (`src/db/storedNameCleanup.ts`) |
| An in-game player number | `account_numbers.account_id` (`006_account_numbers.sql`); handed out by `accountNumberFor` (`src/db/accountNumbers.ts`) |
| Units and their names, party, saved parties and their names, renown, unlocks, tutorial | `accounts.roster_json`, `party_ids_json`, `renown`, `roster_rows`, `completed_tutorial`; table `unlocks` (`004_unlocks.sql`); table `saved_party` (`007_saved_party.sql`) |
| When you play | `accounts.created_at`, `updated_at`, `login_count`, `last_sign_in_at` (`005_activity_totals.sql`), and `daily_login_streak`, which is `1` for every account: nothing updates it (#417); `saved_party.updated_at`, when each saved party was last saved |
| Matches and ranking | table `battle` (`001_ranking_and_battle.sql`): times, scene, turns, renown, kills, ratings, `winner_account_id`, `loser_account_id`, `battle_victor_team`, and `parties_json`, which holds each side's units with their names and the player's `user` and `team`. Table `ranking`: wins, losses, rating, streaks, friend battles |
| Computers a Discord player asked us to remember: scrambled codes, when added, when last used | table `remembered_computer` (`008_remembered_computer.sql`), written by `src/db/rememberedComputers.ts`: SHA-256 hashes of the computer's id, of its current secret and of the one before, the Discord number, `created_at` and `last_used_at`. No computer name or address. Added only when the player ticked the box (`REMEMBER_BOX`, `discord.ts`) |
| Hourly counts that say nothing about who | table `activity_hourly` (`005_activity_totals.sql`): counts only, no ids |
| No email, password, Discord messages or servers | Discord is asked for the `identify` scope only (`getDiscordOAuthURL`, `discord.ts`), which carries no email. No table has an email or password column. The game's password field carries only a one-time Discord hand-off key (`discordKeyFrom`, `auth.ts`), which is never stored, or a remembered computer's token (`rememberedTokenFrom`), of which only hashes are stored |
| Chat is passed on, not stored | `src/services/chat.ts` pushes each line to the sessions that should see it and writes nothing to the database. A line it drops is logged by player number and reason, never the line |

## Who can see it

| Policy says | Where it is true |
|---|---|
| Other players see names, matches, units, leaderboards | The leaderboard (`src/db/leaderboard.ts`), battle messages carrying both parties (`src/services/battle/Battle.ts`) |
| Everyone signed in is on every friends screen, no opt-out | `src/services/friends.ts`: "everyone signed in right now, except you", with no stored list and no setting; each row carries the player's location (`announceLocation`), which the game shows (`GuiFriendListEntry`, read in the decompile, not seen on screen) |
| Anyone running the game can be another player | A made-up number of 1 to 2^31 − 1 signs in with no proof (`steamRouteIdKind` in `src/services/auth/accountId.ts`; `steamSignInRefusal` in `auth.ts`) |
| The player number narrows a Steam account to about 16 | `accountIdFromSteamId` (`accountId.ts`) subtracts a fixed base from the Steam number as a plain JavaScript number, which steps by 16 at that size. The number is sent to every player in a battle and on the friends screen. Discord numbers keep only the low 30 bits (`accountIdFromSnowflake`), so they cannot be turned back |
| (Not on the page yet: chat names the sender by player number) | `chat.ts` sends `session.account_id` since 1.3.0. Before it sent `session.user_id`, which for a Steam player is the Steam number (`addSession` in `auth.ts`) |

## Outside services

| Policy says | Where it is true |
|---|---|
| Steam is sent the sign-in proof, and tells us which account it belongs to | `checkSteamTicket` (`src/services/auth/steamTicket.ts`) calls Steam's `AuthenticateUserTicket` with the key, the app number and the proof only, and compares the Steam number Steam answers with the one claimed. Only when the server has a Steam key (`steamWebApiKey`); the deploy script reads the start-up `[CONFIG] Steam proof check:` line to say whether it does |
| Discord gives the user number and username | `getDiscordUser` (`discord.ts`) |
| Google Cloud, United States | The machine is in `us-central1-a` and the backup bucket in `us-central1` (`docs/Deployment.md`) |
| AI tools may read logs when a problem is fixed | Nothing in `src/` sends anything to them. A volunteer runs the tool on their own computer, on logs they copied there: Claude Code (Anthropic) or Antigravity (Google, Gemini). The owner's word, 2026-12-28. **Change the policy before using another tool** |
| The original game asks Stoic for news | The client's `GameConfig` asks `stoicstudio.com` on launch (`bsf-client/docs/driving-the-client.md` ([local](../../bsf-client/docs/driving-the-client.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/driving-the-client.md)), the news-fetch error); our own version no longer makes the request since BSF-Client #119 (merged 2026-12-23), and setup file 1.13.0 is built from code that has it. The page also says that the web site is still online (checked 2026-12-02: the host answers, the news file gives 404), so it receives the player's address. |
| No advertising, tracking or analytics | The only outside calls in `src/` are the two Steam checks (`steamTicket.ts` for the game, `steamOpenId.ts` for the delete page), the two Discord calls, and the message of the day, which reads public GitHub discussions and sends nothing about any player (`src/services/messageOfTheDay.ts`) |

## Logs and backups

| Policy says | Where it is true |
|---|---|
| Logs hold Steam and Discord numbers, player numbers and names | For example `[SESSION] ... user_id=`, `[AUTH] Steam sign-in refused for <id>`, `[DISCORD] Discord step finished for <id>`, `[BATTLE] User <id> (account_id=...)`, `[GAME-POLL] START: <name>` (all in `src/`); the channels are listed in [`observability.md`](observability.md#log-channels) |
| No IP address on purpose | No `console.` line in `src/` prints `req.ip` or a socket address |
| The proxy may note an address when a connection fails | Caddy writes no access log (`Caddyfile` has no `log` line), but its own error lines can carry the visitor's address. **Not measured; the Release step counts such lines on production** |
| Sign-in attempts remembered per address for a minute, in memory | `loginLimiter` (`auth.ts`) and the limiters in `discord.ts`, `accountDelete.ts` and `accountComputers.ts`: `express-rate-limit` with `windowMs` of one minute and its built-in memory store |
| From version 1.14.0 our game asks which version is newest, at each start and when Updates is pressed, sending no version, name or account | The server's side is `GET /download/version` (`src/services/downloadPage.ts`), whose handler reads nothing from the request. The game's side is `src/game/cfg/UpdateCheck.as` in BSF-Client (#139), out since setup file 1.14.0: a plain request with no parameters and no cookies |
| Logs capped by size | `logging` on both services in `docker-compose.yml`: five files of 10 MB each, oldest dropped. Docker cannot cap by time |
| The game keeps logs on the player's PC | The client writes its log files under `%APPDATA%\TheBannerSagaFactions\Local Store\logs\` (the same guide, its log-file table), outside the install folder; the installer (client `installer/bsf-factions.iss`) has no `[UninstallDelete]` section, so uninstalling does not remove them. Not measured |
| Daily backup, kept 14 days | `deploy/bsf-backup.sh` on `bsf-backup.timer` (03:15 UTC); the bucket's lifecycle rule deletes after 14 days (`docs/Deployment.md`, backup section), and the machine keeps its three newest copies (`KEEP=3`). **Confirm the lifecycle rule on production before publishing** |
| The game keeps a remembered computer's code on that computer | The game's side is Wave 3 of [#397](../misc/Plan-Remember-Device.md) and not built yet; no released game asks to be remembered. When it is, check the wording against it, and whether removing the game removes the code |
| The server never logs that code | Refusals log the reason only (`rememberedSignIn`, `auth.ts`); `rememberedSignIn.test.ts` searches the log and the database for every part of every token |
| A remembered computer goes after 90 days unused, or when the game asks, or all at once on `/account/computers`; at most ten for each player | `UNUSED_LIMIT_MS`, `deleteExpiredComputers` (at start-up and daily, from `src/index.ts`), `forgetComputer`, `forgetAllComputers` and `MAX_COMPUTERS` in `src/db/rememberedComputers.ts`. A token that has already been replaced also makes the server forget that computer |
| That page also signs you out of the game | `forgetEverything` (`src/services/accountComputers.ts`) calls `endSession` (`auth.ts`), the same function as the game's own sign-out |

## Deleting

The deletion paragraph describes Waves 3 and 4 of #412: the erasing itself, and the page at `/account/delete` (`src/services/accountDelete.ts`). Wave 4 re-read the paragraph against what it built (2026-12-20).

| Policy says | Where it is true |
|---|---|
| Removes account, units, saved parties, progress, unlocks, ranking, player number, remembered computers | `eraseAccount` (`src/db/accountErasure.ts`) deletes the `accounts`, `unlocks` and `account_numbers` rows and every `ranking`, `saved_party` and `remembered_computer` row, in one all-or-nothing step, also when there is a number and no `accounts` row |
| Matches kept with that side's number and names removed | `eraseAccount`: in each `battle` row, that side of `winner_account_id`, `loser_account_id`, `battle_victor_team` is emptied, and in `parties_json` its `display_name`, `user`, `team` and every unit name; the opponent's side is not changed |
| Signing in again starts a new account | `eraseAccount` keeps no list of deleted ids, and the log line written after erasing (`src/services/accountErasure.ts`) gives counts only |
| Cannot be signed in to the game at the same time | `eraseAccountUnlessSignedIn` (`src/services/accountErasure.ts`) refuses while the account has a session; lobby lists are not checked |
| Delete it yourself at `/account/delete`, signing in with Steam or Discord | `src/services/accountDelete.ts`: Steam's own sign-in page (`src/services/auth/steamOpenId.ts`) or Discord (the shared return step in `discord.ts`); a Steam proof only reaches a Steam account and a Discord proof only a Discord account (`src/db/accountLookup.ts`, and again in `eraseAccount`) |
| A crashed game is let go after about 35 minutes | `SESSION_TTL_MS` (30 minutes, `auth.ts`) plus the sweep that runs every 5 minutes (`reapStaleSessions`, `auth.ts`) |
| The page shows which account before deleting | The confirm step shows the `accounts.username`, or the player number when there is no account row, with a tick box |
| Steam and Discord accounts are deleted separately | Each proof reaches only its own route's account (row above) |
| Made-up numbers, and a few early Discord accounts, cannot be deleted on the page | Made-up numbers have no proof. An early Discord id (before August 2015) filed under Steam (`accountNumberSeed.ts -> providerOfExistingAccount`, `docs/security.md`) is found as "other route" by `findAccountToDelete`, and the page says it cannot check it. Both are sent to GitHub or the community Discord; the operator tool for them is #428 |
| Steam, on the delete page, tells us only the Steam account number | Steam's sign-in reply carries the account's address and a signature; the server keeps none of it and posts it back to Steam to confirm (`steamOpenId.ts`) |
| Signing in on the page creates nothing | `findAccountToDelete` only reads; the Discord return step's delete branch runs before `accountNumberFor`; tested in `accountLookup.integration.test.ts` and `accountDelete.test.ts` |
| Leaderboards show 2013 names deletion cannot reach | `data/lboard.json`, the original game's baseline, read by `src/db/leaderboard.ts` |

## Checks only the live server can answer

Run read-only on production before the policy goes live (the plan's Release step): the Docker log driver and its options for both containers, the backup bucket's lifecycle rule, the number of accounts by kind (Steam, Discord, made-up), and the number of proxy log lines that carry an address.

**Copies of production data that must not exist at Release** (the page says backups are kept 14 days and nothing else holds the data): on either machine, any restored backup and its download in `/tmp`; on the test machine, a database volume holding a restore and, if it runs the nightly backup, its copies in `/var/backups/bsf` and its bucket (not yet checked: billing on the test project was off on 2026-12-02); on the production volume, any `/data/before-unit-repair-<time>.db`; in the home folder of either machine, any `~/bsf-backups/*.tgz` recovery archive. List each, and delete what is left. The wipe step is *Wipe the copies when you are done* in [Step 7](./Deployment.md#step-7-back-up-off-the-machine); the [#409 repair](./Deployment.md#repairing-saved-units-409) removes its snapshot in step 7.
