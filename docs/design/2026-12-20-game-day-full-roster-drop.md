# Game Day: a free agent on a full roster names the drop (#837)

Pillar: game-day-email / lineup-waivers. Serves: help a manager win the decision in front of him (this week's lineup).

## Problem
A Game Day fix for a hole (an empty or ruled-out starter with no bench fit) named a free agent to add. On a full roster that add cannot be made without a cut, and no surface said who to cut. The manager opens Sleeper, cannot add, and the move dies.

## Rule
- The hole's free agent is chosen as before (`pickHoleFreeAgent`).
- If the roster has an open spot (`rosterRoom`, `activeRosterSpots`), the add uses it and later adds see one fewer.
- If it is full, the drop comes from the shared drop order (`dropCandidates`, `compareDrops`). Excluded: this week's starters, a replacement already chosen, the hurt starter being covered, and anyone already cut. The drop must be worth less than the add on the scoring value seam (`pricedPool.playerValuesById`, the same values the brief's claims use).
- No such drop: no free agent is named. The fix states "your roster is full and no player you can cut is worth less than free agent X". When a bench fit exists, the fix says why the projected-higher free agent was passed over.
- The drop prints wherever the add prints: the move, the tag, the game-time line, the /home row, /lineup and Coach `lineup_call`. All of them read the one fix object. The headline drops the "dropping X" clause only as its last fit-to-3-lines step; the order box below names it.

## Proof
`evals/game-day-full-roster-drop.test.ts` runs on the pinned week-15 real-league snapshot at the Saturday send. In Europa, Samaje Perine was passed over because no cut was worth less than him. A synthetic drop case prints "dropping Will Howard" in the move, in Coach and in the email.

## Round 2 (design-qa 16/20 on 1707888)

- One drop order: Game Day calls `dropCandidates` with Coach's inputs (`getHardStarterReqs`, `loadProjectedReader`, the priced pool). `LeagueLineup.dropOrder` carries the order against the best free agent, and `evals/game-day-full-roster-drop-parity.test.ts` checks it against Coach's `me.drop_candidates` in all 7 full-roster leagues on the Dec 12 pin.
- A cut player joins `used`, so no fallback, swap, matchup or close call starts him; the bench fit weighed against the add is never its drop.
- OR21: the drop prints its reason, `wontScoreLine` or "the lowest trade value you can cut, 5.5 to his 17.6", on the email order box, the /home row and Coach.
- OR39: a passed-over free agent prints both projections and both values with the measure named; with no free agent named, the parenthetical names the hurt starter.
- The tight headline strips the drop with its comma; kickoff clocks say CT.
