# Design note: a swap for a starter who cannot play says why; a held Out starter is never "set"

Pillars: lineup-waivers, game-day-email. Issues #1044, #1038.

Purpose: the lineup card has to help a manager win this week's start/sit. A line that reads "start P. Washington for St. Brown" sounds like a benching of a healthy WR1, and a summary that says "every lineup is set" while a starter is Out and nothing was worth the cut tells him to stop looking. Both read as wrong to a fantasy player.

Facts and their one source:
- Status beside the outgoing starter: `cantPlayTag` (src/lib/email/game-day/panel.ts) from `StrategistFix.kind` ("out" or "bye"). Used by `lineupMoves` (the /home and league page row, /lineup, Coach `lineup_call`) and `collectMoves` (the Game Day email, its headline and subject). Preference swaps keep "over" with no status.
- Held Out starters: `heldWords` / `heldSummary` over `LeagueLineup.fullHolds` (the same hold the league header prints as "No pickup worth a cut, 1 starter Out"). `moveCountLine` gives held lineups their own bucket; the email's lineup summary uses `heldSummary`, then `nothingSettable` (the headline's test) for "nothing left to change".

Guard: `lintLineupStatus` runs in the Game Day send lint and in `evals/lineup-header-clock.test.tsx` across every seat and clock on the real-league snapshot, and in `evals/game-day.test.ts` over every move form.

Not in scope: which player fills a hole (#1036, after PR 1051).
