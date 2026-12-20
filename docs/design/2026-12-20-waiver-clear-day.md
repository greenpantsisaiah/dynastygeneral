# A claim on a player still on waivers says when he clears (#849)

Pillar: lineup-waivers. Serves: win the decision in front of you.

## Problem
Sleeper holds a dropped player on waivers for the league's `waiver_clear_days`. The claim engine never read the drop, so a claim said "add now" for a player nobody could add yet. For an empty slot it could name a player who clears after his own game, so the claim could not fill the slot this week (F4: a timing claim made without the fact it depends on).

## Rule
- `onWaiversMap` (src/lib/sleeper/waiver-clear.ts) is the one reading: the latest completed drop plus the clear days, if that is still ahead and no later add happened. The brief reads league transactions for the results week and the next week. A failed read logs a tagged line and leaves claims as before.
- `claimTiming` never says "add now" before the clear day.
- The chip names the clear day ("On waivers until Wed Dec 23: claim him"). If the player clears after his kickoff, it says he cannot start this week.
- A lineup claim is an empty slot, or a thin claim that starts this week. If its player clears after kickoff, he leaves the pool and the next free agent who can play is named. A stash keeps him and names the day.

## Proof
`evals/waiver-clear.test.ts`: the canonical grid, timing and chip wording, the real-league snapshot (the Finders Keepers claim carries the clear day), and a late case where Imaginary Football's empty TE slot moves from Tyler Warren to Pat Freiermuth.
