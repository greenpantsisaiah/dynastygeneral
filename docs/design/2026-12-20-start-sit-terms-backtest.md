# Start/sit: backtest a role-change term and a matchup term before any number moves (#861 slice 2)

Pillar: game-day. Serves: a manager setting a playoff lineup gets a start/sit call whose inputs are measured, not guessed. If the engine is going to read a bigger role or a soft matchup, it has to show that those reads pick more winners first.

## Problem

OR39, Isaiah, Dec 19, Imaginary Football. Allgeier had 21 and 29 carries after Love went on IR, and Nabers faced a defense allowing the 8th-fewest WR points. The shipped blend (`expectedPts`: 75% Sleeper projection, 25% shrunk season rate) reads neither signal. Slice 1 says so on the screen. This slice measures whether reading them would help.

## Design

`scripts/backtest-start-sit.ts` gains three candidate terms. Each is scored against the shipped 0.75 blend on the same FLEX pairs (projections within 6 points), paired by week with a 2,000-draw resample:

- **Recency**: base + b x (points a game over his last 2 games - shrunk season rate), b in {0.1, 0.2, 0.3}.
- **Usage jump** (a role change; historical depth charts are not in the feed): the same recent-points term, applied only when carries + targets over his last 2 games are at least 1.5x his earlier average and at least 5 more a game. b in {0.25, 0.5, 0.75}.
- **Defense vs position**: base x (1 + b x (opponent's points allowed a game to his position, over the league mean, minus 1)), from the weeks before. At least 3 games are needed. b in {0.25, 0.5, 1}.

Each term is reported on all pairs and on the pairs it moves. A term earns a number in `expectedPts` only if its accuracy lift has a 95% interval above zero. Otherwise it goes in `negative-results.md`, and the slice 1 blind-spot line stays the honest answer.

## Result

The run covered 2024 to 2026, 40 weeks, and 350,155 FLEX pairs (workflow run 50597431286). No term earns a number. At small weights every term is neutral. At larger weights every term is worse than the shipped blend:

- recency at b 0.3: -1.0 accuracy points
- usage jump at b 0.75: -3.2 points on the 37,147 pairs it moves
- defense vs position at b 1: -2.3 points

Sleeper's weekly projection already prices role and matchup, so a second count chases noise. `expectedPts` is unchanged, and the full table is logged in `negative-results.md`. The shipped blend's own read reproduces the earlier result: 61.9% vs 58.6% on season rate, CI +2.8 to +3.8 points.

## Outside evidence (OR37)

Published work points the same way. These are priors to test against, not proof; our own backtest decides:

- Footballguys' weekly "Regression Alert" series (Adam Harstad) tracks recent production regressing toward a player's longer-run average more than readers expect: [2026 Week 14](https://www.footballguys.com/article/2026-regression-alert-week14), [2024 Week 17](https://www.footballguys.com/article/2024-regression-alert-week17).
- 4for4, ["Do Defenses Repeat Fantasy Football Performances?"](https://www.4for4.com/2026/preseason/do-defenses-repeat-fantasy-football-performances), studies how much points allowed by position carries over, which is the stability question behind a matchup term.
- RotoWire's Stats Room, ["How Long Does Last Year Matter?"](https://www.rotowire.com/football/article/the-stats-room-how-long-does-last-year-matter-29688), looks at how many weeks it takes current-season data to outweigh the prior.

## Proof

- `start-sit-backtest.yml` ran on this PR on GitHub's runners, since the container cannot reach Sleeper. The table is in the PR.
- No product code changes in this PR.
