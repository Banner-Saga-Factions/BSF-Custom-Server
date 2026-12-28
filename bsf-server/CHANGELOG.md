# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### The privacy policy says that AI tools may help read logs

The policy named the other companies involved, but not the ones whose AI tools can help a volunteer read a log when
fixing a problem. It now names them, and says what they can receive.

*Technical:* `data/privacy-policy.html`, `docs/privacy-data-map.md`.

### The download page offers setup file 1.14.0

The page at `/download` now links to setup file 1.14.0 and shows its fingerprint. The server also names 1.14.0 as the
newest version. Players on 1.13.0 see no notice in the game, because that version does not ask, so they need to
update by hand this once.

*Technical:* `src/installerRelease.ts`. BSF-Client #135, #136, #139.

### The server can say which version of the game is newest

The game had no way to tell players that a newer setup file was out. The server now answers with the setup file's
version number at a new address, taken from the same details as the download page, so it is written only once.
Nobody needs to be signed in. The game asks from setup file 1.14.0 on.

The privacy policy now says that our version of the game will ask this, and that it sends no version, name or
account.

*Technical:* `GET /download/version` in `src/services/downloadPage.ts`, `data/privacy-policy.html`. BSF-Client #139.

### The download page offers the Windows installer

The page at `/download` first linked to setup file 1.13.0, our version of the game with a Windows installer, and showed
its fingerprint so players can check their copy. The guides point there too. Their links to the original game now
name its own release, because "latest" becomes the installer's. The page also links the release notes.

Its first lines now say plainly that the setup file installs the game, not a server.

The privacy policy now says that our version does not ask Stoic's old website for news when it starts.

*Technical:* `src/installerRelease.ts`, `src/services/downloadPage.ts`, `data/privacy-policy.html`. #47, #465, #377.

## [1.4.0] - 2026-12-27

