# One season-phase read for the scout and the brief (issue #264, slice 3)

Pillar: trade-advice (season-phase.ts), with the scout and brief that read it. Serves: a dynasty manager who lands from the /offseason ad between February and August sees the offseason card the ad promised, with the same trade window the Tuesday brief prints.

## Problem

The scout decided "offseason" from the trade deadline: the card showed only when `tradeWindow(rules, nflWeek)` was closed for `deadline_passed`. Sleeper's "off" phase reports week 0, so the deadline read as not passed, trades read as open, and the "Your offseason" card disappeared for every dynasty and keeper league (checked on the real-league snapshot: 0 of 6 cards at off/0). In "post" the scout printed trades closed with a reopen date while the brief, reading the season type, printed them open.

## Design

`seasonPhase({ seasonType, nflWeek, rules })` returns the phase (in_season, after_deadline, offseason) and the trade window for it. Post and off are the offseason whatever the week: dynasty and keeper trades are open, redraft trades stay done (rosters reset), best ball never trades. `offseasonReadShows(phase, kind)` is the card gate. `isOffseasonType` moves here (the brief re-exports it). The scout's window, reopen date and card, and the brief's league window and offseason facts, all read it.

No copy changes: the card already says "while trades are open" when they are.

## Proof

`evals/season-phase.test.tsx` checks a phase grid, then replays izzydabomb's real leagues at the snapshot week, post/19 and off/0: dynasty and keeper show the card with trades open and no reopen date, redraft and best ball show none and no open trade, and the scout's window matches the brief's for every league. It fails 32 checks on the old scout.
