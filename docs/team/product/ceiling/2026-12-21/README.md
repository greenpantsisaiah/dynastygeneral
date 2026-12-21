# Ceiling mockup, 2026-12-21: /home Delight 4/10 (playoff-week team tiles)

**Worst first.** /home Delight is 4/10 in the first graded week (`docs/team/principles/scores.json`, 2026-12-21 judge entry, PR #991). The judge's quote: "Deep WR room (2nd of 10): a 9-5 playoff team, still in the title race." /home is the most-used surface and Delight is its lower grade (Value is 7). Coach Delight 2/10 is lower overall, but this routine takes /home first; the judge's Coach receipt ask stays owed and is not done by this PR.

**What is wrong.** In a fantasy playoff week the tile's sentence is true of every live team ("a 9-5 playoff team, still in the title race"; 777. gets only "An 8-6 playoff team, still in the title race."). Style guide section 8 scores that kind of line 0. The week's real story, a named opponent and the odds of this game, sits in a plain sentence, and the title chance is a thin gauge, which section 4 rules out ("Never a gauge").

**Style guide section applied.** Section 4, "The simulation, drawn" (show the chance as outcomes, 50+1 style, with a one-line annotation), with section 2 traits 3 and 5 (settles an argument; compares me to people I know) on the bracket game.

**The change** (tiles for teams alive in the bracket or on a bye; consolation and eliminated tiles unchanged):
1. Cut the generic standing sentence. Where it also named a room ("Deep WR room (2nd of 10)"), the Best row under the tile already shows it, so the tile says it once.
2. The bracket game becomes a head-to-head row: "Round 1 · this week", "You 45%" against "55% yardmaster9000", drawn as one split bar, with one line on what a win buys ("Win and you play for the title in week 16.").
3. "Win it all" becomes 100 squares with the title chance filled, plus the annotation "You win Imaginary Football in 30 of every 100 simulated brackets."
4. A bye tile gets the same frame: "Round 1 · bye. No game this week. Your round 2 game is week 16."

Every number comes from the engine on the committed real-league snapshot (izzydabomb, week 15, Sunday 9 AM CT clock, `scripts/render-home-week-from-snapshot.tsx --sleeper-weeks`): game odds from `bracket.game.win_pct` (matchup_win_odds@v2), title odds from `bracket.title_pct` (title_odds@v3, `src/lib/strategy/verdict/bracket-sim.ts`), rounds from the Sleeper winners bracket. The opponent's share is the complement of the user's game odds. The after was made by editing that rendered HTML with those values; it is a mockup, not a build.

Layout lint (`scripts/lib/layout-lint.cjs`) on the after at 390px and 1280px: 0 findings (before: 0). The page grows 285px at 390px (4,403 to 4,688), all of it in the three tiles that have a game to show; the three cut sentences pay for part of it.

| Before (first screen, 390px) | After (first screen, 390px) |
|---|---|
| ![before](before-fold.png) | ![after](after-fold.png) |

Full pages: [before-full.png](before-full.png), [after-full.png](after-full.png).

**What it takes to build.** One surfaces-lane PR, about half a day, no new math:
- `teamTile` (`src/lib/decisions/character.ts`): in a bracket week, add `game: { round, opponent, winPct, stake }` from `bracket.game` and the bracket's round count, and stop putting `bracketPhrase` in `note` for alive or bye teams.
- `decision-feed.tsx`: a `BracketGame` row (split bar) and a `SimSquares` meter (4 rows of 25) that replaces `OddsMeter` for "Win it all" in bracket weeks. Fill = the printed percent, so "<2%" fills one square, and the annotation reads off the same `fmtPct` label.
- A real-league test on the izzydabomb snapshot: the head-to-head percent equals the brief's bracket game percent, the squares filled equal the printed title percent, and no live tile prints "still in the title race".

**Fun ideas.** Not due: first Monday of the month only. The next five are due Mon Jan 4.
