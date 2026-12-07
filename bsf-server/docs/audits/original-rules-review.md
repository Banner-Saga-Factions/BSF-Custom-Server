# Reading the 2013 server's rules beneath each route

## Co-Authored-By: Claude <noreply@anthropic.com>

**What this is.** A route can match the original server's address and reply and still be missing
a rule the original ran one call further down. Issue #409 was that: promotion's address and reply
matched for six months while it never correcting the unit's numbers, because every earlier comparison stopped
at the route handler. This review reads the original's rules below each route we ship, one area at
a time. It finds and files; it changes no server code. The parent issue is
[#415](https://github.com/Banner-Saga-Factions/BSF-Custom-Server/issues/415).

**What "shipped" in [`protocol-cross-reference.md`](../protocol-cross-reference.md) does and does
not mean.** It means the route exists and its reply has the right shape. It says nothing about the
rules beneath, unless the area is listed under *Areas read* below.

## The method

Each area gets four comparisons in one pass: the original's rules, what the game expects, our own
closed bugs, and the docs.

1. **List the rules before judging any.** Start at the area's Java handlers and follow every call
   down. A *rule* is any line in the original that refuses a request, changes saved data, sends a
   player a message, or reads a number from a game data file. One row per rule.
2. **Give each row one verdict:** same; different, and a document or issue already says why;
   different, and nothing says why (a candidate); or part of something we never built (one line).
3. **Read the game's side.** Every reply field and pushed message the game reads, and every check
   it runs on them. Include messages the original sent that we never send.
4. **Re-check our closed bugs for the area.** A test that names the bug means *guarded*. With no
   test, re-read the fix on `main`: it *holds*, or it was *undone* (a candidate).
5. **Check the docs that describe the area** and correct wrong statements in the same pull
   request, deleting where a rewrite is not needed.
6. **Label each candidate.** History from `git log -S`: *never built*, or *built, then undone*
   with the commit. Then search issues in both repositories, the idea list, the changelog and the
   plans for anything that already knows about it, and record the search terms.
7. **Try to disprove.** One reviewer briefed to refute each candidate. Then check each of its
   answers at the source, and show one table, one row per claim.
8. **Count the damage.** For each finding that writes saved data, one read-only count, tried on a
   local database first, then run on the live one by the operator. The count goes on the issue.
9. **Route everything.** Each accepted gap becomes its own issue with acceptance criteria and the
   first step to measure it. Ideas not accepted go to [`idea-triage.md`](../idea-triage.md) with
   their evidence. Errors in the client's docs go into one BSF-Client issue per area; first search
   that repository's issues for each wrong line, since step 6's search covers candidates only and
   missed two of the sign-in area's six ([record](2026-12-original-rules-session.md#client-docs)).

**Evidence bar.** A finding is *reasoned*: both sides were read and a second reviewer tried to
knock it down. Nothing here was watched in the running game unless its row says so.

## Areas read

Java paths are under `%USERPROFILE%\Code\bsf-refs\server-2013-java\src\main\java\tbs\srv\`. The
2013 server has 175 Java files.

| Area | Date | Record | Java files read whole | Read in part |
|---|---|---|---|---|
| Roster and account | 2026-11-16 | [`2026-11-original-rules-roster.md`](2026-11-original-rules-roster.md) | 31 | 5 |
| Sign-in, session and the poll | 2026-12-07 | [`2026-12-original-rules-session.md`](2026-12-original-rules-session.md) | 21 | 4 |

**Running total: 52 of 175 files read whole, 8 more in part.** (`LoginSvc`, in part for the roster,
is now read whole.) Battle, matchmaking, the lobby, chat, friends, leaderboards and the renown rules
have not been read this way.
