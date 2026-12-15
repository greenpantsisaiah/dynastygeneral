# Game Day follow-ups to #691 (2026-12-14)

Pillar: game-day-email, lineup-waivers. Purpose: help a manager win the lineup decision in front of them; a lineup the email calls "set" must be set.

Three fixes from #494 that #691 did not carry, each at the shared layer:

1. **Out starters locked in.** `buildLeagueLineup` records a starter who can't play (Out, IR, suspended, off a roster) whose game has kicked off as `lockedOut`. `hasTooLate` (game-day/panel.ts) is the one test for "a slot too late to change" (empty slot with no bench fit left, or a locked Out starter). Every surface reads it: the verdict (`tooLateSentence`), the email's "Too late to change" line (`missedLine`), the Already optimal list (`setLine`), the saved status (`lineupStatus`). The status is said in words ("Quinshon Judkins is Out and locked in, since his game has kicked off"), never a "Name (Out)" roll call (OR20).
2. **Headline count.** `moveCountLine` puts each league in one bucket: a change first (a league with a live move counts as needing a change even when another slot is too late), then waiting on inactives, then too late only, then set. A too-late slot inside a change or wait is said in that part. The parts add up to every lineup.
3. **The brief's pinned claim.** `loadLineupPanel` reads the last brief's claim adds (`loadClaimAddsForUsername`) and passes them as `prefer` to `pickHoleFreeAgent`, so the fix keeps the email's add while he qualifies. When the fix passes him over, `claimLineupNote` puts one line on the claim card (email) and /home: "This week's lineup fix starts free agent X instead: Y is listed Out."

No layout change. Proof: `evals/game-day-too-late-and-claims.test.ts` on the Dec 12 real-league snapshot (Sunday 12:30 PM CT and the Saturday send).
