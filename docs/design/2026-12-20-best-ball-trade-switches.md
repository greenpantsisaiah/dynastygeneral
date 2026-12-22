# Best ball reads the league's own trade and add switches (#410)

Pillar: decision-engine. Serves: win the decision in front of you.

## Problem
`tradeWindow` closed trades on `best_ball` alone, and the brief skipped the waiver check for every best-ball league. Sleeper lets a best-ball league keep trades (`disable_trades`) and adds (`disable_adds`) on, so such a league would hear "nothing to buy or sell" and get no waiver check (F4: a format flag stood in for the real setting).

## Rule
- `FormatRules` carries `trades_disabled` and `adds_disabled`, read from Sleeper settings in both builders.
- `tradeWindow` closes on `trades_disabled`:
  - reason `best_ball` in a best-ball league;
  - reason `trades_off` in any other league (a redraft with trades turned off was told to trade too);
  - otherwise the deadline clock as before.
- The closed window carries `waivers_open`.
- `tradesOffLabel` is the one sentence. It names only what is off. Jabroni (both off) reads word for word as before.
- A caller with no settings read keeps the old best-ball reading, so a missing field never opens a closed league.
- The brief's waiver check is skipped on `adds_disabled`, not on best ball.
- The Coach guard says waivers are open when they are.
- Surfaces with their own closed wording (the season strip, /home hold title, scout note) get a `trades_off` branch.

## Proof
`evals/best-ball-trade-window.test.ts`: the canonical grid, a grep that the sentence lives in one file, and the brief on the real-league snapshot. Jabroni as-is is unchanged. A copy with both switches on opens to its own clock and runs the waiver check.
