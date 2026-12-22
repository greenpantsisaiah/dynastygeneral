# Design note: a played round reads from its scores when Sleeper's bracket is blank (#1029)

- **Pillar and purpose.** weekly-brief, read with home, league-page, coach-chat and the engine. Parent: win the decision in front of you.
- **The user problem.** Tue Dec 22, 2:31 AM CT: week 15 was final and the NFL week had moved to 16, but Sleeper had posted no round-1 result in any of our 8 leagues. The 7 AM brief called a beaten team alive, said 777. had 8 teams left (4 were), and missed one of two live title runs in its headline.
- **Cause.** Eight places read Sleeper's bracket and took a blank result as "not played". The season's scores stopped at the regular season, so nothing could notice that the round was over.
- **Outside evidence (OR37).** Taken as convention, not measured: every bracket product shows the winner when the game ends, not when the next round is seeded.
- **One source of truth.** `loadLiveBrackets` is the one read of this season's bracket. It fills only what Sleeper left blank, from the same scores the results column prints, and a posted result always wins. A reseeding league uses `reseedRound`, the function the title simulator uses, so the odds and the named opponent agree.
- **Never guessed.** A tie stays open (Sleeper's tie-break is not in the API) and so does a two-week round halfway through. The losers bracket is not settled: in a toilet bowl the lower score moves on, and the API does not say which kind a league runs. Those teams read "Consolation game this week" with no opponent.
- **Also changed.** `fetchSeasonMatchups` includes the playoff weeks through the current one, so "last 4 weeks" reads include week 15. The simulator still reads regular-season weeks for team strength.
- **Failure modes.** A later stat correction can flip a close game; the next read follows the corrected score, and Sleeper's own result replaces ours once posted.
- **What breaks at scale.** One to three more week reads per league, cached 60 seconds, in the playoffs only.
- **How we will know it works.** `evals/blank-bracket.test.ts` checks every roster in 8 leagues and renders the brief with the bracket filled, blank, and blank with the week not moved. It fails if a surface reads the bracket directly. Detection: `[bracket:from-scores]` warns each time the scores fill a gap; `[bracket:unsettled]` opens an incident when they cannot.
