# Design note: /home says what changed since last week (#657)

Pillars: home, weekly-brief, decision-engine.

Purpose: a returning manager opens /home and, before scrolling, sees how last week moved his season: his record and the league where his playoff chance swung most, then each team's change on its own tile.

Facts and their one source:
- The biggest swing: `weekSwing` (src/lib/email/trade-desk/model.ts), which the brief's "The biggest swing" line and the /home kicker both read. It needs a printed swing of at least 5 points.
- Each league's change: `playoffDelta` (trade-desk/model.ts), the number the brief's week table prints.
- Printed chances: `fmtPct` / `printedPct` (format-odds canonical). A tile shows an arrow only beside the same printed chance.
- Labels: `weekSwingKicker` and `playoffChangeLabel` (src/lib/decisions/week-clock.ts).

Rules: the tile change uses the week table's notation (+5, a minus sign for a drop) and prints nothing when the printed chance did not move, as the week table does (design-qa on #894: "held wk 13" read as playoffs held in week 13). No change in a bracket league. With no swing, the clock kicker (`weekKicker`) stays. The WeekTable drops the summary sentence when the kicker carries it, so the fact prints once.

Not in scope: title odds deltas; per-week history beyond the results week.

Failure modes checked on the real-league snapshot (izzydabomb, regular-season pin): kicker equals the brief, every tile arrow equals playoffDelta, a long league name stays one line at 390px, page length under budget.
