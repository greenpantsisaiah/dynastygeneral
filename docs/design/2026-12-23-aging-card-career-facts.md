# Design note: aging cards print a whole career and a real finish (#1117)

- **Pillar and purpose.** decision-engine: win the decision in front of you. The aging card helps a manager decide whether to hold or sell a veteran. Two of its rows are career facts he can look up, so they must be right.
- **The user problem.** QA on the live league pages, 2026-12-23. 12 Man.: "1348 career carries (moderate mileage)" for Saquon Barkley, who had 1,826. Europa: "WR41 last season, WR43 the season before" for Davante Adams, who finished WR9 and WR11.
- **Designed from the purpose.** A total called "career" covers the career. A finish among receivers ranks receivers.
  - Carries: Sleeper's season stats from 2020 on, plus one committed file of earlier seasons from nflverse. Those seasons are over, so the file cannot go stale and costs no extra fetch.
  - Finish: Sleeper's stats feed carries 32 team-total rows ("TEAM_ARI"). They are dropped where the feed is read, so no other reader can count them.
- **One source of truth.** `getCareerUsage` and `getSeasonStats` in `src/lib/players/season-stats.ts`. The card, Coach and the replay all read them.
- **Failure modes.** If any season cannot be read, there is no career total and the row says so; it logs `[career-usage]`. Before, a failed season silently made the total smaller. A player who last had a roster spot before 2020 is not in the file; he has no card either.
- **What breaks at scale.** Nothing new: the same six cached season reads today, one more each year.
- **How we will know it works.** `evals/aging-card-facts.test.ts` builds the card for every veteran on every roster in the snapshot and fails if a career total or a WR1 label disagrees with the record.
