# Postmortem: six user-found misses on 2026-11-29 (blameless)

Owner: QA lead + PM. Found by Isaiah using the product on a Sunday morning, not by any check.

## What he found

| # | Miss | Fix |
|---|---|---|
| 1 | Playoff and title odds credited starters who are Out or on IR | #232 (open) |
| 2 | Homepage signups get a 24h preview with no way back; /login asks for a password they do not have | #235 (open, issue #231) |
| 3 | First screen: "0 decisions" then "1 to check" | #233 (open) |
| 4 | "This season is the whole story" still live after the 11-28 voice rule | #227 (open) |
| 5 | Email "Open lineup" opened the wrong Sleeper league on a phone | #224 (merged) |
| 6 | Headline "1 decision", then "needs no changes" | #224 (merged) |

## Why CI was green

Every test built its own tidy input. The game-day tests (113 checks) build one hand-made league with a fixed Sunday 10 AM clock. The /home render test feeds hand-written items into the component. The real-league snapshot existed, but only integrity and parity tests ran on it, at the capture moment (a Wednesday night), with nobody hurt by choice and no other clock. So the tests proved the code paths, not the states a manager lives in:

- **Roster states.** Nothing injured a starter and asked "do the odds move?" The simulator header even documented the gap (#1).
- **Time of week.** Nothing ran the same page at Saturday, the send, after the early games, Sunday night and Tuesday. "0 decisions" next to "1 to check" only shows once the hard moves are gone and a Questionable starter is left (#3, #6).
- **The device and the return trip.** No test followed a link out of the email on a phone (#5) or came back to /home a day later signed out (#2).
- **Rules as prose.** The 11-28 voice rule lived in a memory note and role files, not in a check, so old copy kept rendering (#4).

The pre-mortem in `OPERATING_STANDARD.md` principle 6 already named this matrix (league type, season stage, signed in and out, phone, entry point). It was a checklist a person had to walk, and on deadline nobody walked it.

## What the pre-mortem found today (run as code, real snapshot, 8 leagues)

New misses, beyond the six:

- **Tuesday week label off by one when any roster scores 0.0.** `lastCompletedWeek` required every matchup row to have points; an abandoned roster (live: "W 174.3-0.0") kept the whole brief and simulator one week behind on Tuesday. **Fixed here.**
- **One abandoned roster blocked the whole weekly brief.** The send lint treated any "0.0" as a missing value, including a real final score ("Lost 0.0-134.6"). **Fixed here** (score pairs are exempt; any other 0.0 still blocks).
- **Fantasy playoffs go dark.** At the first playoff Sunday (week 15, Dec 19-20), Game Day and the /home lineup card skip every league ("regular season is over") and the email refuses to send; the weekly brief prints the same engine note on every league and its own lint blocks the send. Filed **#238**, P1, needed before Sat Dec 12.
- **"Every lineup is set" while a league plays with an empty slot** (Sunday afternoon, 777. empty K). Filed **#239**; #233's headline rewrite already fixes it on its branch.
- **Abandoned rosters named as trade partners** ("Could sell you Brock Bowers" from a manager who scored 0.0). Filed **#240**.

Checked and holding: nobody Out, on IR, on bye or locked is ever recommended; a starter who cannot play always gets a fix and a counted headline; no trade card past its trade-by time; no trade asks for a hurt player; every lineup button opens the league it names; every brief item link opens an item /home shows; best ball gets no lineup read; a league Sleeper fails to return is named, not dropped.

## What now prevents a repeat

1. **`evals/scenario-matrix.test.ts` in `npm test` (CI).** Runs the live /home, Game Day and weekly brief builders on the real snapshot under 12 states: Saturday, Sunday send, after the early games, Sunday night, Tuesday results, Tuesday with an abandoned roster, best starter Out, on IR, on bye, Questionable-only, first playoff Sunday, one league failing. About 200 checks, 8 seconds. Clocks come from the snapshot's own week, so a weekly re-capture keeps it current.
2. **`KNOWN_OPEN`** lists the checks that fail today with the PR that fixes each (#227, #232, #233, #238, #239). When a fix lands, the check passes and the suite fails until the entry is removed. Verified against the #232 and #233 branches: both flip their checks.
3. **Role files.** Engineer, reviewer and design-qa now require a new surface or user state to be added to the matrix, and design-qa checks states (clocks, injuries, playoffs, failed league), not only league types.
4. Committed `evals/fixtures/real-leagues/nflverse-games-2026.csv` (this season's kickoffs) so byes, kickoffs and locks run offline in CI.

## Not covered yet (next)

- Auth return trip (signed out after the 24h preview, sign-in link on another device): #235 carries its own tests; add a route-level scenario once it merges.
- Phone rendering of links out of email: covered by #224's lint and the incident probe of /lineup, not by this matrix.
- Coach answers under the same states (needs the Coach test set, not a deterministic check).

## Follow-up (same day)

- **#238 fixed.** Playoff weeks now read the Sleeper winners and losers brackets (`src/lib/sleeper/playoff-status.ts`). Game Day and /home give a lineup read against the bracket opponent for teams still alive or in a consolation game, say "first-round bye" or "out of the playoffs" plainly, and drop regular-season odds. The weekly brief prints one bracket line per league instead of the engine note, so its lint no longer blocks the send.
- **#240 fixed.** A manager who scored 0.0 in each of the last 2 finished weeks (`src/lib/sleeper/manager-activity.ts`) is never named as a trade partner or buyer.
- The matrix now checks alive, bye, eliminated and consolation playoff teams, and an inactive manager; the #238 `KNOWN_OPEN` entries are gone.
