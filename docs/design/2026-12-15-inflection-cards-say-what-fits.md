# Design note: inflection cards say what fits the player

- **Pillar and purpose.** decision-engine (the inflection cards on the league page and in Coach) and coach (taxi advice, the lineup call). Parent: help a dynasty manager win the decision in front of him: keep, start, taxi, sell.

- **The user problem.** The first Coach requests that carried real cards (Max-plan pass, week 15, 2026-12-15) showed a manager things a smart fantasy player would call wrong: a backup rookie QB with "a clear secondary role"; Calvin Johnson's retirement as a "Cliff"; a card leaning "Keeps his role" showing only cliffs; Caleb Douglas at 68% breakout on one signal of four; Carnell Tate, 1st of 23 rookie WRs at 15.2 points a game, still read 39% breakout and "safe to taxi" while in the lineup; Day 3 rookies compared only with first-round picks; Malachi Fields at 7.4 points a game on his card and 4.4 in the lineup call with no word on why.

- **Designed from the purpose.** A card answers "which way is this going" from the evidence it has: no evidence keeps the base rate, partial evidence moves it partway, and once a rookie has played, his own production is the strongest evidence. Examples illustrate the side the card leans and come from players drafted where he was. Taxi advice asks "is he contributing now", which this season answers first. Every number names its window. Kept: the card shape, the signals, the comparator table, `assessTaxiAdvisable`. Extended: `blendPrior` (coverage-scaled), `roomRead` (position words), `compsForLean`, `productionSplit` (in-season), `draftTierOf` (tiered table), `keepStartersOffTaxi`, `lineup_call.ppg_games` / `ppg_basis`.

- **One source of truth.** Card split and examples: `resolve.ts` + `comparators.ts` (CANONICAL_SOURCES "Inflection card split, room and examples"). Rookie season facts: `buildRookieSeason`. This season's opportunity: `buildOpportunityProfile`. Lineup rate: `seasonPpg` via `benchAtSend`. Starters: the lineup call itself (`coachLineupCall`), never re-derived for taxi.

- **Failure modes.** Wrong: a production rank built from a small rookie pool (guarded by `MIN_ROOKIES_FOR_RANK`; no rank, no production move). Contradictory: the card and lineup rates (now labelled, test fails if unlabelled). Stale: the preseason split in season (now provenance only). Redraft and best ball: no taxi; cards unchanged in shape. Undrafted rookies read the Day 3 tier.

- **What breaks at scale.** Nothing new is fetched: every input already rides the season-stats and lineup reads Coach makes. The comparator table is static.

- **How we will know it works.** Real-league tests on every izzydabomb league: `evals/inflection-card-labels.test.ts`, `evals/coach-taxi-this-season.test.ts`, `evals/coach-ppg-labels.test.ts`, plus `evals/inflection.test.ts` and `evals/inflection-real-league.test.tsx` for the panel. The 10-game / 80% production weight is a FIXME for stats-steward to fit against rookie Year-2 outcomes.
