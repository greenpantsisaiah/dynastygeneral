# One season-phase read for the scout and the brief (issue #264, slice 3)

Pillar: trade-advice (season-phase.ts), with the scout and brief that read it. Serves: in the NFL postseason a dynasty manager sees the same trade window on the league scout's offseason card and in the Tuesday offseason brief, with no reopen date that has already passed.

## Problem

The scout read the trade window from the NFL week; the offseason brief read it from the season type. In Sleeper's "post" phase the scout said trades were closed and printed "when trades reopen (about Mon Jan 4)" after that date, while the brief said trades were open. A redraft league read open in the brief's offseason facts, though its rosters reset. If a caller passed Sleeper's raw postseason week and Sleeper restarted it at 1, the scout also lost the card (the my-league page already holds the week at 18 through `tradeClockWeek`).

## Design

`seasonPhase({ seasonType, nflWeek, rules })` returns the phase and the trade window for it. "post" is the offseason whatever the week: dynasty and keeper trades open, redraft trades done, best ball never. "off" is the new season's leagues (own clock, no offseason card), which is when the homepage drops its card too (C-078), so that behavior does not change. `offseasonReadShows(phase, kind)` is the card gate. `isOffseasonType` moves here as the brief's send test. The scout's window, reopen date and card, and the brief's league window and offseason facts, all read it.

Copy: the card already says "while trades are open" when they are. Two lines change with trades open (the NFL postseason): the scout card's hold, when no veteran clears the age bar, ends "so age gives you no reason to sell this offseason" (the offseason brief's wording) instead of "check again while trades are open", and the welcome email's move label says "Trades are open" instead of naming no window. The regular season after the deadline keeps "Trades reopen about <date>". Off is byte-identical to base.

## Proof

`evals/season-phase.test.tsx` checks a phase grid, then replays izzydabomb's real leagues at the snapshot week, post/19, post/1 and off/0: in post, dynasty and keeper show the card with trades open and no reopen date, redraft and best ball show none and no open trade, and the scout's window matches the brief's for every league; after the rollover no league shows the card. It fails 31 checks on the old scout and brief.
