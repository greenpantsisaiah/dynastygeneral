# Game Day: name the free agent, never "Already optimal" over a season leader

Purpose: a lineup line says a move the reader can make, or says what was checked.

- #460/#476: a contingency or hole fill that finds no free agent clearing the role floor says so ("no free-agent RB has a role"), instead of "pick up the best free-agent RB". One field, `StrategistFix.faNone`, set only when the pool was read.
- #293: a league whose bench has a playable player averaging more than his starter over 3+ games, with no engine swap, reads "No clear swap" with both averages and both projections, never "Already optimal".
- #485: already fixed by 600f0905; covered by evals/game-day-baseline.test.ts at the Saturday and Sunday clocks.
