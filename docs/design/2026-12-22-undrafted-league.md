# Design note: a league that has not drafted

Written after the code: the change started as a small data fix (#1059, #1039) and passed the size line when design QA asked for the accounts where no league has drafted.

- **Pillar and purpose.** Decision engine and every surface that prints its read (brief, game-day email, /home, league page, welcome, scout page). Parent: win the decision in front of you.
- **The user problem.** Sleeper posts a full playoff bracket for a league with no players, no matchups and no scores. We read it as a season, so its manager was told "Title still in reach" and "win and you advance" about a team that does not exist, and two alarms opened every hour.
- **Outside evidence.** None needed for the fact itself: status `pre_draft` with 12 empty rosters is what Sleeper returns. Thin spot: we do not know how many accounts have only undrafted leagues. That count grows in summer, when new leagues are created before their drafts.
- **Designed from the purpose.** With no team there is no decision, so say that once and stop. Beside leagues with teams, the league keeps its row and its reason. With no team anywhere, the brief, /home and the welcome lead with the fact and drop weeks, trades, lineups and odds. The brief still sends: who gets email is not changed here.
- **One source of truth.** `isUndraftedLeague` in `src/lib/sleeper/roster-ownership.ts` (`docs/canonical/roster.md`) decides it. `noTeamYet` and `NOT_DRAFTED` beside it own the words.
- **Failure modes.** Wrong: a renewed dynasty league is also `pre_draft`, but has full rosters, so it is not caught. Wrong: an empty roster in a league under way may be a failed read, so it is not called undrafted. Contradictory: surfaces share one helper. Not covered: a draft in progress, which has its own read.
- **What breaks at scale.** Nothing new is fetched. If Sleeper is down, a league fails to load as before and is counted as "had no read", not as undrafted.
- **How we will know it works.** `evals/undrafted-league.test.ts` renders the brief, /home, welcome and scout page on the committed real-league snapshot, with the league alone and beside 8 real ones. The `[bracket:*]` incident stays on for leagues that have drafted.
