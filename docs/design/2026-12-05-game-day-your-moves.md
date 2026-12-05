# Game Day email: one "Your moves" panel (option A)

Date: 2026-12-05. Pillar: game-day-email. Approved by Isaiah: option A ("vastly superior"), round 1 of the game-day redesign. Mockups: https://claude.ai/artifact/JuBY2YJt3WgTPrAWFiMAwp

## Purpose
Before kickoff, tell each manager the lineup changes worth making and nothing else. Parent: help dynasty managers win the decision in front of them.

## What Isaiah said (gameday14 preview)
- The forecast and the root for / against panels are good to go, and the forecast should come right after the headline.
- The rest was about 90% lineup advice and about 90% "don't change anything", said 3 to 4 times. He wants the email chunked into lineups, trades and waivers.
- The reply ask should be about a decision he is stuck on.

## Design
Order:
1. Masthead and hero (unchanged).
2. Weekend forecast.
3. Your moves.
4. Root for / against.
5. The ask.
6. Footer.

**Your moves** has three parts in a fixed order every week:
1. **Lineups.** Every move from `collectMoves` (the same order and wording as the headline and /home), each listed once, with:
   - its league and clock
   - one reason from the same read (`fixWhy`, `fallbackWhy`, `rateWhy`)
   - one Fix button per league

   Below the moves:
   - The inactives check is a two-column if-out table from `pendingChecks`, one row per starter, with a Google Calendar link at the earliest check.
   - Leagues with no change are named once, on one "No changes needed" line.
   - The analysts appear only where they split (a held swap, `roleHoldLine`).
2. **Waivers.** The claims the brief emailed (`loadEmailedClaims`), kept while `claimStillOpen` holds. Game Day shows only claims that change a lineup. A value stash waits for the next brief, so a stale drop (Jalen McMillan, Dec 3) never comes back on game day.
3. **Trades.** The trades the brief emailed (`loadEmailedTrades`), shown only where the `tradeWindow` canonical says the league is open. One line counts the open leagues that have nothing to send and the leagues past the deadline.

**Cut:**
- The three-analyst panel.
- The order box (its content is now the numbered move list).
- The per-league game cards, which carried the repeated "Lineup: No change" lines and the matchup notes.

The /home lineup desk (`buildLineupDesk`) is unchanged. It reads the same canonicals.

## One source
- **No second recommender.** Waivers and trades read what the brief saved.
- **No re-derived trade rule.** Open or closed comes from `tradeWindow`.
- **Moves.** The headline, the moves list and /home all read `collectMoves`.

## Not built (open picks from round 1)
- Pick watch section (recommended, not yet chosen).
- An Apple / Outlook calendar file. Only a Google Calendar link ships.

## Tests
`evals/game-day.test.ts`, "option A" checks, on the real-league snapshot:
- Section order: forecast, then moves, then root for / against.
- No analyst panel and no game cards.
- Each move listed once.
- "Already optimal" said at most once.
- The calendar link is present when a check exists.
- A stash claim is hidden.
- A closed window hides an emailed trade.
- Every read league is accounted for in Your moves (OR2).
