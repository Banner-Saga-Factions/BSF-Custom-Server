# Ideas we have already looked at

## Co-Authored-By: Claude <noreply@anthropic.com>

**The standing answer to "has anyone looked at this?"** People keep suggesting the same handful of
things. Some are good. Some are impossible for reasons that cost a day to rediscover. This page
records what we decided about each one and — the part that usually gets lost — **why**, so nobody
works it out twice.

Read it before promising anyone a feature, and before starting to design one.

Three things can happen to an idea:

- **We are building it.** It becomes a numbered issue, and that issue is the spec. Those are not
  repeated here — see the [BSF Roadmap board](https://github.com/orgs/Banner-Saga-Factions/projects/3).
- **We cannot build it.** The reason is a standing fact about the game, not a shortage of effort.
  First list below.
- **We could build it, but have not started.** Whatever we worked out while deciding that is in the
  second list, so whoever picks it up begins where we left off instead of at the beginning.

**Every entry says how sure we are.** *Measured* means somebody traced it into the code or watched
the game do it. *Not measured* means it is our best reading, unproven — a starting point for a
check, not a settled answer. Nothing here is too old to re-open; if you prove an entry wrong, move
it and say what changed.

---

## What we cannot build, and why

Each reason below is a property of the game itself, or of the fact that our server *watches* battles
rather than playing them. None of them is a matter of effort — see
[what the server does and does not decide in a battle](./battle-simulation.md).

| Idea | Why it is out of reach | How sure |
|---|---|---|
| **Fog of war** | What gets drawn on screen, and every rule about who can see what, run inside the game. Our server passes moves between the two players; it decides none of them. | Measured |
| **Objective scenarios** — king of the hill, capture the flag, break the base, kill the boss, carry the banner | **Two changes, not one.** The game decides how a battle is won, *and* separately our server declares a winner by noticing which side still has units. Any victory that is not "wipe the other side out" needs both halves changed together, so neither half alone gets you there. | Server half measured; the game's half not measured |
| **Shrinking map / encircling fire** | A battle rule, and battle rules live in the game. The same wall as fog of war. | Measured |
| **Injuries that persist across a campaign** | The game **overwrites** a unit's injury values from its rank, no matter what the server sends. There is no way to hand a player a wounded unit. | Measured |
| **Co-operative play against the computer** | Two gaps at once. A battle would need more than two sides, and somebody would have to play the computer's. Our server cannot: it records battles, it does not play them. | "Cannot play a side" measured; more-than-two-sides not measured |
| **One player against many** | Needs that same more-than-two-sides change. **Not** blocked by the friend lobby's one-guest limit — that rule is ours, copied from the original server, and could be lifted; it is not what stands in the way. | Measured that the lobby cap is not the blocker; the rest not measured |
| **Showing a per-tournament unit rule inside the game** | The tournament description the game reads has no field for a list of allowed units. The server can turn away an illegal party when someone joins, but the game cannot display the rule, so it has to be announced elsewhere. This is why issue #202 is scoped down to enforce-and-announce. | Measured |
| **Friend requests, or choosing who is on your friends list** — adding, removing, blocking, searching for a player by name | The game has no control that changes this list. Not a missing screen: there is no request it can send. Every request class it ships was checked and none is friend-related; no address anywhere in the game — the main program **or** any of its 37 separate screen files — contains the word; and the friends screen's only controls are page-forward, page-back, a row to pick, and a taunt to send with the invitation. Worse for removal specifically — **no message can take a name off a list the game has already been given**, because its list merges what arrives and has no delete path at all. The most a server can do is mark somebody offline, which greys their row. So the list is a read-only view of whatever the server decides, and any rule about who appears on it has to be a server rule. **Two things that look like exceptions and are not:** the game can open Steam's own overlay on a player, from which you can add a *Steam* friend — but that changes nothing we store, and the game never reads the Steam friend list back. And there is a leftover `friend_notification` chat-room name in the code with **no caller**, which anyone searching for "friend" will find and misread. | Measured |

_Technical: friends - `game/gui/pages/GuiFriendList.as` and `GuiFriendLobby.as` (the whole control
surface), `tbs/srv/data/FriendsData.as` `addFriendData` (merge-only, no removal). The address sweep
covered `app.game.air.swf` and all 37 shipped gui SWFs; the two dynamic path segments are `LobbyTxn`'s
verb (a closed set of six) and `ChatSendTxn`'s room. Non-exceptions:
`SteamFriends_ActivateGameOverlayToUser` via `GameConfig.as`, and `engine/session/Chat.as`
`FRIEND_NOTIFICATION_ROOM` (zero call sites). Our side is `src/services/friends.ts`, and the shapes are
in [`dataStructures.md`](./dataStructures.md#friends-list).
The server runs no combat simulation and derives the winner from the party still holding
units — `src/services/battle/Battle.ts` (`aliveUnits`, and the "whichever party is not this one"
lookups), issue #79, [`battle-simulation.md`](./battle-simulation.md). Injury overwrite:
[`../.claude/rules/gotchas.md`](../.claude/rules/gotchas.md) → `EntityDef.applyClassStats` overwrites
`ACTIVE_0` / `INJURY` / `INJURY_DAYS` from rank. Friend-lobby guest cap:
`src/services/lobby.ts` → the one-invitee-per-lobby check, ported from the Java `doInvite`._

---

## Looked at, but not started

Nobody is working on these. Each one carries what we already know, so the next person does not start
cold.

### Putting the memory index under the size check

**The idea.** The size check added on 2026-09-20 watches the five guides that reach a session before
it does any work. There is a sixth thing arriving the same way.

**What it is.** Every session in this project is also handed a memory index — a file outside both
repositories, holding one line per thing worth remembering across sessions. Measured 2026-09-20 it
was about **20,000 bytes**: larger than the repository's own guide (11,939), which the same day's
work spent a whole branch cutting by 2,952 bytes, and roughly two thirds the size of the server
guide. Unlike three of the five watched files, nothing narrows it — it arrives whatever the session
is about.

**Why it cannot go under the check.** It is not in this repository, or the client one, or any
repository. A build check can only measure what the project stores, so there is no pull request for
it to fail. This is not an effort question and no amount of work changes it.

**What watches it instead.** The tool that loads it already warns when it approaches its own reading
limit, and prompts for it to be compacted. So it is not unwatched — it is watched by something
outside the project, on a threshold the project does not set and cannot see. That is a genuinely
different situation from the guides, which had nothing watching them at all, and it is the reason
this is recorded rather than filed: **an issue nobody can close is the appearance of routing, not
routing.**

**What to do instead, if it matters.** Two things, neither of which is a check:

- Say plainly, where the measured costs are written down, that the numbers cover what the repository
  stores and not the whole unconditional load. `docs/README.md` → *What it costs now* now does.
- Treat compacting the index as its own piece of work when it is due, the way trimming a guide is.
  Deciding which entries merge, which move into their own file and which are simply stale is a pass
  over the knowledge base, not a tidy-up at the end of something else.

**The transferable part.** The real finding is not about one file. It is that *"which file is
biggest"* and *"which file can we enforce"* are different questions, and a check silently answers
the second while reading like the first. Anyone quoting the watched total as the cost of starting a
session will understate it, and the check itself cannot tell them so.

### Charging a guide for who reads it, not just for how big it is

**Where it came from.** The size check added on 2026-09-20
([`../../.github/workflows/context-budget.yml`](../../.github/workflows/context-budget.yml)) gives
each automatically-read guide a limit in bytes. The review of that change argued the unit is wrong.

**The argument.** What a guide actually costs is its size multiplied by the share of sessions that
are handed it — words nobody needed, paid for anyway. Measured on 2026-09-20, a byte in the
repository's own guide costs more than twice a byte in this folder's guide, because every session
reads the first and about two in five read the second. So the check currently gives the *most*
expensive file the *largest* free allowance of the five, which is backwards on its own terms.

**The sharper version of the argument.** The single most effective context change this project has
made was not a trim at all: naming the paths `gotchas.md` applies to took it from being charged to
every session that opened anything here to about two in five, without moving a byte. **A check
counting bytes cannot see that happen.** It would score the best move available as no progress.

**What it would take.** Report one weighted total — each file's size times its share — and
narrowing a `paths:` list
would count as the saving it is.

**Why it is not built.** It needs a share figure per file that stays current, and the measurement
behind those shares has limits worth knowing before automating it: it reads a rolling window of
roughly thirty days, it does not count the helper sessions a review spawns, and it cannot see files
outside the repository at all. A number that drifts quietly is worse than no number, which is the
lesson the check itself exists to teach. Revisit when the share measurement is something a machine
can take rather than a person.

### Preferring to pair players who want the same length of turn

**Verdict: looked at during #213 and deliberately left out. Not measured** — the reasoning is about
our player numbers, and nobody has watched a queue to confirm it.

The original server did this. When it compared two waiting players it added the gap between their
chosen turn lengths to the score it sorted on, so somebody who wanted thirty-second turns was
preferentially matched with somebody else who wanted thirty-second turns.

We ported the rest of that comparison and left this one term out. Until #213 that cost nothing,
because we threw the chosen length away and every battle used the same made-up numbers — the term
would always have been zero. That is no longer true: since #213 each player carries their own choice,
so the term would now have real effect for the first time.

**Why it is still out.** With a pool this small, anything that makes two waiting players less likely
to be paired costs more than it gains — the same reasoning that already shortened the matchmaking
window's ramp from the reference's ninety seconds to twenty.

**A second reason was offered and then withdrawn the same day, which is worth recording.** The first
version of this entry said an unequal pairing was harmless because each player kept their own clock.
That stopped being true within hours: a battle now runs on **one** clock, the lower of the two
requests, so somebody who asked for a minute and is paired with somebody who asked for thirty seconds
really does lose half their thinking time. So this term would now buy something real, and the case
for it is *stronger* than when it was first declined — it just does not yet outweigh the cost of
pairing people more slowly.

**If it is ever wanted**, it is roughly three lines in `bestMatchScore`, and the comment above that
function already says why it is absent. Worth revisiting only if the game ever has enough people
waiting at once that pairing is a choice rather than a relief.

_Technical: `VsBestMatchComparator.compare` (`VsWorker.java:751`) —
`final int dTimer = MULT * (o1.data.timer - o2.data.timer) / 30;` — against `bestMatchScore` in
`src/services/queue.ts`, which omits it. The per-player value now lives on `QueueItem.timer`._

### Leagues and campaign play

A league is **a tournament id, a starting roster we hand out, and its own leaderboard** — it rides
entirely on the tournament plumbing rather than needing anything new. The half that sounded most
appealing, injuries carrying between battles, is not buildable (see the first list).

**Depends on:** the ranked-ladder split (**#198**) must land first, because leagues need scores
written to and read from the same place. Then tournaments (**#201**).

_Source: the community discussion #149 review, 2026-08-26._

### A global rebalance of unit numbers

The stat ranges for each class live in a data file the game loads at startup, which we can edit and
hand out without rebuilding anything. So a rebalance is a data job, not a code job.

**The catch:** it is **one file for everyone**. Per-tournament or per-league balance is therefore not
possible without changing the game itself. Say that plainly when someone asks for "a tournament with
different numbers" — it is a different and much larger request.

_Technical: `common/character/character_classes.json.z`, loaded by the game at boot — see
`bsf-client/docs/data-model.md` ([local](../../bsf-client/docs/data-model.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/data-model.md)).
Edit it with **TBSDecompiler**, never JPEXS._

### Anti-turtling — a second reward for winning fast

**One already ships.** A player who wins within thirty seconds gets a bonus of two renown, ported
from the original server. Anyone asking for "a reason not to stall" should be told it exists.

A *second* bonus was designed but never built. It used to wait on the same decision about which
unlocks we grant that **issue #98** had to make — **that decision has now been taken (2026-08-29), and
it separates the two.**

Colours are granted to everyone from a single list in the code, so they are a rule rather than
per-player data. The per-player record lives in a real `unlocks` table, which is now built and empty.
So the fast-win bonus no longer shares anything with #98 and can be designed on its own. What it needs
is already there: the second bonus is the original server's **BOOST** award — a flat five renown for
any non-friendly battle you did not surrender, paid to whoever holds the unlock id `bst_renown`. That
id is deliberately granted to **nobody** today, which is exactly the lever: rather than selling it as
the original did, we could award it for something, and a fast win is a candidate. Note it sits in the
same branch as the existing thirty-second bonus in the reference, so the two would stack. **Note that bonus is itself implemented wrongly** — we pay it for winning quickly, where the reference pays it for having *chosen* a short clock. Tracked as **#220** since #213 made the player's real choice available; anyone building BOOST should read that first, because the two sit in the same branch.

_Technical: `src/services/battle/renownAwards.ts` → `EXPERT_TIMER_SEC` and `EXPERT_AWARD`;
`src/db/unlocks.ts` → `hasUnlock`; `src/const.ts` → `UNIVERSAL_UNLOCK_IDS` (which `bst_renown` is
deliberately not in). Reference: `tbs/srv/battle/BattleMonitor.java` → the BOOST branch._

---

### Finding the session key by shape instead of by position

**Considered on 2026-08-29 while fixing #188, and deliberately not done.** Worth writing down because
it will look obvious to the next person who meets this code.

The server finds a player's session key by taking the last part of the web address. Almost every
address ends with it, but not all — the unit-recolour route puts a room id after it, which is the
whole of #188. The fix that shipped matches that one route's exact address shape and reads the key
from its real position; everything else is untouched.

The tempting alternative is to stop caring about position and simply look at every part of the
address for one *shaped* like a session key — thirty-two characters of hex. It would fix every
route at once, including any future one, and it removes a per-route exception list that now has two
entries and will grow.

**Why it was not taken.** That code is the server's front door: every single request is admitted or
refused there, and the two ways to get it wrong are to sign a healthy player out and to let someone
in. Rewriting how *all* traffic is authenticated to fix *one* route is a poor trade of risk against
benefit, and the exception it replaces is three lines long. There is also a real, if unlikely, way
for the general version to pick the wrong part: a unit id is chosen by the game, not by us, and one
that happened to be thirty-two hex characters would sit in the address next to the real key.

**What would change the answer.** A third route whose key is not last. At that point the exception
list is a pattern rather than a special case, and the scan is worth the risk — with the rule being
"the first part that both looks like a key and names a session we know", not just the first that
looks like one.

_Technical: `src/app.ts` → `VARIATION_RE` and the `??` fallback beside `STEAM_OVERLAY_RE`;
[`client-contract.md`](./client-contract.md) → R5._

---

### Gaps in the tool that drives the game client

**Found while reviewing BSF-Client PR #38 on 2026-08-30, and deliberately left unbuilt** — that pull
request was about correcting what we had got wrong, not about growing the tool. Three gaps, small
separately, all of which the next person driving the client will walk into.

**It cannot press a key.** The clicking helper already knows how to send keystrokes — it taps ALT to
get the window to the front — but nothing exposes that as a command. So an automated run cannot press
Tab to raise the unit banners, or Ctrl+Shift+A to start a practice battle, even though our notes
describe both as working and the skill tells a *human* reader to press them. The practice battle has
another way in over the bridge, so what is really lost is every other keyboard-only control. Adding a
`key` command is a small job that nobody has yet needed. *Measured — the ability is there and unused.*

**The great hall is a one-way trip.** The driver can get from the town into the great hall, and nothing
records how to get out again. Whether the way back is a control on that screen, whether the town
re-announces `loc_strand` on return, and whether leaving takes a click at all are all unknown. This
blocks every journey that visits more than one building — the roster, then the mead house — so it is
the first thing to settle when a second town recipe is wanted. *Not measured.*

**The eight-second wait in the town recipe is an unexplained number.** The recipe waits eight seconds
after arriving before doing anything. We now know what it is *not* for: it is not what makes clicking
work, because a lone click still failed after fifteen seconds. The likeliest reading is that it waits
for the scene to finish drawing — the game reports arriving about six seconds before the screen is
actually drawn — but nobody has measured that for the town, so the margin is a guess. It matters
because it is the load-bearing constant in the only town recipe we have: too short and every run is
flaky, too long and every run is slow. *Not measured for the town.*

_Technical: `bsf-client/.claude/skills/run-bsf-client/input.ps1` already imports `keybd_event` and uses
`VK_MENU`; `driver.js` `COMMANDS` has no `key` entry; the town recipe is `RECIPES.camp`. Background on
all three is in `bsf-client/docs/driving-the-client.md`
([local](../../bsf-client/docs/driving-the-client.md) |
[GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/driving-the-client.md))
sections 4 and 8._

### Snapshotting the whole server disk as a backup

**Decided against on 2026-09-01, in favour of copying the database to a storage bucket.** Worth
knowing why, because "just take nightly snapshots" is the obvious answer and it is the wrong one
here.

The trigger was losing the production machine by accident and finding nothing to restore from. Two
ways to stop that happening again were considered: an automatic schedule of **disk snapshots**
(pictures of the whole machine), or a nightly copy of just **the database** into Google Cloud
Storage. Both survive the machine being deleted, which is the property that matters.

Three things decided it:

- **Size, and therefore cost.** This machine's disk holds about 2 GB of actual data, so each
  snapshot chain sits in the low gigabytes. The database, gzipped, is about **2 kilobytes** — six
  orders of magnitude smaller. *Measured 2026-09-02 by unpacking the stored copies rather than
  reading their names: a nightly backup is 1,970 bytes. The 4,788-byte figure quoted here until
  then was the older whole-folder archive, not the database at all — and at that size "six orders
  of magnitude" was an overstatement. At the real size it is simply true.*
- **Google does not give snapshot storage away.** The Always Free list for Compute Engine covers one
  small instance, 30 GB-months of standard disk, and 1 GB of outbound traffic — and nothing else.
  The widely repeated "5 GB-months of free snapshot storage" is really the **Cloud Storage**
  allowance, which is what the bucket uses. So the snapshot option costs real money, monthly, for
  ever; the bucket option is free with enormous headroom. *Measured against Google's own page.*
- **What each one restores.** A snapshot restores a *machine*, which sounds better until you notice
  that the machine is the reproducible part — `docs/Deployment.md` rebuilds it from scratch. The
  database is the part that cannot be rebuilt from anything. Backing up the reproducible thing at a
  thousand times the cost of the irreplaceable thing is the wrong trade.

**What would change the answer.** If the machine ever grows hand-made state that is not in the
repository and not in the database — a tuned configuration file, a certificate that is painful to
reissue, a second service installed by hand — then "rebuild it from the runbook" stops being cheap
and a snapshot starts earning its cost. Worth re-checking whenever something is installed on that
box that the runbook does not describe.

**Tested on 2026-09-02, and the verdict held — but not for the reason it was given.** A second server
was built from nothing on a different Google account by following the runbook, and a stored backup
was restored into it and served to a real player. Two things came out of that.

First, **the reversal condition above had already been met, and nobody had noticed.** Four scheduling
files and a helper program existed only as descriptions inside the runbook, so the repository could
not in fact rebuild the machine — you would have had to copy code out of a document and invent the
rest. That is exactly the "hand-made state that is not in the repository" this entry named as the
thing that would change the answer. It has since been fixed: those files now live in `deploy/`, and
they were installed and run on the test machine rather than assumed to work.

Second, **following the runbook took fifteen corrections.** So "the machine is the reproducible part"
was true of the method and not yet true of the document. It is truer now, and it is the kind of claim
that only stays true if somebody re-runs it.

**Not a reason we used:** snapshots being slow or unreliable. They are neither. This is purely about
what is worth paying to protect.

### Whether a five-digit renown total fits on screen

**Verdict: open, and reached by ordinary play. Not measured** — nobody has looked at the running game
with a number this big.

#227 gives every new account 10,000 renown to spend. An earlier draft used 9,999 to keep the number
four characters long and avoid asking anything new of the screen. That turned out to be worth almost
nothing, and the reason is the useful part: a first win adds 5 (`WIN_AWARD` in
`src/services/battle/renownAwards.ts`), and retiring the six rank-2 units every new account starts
with refunds 20 apiece (`computeRetireRefund` in `src/services/roster.ts`), which reaches 10,119 with
no battles played at all. Before #227 a player needed roughly two thousand wins to see five digits;
now it takes one match, whatever the starting grant is set to. So this is a player-facing question,
not a settings question, and it is now unavoidable.

What we know: the game prints the renown balance with a bare `.toString()` and applies no formatting,
no thousands separator and no upper limit. The only risk is the **width of the text field** those
strings are written into, and that is decided by the compiled screen layout, which cannot be read out
of the source at all. Five screens draw the balance:

| Screen | Where it is written |
|---|---|
| Great Hall | `game/gui/pages/GuiGreatHall.as:232` |
| Promotion | `game/gui/GuiPromotion.as:289` |
| Hall of Valor | `game/gui/pages/GuiHallOfValor.as:94` |
| Mead House | `game/gui/pages/GuiMeadHouse.as:299` |
| Proving Grounds | `game/gui/pages/GuiProvingGrounds.as:195` (assigns the number with no `.toString()` at all) |

Not on that list, despite looking like it belongs: `game/gui/battle/GuiWarOutcome.as:230` prints a
single bonus row on the post-battle popup, not a balance, and is capped at single digits in practice.

What it would take to settle: about ten minutes. Raise a logged-in player's balance with the dev-only
`POST /debug/renown` route (`src/app.ts`) — note it **adds a delta**, it does not set a total — then
open those screens with the `/run-bsf-client` skill and take one screenshot of each.

### Raising the starting renown now that units promote to rank 4

**Verdict: open, not decided** (raised in the review of #305, 2026-11-14). The sums are worked out,
not measured in play.

#227 chose 10,000 because it covered hiring and fully promoting all 72 barracks places, about 8,705
renown. That sum stopped at stored rank 3. Since #305 the server allows the game's third promotion
too, 160 more per unit, so the same full barracks costs about 20,200. It may not matter: a party is
six units, and nothing in play needs all 72. If the grant is raised, the five-digit question above
is unchanged, since it is already reached.

### Skipping the tutorial with a key instead of a setting

**Verdict: declined during #230, on reach rather than on difficulty. Not built.**

Issue #230 offered two ways to stop making new players sit through the tutorial: change what the
server tells the game, or add an `Esc` key that skips it the way `Esc` already skips a cutscene. The
server route was taken. The reason is not that the key would be hard — see below, it is small — but
that **it cannot reach anybody without their help**. Players launch the game file that shipped on
Steam, with `--server https://… --steam true --factions` (see [`Deployment.md`](Deployment.md)), so a
keyboard handler written into our recompiled copy reaches nobody. It would not *have* to be a
recompile — `bsf-client/scripts/patch-gui-swf.ps1` already rewrites bytecode inside the shipped file,
self-verifying, and a key binding is a much larger edit than the one-opcode swap it does today — but
either route ends with every player running a patcher over their own install. The server change
reached all of them the moment it deployed, whatever file they launch.

**That calculation flips the day the recompiled bundle ships**, which is why the research is written
down rather than thrown away. What was found (all paths under
`%USERPROFILE%\Code\bsf-refs\client-decompiled-as3\`):

- **Most of the destination already exists.** Twelve of the thirteen tutorial states are registered
  with a *failure* edge leading to `TutorialEndState`
  (`game/session/states/tutorial/RegisterTutorialStates.as:42-53` — the weight argument is a bitmask,
  and `2` means the failed-transition table, `engine/core/fsm/Fsm.as:145-162`). The thirteenth is
  `TutorialEndState` itself, which has no such edge and cannot have one, because the FSM refuses a
  self-transition. `TutorialEndState` is the single place that puts the player's real account back,
  sets `completed_tutorial`, and tells the server, so `phase = StatePhase.FAILED` on a tutorial state
  gets you most of the way there. The game's own debug console reaches the same state a different way
  — `shellFuncEndTutorial` (`game/cfg/GameConfig.as:1134-1140`) transitions to it **directly** and so
  never exercises the failed-transition table at all, which means that path is not evidence the
  failure edges work.
- **The key-binding pattern to copy is the cutscene skip**, `game/gui/page/VideoPage.as` (lines 33,
  47, 56-67, 155-162): build a `Cmd`, `keybinder.bind(false,false,false,27,cmd,GROUP)` when the screen
  starts, have the handler call *the same completion method the natural path calls*, and `unbind` in
  cleanup. `FlashPage.as` is the same shape in fewer lines. Bindings are a stack whose last entry wins
  (`engine/core/cmd/KeyBinder.as:53-57`), so a tutorial-scoped `Esc` shadows the battle screen's
  existing one (`game/gui/page/BattleHudPage.as:157`) without editing it.
- **Two traps, and the second is the expensive one.** `TutorialStartState` swaps the player's real
  account for a fake starting roster and only `TutorialEndState` swaps it back, so any skip that does
  not go through `TutorialEndState` leaves the fake roster installed. It **also** switches alert
  popups off (`TutorialStartState.as:22`), and across the whole decompiled game they are switched
  back on in exactly one place — `TutorialTownFinishState.as:43`, which is on the *natural* completion
  path only. `TutorialEndState` does not do it. So a skip built on `StatePhase.FAILED` would leave
  every alert popup invisible for the rest of that session, and nothing on screen would say why.
  Whoever builds this has to re-enable alerts as well as reach `TutorialEndState`.
- **Scope is the one real design question.** The tutorial spans seven screens, each with its own
  `Esc` owner. Binding inside `TutorialBattleState` alone is about fifteen lines; making `Esc` work
  anywhere in the tutorial means one bind higher up, guarded on `accountInfo.tutorial`, or wired into
  `HelperTutorialState`, which every scripted tutorial state already owns.
- **A caveat that applies to any version of this, including one we might build later.** The game does
  not re-send its tutorial-completion message if it fails (`TutorialCompletedTxn` does not opt into
  retrying), so a skip whose message never lands means the tutorial returns at the next sign-in.

**Worth knowing before treating this as settled.** The two options are not substitutes. The server
setting decides what a *new* account starts as and can do nothing for somebody already part-way
through, or for an account whose account-info reply is broken — in that case the game never reads our
value at all and plays the tutorial regardless of what the database says (see
[`FAQ.md`](FAQ.md)). A key would cover both of those. So this stays open on merit, not merely on
timing.

### Two changes the player numbers may need later

**Verdict: looked at in the review of #267 and left out. Not measured.**

- **Keeping the counts in memory instead of writing each one.** Each count is written to the
  database straight away, and nothing else runs until the write is done. At today's player numbers
  that is too small to notice. If it ever matters, keep the counts in memory and save them once a
  minute with the online sample, losing at most a minute of counts in a crash or restart.
- **Using the sign-in date for something players see** — a login streak, a daily reward, "last seen".
  Today the statistics code saves that date, logging any failure and carrying on, and an account
  that has not signed in since #267 was deployed holds a date its migration made up. A feature
  players rely on should save the date as part of the sign-in itself, reading the old value first.

*Technical:* the writes are in `recordQueueJoin` / `recordSearchesMatched` / `recordSearchTimeout`
(`src/services/activityStats.ts`; `node:sqlite` is synchronous); `accounts.last_sign_in_at` is
written by `setLastSignInAt` in `src/db/activity.ts` (from `recordSignIn`) and, once, by the
backfill in migration `005`.

### Putting the game and the server in one repository

**This one has an issue — [#252](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/252)
is the spec, and the full plan is its first comment.** It is noted here anyway because what the
2026-09-08 triage worked out is not *how* to do it but *why it stopped being urgent*, and that is the
part that would otherwise be rediscovered.

The proposal was to stop keeping the game in a second repository that this one points at by version.
Its urgent argument was that the version being pointed at existed only on an unmerged proposal, not
on any branch — so a fresh copy of the project worked only for as long as GitHub kept serving it, and
would have broken the day that proposal was tidied away. **That is no longer true.** The pointer now
names a version on the game repository's main branch, and the proposal in question was merged.

What is left is convenience: a change touching both halves has to be split across two repositories
and land in the right order. Real, but not a clock. Treat anyone re-raising this as raising a
convenience request, and do not repeat the "clones will break" argument — it is spent.

**Also outward-facing:** it renames this repository, which needs its own explicit decision.

_Measured 2026-09-08: the client pin is `a1df6306`, reachable from `origin/master`; BSF-Client PR #9
is merged. The old pin was `31597b07` = `refs/pull/9/head`._

### A computer opponent for when nobody else is queueing

The idea: when a player queues and no human is waiting, the server pairs them with a computer-controlled
side. It has no issue, and three things about it are settled.

- **Offline practice is not it.** The practice battle the game already plays against the computer
  (BSF-Client #12) fights a mirror of your own party, is marked friendly (unranked, with no rewards), and
  does not talk to the server during the battle, so it puts nobody in the queue. See `offline-ai.md` §1–§2
  ([local](../../bsf-client/docs/offline-ai.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/offline-ai.md)).
- **The server does not play a side itself.** It records and relays a battle the two games play; it does not
  simulate one ([`battle-simulation.md`](battle-simulation.md#why-the-server-doesnt-simulate)). So the computer side has to be a game client somewhere.
- **The computer is not yet a strong opponent** — it never uses special abilities or focuses its attacks
  (BSF-Client #31).

**One verdict needs re-checking before anyone designs this.** On 2026-07-22 a short investigation
concluded that a computer opponent of this kind needs a rebuilt game client, partly because an outside
program could not see a battle to play it. That second part is no longer true: the mod bridge (a channel
that lets a helper program read and steer the running game) can now read and play a battle
(`mod-bridge.md` §5 "Reading and playing a battle"
([local](../../bsf-client/docs/mod-bridge.md) | [GitHub](https://github.com/Banner-Saga-Factions/BSF-Client/blob/master/docs/mod-bridge.md))).
Whether a bridge-driven client could stand in the queue as the computer side, with no rebuild, has not been
tried. **Meanwhile, one way within reach to get people playing together is scheduled play:** tournaments (#201).

### Making the server machine download less than the project's whole past

Taking the 5 MB of recorded traffic out of the repository (2026-09-08) shrank what a copy of the
project *holds*, but it is worth being exact about what it did not do, because the obvious next
conclusion is wrong.

Removing a file from the current version does not remove it from the past. The recordings are still
in every earlier version, so an ordinary `git clone` — which fetches the whole history — still
transfers them. **Measured 2026-09-08, by making four clones and comparing:**

| | before | after |
|---|---|---|
| Files checked out | 7.00 MB | 2.11 MB |
| Clone limited to the latest version | 11 MB | 3.4 MB |
| Full clone, total on disk | 13 MB | 8.1 MB |
| — of which packed history | 5.3 MB | **5.5 MB** |

**The last row is the one that matters.** A full clone does get smaller, because the files it checks
out get smaller — but what it pulls down the wire does not, and grows very slightly. So the saving
is real for disk and for anything that reads the folder (a person, a search, an AI session), while
the server machine's *download* only shrinks when somebody asks for the latest version alone.

Every clone command written in our own documentation is the full kind. Adding `--depth 1` would take
the deployment from 8.1 MB to about 3.4 MB — worth having, but **smaller than it first looks**, since
most of the win is already banked. There are **two** clone commands in [`Deployment.md`](./Deployment.md),
and the second is followed by `git checkout <your-branch>`, which a `--depth 1 --single-branch` copy
cannot do. That is the crux: this is not a one-word edit, it is a change to how the server machine
gets and updates its code.

It was deliberately **not** done in the same change: the deployment runbook had just been through a
careful correction pass, a shallow copy changes how updating and switching branches behave, and the
update steps would need checking against it first. It is a small, self-contained piece of work for
somebody who will actually re-test the deployment.

**Do not reach for the other option.** Rewriting the past to purge the recordings would make the
download genuinely smaller, but it gives every existing copy of the project a different history, and
it changes every commit identifier — including the ones quoted throughout our documentation, our
issues and the changelog. The cost is out of all proportion to 5 MB.

_Measured 2026-09-08 by cloning the branch locally, both ways, and comparing._

### An AI that reviews every pull request on GitHub

The idea, from another AI assistant asked on 2026-09-14 how to use less of a Claude plan's usage
limit: a GitHub workflow sends each pull request's changes to one of the free models GitHub offers,
and posts what it finds as a comment. **Not adopting it**, for three reasons.

- **It would review the part that costs least.** Our changes are small — 3 of the 40 most recent
  commits on `main` touched the server's code or tests — and what uses up the limit is the long
  conversation around a review, not the change itself
  ([the measurement](retrospectives.md#what-review-rounds-cost-2026-09-14)).
- **It would miss what our reviews exist to catch.** The finding that mattered most on pull request
  #181 was a false premise, and seeing it took reading files that pull request never changed. A model
  shown only the changed lines would not have had those files in front of it.
- **Its comments would be public.** Both repositories are, so every wrong finding would be posted
  where players and contributors read.

What is worth keeping from the same suggestion: let GitHub's free machines run the checks that need
no judgement. The build and tests already run there, and a check for broken links in the
documentation is the obvious next one. The same suggestion also recommended a `.claudeignore` file;
Claude Code has no such file. The nearest thing is a `Read(...)` deny rule — a line in a
`.claude/settings.json` file telling Claude Code not to open a file — and even that is best effort:
it does not stop a shell command from reading the file.

_Measured 2026-09-14: the usage figures and the commit count. Not measured: whether a free model
would catch anything our reviews miss._

### A coordinator that hands each change to specialist review agents

The idea, from the paper *Agentic AI and Code Reviews* (Enterprise Technology Leadership Journal,
Fall 2026), which calls it Multi-Agent Reviews: split a review among agents that each look for one
kind of problem — security, speed, correctness — and have one more agent, the coordinator, merge
what they find into a single report. **Not building it**, for two reasons.

- **The paper's own test points away from us.** It says the pattern "applies less to small teams with a
  single codebase, where individual reviewers can hold the full system in their heads", and to
  places "where the overhead of coordinating multiple agents exceeds the risk of the changes being
  reviewed" (page 26). One person reviews every change here.
- **We ran separate checking agents and merged them.** Reviews used up to three checking agents
  and a refuter. They cost about a fifth of all usage, so the checking agents became one checker
  with three labelled passes ([the measurement](retrospectives.md#what-review-rounds-cost-2026-09-14)). Reviews
  have since grown to about a third
  ([the later count](retrospectives.md#why-review-depth-follows-risk-2026-10-10)). A coordinator
  would put back the agents we removed and add one more.

What we took from the same paper: choose how deep a review goes by how risky the change is.

**The paper's warning that cuts against us:** one reviewer asked to cover everything is "prone to
producing generic findings". That is what our single checker is. Nobody has compared what it finds
with what the three separate agents found.

Worth another look if a second person starts reviewing regularly, or if changes start to span
areas no one person follows.

_Measured: the two usage shares, by a price-weighted count. Not measured: whether one checker finds
less than three specialists did._

### Stopping a corrected rule from creeping back in an old sentence

`scripts/check-docs.ps1` holds a list of statements that were wrong in a shipped document, and fails
if one of them reappears in any tracked Markdown file. On 2026-09-20 this wave retired a sentence of
exactly that kind: *"Priority stays as the `P0`–`P3` labels"*, read as a statement about what order
to work in. It now has three separate answers — the labels say how bad a thing is, the board's Track
says how soon, and the Milestone says which release. The old sentence is the sort a later editor
copies back out of an older document without noticing it was replaced, and that check is the one
mechanism we have that would catch it.

**Not done yet**, for two reasons. The new wording has only just landed and has not settled, so a
pattern written for it now risks failing against our own text while it is still being edited. And
per #255 nothing currently runs that script — no CI job, no hook, no `package.json` entry — so an
entry added to it would not fire until somebody wires it up. Both are reasons to wait, not reasons
against.

Whoever revisits the check should add the retired sentence then. Suggested by the session working on
#292 while this wave was running.

_Measured 2026-09-20: the script's synopsis and its `$retired` and `$allowed` lists were read
directly, and it resolves no links — it is a retired-claims check, not a link checker. Not measured:
whether the old sentence actually survives anywhere on disk today._

### Three testing ideas, parked until a v1.0 fix needs them

From the 2026-09-24 retrospective. All three are tooling, which the code-only sprint to 2026-10-08
sets aside. **Replaying recorded traffic as tests:** one such test exists,
`src/services/matchmaker0058.test.ts`, built on the one recorded response a clone keeps; the rest
are a download, so each new test must commit the excerpt it reads (`bsf-server/.gitignore` hides
the recordings folder, so the excerpt needs a `!` line there or a home elsewhere). Add one per
route as a v1.0 fix touches that route, rather than building a general test framework first.
**Writing `serverEndpoints.md` from the code:** the routes are spread across ten routers, each in
its own file, plus a few in `src/app.ts` itself, so this means a script that walks them all.
**Mutation testing (Stryker):** it finds tests that pass without checking their claim; the review
skill's checker asks each new test for that proof directly.

_Measured 2026-09-24: the existing replay test, the `.gitignore` lines for the recordings, and the
routes in `src/app.ts`. Not measured: what either tool would cost to run._

### Starting each chat in its worktree folder instead of in BSF

Settled 2026-09-24, in the review of the change that moved reviews into a skill. A chat started in
`%USERPROFILE%\Code\BSF` reads BSF's guides and skills even when all its work is in a sibling
worktree: one session that worked only in `BSF-wave4` was never handed the server guide. Starting
the chat in the worktree would fix that. **Not done**, for two reasons. The start-up hook and its
settings are git-ignored, so a new worktree has none of them until they are copied in, and every
copy can fall out of date. And the usage script (`.claude/hooks/measure-token-usage.mjs`, also
git-ignored) by default reads only the log folder named after the folder it runs in, while a chat
started in a worktree keeps its log in a folder of its own, so the 2026-10-08 re-measure would miss
it. The root guide says instead to read the worktree's own guides. Memory was never a reason
either way: every worktree of one repository shares it.

_Measured 2026-09-24: that session's log, where the hook is configured, how the script picks its
folder, and one chat started in `BSF-review-skill` — its log landed in its own folder, it read the
shared memory index, and the start-up git check did not run._

### Sending the renown balance after a hire

**Verdict: not building it.** Every other route that changes a player's renown sends their whole
new balance, which the game copies onto its renown counter (#307). Hire sends nothing, because the
game takes the hire cost off its own counter only when the hire reply arrives
(`FactionsLegend.finishPurchaseRosterUnit`). When the game has a poll waiting, a balance sent during
the hire can reach it before the reply, and the cost would come off twice.

**What staying silent costs.** When no poll is waiting, a balance message sits on the server until
the game's next poll, which usually goes out 3 seconds after the previous poll came back (by
default; `_pollTimeMs` and `checkPoll` in `HttpCommunicator.as`). A player who expands the barracks,
promotes, renames or retires and then finishes a hire before that poll goes out gets the older
balance after the hire reply, so the counter stays too high by the hire cost until another change
sends a balance, or they sign in again. The Mead House is a different screen from the other four,
so this needs a fast player.

**Why not send it after the reply, as the original did?** The 2013 server sent this balance through
a message queue (`UnitHireSvc.java` → `RenownSystem.modifyRenown`), so it normally arrived after the
reply. Here, when a poll is waiting — the common case — the balance and the reply would leave
together on two separate connections, and if the game handled them in the other order the cost
would come off twice. That swaps one race for another. An untested idea that would close
both: a game patch that stops the hire reply taking the cost off, paired with a balance message
from the server.

_Read from the code on 2026-09-25, in the review of #306 and #307. Not measured: how often either
ordering happens in the running game._

### Spotting a repeated promotion, stat purchase or row unlock

**Verdict: not building it** (#320 tracks the risk). The game re-sends these three by itself when a reply is lost
([`client-contract.md`](./client-contract.md) → R10), and we apply the re-send again, as the 2013
server did. So a lost reply can cost a player a second promotion, a doubled stat change or another
60-renown row. #164 made retire and hire safe to repeat; these three were left alone because nothing in
them tells a re-send from a real second click:

- a promotion names the unit, its class and its name. The game changes the class only when the class
  it is sent differs from the unit's own, and otherwise raises the rank by one, so a repeat can be
  byte-for-byte the request for the unit's next promotion (`FactionsLegend.promote`,
  `PromoteUnitTxn`);
- the row unlock has no body at all;
- a stat purchase carries only the changes, not the values they lead to.

**What would change it.** Porting the game's own stat limits (`UnitStatsSvc.java:104-132`: a range per
stat, and at most 9 plus the rank in upgrades) would bound how far a repeated stat purchase can push a
unit. An untested idea that would settle all three: a game patch that sends a request number with each.

_Decided 2026-09-22 in the #164 planning review; the promotion request re-read from the client on
2026-09-26. Not measured: how often a reply is lost._

### Letting the game save a whole roster at once

**Verdict: not building it.** The server had an address that replaced a player's whole roster with
one the game sent. The game never called it, and it let a modified game save any stats, so #323
removed it.

**If it is ever built again, two things must change.** The game's own way of writing a unit out
leaves out the unit's name and which colours it owns (`EntityDefVars.save` in the decompile). So a
roster sent back by the game would lose every colour a player bought, and they would be asked to pay
again. A new save must keep those two fields from the stored roster, not replace them. It must also
check each stat on the server, because the game only pulls a stat back inside its class's range when
it reads it (`EntityDef.clampStats`), so anything inside that range would be saved and fought with.

_Read from the code on 2026-09-29, in the review of #323._

### Two things the review of #222 and #323 found and left alone

Both were true before #329 and are not about what it changed, so it left them alone.

**A modified game can fill the server's log.** The fallback that answers an address no route knows
writes one warning line for every such request from a signed-in player. The only limit on how often
a player may send requests is on signing in, so a modified game could add lines as fast as it can
send. #329 adds one more such address, the removed roster route. For the same reason, #329's
turn-length check logs nothing when it refuses a value. Not built: a limit on that line. What would
say whether it matters: `docker-compose.yml` sets no size limit on the server's log, and nobody has
checked whether the production machine's Docker does.

**Two documents say roster saves are "fire-and-forget"** — started and not waited for:
`docs/serverEndpoints.md`, under the account-info route, and `CONTRIBUTING.md` §6.2. Every save is
in fact waited for: each roster route before it answers, and the end of a battle before it changes
the roster held in memory. The fix is to delete the word and what follows from it, not to rewrite
the sentence.

_Technical: the fallback is the last `ServiceRouter.use` in `src/app.ts`; the only limiters are
on signing in, `loginLimiter` in `src/services/auth/auth.ts` and `discordStartLimiter` in
`src/services/auth/discord.ts` (#301). Saves: the `await`s in `src/services/roster.ts`, and
the comment marked `#99` above the two roster saves in `src/services/battle/Battle.ts`. Read from the
code on 2026-09-29. Not measured: whether the production log has a size limit._

### What the review of #224 found and left alone

**A crash while the players are still placing their units is not noticed** until the 30-minute
session clean-up. The battle checks start with the first turn, and no turn starts until both sides
have placed. Decided 2026-10-01 not to start them earlier; the fix would be to start the no-clock
check when the battle is created. If both games crash there, the clean-up gives the win to the
player it reaches second. Kept on 2026-10-02 (#246), because it is rare and the same as before.

**After signing in again mid-battle, that battle's kill credit is lost at the next roster change.**
The review suggested waiting for the surrender before the new sign-in reads the account. Not
measured whether that is enough: the end of a battle starts its saves without waiting for them.

**Three rare ways a player still in the game can lose**, each needing a few seconds of bad luck. A
player lands the final blow and crashes before their own report of it arrives, so they go quiet and
surrender (true before #224 too). The game asks with no time limit, so one request lost on a dead
connection stops it asking at all, and it looks crashed. With a clock, if the player whose turn it
is never gets the reply that starts their turn, and the other player crashes within 30 seconds of
the deadline, the stuck player is surrendered.

_Technical: battle checks are armed by `refreshTurnDeadline`, first called from `/sync` in
`src/services/battle/Battle.ts`; `/ready` and `/deploy` arm none, and the game waits in
`BattleStateDeploy.checkDeploymentComplete`. Saves: the un-awaited `Promise.all(writes)` in
`endgame`. No time limit: `HttpRequest.as` creates a 5 s timer and never starts it. Read from the
code and the decompiled client on 2026-10-01; not measured in the game._

### A launcher that lets players without Steam start the stock client

**Decided 2026-10-15 not to build it; the download's README says "Steam must be running" instead.**
The stock game, started the way the community-server guides say (`--steam true`), stops with "Steam
was unable to initialize The Banner Saga" when Steam is closed, and logs in when Steam is open
(measured 2026-10-15 on the stock bundle). So a player with no Steam cannot start
it, and that is the group the download page is for.

The way round, if someone wants it: start with `--steam false`, a player number (`--steam_id`) and a
name (`--username`); [the deployment guide](./Deployment.md) says the number then replaces Steam
entirely. A shortcut could ask for a name once, make a random number below the range real Steam
accounts use (the server refuses one above it), save both beside itself, and use the Steam route whenever Steam is running. Costs
to weigh first: the number *is* the player's account on the server, so losing the saved file means a
new account; and one person who sometimes has Steam and sometimes not ends up with two accounts.

Measured 2026-10-15 on the stock bundle: a Steam account that never owned the game cannot start it
even with Steam running. It stops with the same "Steam was unable to initialize" message. The
patched game carries on after that failure but cannot tell it from a closed Steam, so until BSF-Client
#100 (merged 2026-11-10) it told such a player "Steam isn't running".

_Technical: `--steam false` handling is `bsf-server/docs/Deployment.md` section 4 (the table row on
`--steam false` with no `--steam_id`); the two-device and local-test commands in `Development.md`
already use it. Status: no issue filed; owner's call on #47 was "Steam required, say so in the
README"._

### Removing more than the nul character from a player's name

**Left alone in the review of #382 (2026-11-06).** A Steam sign-in's name is now trimmed, kept to 32
characters and cleaned of the nul character, and nothing else. A line break or a right-to-left mark
(an invisible character that flips the direction of the text after it) still gets through, and the
name is written into many of the server's log lines, so a name holding a line break could make a
log line that looks like the server wrote it. Not built, because nobody has sent such a name and the
log is read only by the operator. The fix would be to strip every control and direction character,
not to add another single character to the list.

_Technical: `displayNameFrom` in `src/services/auth/auth.ts`; the name reaches the log through
`session.display_name`, for example in `src/services/game.ts` and `src/services/battle/Battle.ts`.
Read from the code on 2026-11-06; not tested with such a name._

### A "please wait" box while "Try Steam again" runs

**Verdict: not building it, for now (owner, 2026-11-10).** When a player presses **Try Steam again**
on the "Couldn't sign in with Steam" question (BSF-Client #97), nothing is on screen until the answer
comes: about half a second when Steam answers (the #97 review's measurement, not in the saved game log), up to about 11 seconds when Steam is silent (the
server tries for 5 seconds, waits 1, and tries for 5 more). The owner chose to show nothing, the same
as the first sign-in at launch.

**Why it would be safe to add.** The game shows one dialog at a time, and its stock "Authenticating...
Please wait." box opens only when a setting the question turns off is on. The stock "Login Failed →
Retry" turns it on before signing in again, so the retry could do the same, and a second question
would replace the box. **Turn it on before the retry starts signing in, not after:** the game moves
to the sign-in step inside that call, and the box reads the setting only as a step begins.

_Technical: `SHOW_LOGIN_SCREEN`, turned off in `showSteamFailedDialog` (`PreAuthState.as`) and on in
stock `AuthFailedState.as`; `LoginPage.as` reads it on the state's `CURRENT` event. Set it before
`chooseSignIn()`, whose `credentials.commit()` moves to `AuthState` at once. Read from the code in the
#97 review, 2026-11-10; not tried in the game._

### Sending a "too many tries" answer back to the Steam question

**Verdict: not building it, for now (owner, 2026-11-10).** The server takes 5 sign-ins a minute
from one address and answers the sixth with `429`. After six quick presses of **Try Steam
again** (BSF-Client #97), on the launch measured (no `--factions`), that answer drops the game to the
main menu signed out, with no message. "Login Failed" appears only once the player presses Combat,
and its Retry works after a wait. Kept because it takes six presses inside a minute and nothing is
stuck.

**If it is picked up.** Two ways were looked at. (1) Treat a `429` on a Steam sign-in like "couldn't
check": back to the question. Today's "couldn't check" answer cannot loop because the game then skips Steam until
the player presses a button; a `429` would need the same skip, or it would re-send at once. It needs its
own reason text, since "couldn't check" would be wrong. (2) Mark the retry as a sign-in that must
succeed, as the Discord sign-in does. That reaches "Login Failed", but also turns a network error or
a `5xx` into the stock game's automatic re-send every 5 seconds. (1) is the narrower change. On a
launch with `--factions` the game goes back to signing in at once, so it probably shows "Login
Failed" without the main menu; that is read from the code, not measured.

**Related.** The game copies the player's name out of the `429`'s structured answer, so the name
becomes `player_` and a number until the game restarts: #380. Answering the limit in plain text
would fix that on the server side.

_Technical: `loginLimiter` (`max: 5`) in `src/services/auth/auth.ts`. Client: `AuthState.as` (the patched
copy) with `AUTH_REQUIRE` unset at launch ends in `phase = COMPLETED`; `FactionsState.as` (exists only in the
decompile) and
`DiscordSignIn.finish` set `AUTH_REQUIRE`; the automatic re-send is `AuthState`'s
`resend(communicator, 5000)` for answers 0, 404 and 500 and up. Measured in the game log on
2026-11-10: `status=429`, then `AccountInfoState skipping due to lack of credentials`, then a second
`429` after Combat._

### Giving back missing starting units at sign-in

**Verdict: not building it.** The 2013 server checked every roster at sign-in, and when it held
fewer than six units it put back whichever starting units were missing. Ours never does.

**Why not.** The game refuses to dismiss a unit when the roster holds six or fewer, so a player
using the game's own screens cannot get below six. A changed game or a hand-made request can,
because our retire route does not count. The worst case is an empty roster, which the game throws
away without a word (#190) and nothing here restores. Sixteen of the eighteen units for hire cost
nothing on this server, so a player with a few units left can rebuild.

**If it is picked up.** The narrower change is to refuse a retire that would leave fewer than six,
which is the game's own rule. Giving units back at sign-in also changes what a returning player
finds, and should be measured in the game first.

_Read from the code on 2026-11-16 (`AccountInit.java:55-80`; decompile `GuiBio.as` →
`onDismissButtonClick`), in the review recorded in
[`audits/2026-11-original-rules-roster.md`](./audits/2026-11-original-rules-roster.md). Not tried in
the game._

### Asking before every `gh` command except the read-only ones

**Verdict: not building it for everyday chats (owner, 2026-11-27).** Raised on [#312](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/312): the list
of commands that stop and ask misses many `gh` commands that change things, and a list of writing
commands is hard to finish. An unwatched run started with the
[overnight rules](../../.claude/overnight/README.md) refuses whatever is not on its allow list, so
the gap there is closed for commands Claude types. Whoever builds the everyday version needs a trial first: some reading
commands take a flag that writes or runs things. *The overnight half is measured (2026-11-27); the
everyday half is not.*

### Three limits the review of #347 left in the blocking checks

**Verdict: all three dismissed by the owner on 2026-12-04, as known limits.** Re-open one if it is
ever seen on a real pull request. *Measured: each was shown with a made-up description or change
during the review; none has been seen on a real pull request.*

**The check for new ESLint warnings (the server's code-style tool) compares one total for each kind
of warning.** A pull request that fixes one old warning and adds a new one of the same kind
elsewhere passes. Comparing file by file was not built: moving code between files would then look
like new warnings.

**The description checks read a few rare layouts differently from GitHub:** a comment opened
mid-sentence and closed paragraphs later, a code block made by indenting four spaces, and words
inside the hidden parts of an HTML tag or a link. These can let a long description through, hide a
review record or a size reason the page shows, or count words the page hides. Not built: a full
Markdown reader.

**The review-record check reads only the format.** Five lines with nothing after their labels, or a
record inside a fenced code block, count as complete. The check exists to catch a forgotten record;
a reviewer reads what the record says.

_Technical: the per-rule total is the `per_rule` filter in `.github/workflows/quality-report.yml`;
the description reading is `stripHidden` in `scripts/check-word-caps.js`, `check-pr-size.js` and
`review-tier.js`, and the record check is `missingRecordLines` in `review-tier.js`._

### Barring an account from signing in

**Verdict: not building it yet.** The 2013 server kept an "enabled" mark on every account and
refused a sign-in for one that was switched off, with `401` and the text `account_disabled`. Ours
has no such mark, so the operator cannot keep a player out.

**Why not yet.** Nobody has needed to. A player kept out by account would come back on a new
Discord account, so a bar is only as strong as the sign-in behind it. A made-up Steam number needs no proof at all, which is an even cheaper way round.

**If it is picked up.** A refusal at sign-in is not enough on its own: the player's session at the
time would run on until it ends. The game shows a refused sign-in's text, so the reason can be
plain words, but that is only known for the Discord route: on the Steam route the patched game
reads a `401` or `400` as "Steam refused" and offers a Discord sign-in, which would be a way back
in for a barred Steam player. Pick the refusal with that in mind.

_Read from the code on 2026-12-07 (`LoginSvc.java:251-254`, `auth/AccountData.java`), in the review
recorded in [`audits/2026-12-original-rules-session.md`](./audits/2026-12-original-rules-session.md).
Not tried in the game._

## How something gets onto this page

A review or a planning session produces three kinds of finding: defects, which get fixed; wrong
statements, which get corrected; and **what we worked out about work nobody has started**, which has
no fix and no correction and therefore disappears unless somebody puts it somewhere.

That third kind belongs here — but only when the idea has no issue. If it does have an issue, the
advice goes on the issue, which is the vehicle that already works. The full routing table lives in
[`../CLAUDE.md`](../CLAUDE.md) under *Code Review*.

## Not triaged yet

[`Community-Insights.md`](./Community-Insights.md) records asks from the 2022 Discord that have never
been checked against the code — a hotseat mode, computer-versus-computer matches, richer game logs,
and the fourth subclasses whose art already exists. They are candidates for this page; each one needs
someone to trace it first.
