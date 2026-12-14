# Design note: best ball points on unsettled weeks

- **Pillar and purpose.** `weekly-brief` (every subscriber gets a correct Tuesday brief), with `decision-engine` and `title-odds` touched through the shared matchup ingest (`fetchSeasonMatchups`). Parent: the growth engine, the weekly email.

- **The user problem.** The Dec 8 practice run found that in best ball leagues Sleeper's matchup `points` is the set lineup until the week settles, so "Smells like jabroni spirit" read 6.0 points for a roster whose best lineup scored 49.94. Every surface reading that week (week results, records, title odds) would have shown a wrong number. (The 24-league size hold found in the same run is a separate follow-up PR.)

- **Designed from the purpose.** Best ball points are a data-shape fix at ingest: `fetchSeasonMatchups` replaces each row's points with max(Sleeper points, best lineup) via `bestBallWeekPoints` (`src/lib/sleeper/best-ball-points.ts`), reusing the lineup solver and slot eligibility already in `email/trade-desk/look-back.ts`. On settled weeks this reproduces Sleeper exactly (144 of 144 rows, weeks 1 to 12).

- **One source of truth.** Matchup points: `fetchSeasonMatchups` (one ingest for brief, odds and verdict). Lineup math: the look-back solver (`bestLineup`, `eligibleFor`).

- **Failure modes.** Best ball with missing `players_points`: the row keeps Sleeper's points (max never lowers). Non best ball leagues: untouched.

- **What breaks at scale.** One extra players resolve per best ball league (cached).

- **How we will know it works.** `evals/best-ball-points.test.ts` (real week 13 fixture, settled-week parity). A wrong best ball score would show as a mismatch in that test on the next capture.
