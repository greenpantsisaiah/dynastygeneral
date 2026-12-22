# Design note: signal tables read in one round trip (#1018)

- **Pillar and purpose.** Decision engine (win the decision) and marketing site (the scout page is the scout ad's landing).
- **The user problem.** A new manager from the ad waited 4.7 s for a first read on a cold instance (production, Dec 21 22:53 UTC). The signal tables took 4,431 ms; the next slowest read took 1,926 ms.
- **Outside evidence (OR37).** Not needed: this does not change how the product treats managers.
- **Designed from the purpose.** The tables change about once a week, so a cold instance should pay one short read. Built now: pages go out together, ordered by primary key, named columns only, and draft capital comes from the same read. Not built: a cache shared across instances. That is the next step if production still logs `signals` as the slowest read.
- **One source of truth.** `getPlayerSignalsMap` owns `player_signals`. `getDraftPickMap` now derives from it instead of paging the table itself.
- **Failure modes.** Wrong: a misspelled column would fail the whole read, so the eval checks every name against the production capture. A failed read still logs `[player-signals]` and gives an empty map for 24 hours on that instance, as before; draft capital now shares that result.
- **What breaks at scale.** Past 3,000 rows a second wave starts, one more round trip.
- **How we will know it works.** `evals/signal-tables-parallel.test.ts` section 6, the scout-ad-lands journey, and no `[my-league:slow]` incident for 24 hours of real scout traffic.
