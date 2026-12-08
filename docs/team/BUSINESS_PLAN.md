# Business plan to the 2027 rookie draft

Status: **DRAFT for Isaiah to edit**, written 2026-11-30 by the chief of staff's thread. "Now" column refreshed 2026-12-07 from the weekly funnel issue #503 and the daily report #452. Founder Pro checkout opened 2026-12-06 ($10 a month, $90 a year, 100 seats), four months ahead of the April row below, so the paid rows now have real data before their targets start. Every target below is a starting guess with its math shown. Isaiah changes any number by editing this file or replying on the PR; the first Monday brief after his edit marks the plan LOCKED. Until then seats work to these numbers and say they are draft.

Every seat reads this file at the start of every run (`docs/team/OPERATING_LOOP.md`). It is the answer to "what are we trying to do, and is it working."

## The goal

By the end of May 2027 (rookie draft season), DynastyGeneral earns more than it costs: paid revenue covers AI, hosting and the $500 monthly operating envelope, from users who found us without Isaiah personally recruiting them. That proves the three 12-month goals in `CHARTER.md` are reachable: a known customer, a channel that pays back, and claims good enough to spread.

## The calendar we are racing

| Date (2026-27) | What happens in fantasy | What it means for us |
|---|---|---|
| Now to Dec 13 | Regular season ends (weeks 13 to 14) | Last weeks of lineup and trade-deadline value; most leagues' trade deadlines already passed |
| Dec 15 to Jan 4 | Fantasy playoffs (weeks 15 to 17) | Most users get eliminated. For a dynasty user, elimination starts the selling and rebuilding season, not the off switch |
| Jan 7 to 11 | NFL week 18, then Sleeper's `season_type` leaves `regular` | Every weekly and game-day email exits on `not_regular_season` today. See the gap review |
| Jan to Feb | NFL playoffs, Super Bowl, startup drafts open | Dynasty trade market reprices; rookie class talk begins |
| Late Feb to early Mar | NFL Combine | Rookie values move; first rookie rankings content window |
| Mid March | NFL free agency | Veteran landing spots change team characterizations |
| Early April | **Billing live** (Isaiah, 2026-11-23) | Day Pass and Pro purchasable; founder price for current testers |
| Late April | NFL Draft | Rookie landing spots; the single biggest dynasty traffic spike of the year |
| May | **Rookie drafts in most dynasty leagues** | Peak need for a live draft advisor: the paid launch moment |

## Prices (decided 2026-11-23, with the open part named)

- Day Pass: $4, one-shot.
- Pro: at least $15 a month, margin pegged by the cost model. Working number for this plan: $20 a month or $180 a year. Founder price for current testers.
- The weekly email stays free (charter principle 7). Free users get a limited version; Pro gets the full one.

## Unit economics (estimates, not measured)

| Line | At $15 Pro | At $20 Pro | Source |
|---|---|---|---|
| Net of card fees (2.9% + $0.30) | $14.27 | $19.12 | Stripe list price |
| AI cost to serve one Pro user | $12 uncached, about $6 with prompt caching | same | product-steward estimate 2026-11-21; caching is PR #113, not merged |
| Margin per Pro user | $2.27 uncached, $8.27 cached | $7.12 uncached, $13.12 cached | |
| Pro users to cover a $500 month | 221 uncached, 61 cached | 71 uncached, 39 cached | |

