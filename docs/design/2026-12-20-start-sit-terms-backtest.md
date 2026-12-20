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

## Proof

- The workflow `start-sit-backtest.yml` runs on this PR, on GitHub's runners, because the container cannot reach Sleeper. It covers 2024 to 2026, weeks 4 to 17. The table goes in the PR.
- No product code changes in this PR.
