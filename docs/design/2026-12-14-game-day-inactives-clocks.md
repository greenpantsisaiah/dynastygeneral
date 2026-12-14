# Design note: Game Day inactives checks, one group per clock

- **Pillar and purpose.** game-day-email, with decision-engine and weekly-brief (the lineup copy is shared). Purpose: tell the user the one lineup move to make and when to check, in words that read right on a phone. Serves win-the-decision.
- **The user problem.** Issue #695. A Monday 5:45 PM check was counted in "one Sun 10:30 AM inactives check for 3", sat in the Sunday calendar event, and printed "Brian Thomas Jr..".
- **Designed from the purpose.** A check belongs to its own clock. Group checks by clock, earliest first; each group gets its header, its table and one calendar event. A single clock reads as before. Kept: the layout. Replaced: the code that read `checks[0].by` for the whole list.
- **One source of truth.** `checkGroups` (`email/game-day/moves.ts`) for the grouping. `endSentence` (`src/lib/voice/end-sentence.ts`) for ending a sentence on a name; `tidy` (panel.ts) still collapses a doubled period inside a league name, a different case (a name joined mid-string).
- **Failure modes.** A check counted under the wrong clock, a calendar event on the wrong day, ".." after a name ending in a period. Dynasty, redraft, best ball and phone are covered by the real-snapshot test plus a Monday check for a "Jr." player.
- **What breaks at scale.** Nothing new: grouping is a pass over the day's checks.
- **How we will know it works.** `evals/game-day-check-clocks.test.ts` (real snapshot, no ".." in visible text, subject or calendar notes, one event per clock) and game-day, game-day-early-calls, anti-patterns.
