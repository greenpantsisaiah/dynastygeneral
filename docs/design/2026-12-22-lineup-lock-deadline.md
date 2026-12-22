# Design note: a lineup move is due before its own starter kicks off

- **Pillar and purpose.** `lineup-waivers`: each week, name who to start, from who is actually playing. A right move with a wrong deadline is a lost slot.
- **The user problem.** On the Dec 22 capture, /home told izzydabomb in 12 Man. to "start Johnson for Barkley (out) by Sun 3:25 PM CT". Philadelphia plays Thursday 7:15 PM CT, and Sleeper locks the slot then, Out or not. "Start Fields for Tate (out) by Mon 7:15 PM CT" had the same fault: Tennessee plays Sunday 3:05 PM CT.
- **Designed from the purpose.** The deadline of any fill is the first kickoff of the two men in it. Game-time calls and swaps already worked this way. Fills for an Out starter used only the replacement's kickoff, from the bench or from free agents.
- **One source of truth.** `StrategistFix.lock`, set in `buildLeagueLineup` by `fillBy`. /home, the league page, /lineup, Coach's lineup call and the Game Day email all read it, along with the league order and the headline's first move.
- **Failure modes.** Wrong: covered by the test. A starter on bye has no kickoff, so his replacement's still counts. An empty slot is unchanged. A starter already locked never becomes a move.
- **How we will know it works.** `evals/lineup-lock-deadline.test.ts` reads every manager in every captured league, four captures, two days before each week's first kickoff.
