# Coach quality scores

| Date | n | Coach wins | Baseline wins | Ties | Win rate (95% CI) | Model | Prompt hash | Run cost |
|---|---|---|---|---|---|---|---|---|
| 2026-12-04 | 48 | 7 | 2 | 39 | 55% (41% to 68%) | claude-sonnet-4-6, judge claude-opus-5-5, layout legacy | d24672b5ec5e | $19.68 |

2026-12-04: first scored run (baseline), CI run 47365614822, note in `runs/2026-12-04.md`. 39 of 48 ties: the judge rarely separates the two answers, so the next step is a sharper rubric, not more questions. The two hard fails (field names `adp_variant`, `player_id`) also had judge replies that were not JSON. 2026-12-01: test set at 84 questions (59 from Isaiah, 25 synthetic); not scored, no harness on main and no API key in the routine (decision #96, harness request in the 2026-12-01 run note). First target: 50 questions scored by 2026-12-05.
