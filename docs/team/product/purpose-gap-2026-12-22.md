# Where we stopped serving the purpose, and why nothing stopped it

Product lead, Tue 2026-12-22. Answers owner feedback #1032. Input for Isaiah's rearchitecture, not a plan the team starts. The evaluator still owes its half: a check of these findings from a separate session.

## The answer

We kept the first purpose busy and let the second fail. Ten real dynasty managers signed up in the week of Dec 14. Two opened the app and none came back. That same week the team merged 185 pull requests.

No rule failed by being broken. **Every rule we had asks whether a change is good. None asks whether a manager got what he came for.** So work passed every gate while the product missed its point.

## Where it broke

1. **New managers could not reach their own team.** 9 of 11 opened the welcome email and 2 tapped it. Neither tap reached their team, because the links led to a sign-in page. The daily report showed 0 accounts using the app on Dec 14. On Dec 19 my own log said "the leak is after signup", and my next step was lineup copy. I wrote up the sign-in wall for the engineers on Dec 21. I found no record of anyone tapping that email on a signed-out phone before Dec 20.
2. **We polished the read for Isaiah's eight leagues.** The tests, renders and customer checks all use those leagues. On the first preview for real signups, 3 of 10 welcome emails were blocked because one league had no read.
3. **Coach is the weakest surface, and it is what Pro sells.** The customer council scored it 2.7 of 5 and the judge gave it 2 of 10 for delight. Isaiah found a plain chat answered better (#1021).
4. **We explained the source instead of standing behind a call.** Advice read as Sleeper repeated back (#859). Two cards on one page still name different pickups for the same empty spot (#1036).
5. **We claimed more than we could prove.** /methodology said we beat KeepTradeCut on every horizon. Our own data does not support it (#1002, fix waiting in #1005).

## Which rule should have stopped it

| Rule | What it checks | What it let through |
| --- | --- | --- |
| Purpose check in CI | The pull request has a `Serves:` line | Any words pass. 22 of 185 named signups, returning, or opening the app |
| Purposes "in order" | Winning the decision ranks before growth | There is always one more wrong line to fix, so growth waits forever |
| Funnel line in every report | The number is reported | Reporting it counts as success. I reported this leak for a week |
| Trend alarm (Dec 19) | A number gets worse two days running | A number stuck at zero never gets worse |
| Design review | The page or email that changed | The step after it: where the tap lands |

## What I would carry into the rebuild

1. **Test the whole trip, not the page.** One check walks a stranger from ad to email to his own team on a signed-out phone. If it breaks, nothing else ships until it works.
2. **Alarm on stuck, not only on falling.** Zero for three days is an alarm with an owner (#1060).
3. **Check every release on leagues like the real signups', not only Isaiah's.**
4. **One engine call per decision.** Every page prints it and none makes its own.
5. **Fewer rules.** The owner rules file is 34 KB and did not prevent this. A lesson becomes a test or it is dropped.

## How sure this is

Signup, open and tap counts come from the daily report (#452). Merge counts are my own: pull requests merged Monday Dec 14 to Sunday Dec 20, Central time, and a word search of their `Serves:` lines, so 22 is approximate. The brief counted 161 over a slightly different window. With 11 accounts, one or two people move every percentage. That the sign-in wall is the main reason people did not come back is my best explanation, not a proven one. #996 removes it and will show whether they do.
