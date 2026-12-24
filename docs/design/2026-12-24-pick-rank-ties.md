# Design note: a tie in future picks never decides a plan

- **Pillar and purpose.** Decision engine, read by the league page, /home, the welcome email, the brief and Coach; serves Win the decision in front of you.
- **The user problem.** #1131, Finders Keepers: nobody had traded a future pick, so all 12 teams held the same picks, but the page ranked them 1st to 12th in Sleeper's roster order. That order told one team Tank and another Patient build. In the Dec 12 capture 24 of 58 teams are tied with another, and 12 change plan with this fix.
- **Outside evidence.** Thin. This is a correctness fix, not a view of how managers should play. The choice that is a view (what a plan reads when picks cannot decide) is Isaiah's, on a decision card, Dec 24.
- **Designed from the purpose.** A plan should rest on a real difference between teams. Teams level in picks share a rank. If every rank in the tie reads the same plan, it stands. If not, roster value decides alone: top 3 reads Contender (no surplus to spend), the rest reads Middle. Kept: the thresholds and the season overrides.
- **One source of truth.** `sharedRank` and `postureFromRanks` (rules.ts), `pickRankWords` (plan.ts).
- **Failure modes.** A last-place team level in picks now reads Middle, so it no longer gets Tank's list of older players to sell. That is the cost of the rule. Unactionable is the risk to watch.
- **What breaks at scale.** Nothing new is fetched; at most one rule read per rank in the tie.
- **How we will know it works.** `evals/pick-rank-ties.test.ts` reads every team in five real leagues with the roster list as sent and reversed. Any difference fails.
