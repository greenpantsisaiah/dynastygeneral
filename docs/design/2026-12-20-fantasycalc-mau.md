# Design note: FantasyCalc monthly-active-user alarm (issue #583)

Pillar: signup-onboarding (the daily growth report). Serves: make money without a licensing breach on every value we show.

Purpose: FantasyCalc's values are free only under 1,000 monthly active users; Isaiah's decision (#360, #369) is to move off FantasyCalc before then. Nothing counted against that line, so we would learn we crossed it afterwards. One good creator mention could add several hundred users in a week.

One source per fact:
- Active accounts: the existing activity sets (`recordActiveUser`, `readActiveDays`), 30 Central days.
- Real accounts: `isInternalAccount` over `excludedEmails`, the same filter every growth number uses.
- Limit and alarm: `FANTASYCALC_MAU_LIMIT` (1,000) and `FANTASYCALC_MAU_ALERT_AT` (500) in `src/lib/growth/fantasycalc-mau.ts`.

Honesty rules: the sets started Dec 5 (#451), so until Jan 3 the line says "counted since Dec 5 when tracking started". Unreadable sets print "not read today", never 0. Counts only: no id, email or username in the line or the alarm.

Detection: from 500, `[fantasycalc:mau]` opens an incident, once per UTC day.

Failure modes checked (evals/fantasycalc-mau.test.ts): 499 no log, 500 logs once a day, 600 team accounts add nothing, an account active on several days counts once, unreadable sets, the partial first month.
