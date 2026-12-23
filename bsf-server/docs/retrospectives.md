# What past work taught us

## Co-Authored-By: Claude <noreply@anthropic.com>

This page keeps lessons that have no other home. What to *do* belongs in the guide that owns the
subject — the deployment guide, the traps file, `CLAUDE.md` — and what shipped belongs in
[`../CHANGELOG.md`](../CHANGELOG.md). Only the part left over, the lesson about how we work that
no single guide owns, is written here — plus the cases behind the rules in
[`../CLAUDE.md`](../CLAUDE.md), which are too long for a guide that every server session reads.

## The disaster-recovery drill (2026-09-02): finding faults does not make an exercise right

Until that day nobody had restored one of our backups, or followed the deployment guide on a
machine other than the one it was written on. So a second server was built from nothing on a
separate account, a stored backup was restored into it, and a game client signed in as a restored
player. It worked, and running the guide rather than reading it found fifteen faults. Twelve were
mistakes in the guide itself, corrected in [`Deployment.md`](Deployment.md) (pull request #238).

**One of the drill's own findings was wrong.** It concluded that two bytes near the front of a
database file say whether a copy is complete. They only record which of two ways the database
keeps its recent changes. The server switches every database it opens to the second way, so a
healthy copy of the live database reads exactly like a damaged one. The wrong rule reached a merged
pull request and a saved note within a day. Nothing caught it until somebody ran the check on a
*healthy* copy as well as a broken one.

**The lesson.** An exercise that finds fifteen faults is not thereby right about its own findings,
and a wrong rule can spread faster than the check that would catch it. Before
writing down a rule from a test, run the test in both directions — on the case that should fail
and on the case that should pass.

## Reviews: the cases behind the rules

The rules are in the [review skill](../../.claude/skills/bsf-review/SKILL.md), and where a review's
other findings go is in [`../CLAUDE.md`](../CLAUDE.md) under *Code Review*. These are the cases
that produced them.

### What review rounds cost (2026-09-14)

Claude Code keeps a log of every conversation on the computer it runs on, including how many
tokens (the pieces of text a model reads and writes) each step used. We added up 63 conversations
from 2026-08-15 to 2026-09-14, weighting each kind of token by its price. That is close to, but not
the same as, how a paid plan's usage limit counts them.

- About two thirds of the cost was re-reading the conversation so far, which happens at every step.
  What the model wrote back was about an eighth.
- The 86 reviewer agents cost about a fifth of everything. In the 26 conversations that ran
  reviews, just over half of the main conversation's cost came after the first reviewer started.
- When that first reviewer started, the conversation held a median of 265,000 tokens. A new
  conversation starts at about 61,000.

So the reviewers, plus everything the same conversation did after they started, came to about half
of all usage — and that later work ran in a conversation typically four times the size of a new
one. Not all of it was fixing: it also covers the changelog and the pull request, and about a fifth
of it came more than three hours after the last reviewer started, which is more likely resumed or
unrelated work. That is why reviews now run in a new chat, and why a
second round sees only the fixes. Issue #278 checks whether that worked, and says how to repeat
the measurement.

### Why review depth follows risk (2026-10-10)

The same count, run again on 2026-10-10 over the 51 conversations since 2026-09-24: the 42
reviewer agents were about a third of everything, up from about a fifth. Sessions that ran reviews
ran a median of two rounds and at most three. The count matches reviewers by words in their
descriptions, and reads only the conversations started in the main checkout folder, so treat it as
a size, not a precise share.

Every change was getting the same two agents whatever it touched. So the review skill now sorts a
change into a tier by the files it changes, runs the refuter only on the top tier, and stopped after
two rounds until 2026-12-08 ([#344](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/344)).

**The tiers save less than they sound.** Sorting the 40 highest-numbered merged pull requests with
the tier list as first written gives 3 in tier 0, 20 in tier 1 and 17 in tier 2. Of the 14 merged
since 2026-09-24, 11 are tier 2. So the refuter comes off 23 of those 40 pull requests, but only 3
of the latest 14. The two-round cap applied to every tier.

### Where the errors in the client contract were (2026-08-11)

In [`client-contract.md`](client-contract.md) the table is 11% of the words and has carried about
10% of the errors.
The table's *counts* have been exact, so re-deriving them is cheap and rarely
finds anything. But **checking the counts is not checking the table**: R7's cell shipped missing a
poll gap, R14's said "zero server calls" where the truth was "zero battle calls", and R13 and R20
both carried the wrong status. "25 classes" and "30 routes" described the same thing in that
document.

### What only the refuter caught (#181)

Measured on the 2026-08-18 lobby-`404` wave (PR #181): source-verify found 1 error, consistency
found 19, and the adversarial pass found the one that mattered — that the whole "a server restart
makes clients hammer `/lobby/join`" premise was false, in six places, after surviving four earlier
review rounds. (A restart kills the
session and `app.ts`'s gate turns the request away before `LobbyRouter` is ever reached —
`403` when that review ran, `401` today, because #192 split the two by whether the last path segment
is shaped like a session key. See
[*The session gate*](error-handling.md#the-session-gate-where-most-4xx-responses-come-from) for the
rule.)

### The refuter can be wrong too

On the 2026-08-18 lobby-`404` wave (pull request #181), the pass briefed to disprove confidently
claimed the client's friends list "is never sent", reasoning from an unused constant — while
`data/first.json` shipped a hardcoded empty `FriendsData` entry at the time. Acting on it would have
put a fresh error into the docs. It happened again on #91 (2026-08-27): the two reviewers split over
whether a friend row with a non-positive id can be invited, and only reading `GuiFriendListEntry`
settled it — the row is greyed but still clickable, and `online` alone blocks the invite.

It happened twice more in #279's second round (2026-09-15 and 16). One refuter judged "a fresh clone may
have none" false by reading the hook setting in `package.json`, and the session checking it agreed
and drafted a replacement. But that setting installs its copy into a folder git never reads, so the
replacement would have put back the claim the first round had removed. The next refuter tested the
client's hook install with the server's older copy of the hook library, and reported a failure the
client's own version does not have. Both checked a stand-in for the thing that runs.

Once more on #312 (2026-11-27). The refuter said an overnight run could hang on `git add -e`, because
git's editor setting on this PC is Notepad, which waits until someone closes it. It confirmed that with
a stand-in editor. Running the command under Claude Code showed otherwise: Claude Code's own shells tell
git to use an editor that does nothing (`GIT_EDITOR=true`), so the command returns at once.

### Ideas keep their reasoning only when they have an issue (#149)

Measured on the #149 community review (2026-08-26): every idea that left that session **with an
issue** kept its design advice — the "use a visible rotation instead of a random pick" option sits
in issue #200's body *and* in its kickoff prompt — and every idea that left **without** one lost
it. The shape of a league, the reason per-tournament balancing is impossible, and the fact that
anti-turtling shares a decision with #98 appeared nowhere in this repo until 2026-08-27, surviving
only in a plan file outside it.

### Narrowing the traps file (#258)

Measured on the traps file as it stood before that narrowing: its four sharpest traps came to 2.3%
of it, its three largest entries to 40%. The rule "keep what a session must *do*; move why we know
it" has a sharper form — "if the sentence needs a because, the because goes to `docs/`" — which
settled the one entry it was written for, but it is not a general test: only three of the remaining
entries contain the word, and most have no `docs/` page to send reasoning to.

### Correct a sentence by claiming less (2026-12-08)

Two areas of the [2013 rules review](audits/original-rules-review.md), social and renown, took five
and four review rounds; the two-round limit was lifted for both. In both, rounds three onwards
narrowed sentences that earlier fixes had written. One table row, on what the friend-lobby routes answer to a
bad request, was wrong three times running, as each fix claimed something about all of them.
Battle and matchmaking also took four rounds each (2026-12-07). So on
2026-12-08 the [review skill](../../.claude/skills/bsf-review/SKILL.md) dropped the two-round limit: a
review now repeats on each round's fixes until a round finds nothing. Its new rule to stop and ask
when a line is flagged in two rounds running would have stopped social and matchmaking after round
3: each had a line flagged in rounds 2 and 3.

**The lesson:** correct a wrong sentence by deleting it or claiming less. A rewrite that claims
more is a new claim to review.

### A plan whose steps point at each other (2026-12-08)

The review of the milestones re-plan (a plan, not code) ran nine rounds. Each round's fixes
produced the next round's findings, and mostly in the same way: a fix changed one step, and
another step, the checklist at the end or a ready-to-paste prompt still said the old thing. The
fixes that settled fastest deleted something: dropping a branch of the plan once the owner had
answered its question. One owner answer closed two findings at once.

**The lesson:** in a plan whose steps refer to each other, after each fix search the plan for every
other mention of what changed. Prefer asking the owner to settle a branch over writing both branches
out.

### A gate the wave had to open itself (2026-12-09)

The review of the milestone clean-up ran five rounds on GitHub text alone: the #47 Wave 3b
kickoff, #377 and #412. Round 1 found that the kickoff's gate could never be met. It called the
download page (#465) "finished" and let only BSF-Client#88 stay open among #47's blocked-by links,
but #465 and #377 are finished by Wave 3b's own steps 5 and 6. Fixing that showed step 6 closing
both issues when the server pull request merged, though `bsf-client/README.md` sits in a
submodule and needs its own BSF-Client pull request. Round 4 found #412 still describing deletion
by email, and a criterion (the operator's command) that had moved to #428. #412 held a
criterion only #428 could finish, yet #428 waits on #412, so #412 could never close, and the gate
needed it closed. The owner had dropped email on 2026-11-20, in a comment; the body was never
updated, and three rounds kept its sentences without reading the comments. Every fix that settled was a deletion.

**The lessons:** a gate lists only what must be finished before the wave starts, and anything the
wave finishes goes in its steps with the step that closes it. A `bsf-client/` edit is a second
pull request. Before keeping a sentence in an issue body, read the issue's comments.

### A fix that put its new step in the wrong place (2026-12-09)

The review of a plan ran four rounds. Round 1 found characters that a rule in the plan let through.
The fix added a step to remove them, but listed it after the step that removes a pattern, and the
plan runs its steps in the order listed. Removing those characters could then join the pieces of
that pattern back together, so the fix made the rule weaker against that pattern. Round 2 found it
by running the rule exactly as the plan worded it, on inputs built to split the pattern. Once the
step moved first, the same inputs and 400,000 random ones came out clean.

**The lesson:** when a fix adds a step to a rule whose steps run in order, check where the step sits,
not only what it does. Test the rule as written, not as intended.

## The server guide: cases behind its rules

The rules are in [`../CLAUDE.md`](../CLAUDE.md). These lines stood beside them until 2026-12-23,
when the guide was cut so that another coding tool, Antigravity, could load it whole
([why there is a limit](README.md#what-antigravity-loads)).

- **Every command that changes something is explained first** (*Working Style*). The rule this
  replaced gated only file-modifying calls, so a `git push` or `gh pr create` never needed a `y`.
- **`.claude/` settings, hooks and command files count as code** (*Working Style*). They are code in
  all but location: a settings file decides what may run without asking, a hook runs without anyone
  asking (see [#264](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/264)), and a
  command file can do both, through the settings at its top, once it is run.
- **Write shorter** (*Working Style*). New prose correcting [`client-contract.md`](client-contract.md)
  brought about 3.8 errors per 100 lines, so length is a source of errors.
- **Process work waits** (*The backlog*). Tidying documents, rules and tooling is real work and it is
  allowed, but it always has an obvious next step where product work needs a decision first, so it
  wins by default unless a rule stops it.
- **Link only an observed dependency** (*The backlog*). #249 was once said to block three items, and
  only one was shown to depend on it.
- **Reusable findings go in `docs/`** (*Documentation conventions*). The matchmaking-window math, the
  Elo parity rules and the 32-bit account-id model each got re-explained more than once before they
  were written down.

## Moving text between documents

The rules are in [`../CLAUDE.md`](../CLAUDE.md) under *Documentation conventions*. These are the
cases behind three of them.

### A moved section the link check could not see (2026-09-09)

The link check inspects the paths of files a change deletes or renames, so a change that moves text
between documents without deleting a file gives it nothing to look at: it passes green having
checked nothing, which reads like coverage and is not. Measured on 2026-09-09, when trimming
[`../CLAUDE.md`](../CLAUDE.md) moved four sections: **ten** citations needed repointing and the check
saw none of them. Two of those ten were comments in the code. Tracked as
[#255](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/255).

### Hiding a file name the reader needed (2026-09-08)

The link check cannot tell a sentence that records where a removed file went from a broken link,
because it searches bare file names. A sentence explaining where something went reads better as
*"three recordings — one complete match plus two longer sessions"* with a link to where they now
live, than as a list of file names a reader cannot open. That was the first fix when this same clash
came up for the recorded traffic in 2026-09. A review of that very change found the opposite failure:
having removed all three recording names, the instructions could no longer say
*which* recording our message numbers refer to, and following them as written would have corrupted
a file the tests depend on.

### Sentences that were precise only where they stood (2026-09-09)

On 2026-09-09, trimming [`../CLAUDE.md`](../CLAUDE.md) moved four of its sections into other
documents. Measured on the same 2026-09-09 change: a code comment reading *"the client re-sends
**a** 404"* arrived in a general lobby section, read as underspecified, and was sharpened into
*"`404` is **the one refusal** the game client retries forever"* — false, and contradicted by two
other documents in this very suite. A second one turned *"creating the battle takes both players out of the
queue"* — a fair
summary standing next to the call — into a numbered step crediting the `Battle` constructor with
something it cannot do, since it cannot reach the queue at all. Neither is a typo, and neither
survives being read against **the code** at the destination.

## Replacing a unit is a fresh measurement (2026-09-09)

The rule is in [`../CLAUDE.md`](../CLAUDE.md) under *Changelog Entries*. A change measured a saving
of about 5,800 **tokens**; the changelog entry obeyed "no library terms in the body", wrote *"about
6,000 words"*, and doubled the claim — the figure
needed to change when the unit did. That entry also quoted a finished size taken two commits before
the end, and the last commit put 912 bytes back.

## The wiki review (2026-09-19): one wrong date bought three wrong paragraphs

The seven community wiki pages went into a five-way review before their first push. It found ten
things that had to change before publication, and two patterns are worth keeping.

**Half the refutations were one defect shape.** Of four claims the adversarial reviewer broke, two
were the same error: a true observation about a sample, written up as a universal. The old forum
software was said to keep a single flat page for *every* thread — true of all 26 threads in the
batch that was checked, false for thread 59, which runs to eight pages and would have been
silently truncated by any converter built on the claim. GitHub's wiki search was said not to look
across repositories — true of the search box inside one wiki, false of the product, which
documents global and `org:`-scoped wiki search. This project's notes have recorded that shape
repeatedly; it still beat four reviewers here, and was only caught by the one briefed to hunt for
it by name. **Name the shape in the brief.** It is cheap and it works.

**Errors cluster around a single wrong fact, not evenly across the prose.** Believing the service
closed in 2022 rather than February 2021 produced three separate defects: the year itself on four
pages, a claim that the reference recordings were made "while the official servers were still up",
and an arithmetic claim that the 2013 source was "nine years older than the build that was finally
switched off" — when the last build was also from 2013. Correcting the year alone would have left
two pages internally consistent and still wrong. So when a date or a version is found wrong, **go
and look at what was calculated from it** rather than fixing it in place.

**Where the reviewers disagreed, the disagreement was the finding, twice.** Two reviewers split
over the download size (816 MB decimal against 778 MiB — both right, different units, the page
correct) and over thread 1664 (one confirmed it was linked twice under two titles; the other
fetched the thread and found it legitimately covers two builds, so the page's conclusion that a
label was wrong was itself the error). Neither resolved without going to the source.

**Consent was the finding no reviewer was asked for.** All five checked whether the quotations were
*accurate*. None asked whether the nine named people had agreed to be quoted publicly at all — they
had not, and the conversation was a private Discord channel. The page was pulled and the quotations
were removed from the repository copy as well, which had been publicly readable on github.com the
whole time. **A review brief that asks only "is this true?" will not ask "should this be published?"**

## Trimming a guide does not keep it trimmed (2026-09-20)

On 2026-09-09 more than half of this folder's guide was deleted, because it described the server in
words the documents beside it already carried. The file went from 43,262 bytes to 20,176. Eleven
days later it was **32,140** — grown back by 59%. The cut itself had held perfectly: the six lines
left in place of the architecture section were still there, untouched, at 1,519 bytes.

Every byte of the regrowth was process prose.

| Section | after the cut | eleven days later |
|---|---:|---:|
| Code Review | 7,382 | 10,012 |
| Documentation conventions | 4,960 | 7,126 |
| The backlog, and how work moves | — | 3,538 |
| Working Style | 1,087 | 2,748 |
| everything else, together | 6,747 | 8,716 |

**The routing table caused it, and the routing table is not wrong.** It says *how we work → this
file*, which is correct, and every entry above obeyed it. What it has never said is **how much** may
go there. So the guide is the default home for anything we learn about working, it only ever grows,
and a section cut in half grows back from a direction nobody was watching. One piece is not even
relocation: the work list left `Plan-Master-Roadmap.md` for the public board, taking that file from
67,791 bytes to 7,264 — a real saving — and a new backlog section was then written straight into
the guide that every server session reads, now 3,538 bytes.

**The lesson.** A one-off trim bought eleven days. Deciding *where* knowledge goes is not the same
as deciding *how much* to keep, and only the second one holds on its own. That is why the repository
now has a size the build check enforces rather than a rule about tidiness — see
[`../../.github/workflows/context-budget.yml`](../../.github/workflows/context-budget.yml). Its
first budget for this file was 33,000 bytes — just above the regrown size, so it stopped the next
rise without undoing this one. That 860 bytes of slack was deliberate and it was also small: at the
rate measured here, about 1,100 bytes a day, it was under a day of ordinary working. The check is a
backstop, not a licence. Bringing the file back down was
[#296](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/296), on 2026-09-23: the
cases behind five of its rules moved to this page, the routing table's row became *how we work, the
instruction only → this file, which has a size limit*, and the budget came down to match.

**One measurement worth not re-deriving.** Which guides a session is actually handed was counted the
same day, over 82 recorded sessions: the numbers and what they corrected are in
[`README.md`](README.md), under *What it costs now*.

## No saved report is not the same as no run (2026-09-20)

While moving the reference-mirror tables out of the repository's own guide, the move checked them
against the copies on disk. Two saved comparison reports covered 259 files and 72 files; a third
group of 50 — the ones carrying the shape of every message between the game and the server — had no
saved report at all. The change concluded that those 50 **had never been compared**, wrote that into
the reference page as *"the protocol layer was never checked"*, deleted the existing sentence saying
they were unchanged, and filed an issue to go and find out.

The review ran the comparison. **All 50 match.** The deleted sentence was true, and the figure it
rested on reproduces exactly. The correction was the error.

**The step that went wrong is one word wide.** *We cannot show this was checked* became *this was
never checked* became *this is unverified*. Only the first was true, and each restatement sounded
more certain than the one before it. This is the same shape as compression turning a proposal into a
fact by dropping the word *would* — a hedge disappears, and nothing downstream can tell it ever
existed.

**What makes it expensive is that it inverts the usual risk.** A review is built to catch a claim
that overstates what we know. Nobody staffs a reviewer to catch a claim that *understates* it — a
retraction reads as caution, and caution reads as correct. It survived a four-agent split, and only
the reviewer briefed to disprove went at it, because the brief named it as a claim built on an
absence.

**The lesson, and it is cheap.** *An absence of evidence is a reason to run the check, not a finding
to publish.* Repointing the script and running it took about twenty seconds. The plan that shipped
the retraction had already written down that this claim was "built from an absence, and an absence
is weak evidence" — the weak claim was correctly identified and then not tested. **Identifying the
claim that needs a command, and then not spending the command, is the failure.** If a sentence
rests on something not being there, either go and look or write what you actually know: *no saved
report covers these files.*

One thing the re-run did establish that nobody had noticed: **36 of the 381 files match only because
neither side declares anything the comparison recognises.** An empty signature equalling an empty
signature is not evidence of sameness, so the headline figure is not 369 substantive matches. The
honest doubt was real; it was just about a different thing than the retraction claimed.


## A matching reply is not a matching rule (#409, 2026-11-16)

Promotion was written on 2026-04-26 and marked "shipped" by 2026-05-17. Its address and
its reply matched the 2013 server's. The rule that corrected a promoted unit's numbers sat one
call below the original's handler, and ours never had it until 2026-11-14 (`c04b863`, `c5ab26a`). Units
promoted before then are #409.

**Four earlier comparisons had each looked at one surface, and none read below the handlers:**
routes against Java handlers, recorded replies against ours, what the game requires, and docs
against topics. #304, #305, #306 and #307 were the same kind of miss, each found by a
player's report or by chance.

**What changed.** A route's rules are now read against the original's one area at a time, and the
cross-reference says in a dated note which areas have been
([`audits/original-rules-review.md`](audits/original-rules-review.md)). The first area, roster and
account, listed 73 rules and found gaps nobody had recorded; the record lists them.

## A deploy nobody announced (2026-11-18)

On 2026-11-18 the deploy script's pre-flight showed production at `b05d6a9` (#379, merged
2026-10-18), not at the build announced on 2026-10-15 in Community Update #373. A later deploy had
put it there, and nothing recorded it. The changelog had no heading for either update: everything
since 1.0.0 still sat under *Unreleased*, `package.json` still said 1.0.0, and players had never
been told about the change that deploy carried (one number per player). Working out which entries
had gone live when took a pass of `git log -S` over every changelog heading (PR #422).

**The lesson:** a release's record is cheapest to make in the session that ships it, while the
commit that went live is on screen. So the deploy session cuts the changelog heading and drafts the
announcement before it ends.

## A fix to how data is written leaves the rows already written (#409, 2026-11-16)

The promotion fix (#305, pull request #410) made a unit that changes class take the numbers its
new class allows. It did nothing about the units promoted before it. A Strongarm promoted from a
Shieldbanger kept the Shieldbanger's `RANGE` of 1, where a Strongarm is allowed 2 to 4, and the
game logged an error line for it at every sign-in. Those units needed an issue of their own (#409),
a plan, a repair script and a stop of the live server.

**The lesson:** a fix that changes how data is written should ask, in the same plan, about the rows
already written. Repair them, leave them with a reason written down, or show that none exist.
Asking costs a sentence while the fix is being planned; answering it later costs a second piece of
work.

## A page that hands off to someone else's sign-in must name our own product (#412, 2026-12-20)

The account delete page first said only "Delete your account". Beside Steam's own sign-in page, the
owner read that as deleting their Steam account. Every step now names the Banner Saga Factions
account and says the Steam or Discord account is not affected.

**The lesson:** on any page that sends a player to another company's sign-in, name our product at
every step and say the outside account is not touched.
