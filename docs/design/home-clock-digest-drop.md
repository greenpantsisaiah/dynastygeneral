# Design note: home week clock, per-roster digest, one drop number

Pillars: home, league-page, decision-engine, title-odds. Issues #256, #216, #570.

Purpose: a manager opening /home or a league page should read the week as the NFL clock has it, see only changes since their own last visit, and see one number for one player's offseason drop.

Facts and their one source:
- Week label: `lastCompletedWeek` for the results week, `weekPhase` (src/lib/decisions/week-clock.ts) for whether the next week is already being played.
- Last-visit delta: cookie keyed by league and viewed roster; a cookie from another roster is never diffed.
- Offseason drop wording: `dropPointsWords` (verdict/decay.ts) over `offseasonValueDecay`.

Not in scope: Game Day lineup copy and per-game live state (owned by another engineer); a per-game schedule clock.

Failure modes checked on the real-league snapshot: Sunday night, Tuesday, Saturday; every league's roster switch; draft complete vs live; Dynasty Disasters sell card.
