# Design note: one decision engine, many renderers

Pillar: `decision-engine` (parent `win-the-decision`), with `coach`, `home`, `league-page`, `weekly-brief`, `game-day-email` as consumers. Written from the purpose first by an architect who had not read the code, then checked against the code.

## The user problem

The same decision is made in several places that drift. This week: the email told Isaiah to drop one player for the 12 Man. TE add while Coach named a different pair, and a third in its next turn; Coach recommended a trade after the Europa deadline (#320); odds differ between the card, analyst lines, /home and the email (#255); a "sell now" voice sat under a "hold" call (#226); the league page leads with "Nothing to trade this week." and no move while /home has a lineup fix (#298, reproduced by the `league-page-first-move` journey on production).

## Designed from the purpose

One engine decides each league's week once and saves it. Every surface displays the saved result and never decides again. Coach debates the saved call and answers what-ifs by calling the engine, never by working out values, drops or odds itself.

- **Decision object**, one set per (user, league, season, week): stable `id`; `kind` (start/sit, claim, trade, hold, contend-or-sell, odds); `action` as named pieces (add, drop[], start, sit, send[], receive[], partner), never free text; `why` with every number pointing at a fact; `computed_at`, `valid_until` (earliest of trade-by, waiver run, lineup lock) and `inputs_hash`; `confidence`; three analyst `votes` with the headline derived from them and dissent labelled; `prediction_id`; `gates` (season stage, open windows).
- **One function** `decideLeagueWeek(league, user, clock)` runs one season simulation and one priced pool. Runs on the brief and game-day crons and on demand when the saved set is missing or stale.
- **One clock** `leagueClock(league, nflState, now)`: season stage, trades open until, waiver run, lineup lock per slot. An item exists only when its gate is open; when trades are closed the next open item leads.
- **Coach** is seeded with the saved set and the clock, gets engine tools (`get_decision`, `what_if_trade`, `what_if_drop`, `what_if_start`), and a post-answer check compares every action it names (by player id) with the saved set or a tool result, correcting and logging an incident on a mismatch.

## What exists, keep or replace

| Part | Today | Verdict |
|---|---|---|
| Decision object | `src/lib/decisions/items.ts` (`DecisionItem`, stable ids) | Keep, extend with action pieces, clock, gates; add a claim kind |
| One engine | `buildBriefLeagues` (`email/build-brief.ts`) is closest; league page calls `leagueDecision` with `week: null`; Coach and game day build their own | Promote the brief's per-league body into `decideLeagueWeek` |
| Odds | `simulateSeason` runs three times with different inputs (verdict, `league-week.ts:143`, game-day `lineup.ts:744`) | Replace: the verdict run is the only "now" number |
| Votes | `verdict/voices.ts` `convene`; card voices and headline come from different panels | Keep `convene`, one panel per item |
| Waivers and drops | `waiverClaims` canonical; game-day `freeAgentFor` ranks differently; Coach has no claims at all; PR #319 adds a second drop rule beside it | Keep `waiverClaims` as the only owner, fold #319's roster-room math into it |
| Clock | `tradeWindow` (week) and `tradeBy` (timestamp); Coach sees `trade_window` only when the `contend_or_sell_verdict` flag is on (`coach/route.ts:1144`) | Replace with one `leagueClock` |
| Persistence | `emailed_decision_items` pins emailed trades only; /home rebuilds every league per request | Generalize into a `league_week_decisions` table |
| Coach checks | `findOwnershipContradictions`, `REQUIRED_IN_COACH` lint | Keep the pattern, extend to actions |

## Failure modes and scale

Wrong (unavailable player named), contradictory (two surfaces), stale (call after its clock), unactionable (no named move). At scale: simulation cost per league (cache per league, not per user); Sleeper outage (show the saved set "as of", never rebuild halfway); saved sets going stale after transactions (`inputs_hash` with a cheap transactions and injuries check); Coach paraphrasing around checks (match on player ids, not names).

## Build order, one PR each, each proven by a journey

1. **One clock; Coach respects it.** `leagueClock()` wraps `tradeWindow` + `tradeBy`; Coach gets `league_state` every turn regardless of flags, a pre-model guard and a `[coach:trade-closed]` post-check. Journey: Europa after the week-12 deadline, brief, /home, league page and Coach payload all say trades closed with the same label; a recorded Waller trade reply gets corrected.
2. **One odds number; votes match the headline.** League-week and game day read the verdict's odds. Journey: the printed % is identical on card, analyst lines, week row, /home, game day and Coach payload at four clocks.
3. **One add/drop.** `waiverClaims` owns drops; claim items on /home, game day and the Coach seed. Journey: 12 Man., both TEs Out, email == /home == Coach seed.
4. **League page shows the full set.** Journey: after the deadline the league page's lead == /home's lead (closes #298).
5. **Save the decision set.** `league_week_decisions` table. Journey: Sleeper down on Wednesday, every surface shows the same saved set "as of".
6. **Coach engine tools + action contradiction check.** Journey: Coach eval replays where any named action matches the seed or cites a tool result.

## How we will know it works

The six journeys above in `evals/purpose/pillars.ts`, plus the browser journeys nightly on production. A Coach contradiction logs `[coach:*]` and opens an incident.
