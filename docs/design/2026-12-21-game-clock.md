# Design note: one game clock and one lineup header (#979, #978)

- **Pillar and purpose.** league-page (the season strip and plan cards), read with home and gameday-email. Parent: win the decision in front of you.
- **The user problem.** Council run 5, Sunday Dec 20, 7:17 PM CT, 5 seats. Imaginary Football and 777. said "Set your lineup ... before kickoff" and "55% to win" with the games on. 12 Man. said "no change needed" over Saquon Barkley and Carnell Tate, Out and locked in. QA saw the same screen Monday at 2 PM.
- **Cause.** /home's week label read the clock (#256), but the plan card, the strip and the tile each wrote their own sentence without it. The lineup header was a fixed string for every league with no move left, whatever the reason.
- **Outside evidence (OR37).** Sleeper and ESPN both replace a projection with the live score at kickoff. Taken as convention, not measured.
- **Designed from the purpose.** After kickoff the useful facts are the score and whether anything can still be set. So the clock has four states: pregame, live (a starter has kicked off), locked (all of yours have), final (all have, plus 4 hours). A title chance stays, dated "as of last week's scores", because the simulator runs on finished weeks.
- **One source of truth.** `leagueGameClock` is set once by the lineup panel from starter kickoffs and Sleeper points; pages read it through `gameClockFor`; the /lineup page prints it in place of the game chance. `lineupHeader` words the header everywhere.
- **Also fixed.** A lineup with no starter left to compare read "Already optimal". It now reads "Nothing left to change": a swap missed before kickoff is not optimal.
- **Left alone.** The Saturday email still prints its game chance when a Thursday starter has already played. That line is the forecast the ledger scores, so changing it is a product call.
- **Failure modes.** Best ball leagues are not in the lineup panel, so they fall back to the football week with no score. Sleeper's Out tag can land after a player leaves a game hurt; the header then still says Out and locked, which is true of the slot but not of the cause.
- **What breaks at scale.** Pure functions over data already loaded; no fetches.
- **How we will know it works.** `evals/lineup-header-clock.test.tsx` renders every league for two readers at four clocks (dozens of failures on main). Detection: `[lineup:header-state]` opens an incident when a "nothing to change" line sits over an Out starter.
