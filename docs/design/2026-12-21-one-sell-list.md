# Design note: one sell list

- **Pillar and purpose.** `decision-engine` (one decision, computed once, the same everywhere), read by `signup-onboarding` (the welcome), `weekly-brief` and `league-page`. Parent: `win-the-decision`.
- **The user problem.** #995, Dec 21: a new manager's welcome said "Hold the core" in Dynasty Disasters (0-14, Teardown). The Tuesday brief and the league page said "Then sell Jordan Mason (27) for picks." No new information came between the two.
- **Outside evidence (OR37).** Not a change to how managers are treated. It picks one of two rules already live: the product lead named the plan's list the owner on #995.
- **Designed from the purpose.** A plan says who it sells. Build plans (Patient build, Teardown, Tank) sell past-peak players worth at least the league's cheapest pick. Contender, Win-now push and Middle sell nobody. The age curve's drop by August is a fact beside the move, never the verb. Kept: the plan read and the age drops. Replaced: the welcome and the scout card choosing a sale from the drops, and the plan card's exception that left a Patient build without its sale.
- **One source of truth.** `planSells` in `posture/plan-read.ts`, over `pastPeakSells` and `leaguePickFloor`. `noSaleReason` words the hold.
- **Failure modes.** Contradictory: the scout computes its own plan, so its category could differ from the brief's; `sellMismatches` compares them at every welcome. Unpriced picks: no floor, so no line claims a player is worth a pick. Unactionable: a hold says why and what flips it. Redraft and best ball have no plan and no sale.
- **What breaks at scale.** One more pick-price read per scout, cached with the player values and run beside the season simulation.
- **How we will know it works.** `evals/sell-list-agreement.test.ts` on the real-league snapshot, every dynasty and keeper league, five surfaces. In production `[welcome:sell-mismatch]` opens an incident.
- **Left open.** An eliminated team's line and the offseason brief still name veterans by the age drop. Public copy approved by the claims steward describes that list, so it changes in its own PR with that review.
