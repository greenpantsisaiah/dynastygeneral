# Design note: a season rate prints beside his recent rate when the two differ

Pillars: decision-engine, game-day-email, lineup-waivers, coach. Issue #1022 (OR39). Isaiah, Dec 20, on Sam LaPorta in Imaginary Football: "Laporta keeps scoring almost nothing ... any reason Laporta would get 10".

Purpose: when a start, hold or claim line prints "his season rate of 8.4 a game", the manager has to be able to see that September games carry it. A true number that misleads is a wrong read.

One source: `PpgRead.recent` (lineup.ts) holds his scoring games for this roster in the last `RECENT_RATE_WEEKS` (8) weeks, set by `rosterRate` / the lineup reader. `recentDiffers` (gap `RECENT_RATE_GAP`, 2.5 points a game against his raw season average) decides when it matters. `recentAside` / `recentClause` (expected-words.ts) print it beside every season rate in Game Day, the /home and league-page rows, and the brief's waiver lines. Coach's lineup call carries `recent_ppg` / `recent_games` for the same players.

The pick does not change. `expectedPts` never reads the recent rate, because the backtests in #467 and #914 found that recency adds noise. For Isaiah's case, the last-8 rate in place of the season rate gives LaPorta 7.0 against Otton's 6.8 (7.8 with the season rate), so the lean holds.

Stats steward check, Dec 22, on 1,549 player-roster pairs across all 8 leagues:
- 8 weeks at a 2.5-point gap flags 22% of players. 4 weeks at 3 flags 34%.
- On a split season, the recent rate predicted the next 4 weeks worse than the season rate at every setting (error 5.1 vs 4.0 points a game), and it held its direction only 43% of the time.

So this is a display threshold, not a signal. Copy states the number and never says "trend" or "role change". The pick never reads it. The settings were chosen with these numbers in view:
- The window is 8 weeks, not 4. On this capture, 4 weeks misses LaPorta (one 12.4 week).
- The gap is 2.5, not 3. A gap of 3 misses Imaginary Football (2.7).
- The test prints the counts at 2, 2.5, 3 and 4.

Not in scope: the brief lint warning (follow-up), and the inflection cards' whole-season "points a game", which answers a different question.
