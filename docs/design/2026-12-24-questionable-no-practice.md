# Design note: a Questionable starter who has not practiced

- **Pillar and purpose.** League page, /home, Game Day email and Coach through the shared lineup call; serves Win the decision in front of you.
- **The user problem.** #1130, Finders Keepers, Dec 24: "Keep Carnell Tate in over Konata Mumpfield ... counting a 7 in 10 chance he plays." Tate had not practiced, and Mumpfield kicks off before Tate's news. Following the line likely scores 0 with 10.9 on the bench.
- **Outside evidence.** nflverse injury reports joined to snap counts, 2017 to 2026 week 16, QB/RB/WR/TE listed Questionable: no practice 43.7% played (279 of 639, 38% to 56% in every season), limited 66.6%, full 78.0% (`scripts/backtest-play-rate.ts`). The rate comes from final reports, so a miss counts only once the row carries a game status; a midweek miss keeps the tag's average.
- **Designed from the purpose.** The chance he plays should read what is known about him. Kept: one rate per tag as the default. Added: one measured rate for the case the default gets most wrong.
- **One source of truth.** `playRateOf` in `src/lib/email/game-day/lineup.ts` is the only reader of `PLAY_RATE`; every surface already prints the call it feeds. `fetchMissedPractice` owns the report.
- **Failure modes.** Late: the report is rebuilt nightly, so a final report filed Friday counts from Saturday morning. Until then the call uses the tag's average, and a call that locks sooner never sees it. Wrong player: joined on name, position and team, so a mismatch falls back to the tag's average. Rest days are excluded.
- **What breaks at scale.** One file of about 600 KB a season, cached an hour, 10 second timeout. A failed read keeps today's behavior.
- **How we will know it works.** `evals/missed-practice.test.ts` (Tate's numbers, then the live loader on a real-league capture). A failed or changed report logs `[game-day:practice-report]`, which opens an incident.
