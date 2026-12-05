# One printed odds number (engine slice 2)

Pillar: title-odds (serves decision-engine). Issue #255.

## Objective

A reader sees one number for one chance. If the headline says 15% to win
the league, every line on the same card, email or page says 15%.

## What was wrong

Four rounding rules printed simulated chances:

- the brief's `fmtPct` (steps of 5, "<2%" / ">98%"),
- game-day `pctOf` (steps of 5, "under 2%" / "over 98%"),
- the voices' `pct` (whole percent),
- inline `Math.round(win_pct * 100)` in game-day panel, game line and forecast.

So 777.'s league-win chance (0.168) printed "15%" in the headline and "17%"
in the Gambler line on the same card.

## Design

One file, `src/lib/strategy/verdict/format-odds.ts`, owns the rule:

- `formatOdds(p)`: nearest 5, held inside 5..95, words at the ends.
  Steps of 5 because the simulator's sampling noise is a few points.
- `printedPct(p)`: the same value as a number, for labels and arrows.
- `formatShare(p)`: whole percent, for definitions (an average team's
  1 in N, retained value), which are not estimates.

The old helpers delegate to it so no call site changes shape. A lint bans
inline rounding of `*_pct * 100`.

## Systems check

- Every surface that prints odds: brief, home cards, league page card,
  game-day, voices. All now route here.
- Labels gated on odds (contender / long shot) already read `printedPct`,
  so they cannot disagree with the printed number.
- Expected wins in the forecast sum the raw chances, not the printed ones,
  so rounding does not bias the total.
- Out of scope (next slice): league-week re-simulates "now" odds instead of
  reading the verdict's run. Same inputs today, so the numbers match, but
  it is two runs where one should exist.

## Tests

`evals/format-odds.test.ts`: rounding rule, ends, symbol style, and the
#255 case (headline and Gambler line agree on one probability).
