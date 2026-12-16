# Coach quality scores

| Date | n | Coach wins | Baseline wins | Ties | Win rate (95% CI) | Model | Prompt hash | Run cost |
|---|---|---|---|---|---|---|---|---|
| 2026-12-04 | 48 | 7 | 2 | 39 | 55% (41% to 68%) | claude-sonnet-4-6, judge claude-opus-5-5, layout legacy | d24672b5ec5e | $19.68 |
| 2026-12-06 | 45 | 9 | 0 | 36 | 60% (46% to 73%) | claude-sonnet-4-6, judge claude-opus-5-5 | a103c6aae18b | $19.53 |
| 2026-12-06 | 46 | 5 | 2 | 39 | 53% (39% to 67%) | claude-sonnet-4-6, judge claude-opus-5-5 | a103c6aae18b | $19.79 |
| 2026-12-06 | 46 | 6 | 1 | 39 | 55% (41% to 69%) | claude-sonnet-4-6, judge claude-opus-5-5 | a103c6aae18b | $19.37 |
| 2026-12-08 | 46 | 8 | 1 | 37 | 58% (43% to 71%) | claude-sonnet-4-6, judge claude-opus-5-5, layout legacy | f7fc3b4d5bc8 | $19.46 |
| 2026-12-13 | 5 | 3 | 2 | 0 | 60% (23% to 88%) | Max-plan team run (subagent answers and judge, a proxy for the route's model) | ab312aaffb27 | $0.00 |
| 2026-12-15 | 8 | 6 | 2 | 0 | 75% (41% to 93%) | Max-plan team run (subagent answers and judge, a proxy for the route's model) | a1c1e7bf71c3 | $0.00 |

2026-12-04: first scored run (baseline), CI run 47365614822, note in `runs/2026-12-04.md`. 39 of 48 ties: the judge rarely separates the two answers, so the next step is a sharper rubric, not more questions. The two hard fails (field names `adp_variant`, `player_id`) also had judge replies that were not JSON. 2026-12-01: test set at 84 questions (59 from Isaiah, 25 synthetic); not scored, no harness on main and no API key in the routine (decision #96, harness request in the 2026-12-01 run note). First target: 50 questions scored by 2026-12-05.

2026-12-06: PR #465 (bench players named for Coach, post-check that catches a bench player called a starter), CI run 47682448024. 60% with no hard fails, above the 55% baseline; reviewer merged on it.

2026-12-06: PR #466, CI run 47686015195. 53%, hard fails `adp_variant` and `top_available`.

2026-12-06: PR #468 at ae77ca8, CI run 47691053700. 55%, hard fail `top_available` on q015.

Noise: those three runs used the same prompt hash (a103c6aae18b) and landed at 60%, 53% and 55%, so one run moves by about 7 points either way. The 60% on #465 is not evidence Coach improved; compare changes on several runs, not one.

2026-12-08: Monday scheduled run on main, CI run 47978045572, note in `runs/2026-12-08.md`. 58%, inside the 53% to 60% noise band. The $20 cap stopped at 46 of 62 runnable questions, so no regression row (r001 to r010) was ever scored; #469 runs them first. Most decisive calls turn on the plain chatbot's em dashes, so the weekly number tracks house style more than answer quality.

2026-12-13: PR #638 (carries #636), first Max-plan team run, note in `runs/2026-12-13.md`. Targeted, not the full set: every one of the 67 exported requests was diffed between main and this head, and only 5 change in substance (isaiah-005, isaiah-018, isaiah-020, isaiah-031, r001, all The Final Countdown in bracket week 15, where `plan_means` now reads "Contender this season: 20% to win the league, against an average team's 8%" instead of "Contender means top 3 in roster value", which this 4th-of-12 team is not). The other 62 differ only by a fetch timestamp and a null `season_reason`, so their answers cannot move. On the 5: Coach 3, plain chatbot 2 (60%, interval 23% to 88%, no hard fails). A second blind judge compared this head with main on the same 5: head 1, main 3, tie 1; none of its reasons touch the changed fields (they cite pick pricing, "lineup call is Open" and "TE27" wording, which both versions can print). At n 5 that is sampling noise, not a regression.