Live on the server since 2026-12-27. Announced to players in [Community Update #502](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/502).

### A page to forget every remembered computer

A Discord player who asks the server to remember a computer needs a way to take that back. The new
page `/account/computers` does it. The player signs in with Discord, sees when each remembered sign-in
was added and last used, and forgets them all with one button. That also signs them out of the game,
wherever it is running. A battle in progress counts as a surrender, and the opponent is told they won;
the page says so first. Pressing the button twice is safe.

A Discord player who cannot delete their account because the game is still signed in now gets a link to
this page. The privacy policy names it too.

*Technical:* `src/services/accountComputers.ts`; `listComputers` and `forgetAllComputers` in
`src/db/rememberedComputers.ts`; `endSession` in `src/services/auth/auth.ts`, taken out of `/logout`;
`startDiscordForPage` in `src/services/auth/discord.ts`; `forgetHandoffsOf` in
`src/services/auth/discordHandoff.ts`; `data/privacy-policy.html`. #397, Wave 2.

### The server can remember a Discord player's computer

A player who signs in with Discord has to go through the browser every time they start the game. The
server can now remember a computer, so the game can sign in there by itself. The player chooses this
by ticking a box on the sign-in page. The server keeps only a scrambled copy of the code the game
holds, and that code changes at every sign-in. A computer is forgotten after 90 days unused, or when
the account is deleted. The privacy policy says so too.

Nothing changes for players yet: the box appears only for a game that asks for it, and that game is
still to be built.

*Technical:* migration `008_remembered_computer.sql`; `src/db/rememberedComputers.ts`; `rememberedSignIn`
and `confirmReplyArrived` in `src/services/auth/auth.ts`; the box and `POST /login/discord/forget` in
`src/services/auth/discord.ts`; the session gate in `src/app.ts`; `eraseAccount`; the restore steps in
`docs/Deployment.md`; `data/privacy-policy.html`; `misc/Plan-Remember-Device.md`. #397, Wave 1.

### Pressing Delete twice no longer says nothing was deleted

On the account delete page, a double-click on the Delete button deleted the account but could then show
"This page has expired. Nothing was deleted." The first press did the work, and the browser showed the
answer to the second. A player was told the opposite of what had happened, about something that cannot
be undone. The second press now also says the account was deleted, and only in the browser that pressed
the button. It still cannot delete anything again.

*Technical:* `deleted` and `deletedPage` in `src/services/accountDelete.ts`; the `bsf_delete_pass`
cookie is no longer cleared after a delete, and runs out within 5 minutes. #494.

### Only our own address can set the sign-in cookies

The Discord sign-in and account delete pages use short-lived cookies to check that each step comes
from the same browser. Someone able to put a cookie on our address could get a player to sign in to
someone else's game. The cookies now have names that browsers accept only from our own https
address, and the server ignores the old names and any cookie sent twice. Each opening of the delete
page now allows one press of a sign-in button, as Continue already did; a second press, a
double-click included, asks the player to start again. Anyone part-way through signing in when this
goes live is asked to start again too.

*Technical:* `__Host-` prefix and `Path=/` on `bsf_confirm`, `bsf_oauth_state`, `bsf_delete_form`,
`bsf_delete_state`, `bsf_delete_pass`; `cookieLine` and `readCookie` in `src/services/webPage.ts`;
`forms` and `takeFormToken` in `src/services/accountDelete.ts`; `countCookie` removed from
`src/services/auth/discord.ts`; tests in `src/services/signInCookies.test.ts`. #438, #385.

### One official page for the game's installer

The Windows installer we are preparing will not be signed, so Windows cannot tell a player who made
it, and a fake copy would look the same. The server now has one official download page, `/download`.
Once the installer is out, the page will show its name and its fingerprint, a code that changes if
the file does, and link to the file on GitHub. It already explains how to check the fingerprint and
what warning Windows shows. Until the release it says plainly that the installer is not out.

*Technical:* `src/services/downloadPage.ts`, `data/download-page.html`; `src/installerRelease.ts`
holds the release tag, file name, version and SHA-256, and `installerProblem` refuses bad ones;
`src/app.ts`, `test/routes/downloadPage.test.ts`, `test/protocol/session-required.test.ts`. #465.

### A search no longer joins the queue after its player has gone

If a player signed out or signed in again while their search was on its way into the queue, the search joined anyway. Everyone else then saw somebody waiting who was not there. It takes requests arriving almost together, and it was found by a review, not reported by a player. The server now checks that the player is still signed in before a search joins. Two weaknesses that today's database never sets off are closed too: a slow rating lookup would have let one player join twice, and cancelling removed only one search.

*Technical:* `mayStart`, `startingSearches`, `mayStillJoin` and `dequeuePlayer` in `src/services/queue.ts`; a dropped start answers `409`, which the game does not re-send; tests in `test/routes/queue-start-gap.test.ts`. #413.

### A privacy policy, and a cookie fix it turned up

The server now shows a privacy policy at `/privacy`, in plain language: what it keeps about a
player, who can see it, which outside services are involved, how long things last, and how to
delete an account. Each statement is matched to the code in a new guide. The sign-in pages link it.

Writing it showed that the Discord sign-in cookies could be sent over plain http; they are now
sent only over https. The server's logs are also capped by size, so they no longer grow without
end, and the deploy check copes with that.

*Technical:* `data/privacy-policy.html`, `src/services/privacy.ts`, `src/services/webPage.ts`
(`sendPage`, `escapeHtml` moved from `auth/discord.ts`, with a footer link), `Secure` on
`bsf_confirm` and `bsf_oauth_state`; `logging` in
`docker-compose.yml` (10 MB × 5, both services); `scripts/deploy-common.ps1` step 7 requires the
start-up lines only from a replaced container; `docs/privacy-data-map.md`. #377.

### Erasing a player's account safely

The server can now erase a player's account: their account, units, saved parties, unlocks,
ranking and player number are deleted, and in old matches their number and names (their own and their units') are
removed while the scores and the opponent's side stay. It all happens as one step, so a failure
part-way leaves nothing half-deleted. It refuses while the player is signed in. A restored
backup brings deleted accounts back, so the restore steps now say to tell players.

*Technical:* `src/db/accountErasure.ts` (`eraseAccount`), `src/db/transaction.ts`
(`runTransaction`), `inTransaction` in `src/db/connection.ts`, `src/services/accountErasure.ts`
(`eraseAccountUnlessSignedIn`); `docs/database-schema.md`, `docs/Deployment.md`,
`docs/privacy-data-map.md`. #412.

### Players can delete their own account

A new web page, `/account/delete`, lets a player delete their own account. They prove it is theirs
by signing in with Steam or Discord in the browser, see which account will be deleted, tick a box
and confirm. Steam sign-in only reaches a Steam account and Discord sign-in only a Discord one.
Signing in there creates nothing, and nothing that identifies the player is written to the log. The
page refuses while the player is in the game. Players it cannot serve (made-up numbers, and a few
Discord accounts from before August 2015) are pointed to GitHub or the community Discord.

*Technical:* `src/services/accountDelete.ts` (routes under `/account/delete`, outside the session
gate), `src/services/auth/steamOpenId.ts` (Steam OpenID 2.0 with `check_authentication` posted to
the fixed Steam address), `src/db/accountLookup.ts` (`findAccountToDelete`, read-only);
`discord.ts`: `PAGE_ORIGIN` exported, each OAuth state carries a purpose, the callback's delete
branch runs before `accountNumberFor`, `startDiscordForDelete`; `test/protocol/session-required.test.ts`;
`data/privacy-policy.html`, `docs/privacy-data-map.md`, `docs/security.md`,
`docs/serverEndpoints.md`. #412.

### The server can keep up to five named parties for each player

Each player has one battle party, so switching between, say, a small party for ranked and a strong one for quick matches means rebuilding it unit by unit. The server can now save up to five parties under names of the player's choosing, list them with their power, and delete them. Power is worked out the same way matchmaking does it. A saved party that names a unit the player has since retired is still listed, with that unit marked as missing. Players will not see this until the game itself gets the buttons for it.

*Technical:* `GET /services/roster/parties`, `POST /services/roster/parties/save` and `/delete` in `src/services/roster.ts`; `partyProblem` there is now shared with `/party/arrange`, whose three bare `400`s gain an `{error}` body; `partyPower` split out of `calculateLevel` in `src/services/queue.ts`; new `src/db/savedParties.ts` and migration `007_saved_party.sql`. #395; the buttons are BSF-Client#91.

### A unit's page now counts its battles

A unit's page in the game shows how many battles it has fought, but the server never raised that number: most starting units stayed at 23, and hired units had none. After each battle, every unit that took part now gains one, win or lose, and friend battles count too. As in the original game, a player who gives up gains nothing for that battle, and nobody does if a player leaves before their own game has loaded or if the two games stopped agreeing about what was happening. Past battles are not added. Signing in again after a crash also no longer risks losing the kills from that battle.

*Technical:* `countsForUnits`, `recordTurnHash` and `rosterAfterBattle` in `src/services/battle/Battle.ts`; the `BATTLES` stat goes out in the same `saveRoster` as `KILLS`. `finishSignIn` in `src/services/auth/auth.ts` waits for `oldBattleSaved`. Reference: `BattleMonitor.java:809-827`. #416.

### Losing to a stronger party now pays the underdog bonus

The original game paid a small bonus to anyone who faced a stronger party and did not give up, win or lose: one renown for each point of power the other side had over theirs, at most four. Our server paid it only to the winner, so a player who fought to the end against a stronger party and lost earned up to four renown less than they should have. The loser is now paid it too. Giving up still earns no underdog bonus, friend battles still pay nothing, and what the winner earns is unchanged. Past battles are not paid again.

*Technical:* `computeRenownAwards` in `src/services/battle/renownAwards.ts`; `endgame()` in `Battle.ts` already saved and sent the loser's total. Reference: `BattleMonitor.java:1170-1182`. The `BSF_RENOWN_LEGACY_FORMULA` rollback is unchanged. #456.

### A second coding tool can work here under the same rules

Antigravity, Google's coding tool, does not read the guides Claude Code reads, and nothing in this
project told it to ask before publishing something. Two short files now hand it those guides and say in words which
actions need a person's yes. Riskier work stays in Claude Code. A change to those files gets the
deepest review.

The server guide was cut so that the tool can load it whole: the stories behind some of its rules
moved to the lessons page, and the rules stayed.

*Technical:* new `AGENTS.md`, `bsf-server/AGENTS.md`, `.agents/skills.json`; tier-2 paths in
`.github/review-tiers.json` and a `defensive` flag in `scripts/review-tier.js`; budgets in
`.github/workflows/context-budget.yml`; `bsf-server/CLAUDE.md` evidence moved to
`docs/retrospectives.md`; `docs/README.md` → *What Antigravity loads*.

## [1.3.0] - 2026-12-22

Live on the server since 2026-12-22. Announced to players in [Community Update #476](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/476), and described in a [security advisory](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/security/advisories/GHSA-jhrw-p48f-3hxx).

### Messages are packaged one at a time, and chat and names keep only plain text

One player's message could stop other players' games from receiving anything for a while. Each waiting message is now packaged on its own, so one that cannot be sent is left out and the rest still arrive. Battle messages carrying values the game never sends are refused. Chat, player names and friend-lobby invitations now keep only plain text; saved names are cleaned once at start-up. Chat over 140 characters, the game's own limit, is dropped. No name may start with "[server]", and a player without a name is shown as "Player" and their number. Chat now carries the sender's player number, and battle chat reaches only that battle.

*Technical:* new `src/util/playerText.ts` (`stripMarkup`, `cleanDisplayName`); `serialization.ts` (`packageMessages` replaces `safeJsonStringify` and `RawInt`), `game.ts`; `chat.ts` (`CHAT_MAX_CHARS`, `user: account_id`); `auth.ts` (both sign-in routes); `lobby.ts`; `Battle.ts` with new `relayShapes.ts`; `queue.ts` (`match_handle`); new `src/db/storedNameCleanup.ts`, run from `connection.ts`; `messageOfTheDay.ts` (`cleanText` now uses `stripMarkup`).

### The Discord sign-in page now checks that its Continue button is its own

The page asks "is this the code shown in your game?" and its Continue button carries a secret value that must match a cookie. Until now the server never checked that it had made that value, so anyone who could plant a cookie could pair it with a made-up value. The server now remembers each value it hands out, for that page's code only, accepts it once, lets it time out after five minutes, and holds at most 10,000 (beyond that the page answers "Too busy"). A request carrying the cookie twice is refused. The test-only renown route now answers 400 when its session key is not text or its account number is neither a number nor text.

*Technical:* `discord.ts` (`pendingConfirms`, `newConfirmValue`, `countCookie`, GET `/` and POST `/start`), `app.ts` (`/debug/renown`); #385, #384.

### Four automatic checks now fail a pull request instead of only reporting

Over 48 runs each, these checks caught real problems and never raised a false alarm, so they now
fail the pull request: code layout, new ESLint warnings beyond what the base branch already has, a
changelog entry over 120 words or a description over 250, and a change over the size alarm whose
description does not say why. A tier-2 pull request also fails without its five-line review
record. Each failure says how to fix it. The record's heading can no longer hide extra words. The
tier is now worked out from the base branch's own copy of the list. Changes to CI, the files its
checks read and the review tiers now count as tier 2.

*Technical:* `.github/workflows/quality-report.yml` (`gate` and `report` jobs), `review-tier.yml`, `.github/review-tiers.json`, `scripts/check-word-caps.js`, new `scripts/check-pr-size.js`, `scripts/review-tier.js`; the counts are on #347.

## [1.2.1] - 2026-11-20

Live on the server since 2026-11-20. The repair below was run on the live server the same day: 134 units in 13 accounts ([#409](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/409)).

### A one-time repair for units promoted before the promotion fix

Units promoted before #410 kept the numbers of the class they came from: a Strongarm promoted
from a Shieldbanger still had a `RANGE` of 1 where a Strongarm is allowed 2 to 4. The game corrects
these when it loads a unit, so play was not affected, but it writes an error line to the player's
log for each one at every sign-in, which buries real problems. A new script brings the saved numbers up to what the game expects, using the same rule as a promotion.
It only counts unless told to repair, never lowers a number or changes a rank, and lists every unit
it leaves alone. It must run with the server stopped; the deployment guide has the steps.

*Technical:* `src/tools/repairUnitStats.ts` (`--apply`, `--account`), `planUnitRepair` in the new
`src/unitStats.ts`, where `statsForClass` and `withAbilityRanks` moved unchanged from
`src/services/roster.ts`; `docs/Deployment.md` → *Repairing saved units (#409)*. #409.

## [1.2.0] - 2026-11-18

Announced to players in [Community Update #421](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/421). *Every player keeps one number of their own* was already live from an earlier update that was not announced; it is listed here because #421 is the first time players were told.

### A player who leaves the queue no longer goes on showing as waiting

Several of the ways a player leaves the queue told nobody: when their game had gone by the time a
pairing was tried, when the five-second check found their game gone, when a search timed out after
the player's game had already gone, and every pairing made by the rollback matchmaker (the older
matching rules, kept switched off for emergencies). The player went on showing as waiting on
everyone else's screen until something else changed the count. Now every way of leaving tells
everyone, from one place, as the original server did. A player who starts a search at the moment
the server drops a vanished player is now also always announced; that announcement could go missing
too.

*Technical:* the announcement moved into `removeFromQueue` in `src/services/queue.ts`, which takes
both players of a pair in one call and announces each match kind once; `dequeuePlayer`,
`expireStaleSearches`, `/vs/cancel` and both matchmakers go through it, and friend searches are
still never announced (`REPORTED_QUEUE_MODES`). `/vs/start` announces the new search when it is
still queued, instead of comparing the queue's length. Reference: `VsWorker.java:670-681`. #210.

### The server's log now shows when a matched player's game never gets ready

When two players are matched, each game loads the battle and tells the server it is ready. The
server wrote nothing down when that happened, so when a player's game froze while loading
(BSF-Client #87) the log could not say which player it was, or whether their game was still
running. The log now records when each player is ready and, 30 and 90 seconds after a match, names
any player who is not, with how long ago their game last asked for messages. The line written when
a battle ends now also says how it ended. Nothing changes for players.

*Technical:* `[BATTLE-LOAD]` lines from `markReady` and `startLoadChecks` in
`src/services/battle/Battle.ts`; `BattleEndReason`, passed to `finalizeSurrender` (also from
`src/services/auth/auth.ts`); `docs/observability.md` → *A battle never starts*. #408.

### Units can be promoted all the way, and a refused promotion no longer leaves renown looking short

Players reported that promoting a unit from level 2 to 3 went back to 2 at the next sign-in. The
server stopped one promotion short of what the game offers and refused the last one. It now uses the
game's own list of classes: each class's top rank, which class may advance into which, and the
game's prices of 20, 80 and 160 renown. Retiring a fully promoted unit refunds 260.

A unit that changes class has its numbers brought into the new class's range, and every promotion
sets the unit's ability rank, as the original server did. When a promotion or rename is refused,
the server sends the player's real renown balance, because the game lowers its counter before it
asks.

*Technical:* new `src/classRanks.ts` (30 classes from the stock `character_classes.json.z`; prices
from `stat_costs.json.z`); `roster.ts` (`planPromotion`, `statsForClass`, `refuseAndSendBalance`,
`computeRetireRefund`). #305, #388, #317.

### The size check on the session guides passes again, and four Steam sign-in sentences are corrected

The deployment traps file that every session reads first was over its size budget and failed the check on three pull requests. It now keeps only its instructions, and the reasoning lives in the development guide. Four sentences in the error-handling and client-contract guides still said the patched game moves straight to Discord when Steam refuses a sign-in; they now say it asks the player, and link to the client's account of it. The idea list gains two ideas set aside in the BSF-Client #97 review.

### Three safer answers when a player signs in with Steam

When Steam could not be asked whether a sign-in was genuine, the server answered as if Steam had
said no. Our patched game then moved a real Steam owner to Discord, into a separate, empty account.
That answer now says "try again later" instead, which the game's code does not treat as a reason
to move the player to Discord.

A made-up player number can no longer be larger than the biggest number the game can hold. Early
Discord accounts have numbers in that range, so anyone could take one first and lock its owner out.
A player who picked a bigger number is now turned away.

A name sent as something other than text no longer breaks a sign-in halfway, after the player's
old session has already ended. Names are also trimmed and kept to 32 characters.

*Technical:* `auth.ts` (`steamSignInRefusal` answers `409` plain text for `unreachable` and
`key-rejected`, `400` for the new `above-made-up` kind; new `displayNameFrom`, read before
`addSession`); `accountId.ts` (`LARGEST_MADE_UP_ID`, `steamRouteIdKind`). #391, #375, #382.
### Test runs on Windows crash far less often

On Windows a test run sometimes stopped with "Worker exited unexpectedly" and no failed test,
which blocked commits. Node itself was stopping the helper that runs the tests, mostly because of
the JavaScript engine's two optimising compilers, the parts that turn busy code into machine code
while the tests run. The database library, which the settings blamed, was not the cause. The tests
now run with those compilers off: the three busiest test files went from 11 crashed runs in 60 to
none, and the whole suite from 7 in 20 to 3 in 40. A rarer crash remains (#400). Nothing changes in
the server or the game.

*Technical:* `vitest.config.ts` `test.execArgv: ["--no-maglev", "--no-turbofan"]`; new
`scripts/repeat-test.ps1` and `scripts/worker-exit-probe.cjs`; `docs/Development.md` → *When a test
worker crashes*. Closes #358.

### Starting a Discord sign-in no longer gets slower when many are waiting

Each time a player started a Discord sign-in, the server counted every sign-in already waiting,
one by one, to check it was under its limit of 10,000. The more were waiting, the longer each new
one took. The test that fills the server to that limit took about 20 seconds on a Windows PC and
ran out of time, which blocked commits. The server now keeps its waiting sign-ins in a list that
knows its own length, so the check takes the same time however many are waiting.

*Technical:* `src/services/auth/discordHandoff.ts` — `byKey` / `byCode` are now `Map`s and `handoffCount`
reads `byKey.size` instead of `Object.keys(byKey).length`; new test for built-in names as a code or key
in `discord.test.ts`. Closes #393.

### The server is ready for players to sign in with Discord when Steam will not start

A player whose Steam cannot start the game had no way in. The server can now hand a sign-in over to
the player's web browser. The game asks the server for a short code, shows it, and opens a page
on our server showing the same code. The page asks the player to check that the two match, then
sends them to Discord's own Authorize page. Once they have authorised, the game signs in as that
Discord player, with the same number every time. The code lasts five minutes, and the sign-in
works once. Players cannot use this yet: the game has to change first. The old Discord route,
which ended in a link Windows could not open, is gone.

*Technical:* new `src/services/auth/discordHandoff.ts`; `discord.ts` (routes `POST /login/discord/handoff`,
`POST /login/discord/handoff/poll`, `POST /login/discord/start`, HTML pages; `POST /login/discord/session`
and every `bsf://` redirect removed); `auth.ts` (password `discord:<key>` branch at the top of the sign-in
route; shared `finishSignIn`); `app.ts` (session gate's JWT branch and its `409` removed). #251, closes #29.

### Every player keeps one number of their own

The game knows each player by a small number. The server used to work it out again from the
player's Steam or Discord account at every sign-in, and two different accounts could end up with
the same one: they shared a leaderboard record and could never be matched against each other.
Discord players also showed on the leaderboard as "Player" and a number. Now each player is given
a number once, at their first sign-in, and it is kept; no two players can hold the same one.
Existing players keep theirs. One pair on the live server already shared a number: the newer
account keeps it and its record. A Steam sign-in can no longer open a Discord player's account.

*Technical:* migration `006_account_numbers.sql`, `src/db/accountNumbers.ts`,
`src/db/accountNumberSeed.ts` (run from `connection.ts`), `auth.ts`, `discord.ts`,
`leaderboard.ts`. #140, #159, #166, #375.

## [1.1.0] - 2026-10-15

Announced to players in [Community Update #373](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/373).

### Every "download the game" link now leads to the working client

New players had no working download: the front-page and contributor guides linked to pages that
held a zip that would not start, or did not exist. They now link to the client's releases page,
which carries the original game set up for the community server. The guides say Steam must be
installed and running, because without it the game stops with a Steam error. The recipe for
building the zip now says to copy the whole install folder and to publish as a draft first,
because a published release cannot be fixed. A launcher for players with no Steam is recorded
as an idea, with its reasoning, and not built.

*Technical:* `README.md`, `bsf-server/README.md`, `CONTRIBUTING.md`, `docs/Development.md`
("Creating the GitHub Release Zip"), `docs/extracting-the-game-client-source.md`,
`docs/idea-triage.md`, `data/client-README.txt`. #47.
### Players are greeted with a message of the day when they sign in

There was no way to tell players about something coming up, such as a Battle Hour, without
changing the server's code. The operator now writes one line as the title of
a post in a GitHub Discussions category that only maintainers can post in. Each player who signs
in sees it as a chat line and, for 30 seconds, as the game's red notice. A change reaches players
within about 10 minutes, with no access to the server machine needed. Signing in never waits on
GitHub: the server keeps the last message it read, and removes the characters chat would treat
as formatting. The steps are in the deployment guide.

*Technical:* `src/services/messageOfTheDay.ts`; `ServerClasses.SYSTEM_MESSAGE`
(`tbs.srv.util.SystemMsg`); `Session.lastNotice`; optional `MOTD_DISCUSSION_CATEGORY`; see
`docs/Deployment.md` → *The message of the day*. #269.

### Players see in chat how many others are online, and when it is busy

With few players, a match needs two people online at once, and a player looking at an empty
queue could not tell whether to wait or come back later. When a player signs in, the game's chat
now tells them how many players are online and the busiest hours of the past four weeks, in UTC.
Everyone else, including players in a battle, is told the new count, at most once a minute. The
lines give numbers only, never a name, and need no change to the game.

*Technical:* `sendPlayerNumbers` in `src/services/auth/auth.ts`, text built in
`src/services/playerNumbers.ts`, four-week query `getBusyHourDays` in `src/db/activity.ts`;
see `docs/observability.md` → *What players see in chat*. #337.

### A Steam sign-in now has to prove whose it is

When the game signs in through Steam it sends a Steam number and a proof that the player
owns it. The server read the number and ignored the proof. A server given a Steam key now asks
Steam whether the proof is genuine and whose it is, and refuses a real Steam number that fails;
the game shows "Login failed". The refusal happens before anything of the real player's is
touched. Made-up small numbers, which players without Steam use, work as before. Numbers larger
than any Steam number are now refused on this route. A server with no key otherwise behaves as it did and says so when it starts.
While Steam is unreachable, Steam players cannot sign in.

*Technical:* `STEAM_WEB_API_KEY`; `checkSteamTicket` and `probeSteamKey` in
`src/services/auth/steamTicket.ts`; `steamRouteIdKind` in `accountId.ts`; the sign-in route in
`auth.ts` (`401`, or `400` above the range); the `[CONFIG] Steam proof check:` line in
`src/index.ts`, read by `scripts/deploy-common.ps1`. #326.

### The weekly player numbers can be printed without the list of accounts

The script that shows how many people played each day was written to check a restored backup, so
it printed every account's Steam or Discord id, username and renown before the numbers. Anyone
copying its output into an issue or onto Discord risked pasting those ids along with the totals.
A new option, `--numbers`, prints the numbers alone. A mistyped option now prints how to run the
script and stops, where before a typo in the wrong place printed every account. A normal run
without it prints what it always did; a second file name, or one starting with a dash (write
`./-name`), is now refused. This changes nothing in the game or the server.

*Technical:* `--numbers` (and `--help`) in `deploy/inspect-db.mjs`, which now exits 1 under
`--numbers` when the file cannot be read; new
`test/deploy/inspect-db.test.ts`, which runs the script as a command against temporary database
files; `test/deploy/**` added to `vitest.config.ts`; `docs/observability.md` → *Player numbers*.
#283.

### Three rules the guides used to state are now checked on every change

Three rules lived only as paragraphs somebody had to remember to read. Each is now a test. One
checks that a stranger cannot reach any game route except signing in. One sends each of the thirty
kinds of request the game repeats by itself a refusal that will never change, and checks the answer
is not one the game repeats for ever. One replays seventeen requests recorded from the real game in
2022 and checks our answers have the same fields as the original server's. The test that compared
two different clocks, and failed now and then on Windows, reads one clock. None of this changes
what the server does.

*Technical:* `test/protocol/` (`session-required`, `permanent-no`, `replay`, `shape`, `routeTable`,
`captures/`); `asyncRouter.ts` no longer wraps a mounted router; `activity.integration.test.ts`. #345.

### The build now rejects unused code, and the test code is type-checked too

The build now fails on an import, variable or function input that is never used, and on a function
that returns a value on some paths but not others. The test code, which the build never examined,
gets the same check as the first step of `yarn test`. `yarn format` puts every TypeScript file in
one layout, and a single commit already did so for all of them. None of this changes what the
server does.

*Technical:* `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns` in `tsconfig.json`;
`tsconfig.test.json` and `yarn typecheck:test`; Prettier (`yarn format`, `yarn format:check`). The
layout commit is listed in `.git-blame-ignore-revs`.

### New automatic checks that report problems but do not block anything yet

Every pull request now gets a summary of code that is too long or tangled, files and packages that
nothing uses, copy-pasted blocks, text that is not in the standard layout, changelog entries and
pull-request descriptions that run long, and changes too big to review comfortably. Committing with
the project's commit script prints a quick version for the files being committed. Nothing is
blocked: after a couple of weeks we will keep the checks that proved useful and drop the noisy
ones. The server itself does not change.

*Technical:* ESLint (`eslint.config.mjs`), knip, jscpd, `scripts/check-word-caps.js`,
`.github/workflows/quality-report.yml`; `scripts/verify-and-commit.ps1` runs ESLint and Prettier on
staged `.ts` files. Rules and thresholds come from the audit on issue #341; tracked in #343.

### Reviews go deeper on riskier changes, and each one leaves a short record

Every change used to get the same two-reviewer check before its pull request opened. A change is
now sorted by the files it touches: sign-in, battles, the addresses the game calls, stored data
and deployment get both reviewers, and everything else gets one. A review stops after two rounds
and hands anything still open to the maintainer. It also checks the work against criteria written
on the issue beforehand, and leaves five lines in the pull request saying what it found. The new
issue pages ask for those criteria, and a pull request is labelled with its tier. Nothing
is blocked. The server itself does not change.

*Technical:* `.github/review-tiers.json`, `scripts/review-tier.js`,
`.github/workflows/review-tier.yml`, `.github/ISSUE_TEMPLATE/`, the `bsf-review` skill.
`scripts/check-word-caps.js` no longer counts the record or hidden comments. Tracked in #344.

## [1.0.0] - 2026-10-05

Announced to players in [Community Update #339](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/339).

### A crashed game no longer stays signed in while others search

The server signs a player out once their game has gone 30 minutes without asking for messages.
It used to count most messages it sent them as a sign they were still there, and whenever anyone
searched for a match it sent a queue update to every player not in a battle. So a game that had
crashed stayed signed in, still invitable and with its lobby open, for as long as anyone was
searching. Now only the game's own requests for messages count. When both players in one battle
have gone, both are now cleared at once. Known limit: a device asleep for more than 30 minutes is
signed out, as it already was on a quiet server (#246).

*Technical:* `reapStaleSessions` in `src/services/auth/auth.ts` compares `Session.lastPollAt`
with `SESSION_TTL_MS`. `Session.lastActivity` is removed, and `pushDataPassive` is folded into
`pushData` (its callers were in `src/services/friends.ts`). Tests in
`test/routes/{session-reaper,friends,lobby}.test.ts` and `src/services/auth/auth.test.ts`.

### A crashed opponent no longer freezes a match

When a player's game crashed in a match with no turn clock, the opponent could wait up to 35
minutes. Now the server checks once a minute that both games are still asking for messages, as a
running game does even while its player thinks. One silent for five minutes surrenders, so the
opponent wins within about six; if both are silent, the battle ends with no result. With a clock,
a player who crashes just after moving now loses, not the opponent waiting on them. Signing in
again or out mid-battle now counts as a surrender; before, the opponent never got a result. And
only a player who has joined a friend lobby can change its settings (#224).

*Technical:* `CLIENT_GONE_MS` (5 min), `STILL_ASKING_MS` (30 s) and `NO_TIMER_SWEEP_MS` (now 60 s)
in `refreshTurnDeadline` in `src/services/battle/Battle.ts`, reading `Session.lastPollAt`;
`finishBattleForLeaver` in `src/services/auth/auth.ts`, shared by the session reaper, `addSession`'s
eviction and `/logout` (which now also logs a sign-out outside a battle); `/options` in
`src/services/lobby.ts` requires `joined` and clears every member's `ready`. A normal close of the
game already surrendered before this (`BattleFsm.cleanup`, decompiled client). Known limits: a crash
during deployment, before the first turn, is still left to the 30-minute session clean-up; a device
asleep for five minutes in a no-clock match counts as gone; after a re-login, that battle's kill
credit is lost at the new session's next roster change, and its renown shows only after the next
sign-in — before, nothing was saved at all. Tests in `src/services/battle/Battle.turnDeadline.test.ts`
and `test/routes/{session-reaper,lobby,auth}.test.ts`.

### Deploying is one command, for the test server and the live one

Deploying meant typing the deploy guide's commands one by one on the server, where a slip could skip
the backup or deploy from a stray branch. Two scripts now run those steps from the workstation:
`deploy-test.ps1` sends any pushed branch to the test machine, and `deploy-production.ps1` sends
`main`, and nothing else, to the live server. Each shows what is about to change and waits for an
answer; for production that answer is the machine's name. Production stops, unchanged, if the
machine's files are not clean and on `main`, if the backup fails, or if the machine would not end on
exactly the commit shown. The closing line says whether the rebuild put a new server in place or
left the running one alone, as it does when only docs or scripts changed. A third script,
`launch-game-test-server.ps1`, starts the game against the test machine.

*Technical:* `scripts/deploy-common.ps1` (`Invoke-Deploy`, `Invoke-OnVm`, `Get-DeployTarget`);
settings in the git-ignored `deploy-targets.local.psd1`; `launch-game-1p.ps1` and
`launch-game-2p.ps1` take reachability from `-ServerUrl`, 2p gains `-SkipPairingWait`. No automated
tests.

### Three gaps at sign-in are closed

The server let a request in without a signed-in player whenever its address ended in "11" — on
every route, not just sign-in, where "11" is the game's protocol version. A modified game could run
any route with nobody behind it. Now only the sign-in address gets in without a session (#193). The
page that starts a Discord sign-in could be opened without limit, keeping a token for every visit;
it now allows ten visits a minute from each address and holds at most 10,000 tokens (#301). And a
Steam ID written with a leading zero made a second account, with its own starting renown; the zeros
are now dropped, so each player has one account (#231).

*Technical:* `LOGIN_RE` replaces the `"11"` check in the session gate in `src/app.ts` (any 1–3 digit
version, settling #167); `discordStartLimiter` and `MAX_PENDING_STATES` on `GET /login/discord/` in
`src/services/auth/discord.ts`; the Steam sign-in route in `src/services/auth/auth.ts` accepts only a
string or a safe-integer number, stores `BigInt(id).toString()`, and refuses `0` and anything above
2^64−1. The live database held no such ID on 2026-09-30. Tests in
`test/routes/{auth,errors,friends,login-rate-limit}.test.ts` and `src/services/auth/discord.test.ts`.

### A turn length the game never offers is now ignored

The game offers four turn lengths: no clock, 30, 45 or 60 seconds. The server accepted any whole
number up to 300 when searching for a match, and a battle takes the shorter of the two choices, so a
modified game could put a stranger on a one-second clock. The friend lobby stored anything it was
sent, and both games send it back at match start, so either player could do the same there. Now
only the four real lengths are accepted: anything else gets 45 seconds at match search, and leaves a
lobby's setting alone (#222).

*Technical:* `normalizeTurnTimer` and `ALLOWED_TURN_TIMERS` in `src/const.ts` (`MAX_TURN_TIMER_SEC`
removed), used by `/vs/start` in `src/services/queue.ts` and the three writes in
`src/services/lobby.ts` (a new lobby falls back to 30, the game's own default). `sharedTurnTimer` is
unchanged. A developer's `--turn N` launch option now works only for those four values. Tests in
`src/const.test.ts`, `test/routes/queue.test.ts` and `test/routes/lobby.test.ts`.

### The server no longer accepts a whole roster from the player

An old server address let a signed-in player replace their whole roster, stats included, with one
they sent, and battles then used those stats within each class's limits. The game itself never used
it — party changes go through a different address — so only a modified game could. It has been
removed; a request to it is now refused and nothing is saved (#323).

*Technical:* `POST /services/account/update/:session_key` removed from `src/services/account.ts`;
a signed-in request to it now gets `400` from the catch-all in `src/app.ts`. The decompile's only
`services/account` callers are `AccountInfoTxn` and `TutorialCompletedTxn`, and party changes use
`/roster/party/arrange`. Its six tests are replaced by one in `test/routes/account.test.ts`.
`docs/gameFlow.md:42` wrongly said party changes used it; the `.claude/rules/gotchas.md` entry about
it is deleted, and what it knew is in `docs/idea-triage.md`.

## [0.9.0] - 2026-09-26

Announced to players in [Community Update #325](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/325).

### Promoting or training one hired unit no longer changes other units

Each kind of unit you can hire is built from a template. A hired unit got the template's name
and class but not its own set of stats: it used the template's set. So every unit of that kind hired
since the last restart shared one set of stats with the template itself. Promoting or training one of them changed all of them, and every later hire of that
kind — for every player — started at the new rank. The game then showed rank 1 and offered a
promotion the server refused as "already at max rank", and retiring such a unit refunded renown for
promotions nobody paid for. This only became reachable once the game could address a new hire at
all (#321). Each hire now gets its own copy.

*Technical:* `src/services/roster.ts` hire builds the unit from `structuredClone(template.def)`
instead of a spread, since `/unit/promote` and `/unit/stats/purchase` mutate `stats` entries in
place and `PURCHASABLE_UNITS` is module-level. Test in `test/routes/roster.test.ts` (hire → promote
→ hire). Units already saved with the shared stats keep them; affected accounts were testers only.

### Hired units keep the game's name for them, and roster actions no longer repeat for ever

When the game hires a unit it names it itself ("archer_0") and keeps using that name. The
server stored the unit under a name of its own, so all session long retiring, promoting or
training it was answered "not found", which the game repeats every second or two without end, and putting
it in the party was quietly refused. A retire whose answer got lost looped the same way. The server now
keeps the game's name, answers a repeated retire or hire with "done" and changes nothing, and refuses
what a second try cannot change with an answer the game does not repeat. A repeated promotion, stat purchase or
new barracks row is still applied again, as the original server did.

*Technical:* `src/services/roster.ts` — hire stores `new_unit_id` as sent (the `_start_` renaming is gone), requires it to be text matching `^[A-Za-z0-9_]{1,64}$`, answers `400` for an unknown template, and treats an id clash as a repeat (`200`, no charge, no push) only when the new `Session.hiredIds` set (`src/services/auth/auth.ts`) holds that id (no time limit; a retire removes it) and the class matches, checked before renown and space; retire answers `400` for a `unit_id` that is not text and `200` with one log line for a unit not in the roster; promote and stat purchase answer `400` for an unknown unit. `src/services/battle/Battle.ts` — `killReports`, `unitKillCounts` and `killReportKillers` are made with `Object.create(null)` at both levels (#311 rule), since a hire id may now be a built-in word. Tests in `test/routes/roster.test.ts` and `src/services/battle/Battle.test.ts`. Closes #164 and #304.

### After a battle, the game no longer asks the server the same thing for ever

When a battle request gets "not found" back, the game asks again every two seconds for as long as it
stays open. The server forgets a battle 30 seconds after it ends, but a player still reading the
results sends "leave battle" when they close them, and a timer the game forgets to stop asks about the battle
once more after it is over. Both got "not found" and were repeated without end; on the live server
this put the storm-at-sea network warning on screen. Both now get an answer the game does not
repeat, and so does every address we have not built; a store purchase, which uses one, now ends in
"Purchase Failed". A player whose battle was cleared away also gets the queue counts again.

*Technical:* `src/app.ts` gains a fallback on `ServiceRouter`, after every router, answering `400` to any unmatched `/services` address and logging it, for a signed-in player only, with every key-shaped segment blanked. The battle middleware in `src/services/battle/Battle.ts` answers `400` for a missing or non-string `battle_id`, and for a battle not held an empty `200` (`400` for `/query`, which the game re-asks after every success), logged as `[BATTLE] late <route>` with the account; `battleHandler.removeBattle` clears `battle_id` on every session still naming that battle. Tests in `test/routes/battle.test.ts` and `errors.test.ts`; `download.test.ts` rewritten, since its routes cannot be reached (#308). Game side: `BattleStateTurnRemote → handleCleanup` never stops its turn timer. Part of #164.

### The renown counter now shows a player's real balance after a battle and after expanding the barracks

The game sets its renown counter to whatever balance the server sends. After a battle the server
sent only what that battle paid, so a player with 500 renown who earned 13 saw 13 — and 0 after a
friendly match — until they signed in again. Expanding the barracks sent nothing, so the counter
stayed 60 too high. The game uses that counter to decide what a player can afford, so it could
refuse purchases they could pay for, or offer ones they couldn't.

Every change to a player's renown now sends their whole new balance. Hiring is the one exception:
the game takes that cost off itself when the server replies, and a balance arriving first would
take it off twice.

*Technical:* new `renownMessage()` in `src/services/account.ts`, used by `endgame()` in `src/services/battle/Battle.ts` (success and failed-save paths; no message when `accountData` is null), `/unit/promote`, `/unit/rename`, `/unit/retire`, `/unlock` in `src/services/roster.ts`, and `/debug/renown` in `src/app.ts`. `/unit/hire` is left out on purpose: the game lowers its counter in the reply's success callback, and a pushed message can arrive first. Tests: `Battle.endgame.test.ts`, `test/routes/roster.test.ts`. Docs: `dataStructures.md` → *RenownMessage*. Fixes #307, #306.

### A few built-in words were accepted as a sign-in key

Nearly every game request ends in the player's sign-in key, and the server looks that key up in its list
of signed-in players. That list came with a few built-in names of its own, so a request using one of those
names as its key was treated as coming from a signed-in player who does not exist. Someone who never
signed in could therefore send requests the server should refuse — a chat message to every player, with
no name on it, for one. The list of battles had the same flaw. Both lists are now built with no
built-in names. Such a key is refused, and such a battle id is answered like any battle the server
does not hold.

*Technical:* `sessions` in `src/services/auth/auth.ts` and `battles` in `src/services/battle/Battle.ts` are created with `Object.create(null)` instead of `{}`, so names inherited from `Object.prototype` no longer resolve in `sessionHandler.getSession("session_key", …)` or `battleHandler.getBattle`; the session gate in `src/app.ts` therefore answers such a key `403`, as for any segment not shaped like a key. Tests in `src/services/auth/auth.test.ts`, `src/services/battle/Battle.test.ts` and the new `test/routes/built-in-words.test.ts`. Fixes #311.

### Reviews now use two AI helpers instead of four

The AI assistant checks work before a pull request with helper sessions. There used to be four,
together costing about a fifth of all usage. Now one does the three checking jobs in turn, and a
second tries to disprove the change's key claims. The steps moved out of the server's guide, which
a little under half of all sessions read, into a skill that loads only for a review. The main
guide adds three rules: code only until 2026-10-08, one folder per parallel session, and next-step
prompts kept on their issues.

*Technical:* new `.claude/skills/bsf-review/SKILL.md`; `bsf-server/CLAUDE.md` budget 29,700 →
24,300 bytes; ask rules for `git -C <folder> push`. Re-scopes #278.

### The server's guide is a tenth smaller, and a new guide file now needs a size limit of its own

The guide handed to every AI-assistant session that works on the server had grown back
after being cut in half. Some of what it carried was the story behind a rule — which review caught
what, and when. Five of those stories have moved to the page kept for them, which nobody reads unless they
go looking; the guide keeps each instruction and links to its story. Its size limit has come down to
match.

The size check also had a hole: it watched a fixed list of files, so splitting a guide into a new
file that is read the same way — which costs just as much — would have passed. It now fails on a
new guide file without a limit of its own.

*Technical:* `bsf-server/CLAUDE.md` goes from 32,140 to 28,759 bytes as committed, and its budget in `.github/workflows/context-budget.yml` from 33,000 to 29,700. The cases behind five of its rules move into `docs/retrospectives.md` — *Where the errors in the client contract were (2026-08-11)* and *What only the refuter caught (#181)* under *Reviews: the cases behind the rules*, a new *Moving text between documents* section, and *Replacing a unit is a fresh measurement (2026-09-09)* — and the captures paragraph under *"Did Stoic do it, or did we?"* is deleted, because the guide's opening lines and `docs/Development.md` → *Official Fiddler Captures* already carry it, `factionsTrimmed` included. The routing table now reads *how we work, the instruction only → this file, which has a size limit*, and sends *the case behind a rule here* (no longer only a review rule) to `docs/retrospectives.md`. `context-budget.yml` lists every tracked `CLAUDE.md` and `.claude/rules/**/*.md` with `git ls-tree -r -z` and fails on any without a budget line, or on finding none at all; drops the totals line and the copied routing table (four of the six unwatched citations #300 names); renames the inner `entry` to `tree_line`; and glosses `core.autocrlf` and `.gitattributes`. `docs/README.md` drops the memory index's size, which had gone stale. Fixes #296 and #298; #298's colon-comment item was already done in `dd2ccee`. #309 tracks the files the check still cannot see, and the workflow's comments now say so.

### One restart could stop players signing back in

Sign-ins are capped at five a minute from each address, so nobody can hammer the login
page. But a second program takes the traffic first and passes it on, and the server had
never been told that, so every request looked as though it came from that one program --
and the five a minute were shared by everybody at once: five sign-ins a minute for the
whole server rather than for each person. The sixth is turned away, and the game does
not try again by itself. The server is now told that exactly one program stands in front
of it, and only where one really does.

*Technical:* adds `trustProxy()` to `src/const.ts` and a conditional `app.set("trust proxy", 1)` in `src/app.ts`, called after `config()` so it is read once dotenv has run. Express 4.18.2 compiles a numeric hop count to `(a, i) => i < val`, which `proxy-addr` 2.0.7 then walks, so `req.ip` becomes the **rightmost** `X-Forwarded-For` entry -- the one the immediate peer wrote -- and anything further left is never reached; `true` would trust the whole chain and return the leftmost, which `express-rate-limit` 8.5.1 only logs once per process as `ERR_ERL_PERMISSIVE_TRUST_PROXY` rather than refusing. `TRUST_PROXY` is set in `docker-compose.yml`'s `app.environment` block rather than `.env`, because a Compose `environment:` entry overrides `env_file:` and that file is what puts Caddy in front; unset means off, and an unrecognised value throws at `src/app.ts` import time, so `vitest.config.ts` pins it empty beside `STARTING_RENOWN`/`SKIP_TUTORIAL` -- without that pin a stray export would fail every `test/routes` file. `src/index.ts`'s `[BOOT]` line now prints `trust_proxy=${app.get("trust proxy")}`, read back out of Express rather than re-parsed. New `test/routes/login-rate-limit.test.ts` rebuilds the app under `NODE_ENV=development` (the limiter's `skip` disables it under `test`) and sends empty bodies, since the limiter counts a request before the handler answers `400`. Replaces the stale `auth.ts:207-214` / `auth.ts:203-205` anchors in `docs/security.md` and `docs/error-handling.md` with prose, per `error-handling.md`'s own rule, and records two boundaries in `docs/security.md`: a delivery network placed in front of Caddy would silently re-open this, and `/login/discord/*` has no cap at all (filed as #301).
### The guide every session reads is a fifth smaller, and now has a limit

Some guides reach a session before it does any work, so every word is paid for, needed or not. The
one every session reads was largely lookup tables — which copy of the original game to read, and
which twelve of its files are out of date. They have moved to the reference page meant for them,
which nothing reads automatically. Checking them settled an old doubt: the fifty files carrying the
shape of every message between game and server had no saved comparison report, and re-running it
shows them unchanged.

A new build check now fails any pull request pushing one of those guides past a set size. The last
one cut in half grew back by 59% in eleven days, and nothing noticed.

*Technical:* moves `## Reference Codebases` out of the repository-root `CLAUDE.md` (14,891 → 11,939 bytes as committed) into `REFERENCE.md` under a new `## Which mirror to use`; repoints `README.md:24` and `bsf-server/CONTRIBUTING.md:634` at `REFERENCE.md#which-mirror-to-use`, and drops `REFERENCE.md`'s pointer back. Re-runs `pass2-sig.py` (2026-09-20) over all 381 paths in `in-both.txt`: 369 identical, 12 differing, and `tbs/` 50 of 50 — `engine` (259/249/10) and `game` (72/70/2) reproduce the saved 2026-05-16 reports name for name, which is what shows the re-run was pointed at the right trees. Only `engine` and `game` had saved reports, hence the doubt; "369 of 381" stands, and the note that the protocol layer is unchanged is restored as measured rather than assumed. Records that 36 of the 381 match only because neither side declares anything the parser recognises (one of them under `tbs/`). Adds `.github/workflows/context-budget.yml`, measuring with `git ls-tree -l` rather than `wc -c` so the number matches the committed sizes quoted elsewhere; it rejects a budget that is not a number (which otherwise errored inside the `if`, was swallowed, and left the file silently unbudgeted) and any tree entry that is not a regular file (a symlink reports its target's length as a plausible size). Corrects the document count from 23 to 24 in the three places `docs/README.md:98` names. Records the 82-session auto-load measurement in `docs/README.md` — this folder's guide 35, code traps 34, database rules 9, operational traps 8, `REFERENCE.md` none — with the rolling-window, subagent and `MEMORY.md` limits of that count, and the regrowth case in `docs/retrospectives.md`. Files #295 (save a `tbs` report and repoint the script in place) and #296 (bring `bsf-server/CLAUDE.md` back down, which this budget only holds at 33,000).

### Every piece of work now says which release it belongs to, and the priority labels say how bad, not how soon

Choosing what to build next needed a priority decision that nothing was making, so work drifted to
whichever document was easiest to improve. There are now three releases. **v1.0, "a server strangers
can trust"**, is nine security and correctness fixes and nothing new for players. **v1.1, "more
players able to play"**, opens the game to people without Steam. **v1.2** is deferred on purpose, so
it stops competing for attention. The priority labels used to mean "do this next", which is what the
board's *Now / Next / Later* already said; they now say how bad a thing is if nobody fixes it. Three
issues that described one line of code became one issue, and a report about banners the game draws
moved to the game client's own repository.

*Technical:* milestones `v1.0`/`v1.1`/`v1.2` created on `BSF-Custom-Server` (v1.0 = #222, #164, #193, #231, #140, #198, #284, #246, #224; v1.1 = #251, #29, #159, #47; v1.2 = #275 and its six sub-issues, #199, #201, #202, #200). #167 and #217 closed as duplicates of #193 — all three are the `sessionKey !== "11"` gate at `src/app.ts:136` — with #167's protocol-version reasoning and #217's `STEAM_OVERLAY_RE` fix shape folded into the survivor. #212 transferred to `BSF-Client` as #53, losing `P1` because that repo has no `P` labels. `P0`–`P3` label descriptions rewritten as severity; #231 and #284 raised to `P1` under the new wording; #284's board Confidence set to *Reasoned* since it is read from the code and not yet observed. #47 rewritten and retitled: its `[todo]` was already resolved, but `CONTRIBUTING.md:27` pointed at `BSF-Custom-Server/releases/latest`, which answers `404` because every release on both repositories is marked pre-release — repointed at `BSF-Client`'s `Beta` tag. Board view 9, *By release*, groups by the built-in Milestone field; grouping cannot be set through the API, whose `ProjectV2ViewConfigurationInput` accepts only `visibleFieldIds`. Two command traps added to `.claude/rules/ops.md`, and the note about stopping the retired priority sentence from creeping back is in `docs/idea-triage.md`.

### The changelog now says what shipped and when, instead of one four-month pile

The changelog had not marked anything as released since May 2026, so every change since then sat in
one list of unreleased work — 68 entries, 1,409 lines. Four server updates went out in that time and
each was announced to players, but the changelog recorded none of those moments, so nobody could tell
from it what was live and what was merely merged. Those four announcements are now release headings,
each linking to the update players actually read, and everything up to the 19 June 2026 update has
moved into a separate archive file. Not one entry was reworded on the way across. The main file falls
from 228 KB to 67 KB.

*Technical:* `CHANGELOG.md` split at the 2026-06-18/2026-07-19 entry boundary; the older lines moved verbatim into `docs/changelog-archive/CHANGELOG-2026-H1.md` (tracked, and outside the container image since `docs/` is in `.dockerignore`). Release headings inserted from the announcement discussions: `[0.5.0] 2026-05-18` (#65), `[0.6.0] 2026-05-26` (#106), `[0.7.0] 2026-06-19` (#142) in the archive, `[0.8.0] 2026-09-03` (#245) in the live file, 7 entries left genuinely unreleased. Entry dates recovered with `git log -S` on each heading and cross-checked against what each announcement claims. `.github/workflows/path-rot.yml` changelog skip widened from `:!**/CHANGELOG.md` to `:!**/CHANGELOG*.md` plus `:!CHANGELOG*.md` — `**/` needs at least one directory, so both are required — which is item 1 of #255 and stops the archive's historical file names failing future delete-or-rename pull requests. Citations repointed in `docs/dataStructures.md`, `docs/serverEndpoints.md`, `docs/observability.md`, `docs/Deployment.md` and `docs/Development.md`; index row added to `docs/README.md`; archive added to the `$allowed` list in `scripts/check-docs.ps1`. `package.json` name and description corrected (`bsf_server_tesing`/`ye`); version left at `0.0.1` deliberately, since nothing reads it and the changelog heading is the version that matters. Convention to stop this recurring: #292.

### Two-player test battles on one PC now start reliably

Testing the game with two players side by side in one window had stopped working: five launches in a
row started no battle at all. Two separate faults in the game were behind it. The player who gets the
sound runs out of memory loading the battle music, so never finishes loading and never tells the
server it is ready. Either player can be left on the "found an opponent" screen, whose countdown
starts only if it has finished drawing when the match arrives. Both launch scripts now turn the sound
off for both players and hold pairing back for ten seconds with a new test-server-only setting,
clearing it when the game closes. Five launches in a row now start a battle.

*Technical:* `--sound false` in `launch-game-2p.ps1` and `launch-game-2p-quickbattle.ps1`; new dev-only `POST /debug/match-delay` (`src/app.ts`) driving `setDebugMatchDelay` and the `joinedTooRecently` check in `findBestMatch` (`src/services/queue.ts`), capped at 60000ms so a hold cannot outlast the 5-minute `expireStaleSearches` drop; both scripts poll for the game process and clear their settings from a `finally`; `test-2p-match.bat` clears a delay left behind by a crashed launch. Client-side fixes tracked as BSF-Client #49 and #50; the investigation is BSF-Client #7.

### The server now counts sign-ins, match searches and players online, so we can tell whether anything brings players back

Until now the server could not say how many people played: a sign-in left no record of when it
happened, nothing counted who was online, and match searches left only a log line. So no attempt
to bring players back could be judged. The server now keeps one row of totals per hour in the
database — sign-ins, different players that day, new and returning players, searches started and
how many found an opponent or timed out, and the most players online at once. It stores totals
only, never who. "Online" counts only games still asking the server for messages, since a crashed
game could otherwise look active for half an hour or more. The database inspection script prints
the last week.

*Technical:* migration `005_activity_totals.sql` (table `activity_hourly`; column `accounts.last_sign_in_at`, backfilled to 24 h before the migration ran); `src/db/activity.ts`; `src/services/activityStats.ts` (`recordSignIn`, `recordQueueJoin`, `recordSearchesMatched`, `recordSearchTimeout`, hourly `[STATS]` line, sampler started in `src/index.ts`); `Session.lastPollAt`, `ONLINE_WINDOW_MS` and `countOnlinePlayers` in `src/services/auth/auth.ts`, refreshed in `src/services/game.ts`; timeout sweep moved into `expireStaleSearches` in `src/services/queue.ts`; new section in `deploy/inspect-db.mjs`; `session_count` described correctly in `docs/dataStructures.md` and `docs/serverEndpoints.md`. #267.

### The work list now lives on a public board, not in a document

What we planned to work on next used to be a long table in a document. It repeated what
each issue already said, the two copies drifted apart, and three rows turned out to be wrong. The
list now lives on a public GitHub board covering the project's repositories, where the state of
each piece of work is a field rather than a sentence, and one issue waiting on another is a link
GitHub shows on the card. The document is now a short pointer that explains the order. Eight pieces
of planned work that never had an issue now do, and the guides now say only the board records
whether work is ready, blocked or done.

*Technical:* `misc/Plan-Master-Roadmap.md` cut to a pointer (board `orgs/Banner-Saga-Factions/projects/3`); new `docs/retrospectives.md`; working agreement in `CLAUDE.md` → "The backlog, and how work moves"; issues #267–#275 filed; blocked-by links #201←#198, #202←#201, #273←#30; #275 parents #101/#112/#113/#115/#116/#117; present-tense status lines removed from eight `misc/` files and `docs/battle-simulation.md`.

### The traps file is no longer read by sessions that will never touch the code it describes

The list of deep traps this project keeps for AI assistants is read before any work
begins. Until now it was read before *every* kind of work — writing a plan, editing
the deployment guide, opening a container file — even though almost everything in it
is about editing the server's own source code. It had grown to about 33,000 bytes, so
roughly 56,000 bytes of reading arrived at the start of every session and three fifths
of that was traps. Of the 32 sessions that were handed it on 2026-09-10, fifteen never
opened the source at all and paid for all of it.

Three changes fix that. The traps file now names the parts of the project it applies
to, so a session that only reads or writes documentation is no longer handed it. The
two traps that were never about source code — which shell a command block expects, and
the flags two game clients need on one PC — moved to a small separate file that
deployment work gets instead, about a twentieth of what the traps file had been; a
third rule, about naming the machine a cloud command is aimed at, was written into it
fresh. And the largest entry, most of which was the reasoning behind
the rule rather than the rule itself, kept its instruction here and sent its reasoning
to the document that already owned the subject.

A session that only reads documentation now starts about 32,000 bytes lighter, a
deployment session about 30,000, and a session editing the server about 6,500.

Which places a rules file can be pointed at was then measured directly, because nobody
had ever checked and a pattern that matches nothing fails silently. All of the forms
in use work. The rule is the one a git ignore file uses: a pattern with no folder in
it matches on the file name wherever that file sits, while a pattern containing a
folder is pinned to the top of the server folder. Two traps for anyone re-checking it
are written down alongside the result, one of which voids the check invisibly.

Moving that one entry turned up four things its destination had never been told, and
all four are now recorded there: a refusal the code fixed nine days earlier and the
document still described as live, two lessons from a routing fix, and a caution
against reasoning from a refund change that has not shipped.

*Technical:* adds `paths:` frontmatter to `.claude/rules/gotchas.md` (`src/**`, `test/**`, `data/**`, `.env*`) and a new `.claude/rules/ops.md`; moves the `HttpAction.canRetry` entry's argument into `docs/client-contract.md` R10, and corrects R10's `/battle/query` live instance against `Battle.ts` (#213 made it an empty `200`); splits the trap routing row in `CLAUDE.md`; adds a `503` row to `docs/error-handling.md`; repoints citations in `docs/README.md`, `docs/FAQ.md`, `docs/Deployment.md`, `docs/Development.md`, `CONTRIBUTING.md` and both `launch-game-2p*.ps1`; updates the #258 row in `misc/Plan-Master-Roadmap.md`. Issue #258.

### The documents no longer say the same things twice, and there is now a front page listing them

The guide this project keeps for AI assistants is loaded before any work starts,
so everything in it is read whether or not that session needed it. More than half
of it described how the server is built — and most of that description already
existed, sometimes word for word, in the documents sitting beside it. One list
was duplicated outright: the pointers to the original Stoic code restated, almost
word for word, a table that already sat in a file one folder up. That file is only
linked, never loaded automatically — so this was a second copy to keep in step,
not a second copy being read.

The parts that were genuinely written down only there have moved to the documents
where somebody would look for them: how two players get paired, and how the
private-match lobby behaves. What replaced the section is six lines saying which
document answers which question. The guide is now a little over half the size
it was — 43 KB down to 23 KB — so a session begins about 2,600 words of reading
lighter. Some of that is spent again on three new working rules this change
earned, which belong in a guide about how we work in a way that a description of
the server did not.

Nine things turned out to be wrong, and all nine are corrected. Reading the old
and new versions side by side found five. The most consequential: the error document said in two
places that only a private match's owner may change its settings, while the code
has allowed any player in the room to do so since the turn-length change — and the
comment above that code said "owner-only" while its own check twenty lines below
said otherwise. Reading the moved text against the code rather than against the
copy it came from found four more that were wrong in both copies, so no amount of
comparing would have caught them.

Finally, `docs/` has a front page. Twenty-two documents had no index, so finding
one meant knowing its file name or searching all of them.

*Technical:* `bsf-server/CLAUDE.md` Architecture section (Request Flow, Session &
Real-Time Data Delivery, Matchmaking & Battle Lifecycle, Battle State, Endgame,
Lobby, Database Layer, Static Data Files, Reference server) deleted, 43,262 →
23,130 bytes; content moved to `docs/ARCHITECTURE.md` (Queue Service walk-through,
full `QueueItem` type, `killReports`/`unitKillCounts`/`endgameStarted`, Static Data
Files), `docs/serverEndpoints.md` (new "How the lobby behaves" — invariants,
divergences, `express.text`/`readBody` wire format, `ServerClasses.LOBBY_*`,
`exitAllLobbies`) and `docs/battle-simulation.md` (Elo constants, `Math.trunc`
parity, friendly-battle rule, declined FRIEND award). New `docs/README.md` indexes
all 22 documents; `README.md` Start Here cut 18 rows → 8. Corrections in
`docs/error-handling.md`, `docs/ARCHITECTURE.md`, `src/services/lobby.ts`. Links
repointed in `docs/security.md`, `docs/error-handling.md`, `docs/client-contract.md`,
`docs/gameFlow.md`, `misc/Plan-Master-Roadmap.md`,
`misc/Plan-Client-Contract-Third-Review-Corrections.md`, `src/services/queue.ts`,
`test/routes/battle.test.ts`. Relates to #255, #183, #213.

### A copy of this project is now a third of the size, and the server stops installing files it never opens

Most of what this repository held was not code. Three recordings of the real game
talking to Stoic's original servers — made in 2022, before those servers were
switched off — came to 5 MB, about two thirds of every file in it. They are
irreplaceable and they are the reason we know what the original server sent back,
but no part of the server ever opens them: they are reference material for a
person, not an input to the program.

They now live on a permanent download page attached to this project (the
`reference-captures` release) instead of inside the repository. Nothing was
thrown away, and every place in the documentation that told you to go and look at
them now says where to get them and how to unpack them. One extracted message
stays in the repository, because an automated test reads it and that test has to
work on a fresh copy with nothing downloaded.

Separately, six sample data files that no code reads were still being installed
onto the server inside the running container. They stay in the repository as
reference material but are no longer shipped.

Finally, two configuration files that GitHub was never going to run have been
deleted. GitHub only looks for these at the very top of a repository, and these
sat one folder down, where they had no effect. One was a copy of the real build
check, close enough to the real thing to be mistaken for it — the more expensive
kind of dead file, because it invites you to edit it and wonder why nothing
changes.

*Technical:* `data/game_captures/*.saz` untracked with `git rm --cached` (the
`*.saz` ignore rule already existed, so no new pattern was needed — a comment
above it now records where they went); `data/game_captures/extracted/raw/0058_s.txt`
stays tracked for `src/services/matchmaker0058.test.ts`. `.dockerignore` gains
`acc-backup.json`, `acc-new-units.json`, `battle.json`, `battlereadyData.json`,
`battleDataStructure.txt` and `client-README.txt` — each confirmed unread by
searching the whole repository; the `data/` files the running server opens are
`acc.json`, `accounts.json`, `first.json`, `lboard.json`, `build-number`, the
database it creates itself, and `factions.tar.gz` (the game download served by
`GET /download`, which is not in git and so is easy to overlook). Deleted
`.github/workflows/ci.yml` and `.github/workflows/todo-issue.yml`;
`docker_build_publish.yml` is left in place because issue #228 owns it. Capture
references updated in `CLAUDE.md` (4 places), `docs/Development.md` (4),
`docs/HISTORY.md` and `.claude/commands/stream-done.md`. Tracked server tree:
7.00 MB -> 2.11 MB; a clone limited to the latest version, 11 MB -> 3.4 MB; a
full clone, 13 MB -> 8.1 MB. What a full clone *downloads* is unchanged (the
packed history is 5.3 MB before and 5.5 MB after) — removing a file from the
current version does not remove it from the past, so only the checked-out half
gets smaller. See [`docs/idea-triage.md`](docs/idea-triage.md)
→ *Making the server machine download less than the project's whole past* for
what would be needed and why it was left alone.

### You can now tell at a glance which plans are live and which are finished

The folder of working documents had grown to twenty-five files with nothing to
distinguish work still in progress from work that finished months ago. Ten had
finished. Those are now kept on the maintainer's disk rather than in the public
copy of the project, and each of the fourteen that stayed opens with three lines
saying what state it is in, which issue tracks it, and when it was last touched.

Nothing was thrown away. Where a document explained why something was done, that
explanation was posted to the issue it belongs to before the file moved, so it is
still findable by anyone reading the issue.

Two pieces of work that had no issue now have one, because a plan with no issue
is invisible to everyone who does not already know it exists: **#251** for letting
people without Steam sign in and play, and **#252** for putting the game and the
server in one repository.

The steps for getting your own readable copy of the game's code were not a plan —
every contributor needs them — so they moved into the documentation suite rather
than being archived.

_Technical:_ `bsf-server/misc/` 25 tracked files -> 14; finished plans moved to the
git-ignored `misc/archive/`. `Plan-Extract-Client-Source-Code.md` renamed to
`docs/extracting-the-game-client-source.md`. Citations updated in `CONTRIBUTING.md`,
`src/services/queue.ts` (comment only), `scripts/check-docs.ps1`, `Plan-Master-Roadmap.md`
and five plans; roadmap archive-table entries now omit the `.md` ending so the
`path-rot` check does not read a historical record as a live citation.

## [0.8.0] - 2026-09-03

Announced to players in [Community Update #245](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/discussions/245).

### New players are no longer made to play the tutorial

Signing in for the first time used to drop you straight into a scripted tutorial battle, and the game
would not let you do anything else until it was over. Almost everyone arriving here already owns the
game and has played it, so this was a lesson nobody had asked for standing between them and their
first real match. Anyone setting up a test account met it too, every single time, and the only way
out was to sign in once, stop the server, edit the database by hand and start it again.

New accounts are now created as though they had already played the tutorial, so it never starts. This
is a change to how an account is *created*, so nobody who already has one is affected in either
direction: if you were part-way through the tutorial it is still waiting for you, and if you had
finished it you have not been sent back. A server operator who would rather new players did see it
can switch it back on without a code change.

Nothing was removed. The tutorial is still there, and the game's own `--tutorial` launch option still
plays it on demand.

*Technical: `skipTutorial()` + `DEFAULT_SKIP_TUTORIAL` in `src/const.ts`, read at call time so dotenv
load order cannot freeze it, overridable with the `SKIP_TUTORIAL` environment variable (`true`/`false`/
`1`/`0`; anything else warns once and falls back, and is never read as its opposite). Applied in
`upsertAccount` (`src/db/account.ts`) by adding `completed_tutorial` to the INSERT column list only —
the `ON CONFLICT` branch is untouched, which is what keeps this new-accounts-only — bound as `1`/`0`
because `node:sqlite` throws on a bound boolean. No migration; the column already exists and its
default stays `0`. `completed_tutorial` is the only thing the server sends that decides this; the
game has two inputs of its own that beat it (`FactionsState.as`) — its `--tutorial` launch flag, and
running offline, which skips the tutorial whatever we send. Closes #230.*

### The server moved to a new machine, and its backups now live somewhere else

The machine running the public server was deleted by accident. Everything on it went with it — every
account, every rating, every battle record — and none of it could be recovered. The player base
started again from nothing.

The reason nothing could be recovered is worth stating plainly, because the setup looked careful.
There *was* a backup routine, and it was documented, and it worked. It wrote its copies to a folder
on the server itself. So the copies were destroyed by the same event they existed to protect
against. A backup that lives on the machine it is backing up guards against a bad software update
and against essentially nothing else.

The replacement server now copies its database, every night, to Google Cloud Storage — a place that
survives the machine being deleted. Each copy is a few kilobytes, kept for a fortnight, and small
enough to sit inside Google's free allowance many times over. Copies are still kept on the server as
well, because restoring from those is faster; they are just no longer the only ones. The guide now
also says how to check that the stored amount is staying free, and what that check quietly misses:
the allowance is counted across everything you store, not one folder, and Google keeps charging for
deleted files for another week while hiding them from view. That second behaviour is now switched
off, so the number you are shown is the number you pay for.

Two related weaknesses were closed at the same time. The server's public address was never
reserved, so it can change whenever the machine is stopped and started again — which would leave the
server running perfectly while nobody could reach it. It now tells the naming service where it is,
every five minutes, so a changed address corrects itself. And the deployment guide had drifted badly
enough that following it start to finish could not have worked: it named a machine that no longer
existed, gave a folder to clone into that had moved four months earlier, described a different
operating system, and installed a piece of Docker by a name no Linux distribution publishes. It also
repeated a claim about Google's free tier that is no longer true — free storage for disk snapshots,
which Google used to offer and does not any more. A separate exercise on 2026-09-02 then ran the same
guide on a machine it does **not** describe — a different computer, a different account, a different
cloud project, which is the version an emergency actually needs — and found fifteen things wrong with
it. Those are corrected. Three parts have still never been run from start to finish: pointing a name
at the machine, the security certificate that depends on it, and a real upload to the storage bucket.

One further thing was caught by reviewing the new guide before publishing it, and it was the least
obvious part of the whole job. The nightly copy originally worked the way almost everyone does it:
bundle up the database files and send the bundle away. That is not safe for this kind of database.
It keeps recent changes in a second file alongside the main one and merges them across periodically,
and a bundler reads the two files a moment apart — so if a merge happens in between, the bundle
contains an old main file next to a newer change list. Restoring it replays those changes onto the
wrong starting point, and the result opens perfectly and is quietly wrong. On this server the
change list was forty-seven times the size of the database it belonged to, so almost everything was
in the part most likely to shift. The job now asks the database software itself for a copy, which is
a supported way to do it while the server is running, and checks that what came out really is a
database before sending it anywhere. A copy was then restored and read back to prove it works.

On 2026-09-02 that was taken a good deal further. A stored copy was restored into a second server
built from nothing on a separate account, and a real game client on the open internet signed in as a
player who had never existed on that machine. It is the mechanism that is proven, not a large body of
data — the player base restarted from empty the day before, so the stakes were zero, which is exactly
the right moment to find out whether something works. The guide's restore instructions were rewritten
around what that exercise actually did, because the ones it had could not restore the kind of backup
this server makes: followed literally they deleted the live database and then unpacked a bundle that
no longer exists. There is also now a section saying, in writing, what a second person could and
could not do — they can rebuild the machine, but they cannot read a backup or answer on the public
address, because both are held by one person.

*Technical:* new `docs/Deployment.md` Steps 0–7 replace the previous Steps 1–6 and absorb the
untracked `docs/HowToCreateNewServerVM.md`, which is deleted. Production VM is now `bsf-server-vm` /
`us-central1-a` / Debian 12 (was `bsf-community-server-vm` / `us-central1-f` / Ubuntu 22.04);
`35.209.221.226`; `bsf-server.duckdns.org`. Clone path corrected to `BSF-Custom-Server/bsf-server`
(compose files have lived one level down since the May 2026 reorganisation). Docker installed from
`download.docker.com`: `docker-compose-plugin` is Docker's package name and exists in neither
distribution's archive, though Ubuntu ships Compose v2 as `docker-compose-v2` in *universe*. Swap
raised 1 GB → 2 GB. Off-VM backups: `gs://bsf-community-server-db-backups` (`us-central1`, 14-day
lifecycle, soft delete cleared so `storage du` reports true billed size), written by
`/usr/local/bin/bsf-backup.sh` on a systemd timer — `VACUUM INTO` via `node:sqlite` inside the app
container, gzipped, `SQLite format 3` header asserted before upload; the earlier whole-volume `tar`
was replaced because it cannot produce a consistent set on a live WAL database (see
[sqlite.org/howtocorrupt.html](https://www.sqlite.org/howtocorrupt.html)), and a `:ro` mount forces
the unsafe method since WAL needs to create `-shm`. Writes need the `devstorage.read_write` access
scope (via `instances set-service-account`, which requires the instance stopped) *and* an IAM role;
note the default compute service account here already holds `roles/editor`, so the added
`roles/storage.objectAdmin` binding is belt-and-braces. DNS self-heal:
`/usr/local/bin/duckdns-update.sh` plus `duckdns.timer`, with `duckdns-set-token` validating token
shape at entry. New verification asserts `[BOOT] NODE_ENV=production` and a **POST** 404 from
`/debug/party-limit` over the public internet (`src/index.ts`, `src/app.ts:45`); a GET 404s either
way. Also corrected: `.env.example` documented `VS_WINDOW_POWER_TIME_SECS=90` and a per-player power
cap of 3–4, where `src/services/queue.ts:26` uses `20` and `VS_WINDOW_POWER_MAX = 4` uniformly;
`README.md` required Node ≥ 23.4 against `engines: >=24.0.0`; `docs/Development.md` single-player
launch line carried two `--server` flags. Let's Encrypt limits restated (5/week per identical
hostname set, 50/week per registered domain, 5 failed validations per hostname per hour). Noted:
`bsf-server/.github/workflows/` holds three unreachable workflow files; `docker_build_publish.yml`
last ran 2026-05-02 and all 29 recorded runs were `pull_request`, which it blocks from pushing — so
`docker.pieloaf.com/bsf-server:latest` was never published by it (#228). Rationale for choosing a
storage bucket over disk snapshots recorded in `docs/idea-triage.md`. Drill corrections: `--scopes` quoted and joined, `value(type.basename(),sizeGb)`, `grep` guard on the `/etc/fstab` append, `try`/`catch` round the debug-route probe, the `chown 1002:1003` removed (the container runs as root), the tar restore replaced by a single-file swap with a `sha256sum` check either side, header bytes 18/19 documented, and the inlined script bodies replaced by links to `deploy/`. New `deploy/inspect-db.mjs`. Filed #236 and #237.

### New players start with something to spend

Renown is the game's spending money — it hires units, promotes them, renames them and pays for
barracks space. A brand-new account was created with none of it. That never stopped anyone hiring,
because sixteen of the eighteen units on offer cost nothing, but it did mean a new player could not
promote, rename or improve a single one of them until they had played several battles. On a server
where a match can take a while to find, that is a wall at the front door rather than an early goal.

It turns out this was never a decision. The original game's server handed a first-time player three
things out of one starting-account file: a roster, a party, and a pile of renown. When a file of that
shape was brought across to this server the roster and the party came with it, and the renown was
quietly left behind — the number is still sitting in the file, unused.

New accounts now start with 10,000 renown. Hiring and fully promoting a completely full barracks —
all seventy-two places, every unit at top rank — costs about 8,705, so nothing the server charges for
is out of reach any more. Existing players are unaffected in either direction: signing in again never
adds to a balance and never resets one, so whatever you have earned or spent is exactly what you
keep. A server operator who wants a different number, or none at all, can set one without a code
change.

*Technical: `startingRenown()` + `DEFAULT_STARTING_RENOWN` (10000) in `src/const.ts`, read at call
time so dotenv load order cannot freeze it (measured: this module loads 5th, the first `config()` runs
12th). Overridable with the `STARTING_RENOWN` environment variable, bounded by `Number.isSafeInteger`
and 2^31−1; anything else warns once and falls back, and `0` disables the grant. That safe-integer
bound is load-bearing rather than tidy — a whole number between 2^53 and 2^63 stores fine and then
throws when the row is read straight back, permanently bricking the account just created. Applied in
`upsertAccount` (`src/db/account.ts`) by adding `renown` to the INSERT column list only — the
`ON CONFLICT` branch is untouched, which is what keeps this new-accounts-only. No migration; the
column already existed. Ports `AccountInit.setupUser` / `GameConfig.starting_renown` from the 2013
Java server, diverging on the amount (19 → 10000) and granting once at creation rather than as a
floor. Closes #227.*

### The turn timer you pick is the turn timer you get

Two friends who set up a private match can choose how long each turn lasts: none, thirty seconds, or
a minute. Choosing **none** did not work. The game has always told us which one was picked, and this
server has never once looked at the answer. It made up a number instead, based on nothing more than
which of the two players was found first — thirty seconds for one, forty-five for the other, or
fifteen for both on a test server. So the one setting whose entire purpose is to remove the clock
quietly added one.

A second promise broke behind the first. This server keeps its own ninety-second rule: whoever has
not moved by then is treated as having left, and loses the match. That rule is not a clock, and was
never meant to be one — it is there so a game that crashes cannot freeze its opponent's match for
half an hour. But a player who was promised no clock still lost after ninety seconds of thinking.

Now the length people ask for is the length they get. **Both players in a match share one clock**,
taken from what the two of them asked for: the shorter of the two wins, so nobody is left waiting on
somebody with far longer to think. The one exception is "no clock", which is only applied when *both*
players asked for it — otherwise a single player could take their opponent's clock away, and since
nobody is surrendered for thinking, they could then sit on their turn for ever with the other person
unable to do anything but quit. Someone who genuinely agreed to no clock is never surrendered for
thinking; the server just looks in every ten minutes to see whether they are still connected, and
only clears the match away once they have actually gone.

Two things follow that are worth knowing. **Ordinary matches change too.** Both players now get
forty-five seconds instead of one getting thirty and the other forty-five, and the game's own expert
mode — which asks for thirty-second turns — starts working for the first time on this server, having
been ignored along with everything else. And **the "network problem" message should be rarer for
everybody**, not just for people who chose no clock: when your opponent used up their whole turn,
your game began asking us for a move that had not been made yet, and we answered "not found". The
game treats that as a broken server, asks again every two seconds without ever giving up, and puts
the storm-at-sea overlay on screen if it keeps failing for more than five seconds. We now answer
plainly instead. It is the same reply the game already gets when the move *has* arrived — the move
itself never travelled in that reply anyway — so it simply waits a little and asks again.

**One thing this does not do yet.** We have not watched the original fault happen and then watched it
stop. Every step from the wrong clock to that on-screen message is supported by the code, but the
overlay is a single generic message with no information about which request upset it, so only sitting
in front of two running games can confirm which part of this was the cause.

*Technical:* `MAX_TURN_TIMER_SEC` / `DEFAULT_TURN_TIMER_SEC` in `src/const.ts`; `timer` read in
`POST /vs/start` and carried on `QueueItem`; `sharedTurnTimer(a, b)` in the same file collapses the two
requests to one value on `BattleOptions.timer` — deliberately **not** `PerSideMatchData`, because the
clock is a property of the battle and both parties should be equal by construction — on the live path
*and* the `BSF_MATCHMAKER_LEGACY` rollback path. `Battle.ts` gains `Battle.turnTimerSec` and
`resolveTurnTimer()` (which leaves a zero alone so `/debug/fast-timer`, on by default whenever
`NODE_ENV !== "production"`, cannot mask this bug in tests or in dev), replaces
`TURN_LIMIT_MS = 90_000` with `TURN_DEADLINE_GRACE_MS` + `NO_TIMER_SWEEP_MS` measured against
`turnTimerSec`, and answers `/battle/query` with an empty `200` rather than `404` when
`battle.turns[turn]` is absent. `/lobby/options` in `src/services/lobby.ts` now admits any member of
that lobby, not only its owner. Ported from `VsWorker.java:701-703` with three divergences (one shared
clock rather than one per player; a bounded value; the `dTimer` pairing term still omitted) — see
`docs/protocol-cross-reference.md`. The previous seat-based constants came from misreading capture
`0058_s.txt`.
Client-side chain: `VersusStartMatchTxn.as` (unconditional `body.timer`), `SceneLoader.as:195`
(`opponent.timer`), `BattleTurn.as:71`, `BattleStateTurnBase.as:31`, `BaseBattleState.as:84`
(`if(timeoutMs)`), `BattleStateTurnRemote.checkTurnQuery`, `HttpErrorState`. 430 tests in total, 25
of them new. Closes #213.


### Unit colours: every one is yours, they are free, and they stay put

Each of your units can be given a different colour — twelve of the thirty unit types offer three
to choose from — and picking one has never worked. It failed in three separate ways at once.

The second colour asked ninety renown for itself. The third did not even offer to sell you
anything: it showed a shopping-cart icon and, when clicked, tried to open a shop that Stoic shut
down years ago, which led nowhere at all.

The ninety renown was the worse half, because it was quietly disappearing. The game takes the
payment and repaints the unit the moment you click, *before* it tells the server anything — and
this server had never been taught what a colour change was, so the request was turned away. The
renown stayed missing from your screen for the rest of that session, and the colour reverted the
next time you logged in. You paid, and got nothing.

And even when a colour did appear to take, it did not survive closing the game. There was nowhere
to write it down.

All three are fixed. Every player now owns every colour outright, so all three swatches show as
yours, no price is asked and nothing is deducted. The choice is recorded properly, so it is still
there when you come back — and so is the fact that you own it, which means switching between
colours you have already worn stays free rather than asking you to buy them again.

Making colours free rather than charging for them was a decision, not an accident. The alternative
was to keep the price and have the server collect it, but the game and the server have to agree on
the number or your renown counter visibly springs back at the next refresh — and free is the
kinder of the two ways to agree.

Alongside this the server gained a proper record of what each player owns, which was the missing
piece behind a battle bonus that has been parked since the scoring system was first written, and a
correction to where the server looks for your login when a web address has extra parts after it.
That last one had to ship in the same change: on its own it would have turned a harmless refusal
into a request the game repeats every second for as long as it is open.

**One thing this does not do yet.** If a friend is watching your units in a lobby when you recolour
one, their screen keeps showing the old colour until the battle starts. The original server told
the room; this one does not yet.

*Technical: adds `unlocks` table (migration `004`) and `src/db/unlocks.ts` (`getUnlockIds` /
`grantUnlock` / `hasUnlock`); `UNIVERSAL_UNLOCK_IDS` in `src/const.ts` holds the twelve
`var_<class>s` ids read out of the decoded appearance table — the five `var_all*` ids named in #98
are referenced by no appearance and are excluded. `buildUnlocksData` in `src/services/account.ts`
replaces the hardcoded `unlocks: []`. Adds `POST /roster/unit/variation/:session_key/:unit_id/:variation/:lobby_id`
in `src/services/roster.ts`, which writes both `appearance_index` and the `appearance_acquires`
bit via `saveRoster` and charges nothing; unknown unit and out-of-range colour answer `400`, a
repeat answers `200`, never `404`. `src/app.ts` gains `VARIATION_RE` so the session key is read
from its real position, and the handler guards `req.session` because the `"11"` login sentinel can
now reach it. `appearanceCountFor` bounds the colour per class. Closes #98, #72, #119, #188.*

### Challenging a friend now actually starts the battle

You could invite somebody, meet them in the lobby and both press ready — and then nothing happened.
Both players sat looking at a spinner. Nothing on either screen said why, and nothing in the server's
own log did either, so from the outside it looked like the game had simply stopped.

The reason was that the game was asking for something this server had never been taught to recognise.
When two friends ready up, the game asks for a *friend match* — a private one, naming the person you
invited and the map you chose in the lobby. This server understood only the three kinds of match you
reach from the open queue, so it turned the request down, and it ignored both the opponent and the map.
All three are understood now, and two players have played a friend battle from the invitation through to the results screen: nothing was paid to either of them, and both ratings moved.

Two people who named each other are put together on that basis alone. That matters more than it
sounds: normally the server will only pair players whose parties are close in strength, and it widens
that tolerance only so far — so two friends with a veteran party and a new one would have waited for a
match that could never have been made. Choosing each other overrules it, which is the whole point of
choosing.

The map you pick in the lobby is now read, and used when it names one of the five the server has
actually watched load. Anything else quietly falls back to one of those five, because a map name the
game cannot find makes it give up on the battle altogether — losing your choice of ground is a far
better outcome than losing the match. Be aware the fallback is likely the *common* case rather than the
rare one: the lobby offers every map the game ships and starts on a random one, so most picks fall
outside the five. Widening that list, and telling players when their pick is replaced, is #200.

**What a friend battle is worth** was a decision, not an inheritance, and it is worth stating plainly.
It counts towards your rating and your win/loss record exactly as an ordinary match does. It pays no
renown at all, and it does not move your units towards a promotion. The original 2013 server said no to
all three of those; we kept only the last one. The consequence, chosen with eyes open: two people who
want to can trade wins to climb the leaderboard, and it costs them nothing to do it.

One older behaviour was kept deliberately and is worth knowing about. Naming an opponent works even if
that person never asked for you — so somebody waiting in the open queue can be pulled into a battle a
stranger arranged. That is how the original server behaved. Such a battle is *not* treated as a friendly
one, because being friendly needs both sides to have asked for it: it pays and rates normally, and the
stranger does not get to pick the ground.

*Technical:* `GameModes.FRIEND` plus `REPORTED_QUEUE_MODES` in `src/const.ts`; `checkForceMatch` ported
from `VsWorker.java:769-800` into `src/services/queue.ts` and consulted **before** `checkWindows` in
`findBestMatch` (and exempting the pair from the re-check in `tryCreateBattle`); `forcematch` / `scene`
read in `POST /vs/start` and carried on `QueueItem`; `friendly` computed from both entries and passed
to `battleHandler.addBattle` via a new optional `BattleOptions`. `Battle.ts` gains module-level
`BATTLE_SCENES` / `isKnownScene`, sends the real `friendly` on `BattleCreateData`, puts `FRIEND` on
`tourney_id` 0, and `endgame()` now reads `battle.friendly` for both `computeRenownAwards` and the
per-unit KILLS guard. `getInitialData` and `notifyQueueUpdate` skip unreported modes; `getQueue` drops
entries with a `forcematch`. Self-match requests answer `400`. Closes #205. 376 tests
in total, 34 of them new (a couple of existing ones were rewritten rather than added, so the
suite grew by less than that). `ranking.friend_battles` is deliberately left unwritten — see `docs/database-schema.md`.


### You can now see who else is playing, and challenge them

The game has a "Challenge a Friend" screen, and it has always been empty. It was the only way into the
private-match system, so that whole system — eight working, tested pieces of the server — had never
once been used by a player. The screen was blank for a simple reason: it lists whoever the server tells
it to list, and the server had never told it anybody.

It does now. Everyone signed in appears on everyone else's list, with the room they are standing in
shown beside their name, and the list keeps itself right while you play: somebody arriving is announced
in the chat window and appears on the screen, and somebody leaving goes grey and can no longer be
invited. Two players have walked the whole flow — pick a name, send a challenge with a taunt, accept it,
and meet in the lobby.

There is no way to choose who is on your list, and that is not an oversight. The game ships no button to
add, remove, search for or block anybody, and no message exists that can take a name off a list it has
already been given — so "everyone who is signed in" is not a shortcut, it is the only rule the game can
express. Nothing is stored: the list is worked out fresh from who is connected.

**The battle at the end of it** was missing when this landed, and is fixed in the entry above — both
ship together.

*Technical:* new `src/services/friends.ts` builds `tbs.srv.data.FriendsData` from the live session map
and pushes it on login (both the Steam and Discord paths), with `FriendOnlineData` on login/logout/reap
and `GameLocationData` from a now-implemented `POST /services/game/location/:session_key` (plain-text
body, whitelisted room tokens). Fan-out to *other* players uses a new `Session.pushDataPassive` that
does not refresh `lastActivity` — using `pushData` there would re-arm every connected session's idle
timer on every login and stop the reaper clearing crashed clients, which is exactly what leaves a ghost
on the friends list. The `FriendsData` stub was removed from `data/first.json` so the list has one
source. `Session.location` added. Never send singular `tbs.srv.data.FriendData`; see
`.claude/rules/gotchas.md`. `/services/vs/start` now logs a refused `vs_type`. Closes #91.*

### Requests that failed used to go unanswered, leaving the game waiting for ever

When something went wrong inside the server while it was handling a request, the request often got no
answer at all — not an error, nothing. The connection stayed open and the game sat waiting on it for as
long as the player left the game running.

That is worse than an error, because nothing shows it. The game has no time limit of its own for a
request, so it does not give up, does not try again, and does not put up the "reconnecting" notice. If
the stalled request happened to be the one the game uses to collect new messages, the player could stop
receiving anything at all — chat, match found, battle updates — while the game still looked fine.

Every request now gets an answer: anything that fails is written to the log with the route and the
player it belonged to, and the game is told "no" in a way it accepts and does not re-send. We also
tightened several places in the roster code that could fail this way, including one that could fail
*while already dealing with a failure*, which threw away the original problem and sent nothing at all.
Worth recording: we expected to find an endless retry loop, because that is what the report described.
It is not one — silence makes the game stall rather than loop, and a stall is quieter and worse.

*Technical:* new `src/http/asyncRouter.ts`. Express 4 `Layer.handle_request` only try/catches a
synchronous throw, so a rejected promise from an `async` handler never reaches `next(err)` and no error
middleware can run; `asyncRouter()` wraps each registered handler so it does, and all eleven `Router()`
sites now use it (plus `wrapAsync` on the one async handler mounted straight on `app`). A terminal
`app.use((err, req, res, next))` in `src/app.ts` logs `[UNCAUGHT]` and answers `409`, guarding
`res.headersSent` (`chat.ts` replies before it finishes) and honouring a carried 4xx `err.status`, so
`express.json()`'s malformed-body `400` survives. `roster.ts` gains `accountShapeOk` and optional
chaining on four `unit.stats` reads, and `/unit/stats/purchase` resolves its stat objects once instead
of four times — removing all three non-null assertions, including the one inside the `catch`. The
long-poll timer callbacks in `game.ts` keep their own try/catch: they run outside the middleware stack
and no Express error handler can reach them. Tests: `test/routes/errors.test.ts`. Closes #176.

### After a restart the game now notices, and signs you back in

Sign-ins only live in the server's memory, so restarting the server forgets everyone who was signed in.
The game never found that out. It carried on talking to a server that no longer knew who it was, with
no message and no attempt to sign in again — just a network-problem graphic after about six seconds
and every button doing nothing, for as long as the player left it open.

The cause was the answer we sent. The game got "forbidden", which it treats as an ordinary failure.
There is exactly one answer it reads as *you are signed out* — "unauthorised" — and that one already
does the right thing: it stops the request, shows a "Disconnected From Server" message, and once
the player clicks OK it fetches fresh credentials — signing straight back in where it can, and
showing the login screen where it cannot.

The server now says "unauthorised" when it does not recognise a sign-in, but only when what it was
given actually looks like one. That second half matters. One screen in the game sends a request with a
room number on the end, where the sign-in normally goes — so the server reads the room number,
recognises nothing, and would have thrown a perfectly connected player out for changing a unit's
colour. Anything that was never a sign-in still gets the old "forbidden", which the game never
reads as being signed out.

*Technical:* `src/app.ts` session gate answers `401` when the last path segment matches
`SESSION_KEY_RE` (`/^[0-9a-f]{32}$/`, the shape `auth.ts` generates) and `403` otherwise, replacing a
flat `403`. `401` is the only code `GameFsm.txnProcessedCallback` branches on — it aborts the txn, sets
`communicator.connected = false` and `credentials.offline = true`, opens the disconnect dialog and, on
OK, transitions to `PreAuthState`; `403` matches no branch at all. The shape test protects
`/roster/unit/variation/{key}/{unit}/{variation}/{lobby}`, which alongside the already-allowlisted
Steam overlay is the only client route that puts segments after the key (checked against every
`super("services/...")` in the decompile) — see `docs/client-contract.md` → R5, and #188. The seven
`requireSession` guards in `lobby.ts` move to `401` for the same condition; the three lobby ownership
refusals (two ownership checks and one invite-list check) and `Battle.ts`'s party check stay `403`. Tests: `test/routes/auth.test.ts`; verified against
the running client 2026-08-25 — banner during the outage, dialog on the first `401`, automatic
sign-in after OK, landing on the match-search screen rather than the one the player left (observed,
not yet explained). Closes #180.

### Stopped one lobby refusal from putting the game into an endless retry loop

If you accepted an invitation to a friend lobby that had just disappeared — because the person who
created it left, or their session timed out — the server answered "no such room". That is one of only
three answers this game re-sends by itself, and it re-sends every couple of seconds with no limit, for
as long as the game stays open. Nothing told the player it was happening, and nothing could stop it.

The server now answers "the room is gone" when the room is gone, and "you were not invited" when the
caller was never on the invite list. Neither is an answer the game re-sends, so it asks once and stops.
The player is still left looking at a lobby screen for a room that is not there — the game switches
screens before it asks, and never undoes that — but it is no longer talking to a server that keeps
saying no.

**A correction that came out of the same work.** Our own notes said a server *restart* was what caused
this. It is not, and cannot be: a restart clears the login sessions along with the lobbies, so after one
the game is turned away at the front door and never reaches the lobby code at all. The real trigger is
narrower — losing the room while the player's session is still alive. That mistake had survived four
rounds of review, and it is corrected everywhere it appeared.

*Technical:* `src/services/lobby.ts` → the join handler answers `409` when the lobby id does not
resolve and `403` when the caller is not in `members`, replacing two `404`s; `404` is retryable per
`HttpAction.canRetry` (`0`, `404`, `>=500`, no attempt cap) and all 8 lobby routes set
`resendOnFail`. Both tests in `test/routes/lobby.test.ts` renamed and flipped. Reachable trigger is
`lobbies.delete` via the exit handler or `exitAllLobbies` (session reaper / logout) — not a process
restart, because `sessions` in `auth/auth.ts` is a module-scope object with no persistence, so
`app.ts`'s gate answers `403` before `LobbyRouter` is reached. Docs moved in the same change:
`docs/client-contract.md` (R23 BROKEN→HOLDS, tally now 15/5/3; R10 live instances), `CLAUDE.md` →
Lobby, `.claude/rules/gotchas.md`, `docs/error-handling.md` (whose `lobby.ts` line anchors are now
handler names — adding the comment shifted ten of them). Refs #164.

### Five more things the game requires of this server, and one dormant trap

The requirement list grew from eighteen entries to twenty-three. The new ones were all missing for the
same reason: the original sweep looked at what the game *asks us for*, and never at what it does with
what we *send back*.

- **Anything the game might re-send has to be safe to do twice.** The list already said the game
  re-sends failed requests; it never wrote down the obligation that follows. Confirming a unit's death
  already works this way — a repeat is recognised and ignored — and that is the shape the
  renown-spending actions need.
- **A pushed battle message with no battle identifier is never accepted, and one with the wrong
  identifier is silently thrown away.** Neither shows an error anywhere. We push battle messages from
  thirteen places and have not checked them one at a time, so this is recorded as unverified.
- **Refusing a duplicate status check is right, but it costs that player a full waiting period** before
  they can receive anything. Fine occasionally; serious if a session ever gets stuck refusing.
- **If the game cannot read our account answer it shows the player stale information instead of an
  error** — falling back to its own saved copy from last time. So "my roster is out of date" can mean we
  sent something the game rejected, not that we lost data.
- **A lobby the game still believes in.** A room can vanish while a player is still holding an
  invitation to it, and the "no such lobby" answer was one the game retried forever. Fixed in the entry
  above; the restart wording this bullet originally carried was wrong, and the correction is recorded
  there.

**The dormant trap:** the game contains everything needed to give up on a slow request — a timer, a
failure code, a handler — except the line that would start the timer, which does not exist anywhere. So
the game has no time limit at all, which is why it waits patiently through our five-second hold. The
unused timer is set to **exactly five seconds**. If anyone ever switches it on, the game's limit and our
hold land on precisely the same boundary, and our hold must move well below it.

Also tidied: the same facts were being restated in three files, so a single correction meant three
edits. Each fact now lives in one place and the others link to it.

*Technical:* R19–R23 added to `docs/client-contract.md` (23 requirements; the tally at the time was 14 HOLDS, 6
BROKEN, 3 UNPROVEN — R23 has since moved to HOLDS). R19 replay-safety (positive example: `Battle.applyKillReport` early-returns on
`reports[entity] === mask`); R20 `BattleFsm.handleOneMessage` returns `false` when `battle_id` is
undefined (never consumed, accumulates) and `true` on mismatch ("SILENTLY EAT WRONG BATTLE"); R21 the
`429`'d poll re-arms behind `_pollTimeMs` and counts toward `HttpErrorState` (`HttpCommunicator`
`code >= 401 && code != 500`); R22 `EngineJsonDef.validateThrow` wired at `GameMainAir.as:147`, failure
falls back to `global_0.sol`; R23 `lobby.ts:435,442` `404` on a missing lobby/member, and `LobbyTxn`
sets `resendOnFail`. R1 extended — `Credentials.checkValidity` requires a **truthy** `userId`, so `0`
fails login. R8 note records the dead `HttpRequest` timer (`new Timer(5000,1)` at `:35`,
`INTERNAL_TIMEOUT_STATUS = 999` at `:19`, `timer.stop()` at `:174`, **no `timer.start()` anywhere**).
"Keeping this current" gains the mechanical client-`PATH`-constants vs mounted-routers sweep that would
have found `/services/iap/info`. De-duplication: roadmap rows and the audit plan now link R-numbers
instead of restating them.

### Corrected the audit of what the game requires of this server

Two independent reviews went over the requirement list published a few days ago. They withdrew one
finding entirely and corrected several others, so the list now says something different in places.

**The withdrawn one:** we had recorded that the server fails to compare the two players' end-of-turn
checksums, leaving a desynchronised battle unnoticed. That was wrong twice over. The games compare the
checksums themselves and end the battle when they disagree — and the server never stored them in the
first place, so the check we described as "free" would actually need new bookkeeping. What is genuinely
missing is only that the server has no record of *why* a battle ended, which is a logging improvement
rather than a missing safety net.

**The guidance was backwards.** We had written that a request the game will keep re-sending should be
answered with a "that's final" code. That stops the endless retrying but leaves the player looking at a
stale screen, because it is the *success* answer that refreshes their roster and renown. The original
2013 server simply made these actions safe to repeat and answered success either way. That is now the
first recommendation, with the "that's final" codes as the fallback.

**And the retirement double-refund was mis-explained.** We blamed a database write that half-succeeded.
That cannot happen — the write is a single indivisible statement. The real cause is two copies of the
same request overlapping, each seeing the unit still present and each paying the refund. This matters
because it means the already-planned change that stops retirement refunding anything removes the
problem completely.

Smaller corrections: the game pauses between status checks by an amount that varies by screen — half a
second around chat, one second in battle, two on the matchmaking screen, three otherwise — so an older
note saying "about every two seconds" was right for the screen it was written about, not wrong. Several
counts were off, and the measured evidence is now described as strong support rather than proof, since
three of eighty-six observations were unexplained.

No behaviour changes here; this corrects documents and a set of issues.

*Technical:* R15 flipped BROKEN → HOLDS in `docs/client-contract.md` (clients compare via
`BattleFsm.handleSync`, `BattleFsm.as:336-361`; `/battle/sync` stores nothing — only move/action data
reach `battle.turns`); #165 re-scoped to observability. R10 rewritten: fix order is idempotent-`200`
first (precedent `UnitRetireSvc.java`), `400`/`403`/`409` second, and **never `501`** (it is `>= 500`,
hence retryable); 23 `resendOnFail` assignments = **25** concrete classes (`BattleTxn_Base` is
abstract); `rename` charges renown and does *not* opt in; `abort()` bounds `BattleTxn*` but nothing
bounds the 11 menu-driven txns; new instances `app.ts` `501` (fixed), `Battle.ts:426`, `/services/iap/info`.
R7 rewritten with the per-subsystem poll gaps (`resetPollTime` min-wins) and the "worst-case latency =
the gap" claim withdrawn (`checkPoll` restarts an unsent poll). 429 cause corrected to the
re-arm-without-in-flight-guard path. R5 notes `SessionSteamOverlayTxn` as the working precedent and the
segment-index frame. R2/R11 corrected to `team`, not `user`. `roster.ts` 500-count 9 → 8. #144
re-scoped and folded into #164. Same updates in `.claude/rules/gotchas.md`,
`misc/Plan-Client-Contract-Audit.md`, `misc/Plan-Master-Roadmap.md`.

### Stopped a Discord login from putting the game into an endless retry loop

After a Discord login the game holds a signed token that it has to trade for a session key
before it can call game routes. If it called one too early, we answered "not implemented".

That answer was the problem. The game automatically re-sends any request that comes back as a
server error, every couple of seconds, and **never stops trying** — so a token that hadn't been
traded yet didn't produce one failed request, it produced an endless stream of them for as long
as the game stayed open, all of them failing the same way. Because this sits in the Discord
login path, it was reachable by any Discord player, not an obscure corner.

The server now answers with a code the game accepts as final, so it asks once, learns it needs
to trade the token first, and stops. The message to the client is unchanged in meaning.

*Technical:* `app.ts` session-gate fallthrough `sendStatus(501)` → `sendStatus(409)` for the
valid-JWT-but-no-session case. `501` was retryable because `HttpAction.canRetry`
(`HttpAction.as:346`) retries on `0`, `404`, and anything `>= 500` with no attempt cap; `409`
is not retried. No change to `shouldProcessResponse` behaviour (that keys on `404` only) or to
`HttpCommunicator`'s error-state accounting (both codes are `>= 401`). Docs updated in
`FAQ.md`, `error-handling.md` (numbered list, code table, per-code section, heading),
`ARCHITECTURE.md`, `HISTORY.md`, `serverEndpoints.md`. Found by the client-contract audit;
the general rule is `docs/client-contract.md` → R10 (#164).

### Wrote down what the game program actually requires of this server

The game program now has its own documentation describing how it really behaves. We had absorbed that
material into our own documents as cross-links, but never checked our **code** against it — every
change made before the client was documented rested on guesses about it that couldn't be verified at
the time.

This checks all eighteen of those requirements one at a time and records the result. Twelve are met,
five are not, and one can't yet be decided. The most consequential discovery: **the game re-sends a
failed request by itself, every one to two seconds, with no limit on attempts** — whenever our answer
is "no response", "not found", or "server error". Twenty-three kinds of request do this, including
every one that spends or refunds renown. Two things follow. A route we haven't built yet answering
"not found" puts the game in a permanent loop asking for it, which `/services/tourney/join` does
today. And a request that changes something must survive being sent twice, because a reply that never
reaches the game looks exactly like a failure — which turns out to be a likelier cause of the
known double-refund-on-retirement bug than the rare mistimed double-click it was blamed on.

Also found: we store both players' end-of-turn "are we still in sync?" numbers and never actually
compare them, so a desynchronised battle goes unnoticed even though the check would be free; and two
Discord players who happen to share a derived player number are told they're "already in the queue"
when the other one is waiting, and can never be matched together.

Nothing about how the server behaves changes in this release — the corrections here are to documents
and one code comment. Each real problem now has its own issue and a place in the roadmap.

*Technical:* new `docs/client-contract.md` (18 requirements, R1–R18, with status and evidence) and
`misc/Plan-Client-Contract-Audit.md`. Retry rule (`HttpAction.canRetry`, `HttpAction.as:346`;
`resendOnFail` on 23 txn classes) added to `.claude/rules/gotchas.md` and indexed in `docs/FAQ.md`.
Corrected the poll-cadence and timeout-body prose in `docs/ARCHITECTURE.md` and
`docs/serverEndpoints.md` and the load-bearing note in `src/services/auth/accountId.ts` (comment only).
Measured against a captured 2-player battle: 86 polls started, 73 (85%) held the full 5 s, 6 (7%) `429`
— confirming the 5 s hold in `game.ts:98` is correct. Tracking down why that contradicted the client's
documented 3 s "request timeout" established R7: the value is a **pre-send delay**, not a timeout
(`HttpCommunicator.as:135` → `HttpAction.send`'s `param3`, which starts a timer and returns without
sending, `HttpAction.as:106-114`) — so the client sleeps 3 s between polls, 1 s in battle. Our old
"~2 seconds" was right in kind; the May 2026 review's "instant 0-backoff reconnect"
(`Codebase-Review-Findings-2026-05-07.md:78`) is wrong and is superseded. Timeout returns `[]`, not an
empty body. Roadmap rows added for R1/R4/R9/R10/R15; #144 and #140 rows re-scoped.

### Faster leaderboard, and a dead table finally removed

The leaderboard shows every player's standing for a given ladder. Until now the database had no shortcut for "give me everyone in ladder N", so it read through the entire rankings list each time — fine today, but slower as more players are recorded. This adds that shortcut so the lookup jumps straight to the rows it needs.

It also removes an old, unused `battles` table that nothing has written to since early on — a newer, richer battle-history table long ago replaced it. The empty table lingered only so old databases wouldn't error at startup, and mostly just confused anyone reading the schema into thinking it was still used. A one-time database upgrade drops it (and its two leftover indexes) automatically the next time the server starts.

*Technical:* new migration `003_leaderboard_index_and_drop_legacy_battles.sql` adds `idx_ranking_tourney` on `ranking(tourney_id)` and drops `idx_winner`/`idx_loser` + the `battles` table; removed the inline `battles` CREATE from `connection.ts` and the two `DELETE FROM battles` cleanups in `connection.test.ts`; new `migrations.test.ts` runs the full chain on an in-memory DB and asserts the index exists, `battles` is gone, and `EXPLAIN QUERY PLAN` for the leaderboard read uses the new index — EXPLAINing the shared `LEADERBOARD_RANKING_QUERY` constant (new `leaderboardQuery.ts`) that `buildLeaderboards()` also runs, so the test guards the exact production query. Docs reconciled across `schema.sql`, `database-schema.md`, `database-migrations.md`, `ARCHITECTURE.md`, `Deployment.md`, `src/db/README.md`, `CLAUDE.md`, `battles.ts`. Closes #145.

### Cleaner, safer follow-ups to the player-number fix

A review of the recent player-number change (#156) turned up refinements and one pre-existing bug worth writing down. None of this changes what players see in this batch — it's naming, guardrails, comments, and a newly filed bug.

- The shared player-number helper is now **named for what it actually is** — the Steam-only rule — so it can't be mistaken for a universal converter. That mistake is exactly what leaves Discord players showing as a generic "Player &lt;number&gt;" placeholder on the leaderboard instead of their real name; that bug is now filed as #159 and flagged right in the leaderboard code (this change documents and labels it — the real fix, storing each player's number on their account, is tracked in #159).
- The "close your older login" bookkeeping no longer offers a shortcut that could silently corrupt data: callers must now hand it the exact login ID, so a future caller can't accidentally key a player's saved data off a rounded-down number.
- A comment that wrongly implied the game client re-derives the player number itself (it doesn't — the server hands it the number) was corrected, and a stale test name was fixed.

*Technical:* renamed `accountIdFromUserId` → `accountIdFromSteamId` across `accountId.ts`, `auth.ts`, `db/leaderboard.ts`, `accountId.test.ts`, and `.claude/rules/gotchas.md`; made `external_id_str` a required parameter of `sessionHandler.addSession(user_id, external_id_str)` (dropped the `= String(user_id)` default; updated the test call-sites); reworded the `accountId.ts` "load-bearing" header (the real lock is stored `ranking.account_id` rows + the leaderboard name-join, not client-side entity hashing — both battle clients receive the server's value) and the `loadNameMap` comment in `db/leaderboard.ts` (now marks the Steam-only derivation as bug #159); renamed the now-misnamed `auth.test.ts` eviction test. Related: filed #159; added a cross-provider note and root-cause pointer to #140.

### Two Discord players can no longer log each other out

Every player gets a small in-game "player number" derived from their much longer login ID. Different Discord accounts can end up with the same player number, because only the tail end of the long Discord ID is used to build it. The server treated a matching player number as "this same person logged in again" and closed the older login — so two unrelated players who happened to share a number could knock each other offline, over and over, without either understanding why. The check that screens Discord IDs also accepted the nonsense ID "0".

The "close your older login" check now compares the full original login ID, which is truly unique per account, so only a genuine re-login by the same person closes the old session. IDs that aren't positive numbers are now refused at both Discord login doors. And the player-number math itself — previously copy-pasted in three files that had to be kept identical by hand — now lives in a single shared file, with tests proving it gives exactly the same answers as before (the math is deliberately left byte-identical: every saved ranking row and the game client's battle bookkeeping depend on its exact rounding).

What this deliberately does not fix (#140 stays open): two accounts sharing a player number still share the deeper things keyed on it — the same saved-stats row and the same identity inside a battle. The real fix is the server assigning its own player numbers, planned as part of the cross-play design.

*Technical:* new `src/services/auth/accountId.ts` (`STEAM_ID_BASE`, `accountIdFromUserId`, `accountIdFromSnowflake`, `isValidSnowflake` — rejects `"0"`/non-positive); `auth.ts` `addSession(user_id, external_id_str)` now dedupes/evicts on `external_id_str` and owns setting it; `discord.ts` uses the shared helpers at both the OAuth callback and `POST /session`; `src/db/leaderboard.ts` imports the shared `accountIdFromUserId`. Tests: `accountId.test.ts` (parity with the old inline math), `auth.test.ts` (eviction by exact id; no eviction on derived-id collision), `discord.test.ts` (`"0"` rejected; colliding Snowflakes co-exist). Closes #146; mitigates #140 (residual documented there).

<!-- archive-footer -->

## Older history

Everything up to and including the 19 June 2026 update lives in
[`docs/changelog-archive/CHANGELOG-2026-H1.md`](docs/changelog-archive/CHANGELOG-2026-H1.md) —
releases 0.1.0 through 0.7.0. It was split out because this file had grown to 228 KB, most of which
nobody reads day to day. Nothing was reworded on the way across.
