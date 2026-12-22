# Design note: Coach says why a better bench player is no move

Pillars: coach, lineup-waivers. Gate 7 follow-up on #1078 (rows r012, r016).

Purpose: a manager asking Coach about his lineup gets the same call as the lineup card, with the reason. If a WR1 sits on the bench behind a 7-point FLEX and Coach can't say why, the manager reads the engine as wrong even when it is right.

Finding: on the week-14 pin both Gate 7 notes are the engine being right.
- r016 (12 Man.): Pickens (15.7 a game) is on bye, so he is not playable.
- r012 (Dynasty Disasters): Sleeper projects Woody Marks 10.6 and LeQuint Allen Jr. 1.2 to cover Bigsby, so the call is Marks. The row was written on Dec 4 data, so the row is corrected.

One source: `buildLeagueLineup` already knows whether a healthy bench player can start (bye, locked, no game). `benchAtSend[].idle` carries that, and Coach's `lineup_call.bench[].not_playing_this_week` mirrors it. One prompt sentence names the field.

Failure modes checked on the week-14 pin at the eval's Saturday clock: in every league, `idle` is set exactly when a healthy bench player is not playable, and Pickens reads "bye".
