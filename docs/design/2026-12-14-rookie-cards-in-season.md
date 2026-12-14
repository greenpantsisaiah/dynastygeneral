# Design note: rookie and inflection cards, in-season and per position

- **Pillar and purpose.** league-page (and decision-engine for the shared inflection engine). The league page tells a manager the true read on their league; Coach reads the same inflection resolution.
- **The user problem.** Issue 650: rookie cards cite Garrett Wilson style WR comparators on QBs, RBs and TEs, and print preseason odds ("43% Year-1 breakout") in week 14. Issue 253: picks 53 to 89 read "Day 3", and the Peterson comparator says "2017 rushing title at 32" (his titles were 2012 and 2015, age 30).
- **Designed from the purpose.** In season a rookie card answers "is he earning it": points a game, role line, rank among rookies on rosters in this league. Preseason odds stay behind a collapsed "Preseason read". Comparators are position keyed and every one carries a source URL. Draft day comes from real round boundaries.
- **One source of truth.** `comparators.ts` (sourced comparators, `rookieComparatorsFor`), `draft-day.ts` (`draftDayOf`, `draftCapitalRead`), `rookie-season.ts` (`buildRookieSeason` over `buildOpportunityProfile` and `describeRole`). Hub and Coach both call `buildInflectionsFromSnapshot`, so Coach gets the same fields.
- **Failure modes.** Week 1 or no games: "No games played this season yet" and preseason read stays visible. Fewer than 3 rookies at a position: no rank line. Position with no curated list (K, DST): no comparators block.
- **What breaks at scale.** One extra season stats fetch per league page and Coach turn, cached by `getSeasonStats`.
- **How we will know it works.** `evals/inflection-real-league.test.tsx` renders the real panel over all 8 leagues in the real-league snapshot at a week 14 clock and a preseason clock.
