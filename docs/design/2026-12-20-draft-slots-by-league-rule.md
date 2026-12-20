# Design note: project rookie-draft slots by the league's own order

Issue #786.

Purpose: a dynasty manager holding another team's 1st decides whether to sell, hold or tank by where that pick lands. Dynasty Disasters orders its rookie draft by max points, not record. The plan card said Mt. St. Henry's 1st lands 1.02 to 1.04 by record when it lands 1.05, which is wrong in the direction of the decision.

Facts and their one source:
- The league's rule: `loadDraftOrderRule` (players/draft-order-rule.ts), which already replays the prior season against the rookie draft that followed. `draftOrderRuleFor(league)` caches it 6 hours and skips the fetch for redraft leagues and leagues with no prior season. `buildStrategySnapshot` stores it on `snap.draft_order`.
- Max points: Sleeper `ppts` + `ppts_decimal` on each roster, `RosterSnapshot.max_points`.
- The order: `projectedDraftSlots(rosters, basis)`. The basis is `draftSlotBasisFor(snap)`: max points only when the detected rule is max points and every roster has the number, otherwise record, today's behavior.
- The label: `slotBasisWords`, "by max points so far" or "by current standings" ("by final ..." in the offseason).

Every consumer reads the basis: the plan read and card, the weekly and offseason brief, the scout offseason card, the welcome email and Coach `holds_your_picks`. No surface sorts rosters on its own.

Not in scope: playoff-finish, toilet-bowl and lottery orders. They are detected but still projected by record, with the record label, until a projection exists for them.

Failure modes checked on the real-league snapshot plus the draft-order history fixture: Dynasty Disasters (max points, 1.05, labelled), every other league unchanged on the record basis, plan card, scout and Coach agreeing on the slot, the offseason brief's final wording, and a roster missing max points falling back to record.

Side effect, intended: the replay now serves the prior seasons from the history fixture as production does, so Dynasty Disasters reads Teardown (Isaiah won it in 2024), matching the live site.
