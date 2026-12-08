# Design note: weekly brief send integrity (best ball points, size fallback)

- **Pillar and purpose.** `weekly-brief` (every subscriber gets a correct Tuesday brief), with `decision-engine` and `title-odds` touched through the shared matchup ingest (`fetchSeasonMatchups`). Parent: the growth engine, the weekly email.

- **The user problem.** The Dec 8 practice run found two problems a day before the send. (1) In best ball leagues Sleeper's matchup `points` is the set lineup until the week settles, so "Smells like jabroni spirit" read 6.0 points for a roster whose best lineup scored 49.94. Every surface reading that week (week results, records, title odds) would have shown a wrong number. (2) ladovina11, a real subscriber with 24 leagues, rendered 132 KB and was held by the 95 KB size guard, so he would get no brief at all.

- **Designed from the purpose.** Best ball points are a data-shape fix at ingest: `fetchSeasonMatchups` replaces each row's points with max(Sleeper points, best lineup) via `bestBallWeekPoints` (`src/lib/sleeper/best-ball-points.ts`), reusing the lineup solver and slot eligibility already in `email/trade-desk/look-back.ts`. On settled weeks this reproduces Sleeper exactly (144 of 144 rows, weeks 1 to 12). The size fix lives in the shared composer, not per user: when the rendered html is over `MAX_HTML_BYTES`, `composeWeeklyBrief` re-renders the plans section compact (one line per plan with its link, map dropped), then, if still over, lists `COMPACT_PLAN_ROWS` plans plus a count that links to the home page. Nothing else changes, and small briefs render exactly as before.

- **One source of truth.** Matchup points: `fetchSeasonMatchups` (one ingest for brief, odds and verdict). Lineup math: the look-back solver (`bestLineup`, `eligibleFor`). Size limit: `MAX_HTML_BYTES` in `email/lint.ts`, which the composer reads instead of keeping its own number.

- **Failure modes.** Best ball with missing `players_points`: the row keeps Sleeper's points (max never lowers). Non best ball leagues: untouched. Many leagues: compaction drops detail from plans only, the week results and calls stay whole; if a brief is still over the limit after level 2 the existing hold applies and is logged.

- **What breaks at scale.** One extra players resolve per best ball league (cached). Two extra renders only for oversized briefs.

- **How we will know it works.** `evals/best-ball-points.test.ts` (real week 13 fixture, settled-week parity) and `evals/brief-size.test.ts` (8 to 64 leagues all under 95 KB). The practice run's size hold count goes to zero; a remaining hold opens an incident through the existing send guard log.