Read: **at $15 without caching the business cannot break even at any realistic size.** Caching (#113) and the Pro price are the two biggest levers on profitability, ahead of any growth tactic. Day Pass margin is about $2.50 after fees and an assumed $1 of AI use.

## Targets by checkpoint

Definitions are fixed so the funnel feed (thread "Track the growth funnel weekly") computes one answer. Test and team accounts are excluded from every count.

| Stage | Metric | Now (week of Nov 30, from #503 and #452) | Dec 31 | Feb 28 | Apr 30 | May 31 |
|---|---|---|---|---|---|---|
| 1. Visits | Unique visitors to dynastygeneral.app per week | 371 | 250 | 300 | 1,200 | 2,500 |
| 2. Signups | New accounts with a Sleeper username, per week | 1 | 25 | 25 | 120 | 250 |
| 2. Signups | Accounts, cumulative | 14 | 120 | 300 | 700 | 1,500 |
| 2. Signups | Visit to signup rate | 0.3% (1 of 371) | 10% | 8% | 10% | 10% |
| 3. Usage | Activation: new accounts that open a team read (/home or a league page) within 7 days | unmeasured (PR #493 open) | 60% | 65% | 70% | 70% |
| 3. Usage | Weekly active accounts (one or more sessions in the week) | 1 (tracking from Dec 6) | 50 | 60 | 250 | 500 |
| 3. Usage | Week-2 return: share of a week's new accounts active again 8 to 14 days later | 0 of 1 (n too small) | 40% | 40% | 45% | 50% |
| 4. Email | Weekly brief open rate | unmeasured (Resend tracking waits on a DNS record) | 50% | 45% | 50% | 50% |
| 4. Email | Weekly brief click rate (any link to the app) | unmeasured (same DNS record) | 15% | 12% | 15% | 15% |
| 4. Email | Weeks with a brief sent to every account | weekly in season | 4 of 4 | 4 of 4 (offseason brief) | 4 of 4 | 4 of 4 |
| 5. Paid | Day Passes sold in the month | 0 (Day Pass not on sale) | 0 | 0 | 50 | 150 |
| 5. Paid | Pro subscribers (founder and full price) | 2 paying per the daily report; 0 paid, 3 trialing per the weekly report (sources disagree) | 0 | 0 | 15 | 30 |
| 5. Paid | Gross revenue in the month | $28 a month run rate per the daily report | $0 | $0 | $500 | $1,200 |
| 5. Paid | Pro as a share of weekly active accounts | none | none | none | 6% | 6% |
| Money | All-in spend in the month | see `ledger/spend.md` | at or under $500 | at or under $500 | at or under $500 | at or under $1,000 if conversion is showing |

Why these shapes: December and February are deliberately flat (the season ends, then the offseason trough); the plan bets on April and May, when dynasty traffic peaks around the NFL Draft and rookie drafts. Pro at 6% of weekly actives sits at the high end of typical freemium conversion (2% to 5%) because the users are engaged multi-league players; if February usage says otherwise, the paid targets come down, not the honesty of the plan. May gross of $1,200 with caching gives roughly $780 of margin against the $500 envelope.

## How we expect to hit them (bets, ranked by expected impact)

1. **Keep the email alive all year.** The weekly brief is the growth engine and it goes dark when the NFL regular season ends. An offseason brief (rookie class, sell windows, roster outlook per league) protects stage 4 and therefore stages 3 and 5.
2. **The league is the viral unit.** One user's league holds 9 to 13 other managers whose teams we already characterize. A shareable "here's every team in our league, characterized" page is the cheapest acquisition channel we have.
3. **Elimination is a moment, not an exit.** When a dynasty team is knocked out in December, it should get the sell-and-rebuild read that day.
4. **Rookie draft advisor as the paid launch.** Live draft help is the clearest pay-for moment (Day Pass at a cap hit in the live draft).
5. **Creators and multi-league players** (the ICP hypothesis) via `growth-partnerships`, starting in the offseason when content is scarce.
6. **Paid ads only after the readiness sign-off** (marketer plus product lead) and inside the charter's stop rules.

## Who owns which number

Per-seat metric ownership lives in `docs/team/FUNNEL.md` ("Seat ownership"); the weekly actuals are posted to the `Growth funnel (weekly)` issue (label `funnel`) every Monday at 3 PM CT. This plan sets the targets; FUNNEL.md and that issue show the owner and the actual for each row.

## What would make us change this plan

- Activation under 40% for two straight weeks: the first-run read is the problem; pause traffic work and fix it.
- Week-2 return under 25%: users do not come back; the email and the "since you left" read take priority over acquisition.
- Caching still unmerged on March 1: price Pro at $20 minimum or delay billing.
- FantasyCalc commercial terms not settled by March 15: billing cannot launch (charter principle 8).
- Any kill criterion in `CHARTER.md`.
