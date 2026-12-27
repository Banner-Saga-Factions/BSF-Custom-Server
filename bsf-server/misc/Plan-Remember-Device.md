# Plan: remember this computer for Discord players (#397)

> **Status**: Live.
> **Issues**: #397. Built on #251 (signing in through Discord) and #438 (the browser cookies, merged as #495).
> **Last touched**: 2026-12-27

A player who signs in through Discord goes through the browser at every launch. This plan lets the
game remember the computer, if the player asks for it. It records the decisions, the design and how
the work is split. Whether each part is ready, blocked or done is on the
[BSF Roadmap board](https://github.com/orgs/Banner-Saga-Factions/projects/3), not here.

**How claims are marked.** **[code]** read in the source. **[measured]** seen running, with the date.
**[not checked]** nobody has confirmed it. Unmarked sentences are the design.

**File and line numbers** were read on 2026-12-23: server lines at commit `6fe0638`, before Wave 1, and
client lines just before BSF-Client #111 merged. Check them again before relying on them.

---

## 1. Decisions (owner, 2026-12-23)

| Question | Decision | Why, and what it costs |
|---|---|---|
| How does a computer become remembered? | A tick box on the web page that shows the code, not ticked | The page is the player's own. A player who misses the box uses the browser at the next launch, as today |
| What counts as "signing out" on a computer? | The town's existing "Signin: Discord" button. Switching to Steam also forgets this computer, and its message says so | The game sends the server a sign-out every time it closes (section 2), so that cannot be what cancels the token. A player who switches to Steam and back uses the browser once |
| Where is "forget all my computers"? | A web page, `/account/computers`, proved by signing in to Discord. It also signs the account out of the game | A battle in progress then counts as a surrender, so the page says so first |
| How long may a remembered computer go unused? | 90 days since it was last used, with no overall limit | A computer used every week stays remembered, and a player who renames themselves on Discord keeps the old name in the game until their next trip through the browser |
| What if a computer has no working encrypted store? | It is not remembered. That player uses the browser each time, as today | The token is never kept in the game's ordinary settings file |

---

## 2. Today's Discord sign-in, step by step

All **[code]** unless marked.

| # | Where | What happens | File and line |
|---|---|---|---|
| 1 | Game | At start it notes whether Steam was switched off, and carries on if Steam failed to start | `StartState.as:26-37` |
| 2 | Game | On reaching the sign-in step it first **signs out any session it holds** | `PreAuthState.as:49`; `GameFsm.as:216-230` |
| 3 | Game | It picks Discord if Discord was already used this run, Steam is switched off, or Discord is the saved choice. Otherwise it tries Steam, and asks the player if Steam fails | `PreAuthState.as:65-83`, `:88-116`, `:144`, `:246-251` |
| 4 | Game | It clears Steam details and any used key, then starts a Discord sign-in | `PreAuthState.as:291-319` |
| 5 | Game | Asks for a hand-off (a waiting sign-in) with an empty body | `DiscordSignIn.as:173-178`; `DiscordHandoffTxn.as:18` |
| 6 | Server | Makes a short **code** to show and a long secret **key** for the game. Both live 5 minutes, in memory | `discord.ts:196-208`; `discordHandoff.ts:92-106` |
| 7 | Game | Hides the key from its log, opens the page, shows the code | `DiscordSignIn.as:220-227` |
| 8 | Browser | The page shows the code and a Continue button. The button carries a one-use value that must match a cookie | `discord.ts:253-285` |
| 9 | Browser | Continue checks that value, then sends the player to Discord, always showing Discord's Authorize screen | `discord.ts:288-321`; `:150` |
| 10 | Server | Discord sends the player back. The server checks its one-use state, then asks Discord who this is | `discord.ts:335-380` |
| 11 | Server | Checks the id, gives it a player number, marks the hand-off ready | `discord.ts:408-448`; `discordHandoff.ts:115-122` |
| 12 | Game | Asks "done yet?" every two seconds until told `ready` | `DiscordSignIn.as:243-291`; `discord.ts:211-218` |
| 13 | Game | Signs in through the ordinary address with password `discord:<key>` | `DiscordSignIn.as:293-308`; `AuthTxn.as:18-27` |
| 14 | Server | Sees the `discord:` start before looking at any Steam number, and uses the key up | `auth.ts:473-477`, `:431-435`, `:439-449`; `discordHandoff.ts:154-163` |
| 15 | Server | Checks the id is not a Steam player's, replaces any older session, saves the account, replies | `auth.ts:452-467`, `:262-285`, `:393-424` |
| 16 | Game | Keeps the session key from the reply. A refused Discord sign-in goes to "Login Failed"; one that got no answer is **never sent again** | `AuthTxn.as:30-52`; `AuthState.as:84-96`, `:137-143` |

**Nothing from this is kept between runs.** The game saves only the word "discord" or "steam" (`DiscordSignIn.as:134-157`, in the settings file from `PrefBag.as:39`). This confirms the issue's inference from the code. It has still not been watched in the running game **[not checked]**.

Four facts that shape the design:

1. **The game signs out on every close.** Quit sends "exiting" (`AirAppInfo.as:140-144`), which runs `GameMainAir.as:804-820`, then `GameFsm.cleanup` and `logout` (`GameFsm.as:210-230`). **[code]**; the server saw this sign-out on 2026-10-01 **[measured]** (comment at `auth.ts:567-568`).
2. **Every sign-in overwrites the stored name** (`account.ts:72-77`). A remembered sign-in gets no name from Discord, so it must reuse the stored one. Otherwise the player is renamed "Player" and a number (`auth.ts:86-89`, `:131`). **[code]**
3. **A Discord sign-in is marked "must succeed"** (`DiscordSignIn.as:306`), so refusals show at once. The new sign-in needs the same mark. **[code]**
4. **"Disconnected From Server" sends a Discord player back through the browser too** (`GameFsm.as:430-434`, then row 3). Remembering fixes that as well. **[code]**

---

## 3. The design

### The token

- The game holds one line of text, `<computer id>.<secret>`: 32 and 64 random hex characters, from the server's secure random source. 256 bits of secret cannot be guessed.
- The server stores only SHA-256 hashes (one-way scrambles) of **both** parts. A slow password hash is not needed, because the secret is random rather than chosen by a person.
- It travels in the ordinary sign-in's password field: `discord-remembered:<token>`. This does not start with `discord:`, so the two cannot be confused (`auth.ts:433`).
- The new token comes back in the sign-in reply as `remember_token`.

### The table

Migration `008_remembered_computer.sql`:

```sql
CREATE TABLE IF NOT EXISTS remembered_computer (
    computer_hash       TEXT NOT NULL PRIMARY KEY,
    provider            TEXT NOT NULL CHECK (provider = 'discord'),
    external_id         TEXT NOT NULL,
    token_hash          TEXT NOT NULL,
    previous_token_hash TEXT,
    created_at          TEXT NOT NULL,
    last_used_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_remembered_computer_owner ON remembered_computer (external_id);
```

Times are written by the server's own code, not by SQLite's `now`, so tests can set the clock. No computer name, address or Windows user name is stored.

### Being remembered

1. The new game asks for a hand-off with `{"remember": true}`. Today's game sends `{}`, sees no tick box and is never sent a token.
2. The page shows the tick box only for such a hand-off: "Remember the computer the game is running on. Do not tick this on a shared computer."
3. The tick travels with Discord's return trip and is stored on the hand-off.
4. When the game signs in with the key, the server saves the account, adds the row and puts `remember_token` in the reply. If adding the row fails, the player is still signed in, just not remembered.

### Later launches

The server does all of this in **one all-or-nothing database step** (`inTransaction`), before it touches any existing session:

1. Check the token's shape. Find the row by computer id. Compare hashes in constant time.
2. Refuse, and delete the row, if it has expired or the secret is wrong.
3. Look up the player number **without ever creating one**. Refuse, and delete the row, if there is none or it belongs to Steam.
4. Make a new secret. The one just used becomes "previous".
5. Then carry on as today: replace the session, save the account **under its stored name**, reply with the session key and the new token.

### Replacing on use, without locking anyone out

If the token is replaced and the reply is lost, the game still holds the old one. So the server keeps accepting the previous token **until it knows the new one arrived**.

It can know this. The new token and the session key travel in the **same reply**, so the first request using that session key proves the reply was received. The session check in `app.ts:163-192` then clears "previous", once. Normally that takes a moment, so an old copy stops working as soon as the real computer has signed in, as the issue asks.

The game must save the new token before it does anything else with the reply. If saving fails, the next launch uses the browser.

A wrong secret for a known computer id means two copies of the token exist. The server cannot tell which one is the player's, so it forgets that computer.

### Where the game keeps it

- In AIR's encrypted per-user store (`EncryptedLocalStore`). No game file uses it today **[code]** (searched the client folder).
- Filed under the **server's address**, so a token for the real server is never sent to another one started with `--server`.
- Saved and sent only when the address starts with `https://`, or is this computer (`localhost`, `127.0.0.1`).
- Only the first game in a side-by-side window (`appInfo.ordinal == 0`) uses it. Two halves sharing one token would keep signing each other out.

Whether the store works in the bundled game: section 7.

### What the game does with each answer

| Answer to a remembered sign-in | Game does |
|---|---|
| Signed in | Save the new token first, then continue |
| `401`: replaced, cancelled, expired or unknown | Delete the token, open the browser sign-in by itself, and say "This computer is no longer remembered" |
| No answer, `404` or `5xx` | Keep the token. "Login Failed" with Retry, which sends the same token again |
| `429`: too many tries | Keep the token. "Too many sign-ins. Wait a minute" (the stock game shows "No more info available!" here **[measured]** 2026-10-12) |
| Any other refusal, or an older server that does not know the new password | Keep the token, use the browser for the rest of this run |

No row is a dead end. The `401` row opens the browser at most once per launch, because the token is gone afterwards.

### Cancelling

| Way | Effect |
|---|---|
| Town button "Signin: Discord", pressed | Game deletes its token and sends it to a new `POST /login/discord/forget`; the server deletes the row |
| Cancel, then "Use Steam next time" (`DiscordSignIn.as:398-405`) | The same |
| `/account/computers` | Deletes every row for the account and ends its session |
| 90 days unused | A daily clean-up deletes the row; sign-in also refuses it |
| More than 10 computers | The one unused for longest is forgotten |
| Account deleted | All rows go in the same step |

Repeating `/login/discord/forget` is safe. It has the same per-address cap as the other Discord addresses. If the game cannot reach the server, its own copy is gone anyway, and the row expires.

### Never logging it

- **Server:** log the reason only, as for the hand-off key (`auth.ts:443-444`). Unreadable bodies are already logged without their content (`app.ts:239-242`).
- **Game:** hand the token to `LogPrivacy.protect` when it is read and when it arrives. Add `remember_token` to `ModBridge.SECRET_FIELDS` (`ModBridge.as:85`), which also hides it from mods and from logged replies (`LogPrivacy.as:111`). The password field is already on that list.

### The safety points in the issue

| Point | Settled as |
|---|---|
| Where the game stores it | Encrypted store, nothing weaker. Section 7 has the check |
| Cancelling it | Town button and web page |
| Replacing it on use | Every sign-in; the old one lasts only until the new one is known to have arrived |
| Expiry | 90 days unused |
| Never logging it | As above, with a test that searches the log and the database |

### As built in Wave 1

Where the design left a choice open, or the build differs from it:

- A computer whose player has a number but no account row is refused and forgotten too, so a remembered
  sign-in can never start a new account.
- `POST /login/discord/forget` accepts the current token or an older one of that computer. It answers
  `200` whether or not we knew the computer, and `409`, which the game does not re-send, only if the database fails.
- A remembered sign-in answers `500` when the database fails, as the other sign-ins do.
- If the server cannot record that the reply arrived, it tries again at the game's next request.
- At the limit of 10 computers, room is made before the new one is added, so the new one always stays.

### As built in Wave 2

- The page speaks of remembered sign-ins and shows dates, never a count of computers: each tick of the
  box adds an entry, on a computer already remembered too.
- The button is offered with nothing remembered as well, because it also signs the game out.
- Forgetting all also drops a Discord sign-in the browser has finished and the game has not picked up
  yet. Otherwise that game would be remembered just afterwards.
- A second press of the button is answered like the first, and does nothing more (#494).
- The "Signed in" page links `/account/computers` only when the game asked to be remembered, so today's
  game sees the page it always did.

---

## 4. What protects a remembered computer

| Protection | How |
|---|---|
| The player decides | The box is on our page, never ticked in advance, beside the warning to compare the codes |
| A copy of the database cannot be used to sign in | Only hashes are stored, of the computer ids too |
| An old token stops working | It is replaced at every sign-in, and using a replaced one makes the server forget that computer |
| A lost reply locks nobody out | The token before still works until a request uses the new session key |
| Two computers do not affect each other | Each has its own row. One session per account, as today: signing in on the second ends the first |
| Deleting the account ends it | The rows go in the same step, and a remembered sign-in never creates a player number |
| Restoring a backup ends it | The restore guide empties the table |
| Only Discord accounts | The table accepts only `discord`, and the player number must belong to Discord too. Any `steam_id` sent alongside is ignored |
| It cannot be guessed | 256 random bits, and five sign-in tries a minute per address |
| It goes only to the server it came from | The game files it by server address, and sends it only over `https` or to this computer (Wave 3) |

---

## 5. Privacy policy and account deletion (#377, #412)

Both change **in Wave 1**, with the code that starts storing something. This was the plan; the wording that counts is in the two files themselves.

**`data/privacy-policy.html`** (and its "Last updated" date):

| Section | Change |
|---|---|
| What we keep | Add: "**Computers you asked us to remember.** If you tick that box when you sign in with Discord, the server keeps a scrambled code for that computer, when it was added and when it was last used. The code cannot be turned back into the one your game holds. We do not keep the computer's name or address." |
| What we keep, username (line 46) | "updated each time you sign in" becomes untrue. Say: with Discord, it is updated each time you sign in through Discord's page, not when a remembered computer signs you in |
| Logs (lines 131-135) | Add that the game keeps the code on your computer. **Where, and whether uninstalling removes it, is [not checked]**: Check 0 answers it |
| How long we keep it | Add: a remembered computer is deleted after 90 days unused, or when you forget it |
| Deleting your account | Add remembered computers to the list of what goes |

**`docs/privacy-data-map.md`:** one row for each statement above. The username row (line 14) changes too.

**`/account/delete`:**

- `eraseAccount` (`accountErasure.ts:45-62`) gains one delete, by Discord id, inside the existing step. Its hand-kept table list (lines 9-11) gains the table.
- The page's "Deleting removes..." sentence (`accountDelete.ts:122`) gains "remembered computers".
- The page refuses while the account is signed in (`accountErasure.ts` in `services`, 22-26). In Wave 2 that message links `/account/computers`.
- The operator tool in #428 reuses `eraseAccount`, so it needs nothing extra.

---

## 6. Steam sign-in does not change

**Server [code].** The route looks for a Discord password first (`auth.ts:473-477`). The new check sits beside it and matches only text starting `discord-remembered:`. Everything from `auth.ts:479` to `:556` stays as it is. The stock game sends "kiosk" or nothing as its password (`auth.ts:427`), so it never matches. `finishSignIn` is shared, so its only change is one optional extra field, which the Steam call never passes.

**Game [code].** The token is read only inside `startDiscordSignIn` (`PreAuthState.as:291`), after the game has already chosen Discord. Holding a token does not affect that choice, so a player whose Steam works never reaches it. The Steam refusal checks need a Steam proof and no Discord password (`AuthState.as:156-178`); `isDiscordPassword` must recognise the new start as well.

**Proof when built:** the existing Steam tests pass **with no edits**; a new test shows a Steam sign-in never gets a `remember_token`, even when it asks; and one real launch with Steam shows the same sign-in log lines as before.

---

## 7. Check 0: does the encrypted store work?

Done before Wave 1, because without a store the server work is wasted. It used a throwaway build of the **bundled** game (a development launch may use a separate store **[not checked]**). At start it logged whether the store is supported, read a test value, then wrote a new random one.

| Step | Expect | If not |
|---|---|---|
| Launch twice | The second launch reads the first one's value | Stop: the design has no home for the token |
| Search `%APPDATA%` and `%LOCALAPPDATA%` for the value as plain text | Not found | Stop: it is not encrypted |
| Note which folder changed | A path to name in the privacy policy | Say "on your computer" without a path |
| Install a newer setup over the old one, launch | Value still there | Players use the browser once after each update |
| Uninstall | Note whether the folder stays | Decides one policy sentence |
| Copy that folder to the second Windows PC, launch there | Cannot be read | The design needs another look |
| Launch on the Steam Deck | Works, or fails cleanly without a crash | No remembering there |

Mobile is not a target yet: the installer is Windows only (`installer/bsf-factions.iss`). Repeat the check when a phone build exists.

### Results, 2026-12-23/24 (one Windows 11 PC)

Bundled 32-bit build, AIR SDK 51.3.2, BSF-Client `master` at `2538a53` plus a throwaway edit to `StartState.as`, signed with a test certificate. Local address only.

| Step | Result |
|---|---|
| Launch twice | **Pass [measured]**: `isSupported=true`; the second launch read the first one's value |
| Rebuilt game, version 1.10.51 → 1.10.52, folder replaced | **Pass [measured]**: the new build read the old one's value. Same test certificate both times |
| Plain-text search, UTF-8 and UTF-16 | **Pass [measured]**: not found. Searched every file in `%APPDATA%` and `%LOCALAPPDATA%` new or changed since before the first launch, plus the whole game profile, leaving out the game's logs. 17 locked browser and Windows cache files could not be opened. A search of all 226 GB was stopped as too slow |
| Which folder changed | **[measured]** `%APPDATA%\TheBannerSagaFactions\ELS\` (new). Also one new file in `%LOCALAPPDATA%\Microsoft\Credentials\` at the same second. The runtime calls `CredWriteA` and `CryptProtectData`, so that file is very likely the store's key **[inferred]** |
| Remove the test value | Done; read back as nothing. The empty store and the key stay |
| Real setup over an old one | **not checked** |
| Uninstall | **not checked** |
| Copied to a second Windows PC | **not checked** |
| Steam Deck | **not checked** |

A change of signing certificate between builds was **not checked** either.

**What the documentation says** ([Adobe's class reference](https://help.adobe.com/en_US/FlashPlatform/reference/actionscript/3/flash/data/EncryptedLocalStore.html), [the newer copy at airsdk.dev](https://airsdk.dev/reference/actionscript/3.0/flash/data/EncryptedLocalStore.html)):

- The key is protected by DPAPI on Windows, KeyChain on macOS and iOS, KeyRing or KWallet on Linux. **On Android the data is not encrypted.**
- Data can be lost (uninstall and deleted file, a changed publisher ID). "Treat it as a private cache." The uninstaller does not delete it. Never set `stronglyBound`: every update then loses the data.
- Any call can throw. The newer page advises `try`/`catch` and `reset()`. It also says 256-bit and one mechanism everywhere since AIR 51.0, where Adobe's says 128-bit per platform.
- HARMAN fixed store faults in releases before ours: [51.0.1.3](https://airsdk.dev/news/2024/06/12/air-release) (`setItem` after `reset`), [51.1.1.5](https://airsdk.dev/news/2024/09/20/air-release) (recovery of badly formatted 51.0 stores, `reset` on Windows).

**For Wave 3:** wrap every store call, and treat a lost or unreadable value as "not remembered".

**Still to do before Wave 3 (owner):** the four rows marked **not checked** above: a real setup over an old one, an uninstall, the folder copied to a second Windows PC, and the Steam Deck.

---

## 8. Waves

Each wave is one chat and one pull request, and leaves both repositories working. The order is safe in both directions: today's game never asks to be remembered, and an older server never offers it. Every wave is review tier 2 (checker and refuter), because it touches sign-in.

### Wave 1: the server remembers a computer

**Opus, high:** new sign-in route, stored data and privacy text; a mistake opens someone's account.
**Waited on:** Check 0 (passed 2026-12-24) and #438 (merged as #495).

| Files (under `bsf-server/`) | Change |
|---|---|
| `src/db/migrations/008_remembered_computer.sql`, `src/db/schema.sql` | The table |
| `src/db/rememberedComputers.ts` (new) | Add, use, confirm, forget one, clean up |
| `src/services/auth/discordHandoff.ts`, `discord.ts` | The request flag, the tick box, the forget address |
| `src/services/auth/auth.ts` | The new password start, stored name, `remember_token` |
| `src/app.ts` | Clear the previous token at the first request with the new session |
| `src/db/accountErasure.ts`, `src/services/accountDelete.ts` | Deletion |
| `data/privacy-policy.html`, `docs/privacy-data-map.md` | Section 5 |
| `docs/Deployment.md` | Empty the table after a restore |
| `misc/Plan-Remember-Device.md` (new) | This plan |
| `docs/client-contract.md`, `serverEndpoints.md`, `database-schema.md`, `security.md`, `CHANGELOG.md` | Describe it |

**Tests** (a real in-memory database, as in `accountErasure.integration.test.ts`):

1. Ticked: the reply has a token, and that token signs in with no Discord call. Not ticked, or not asked for: no token, no row.
2. The token's text, and each half of it, is in no table and no log line, through every success and refusal.
3. Lost reply: the old token works again. After one request with the new session key, it does not.
4. A replaced token is refused, and the computer is forgotten.
5. Expired, unknown, badly shaped and cancelled tokens each get `401`, and **no existing session or battle is touched**.
6. A remembered sign-in keeps the stored name.
7. After account deletion the token is refused, and **no new player number appears**.
8. An id held by Steam is refused. The table rejects a Steam row.
9. Two computers: forgetting one leaves the other.
10. The eleventh computer pushes out the one unused for longest.
11. If saving the row fails, the player still signs in.
12. Existing Steam tests, unedited. The new address is added to the list in `session-required.test.ts`.

**Verify by hand:** on this PC against `localhost`, one ordinary Discord sign-in with today's game; the page must look unchanged. The test server uses plain `http`, where the browser may drop the page's cookies (#431).

### Wave 2: the "forget all my computers" page

**Opus, medium:** it reuses the delete page's proven steps, and its worst mistake signs someone out.
**Waits on:** Wave 1 merged.

| Files (under `bsf-server/`) | Change |
|---|---|
| `src/services/accountComputers.ts` (new), `src/app.ts` | The page: how many computers, dates added and last used, one button |
| `src/services/auth/discord.ts` | A third purpose for Discord's return trip, beside "game" and "delete" (line 63), with its own failure wording |
| `src/services/auth/auth.ts` | Move the body of `/logout` (lines 559-579) into a function both can call, unless it already is one |
| `src/db/rememberedComputers.ts` | List and forget all for one account |
| `src/services/accountDelete.ts` | Link it from the "signed in" message, for Discord |
| `discord.ts` "Signed in" page, `data/privacy-policy.html`, `docs/` | Link and describe it |

**Tests:** only that player's rows go; their session ends and an opponent is told they won; other players are untouched; a form sent by another site is refused; the pass works once and expires; a stranger's sign-in leaves no row; no id is logged; `/logout` behaves as before.

**Verify by hand:** open the page on `localhost`, forget all, and see a running game say "Disconnected From Server".

### Wave 3: the game keeps and uses the token (BSF-Client)

**Opus, high:** most of it can only be proved in the running game, so mistakes are hard to see.
**Waits on:** Waves 1 and 2 merged.

| Files | Change |
|---|---|
| `src/game/session/states/RememberedComputer.as` (new) | Load, save and delete in the encrypted store, by server address. Every store call is guarded, so a failure means "not remembered" and never a crash |
| `DiscordHandoffTxn.as` | Send `remember: true` when the store works and the address qualifies |
| `PreAuthState.as` (`startDiscordSignIn`) | Use a stored token before opening the browser |
| `AuthTxn.as` | Save the new token before anything else in the reply |
| `AuthState.as`, `DiscordSignIn.as` | The answers table in section 3; the new password start in `isDiscordPassword` |
| `DiscordForgetTxn.as` (new), `TownPage.as` | The town button also forgets |
| `ModBridge.as`, `tests/log-privacy.test.js` | Hide `remember_token` |
| `docs/wire-protocol.md`, `docs/patch-inventory.md`, `CHANGELOG.md` | Describe it |

**Automatic tests:** `node --test tests/log-privacy.test.js`, with new cases for the token in a reply, a request and a cut-off line.

**In-game check, by the owner, against `localhost`:**

1. Sign in with Discord, box ticked. Quit, start again: no browser, same name, same units.
2. The same without the tick: the browser opens.
3. Stop the server while in town, start it, press OK on "Disconnected": no browser.
4. Press "Signin: Discord" twice (to Steam and back), then restart: the browser opens.
5. Use `/account/computers`, then start the game: it says why, and the browser opens once.
6. Start the game with the server stopped: "Login Failed". Start the server, press Retry: signed in without the browser.
7. Delete the account on the web page, start the game: the browser opens, and no account exists until you finish it.
8. Sign in with Steam: nothing new on screen or in the log.
9. Search the game's and the server's logs for the token: nothing.

**Release order:** deploy the server first, then publish the client.

---

## 9. Kickoff prompts

Post each on #397 when its wave starts, not before.

### Wave 2

```
claude --model opus --effort medium

BSF-Custom-Server #397, Wave 2: the page /account/computers, where a Discord player forgets every remembered
computer and is signed out of the game. Branch feat/forget-computers-397 from origin/main (--no-track).
Gate: Wave 1 merged.
Plan: bsf-server/misc/Plan-Remember-Device.md, section 1 and Wave 2 in
section 8. Model it on src/services/accountDelete.ts: form cookie, one-time pass, caps, no ids in the log.
Add a third purpose to Discord's return trip. Move the body of /logout into a function and call it from both
places; ending a battle must still tell the opponent they won.
Finish with a tier 2 review handoff, then update this plan.
```

### Wave 3

```
claude --model opus --effort high

BSF-Client, for BSF-Custom-Server #397, Wave 3: the game keeps its token and signs in without the browser.
Branch feat/remember-computer-397 from origin/master (--no-track), in a sibling worktree.
Gate: Waves 1 and 2 merged. For the in-game check, run that server on localhost.
Plan: bsf-server/misc/Plan-Remember-Device.md, section 3 ("Where the
game keeps it", "What the game does with each answer") and Wave 3 in section 8. Re-check line numbers.
Traps:
- the game signs out on EVERY close, so never forget the computer in logout;
- save the new token before anything else in the reply;
- set AUTH_REQUIRE, as the hand-off does; isDiscordPassword must match both password starts;
- a 401 deletes the token and opens the browser once; no other answer deletes it;
- register the token with LogPrivacy.protect and add remember_token to ModBridge.SECRET_FIELDS.
Finish with the nine-step in-game check for me and a review handoff, then update the plan.
```

---

## 10. Smaller choices, and one thing to know

At most 10 computers per account. The forget-all page shows dates, not names. A wrong secret forgets
that computer without telling the player why, beyond "no longer remembered". `/account/computers` is
for Discord only, since Steam players have nothing to forget.

The in-game check for this feature needs `localhost` or `https`, not the plain-`http` test server
(#431).

Drafted with Claude (Anthropic); not yet reviewed by Richard Leyba Tejada.
