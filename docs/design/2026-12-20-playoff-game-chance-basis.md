# Design note: playoff game chance basis and the lineup read

Pillars: decision-engine, lineup-waivers, game-day-email, league-page. Issue #861 (slice 3).

Purpose: a manager in a playoff week reads "55% to win this game" and decides whether to chase a lineup edge. That chance comes from season scoring strength, not from the lineups set this week. When the opponent starts a player Sleeper projects for 0 points, the printed chance overstates his side and nothing said so.

Facts and their one source:
- Printed chance: `matchup_win_odds@v2` (bracket sim, season strength), printed through `formatOdds` and labelled by `GAME_CHANCE_BASIS` / `gameChancePhrase` (verdict/format-odds.ts): "55% to win this game by season strength".
- Lineup read: `lineupGameRead` (verdict/lineup-game.ts), registered as `matchup_win_odds@v3`. Both sides' starters at Sleeper's projection, a 0-projected starter replaced by the best bench player at his position, weekly sd from `scoreModel`. Carried on `WeekGame.playoff.lineups`, NOT printed until the registry bar clears (200 games differing by 10+ points with Brier under v2).
- Blind spot: `lineupBlindSpot` (game-day/games.ts) names the starters the season-strength chance does not see ("yardmaster9000 starts Bucky Irving, projected for 0 points").

Not in scope: printing the v3 chance; regular-season `matchup_win_odds@v1`; title odds.

Failure modes checked on the real-league snapshot (izzydabomb, Dec 19, week 15): Imaginary Football (opponent starts a 0-projected RB, blind-spot line prints), 777. (no 0-projected starter, no line), a bye or decided game (no lineup read), missing projections (no read, no line). Design-qa round 2: the caveat skips starters the season model already counts out (Out, IR, PUP, suspended), skips auto-sub leagues, names each 0's reason (bye, Questionable, Doubtful, healthy and projected for 0, no projection), stays silent while our own lineup has an uncounted 0, and states which side leads as set, with both numbers. The emailed row saves the v2 and v3 reads together so the ledger can score v3. Renders: renders/playoff-game-chance-basis/game-day-real-390.png and game-day-real-1280.png (the real snapshot: Bucky Irving is Out and Imaginary Football auto-subs, so no caveat) and game-day-questionable-zero-390.png and game-day-questionable-zero-1280.png (Bucky Questionable, no auto-sub: the caveat prints).

Merge-seat round: the game chance now says which counted-out starters it already has off each lineup (`countedOutLine`), so a reader who sees Bucky Irving start for yardmaster9000 knows the 0 is in the number, and the basis is said once (no second "That chance is by season strength"). Renders: renders/playoff-game-chance-basis/game-day-counted-out-bucky-390.png and game-day-counted-out-bucky-1280.png ("The game chance already has Bucky Irving (Out) off yardmaster9000's lineup.").
