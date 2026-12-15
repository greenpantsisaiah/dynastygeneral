# Welcome email for playoff-week signups (#324)

Pillar: signup-onboarding (parent: make money; a signup who gets no welcome never sees the product).

## The miss

From `playoff_week_start` the keep-or-sell verdict stands down, so `LeagueCharacter.me` is null. A redraft or best-ball team carries no posture, so `teamTile` returned null when the team had no standout room. With every league like that, the welcome had zero tiles, the "league not named" lint blocked it, and the signup got nothing. Repro on the week-15 snapshot: 777. (redraft, alive) and Smells like jabroni spirit (best ball, consolation) both blocked.

## The fix (shared layer)

`buildLeagueCharacter` now carries a `bracket` read in a playoff week (kind, record, bracket title odds from `loadPlayoffOdds`). The character sentence and the tile read from it, so /home tiles and the welcome gain it together:

- The sentence names the record and where the team sits: "a 9-5 playoff team, still in the title race", "out of the title race at 3-11".
- The tile's title odds come from the bracket sim (`title_odds@v3`), only on the title path; off it there are no odds, never a guess.


- Each tile names this week's bracket game (`playoffStatusLine`) with its title-path win chance; the hero promises only what the email holds; the founder line drops the trade promise when every shown team is in the playoffs.

## Proof

`evals/welcome-brief.test.ts` section "playoff-week signups (#324)": every bracket league in the live week-15 snapshot, alone, renders one tile naming the league, lint clean, title odds equal to the bracket's, no "No odds yet", and the record in the note.

Template version bumped to welcome7, so the new render gets its own Hold preview before signups receive it.
