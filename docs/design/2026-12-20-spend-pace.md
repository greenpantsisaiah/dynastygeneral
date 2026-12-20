# Design note: daily spend pace (issue #703)

Pillar: growth (the daily report). Serves: make money without spending past what Isaiah approved.

Purpose: the next overrun is seen in under a day, by the team, before it reaches Isaiah's card. In December 16 paid CI runs spent about $310 against $80 approved and the weekly ledger missed it (#595).

One source per fact:
- Approved caps and the $700 ceiling: `SPEND_CAPS` / `MONTHLY_CEILING_USD` in `src/lib/growth/spend-pace.ts`, each with the decision that approved it. The production Anthropic cap reads `ANTHROPIC_DAILY_USD_CAP`, the same number the pause enforces.
- Anthropic production month to date: `readMonthSpend()` in `budget.ts`, a month counter `recordSpend` already pays for (same `costUsd` as the daily cap). A `:since` marker makes December a partial month ("since Dec 20, when the counter started"), never a month that looks cheap.
- Pace: straight line from month to date over elapsed days (floored at one day) to month end.

Honesty rules: an item with no source prints "not read (why)", never $0, and the total names what it leaves out. Meta ads and Mako have no read yet; Anthropic CI has no key since #595, so it is listed with its $0 cap and the reason.

Detection: an item at 80% of its cap or more logs `[spend:pace]` (opens an incident), once per item per UTC day.

Not in this change: reading the Anthropic Admin API (needs an admin key, Isaiah's account), a Meta Ads spend read, and the chief of staff brief's per-item Spend section (a seat prompt, not code).

Failure modes checked (evals/spend-pace.test.ts): the $310-against-$80 fixture flags over cap and alerts once, the same day does not alert twice, an unread item prints "not read", a partial month says since when, a $0 cap alerts on any spend, week and day caps scale to the month, and the route passes a read for every approved item.
