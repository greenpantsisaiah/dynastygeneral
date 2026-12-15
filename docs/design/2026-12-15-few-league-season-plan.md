# Design note: a season plan for one-season leagues and few-league readers

- **Pillar and purpose.** `weekly-brief` (bring each manager back with this week's moves across all their leagues), `league-page` (characterize one team, place it against its league, guide which move types fit), `home`. All serve `win-the-decision`.
- **The user problem.** Isaiah, Dec 15, on the brief to a one-league account (777., redraft, 8-6, playoffs round 1): "It feels like it's missing some oomph around strategy or strategic thinking into the season or next season, or positioning. It's like they didn't even get that." The brief gave dynasty readers a plan card and redraft or best-ball readers one line ("is a one-season league, so there is no plan to track"), or nothing at all when every league was one-season. It also sent a builds map ("Veteran, even, no Elite room, light at TE") that means nothing when nothing carries over, and counted one league as "your 1 league", "across your 1 league", "12 rosters in your leagues", plus a table header that ran together on a phone ("LEAGUEWEEK 14").
- **Designed from the purpose.** A one-season league has a plan too: it is all about this title. The plan names where the team stands (title run, title game, playoff team, bubble, long shot, season over, champion), where it stands in the title race against named rivals (rank words; the table prints the numbers), its strongest and thinnest starting room ranked in the league, that nothing carries to next season, and one move or one hold with what happens next (the claim the brief already makes, the checked-waivers hold, the game-day email and the opponent). Kept: the dynasty plan card unchanged. Replaced: the one-season line. Removed for one-season-only readers: the age map.
- **One source of truth.** `buildSeasonPlan` (`src/lib/strategy/posture/season-plan.ts`) over existing canonicals: `playoffPath`, `titleStanding` / `titleRankWords`, `TeamBuild.rooms`, `waiverClaims` / `ClaimHold`, `GAME_DAY_WEEKDAY`, `endSentence`, `managerLabel`, bracket odds from `loadPlayoffOdds`, regular-season odds from the verdict. The brief and the league page call the same function. One-league wording goes through `acrossLeagues` / `yourLeagues` in `voice/count-noun.ts`.
- **Failure modes.** Contradiction between brief and league page (same function, test compares). Repeated sentences across many leagues (named sentences, means printed once, numbers left to the table). An unreadable bracket (status unknown: title field only). A huge account (compact one-line season entries at the size steps).
- **What breaks at scale.** Nothing new is fetched; odds come from the runs already made per league.
- **How we will know it works.** Journey `brief-one-league-season-plan` (`evals/season-plan.test.ts`): every real league rendered alone, regular season and bracket week; plus the existing brief, size, scenario and parity suites. The content lint blocks a send on a repeated or banned sentence.

## Round 2 (design-qa on #739, blocked at 15 of 20)

- The read was the format's rule ("Redraft resets ... Every move is for this title"), true of every redraft team, plus the slogan headline "All in on this title." Now `readLine` joins this team's facts: the game ahead (opponent named), the thinnest room, and whether waivers fix it ("No free agent would start for you, TE included, so ride your starters: this week's lever is the lineup, not waivers."). The one-league headline is a fact (`lead`: "You are tied for the best title chance of the 8 teams still alive in 777."), and the card under it prints only the bracket path so the field is said once.
- "777.:" printed three times. `beforeMark` bridges a period-ending name before a colon ("No claim in 777. this week: ..."), the link reads "Your 777. plan", and the brief lint fails on a colon after such a name in any line.
- The page now passes the brief's checked-waivers hold (`seasonPlanHold`), and the test checks the page's move matches the brief's.
- The "Ask Coach about this plan" button is removed until Coach reads the season plan (follow-up), so no button asks Coach about a plan it cannot see.
- A finished season collapses to one line; the week table record no longer wraps ("8-" / "6").

## Round 3 (design-qa round 2 on #739, 17 of 20)

- In the many-league brief the claim cap (`topClaims`) left Imaginary Football's Baker Mayfield out, and its plan card said "no fix on waivers". `rankedOutHolds` (model.ts) is now the one list of capped claims; the brief model, the plan section and the league page read it, so the card names the add and why it waits. The fallback with no claim and no checked line states only the lever, never a waiver fact. The test now checks every season card in the 8-league brief against its league's claim.
- Plan links read "Plan for <league>", which works for any name ("The Final Countdown", "777.").
- The one-league headline names the rival; a finished season is short in the text twin too.

## Round 4: a lineup fix must change the lineup (incident #752)

The claim order from round 3 ranked any thin-room claim for a title-race team above a stash. That
reopened this morning's bad call: Imaginary Football was told to add Baker Mayfield (projected 17.3)
while Bryce Young (19.1) starts, and Raheim Sanders is the starting FLEX. Now a thin claim ranks as a
lineup fix only when `startsThisWeek` is true: the add projects above a current starter at his
position this week, the same check #750 uses to turn a non-starting thin add into a stash. Unknown
projections count as not starting. `evals/season-plan.test.ts` replays the Dec 15 week-15 capture
and fails if Mayfield appears anywhere in Imaginary Football's brief, plan card or ranked-out lines,
and checks every lineup-fix claim against Sleeper's replayed projections.
