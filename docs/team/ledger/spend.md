# Spend ledger

Every dollar committed or spent, recorded BEFORE it is spent. Ceilings live in `docs/team/CHARTER.md` (Money). Agents check the month-to-date total here before any spend.

## 2026-11

| Date | Role | Item | Channel | Amount (USD) | Approved by | Running total |
|---|---|---|---|---|---|---|
| 2026-11-26 | growth | Budget approved, not spent: 2-week traffic tests GROW-T4 Reddit Ads ($100) + GROW-T5 Meta via Mako ($100), $75 stop rule each | Reddit, Meta | 0 (200 committed) | Isaiah, decision card in thread "Start driving traffic" | 0 |

Month-to-date: $0 spent, $200 committed, of the $500 hard ceiling.

## 2026-12

| Date | Role | Item | Channel | Amount (USD) | Approved by | Running total |
|---|---|---|---|---|---|---|
| 2026-12-04 | growth-paid | Weekly check: no ad running. Mako lists 0 managed campaigns; the GROW-T5 draft ($200 on Mako managed ads, Mastercard on file) is not launched. The 2026-11-26 $200 commitment now funds GROW-T5 alone; GROW-T4 Reddit is deferred | Meta via Mako | 0 (200 committed) | Isaiah, 2026-11-26 decision card; launch needs his go after the launch gate | 0 |
| 2026-12-04 | growth-paid | GROW-T5 launched: Mako managed campaign launch-test-1 (Meta, US 21+, $20/day incl. 20% Mako fee, 3 ads from approved claims C-007/C-018/C-020). Mako charged $60 at launch (3 days); tops up toward the $200 cap. Stop rule: pause at $75 with zero signups, or cost per signup over $25 after $100 | Meta via Mako | 60 (200 committed) | Isaiah, decision card 2026-12-04 4:38 PM CT ("Go: $200 on Meta, Reddit on hold"); he tapped Launch in Mako | 60 |
| 2026-12-07 | growth-paid | launch-test-1 paused by Isaiah (warm-up page ate ~86% of clicks). Mako's total charge reached $113.86; about $71 delivered; $42.49 unspent balance comes back on stop (refund via hello@trymako.ai, still open) | Meta via Mako | 53.86 (top-ups after the first 60) | Isaiah, same 2026-12-04 card | 113.86 |
| 2026-12-07 | growth-paid | launch-test-2 on Isaiah's own Meta ad account (act_2970177896678918), $20/day, direct links. Paused Dec 9 by Isaiah | Meta (own account) | 42.19 | Isaiah, decision card 2026-12-07 ("Your own Meta ad account"); he launched it | 156.05 |
| 2026-12-10 | growth-paid | EXP-M2 msg-test-1 (bet 1, $60 a week cap, plan approved 2026-12-08). Week stop hit 2026-12-11 07:09 CT and the ad set was paused | Meta (own account) | 17.67 | Isaiah, plan approval 2026-12-08 | 173.72 |
| 2026-12-11 | growth-paid | Committed, not spent: Dec 14 to 20 at $60 (about $30 headline test, about $30 scout ad to /my-league) | Meta (own account) | 0 (60 committed) | Isaiah, decision card 2026-12-10 9:23 PM CT | 173.72 |
| 2026-12-14 | chief-of-staff | Correction, recorded late: Anthropic API, `coach-eval` workflow in CI, 16 paid runs Dec 4 to 11 (14 PR-label runs, 1 Monday, 1 manual), against about $80 a month approved. Found by Isaiah on his card (7 auto-recharges of about $43). Key removed from CI Dec 11; scoring now runs on the Max plan at $0 (#595) | Anthropic API | 310 (estimate from PR #595; card total about 301) | Isaiah approved $20 a run on 2026-12-02 (PR #388); the overrun was not approved | 483.72 |

| 2026-12-18 | growth-paid | scout-test-1 (Meta, /my-league, broad US 21+) ran Dec 11 (5 min) and Dec 14 to 15, paused Dec 15 08:02 CT after Isaiah confirmed Meta has no fantasy interest. Meta lifetime on the own account is now $85.19 | Meta (own account) | 25.33 | Isaiah, decision card 2026-12-11 1:19 PM CT (Dec 14 to 20 $60 to the scout ad) | 509.05 |
| 2026-12-18 | growth-paid | Committed, not spent: offseason-1 (3 ads, /offseason) at $60 a week from Mon Dec 21, scheduled start 8 AM CT. Recommendation on the decision card: do not start it on the same broad Meta audience (see EXP-G6 result) | Meta (own account) | 0 (60 committed) | Isaiah, decision card 2026-12-14 4:49 PM CT | 509.05 |
| 2026-12-21 | chief-of-staff | Correction, recorded late: scout-test-1 restarted after its Dec 15 pause and reached $87.94 for the Dec 14 to 20 week (ads thread, Dec 20; evaluator #1007), against the $60 weekly cap and past the $75 stop rule, 0 accounts. The Dec 18 row counted $25.33 | Meta (own account) | 62.61 | Isaiah, decision card 2026-12-11 ($60); the $27.94 over cap was not approved | 571.66 |

Month-to-date (2026-12-21): about $571.66 charged ($261.66 ads: Mako $113.86 of which $42.49 is a refund still owed, own Meta account $147.80; about $310 Anthropic API for CI evals) against the $700 monthly cap. Production Anthropic $1.21 since Dec 20 (daily report). Not counted: the Google search ad `dg_search_t1`, owner and spend unknown (#1023). Committed: up to $60 for offseason-1 Dec 21 to 27, which the brief recommends holding (#825).

Month-to-date (2026-12-18): about $509.05 charged ($199.05 ads: Mako $113.86 of which $42.49 is a refund still owed, own Meta account $85.19; about $310 Anthropic API for CI evals) against the $700 monthly cap Isaiah set on 2026-12-14. Dec 14 to 20 scout ad: $25.33 of $60 spent, rest unspent. $60 committed for Dec 21 to 27. Signups that connected a league from Meta traffic: 0 in December.

Month-to-date (2026-12-14): about $483.72 charged ($173.72 ads, of which $42.49 is a Mako refund still owed; about $310 Anthropic API for CI evals), $60 committed for the Dec 14 to 20 scout ad, against the $500 hard ceiling. Full commitment would reach about $543.72 (about $501.23 if Mako refunds). Interrupt #702 asks Isaiah to cap the scout ad at $16; daily watch missing (#703). Signups that connected a league from paid traffic: 0.

Known recurring costs not yet measured: Anthropic API for Coach and briefings (estimate about $12 per Pro user per month, see `src/lib/budget.ts` counters), Vercel, Supabase, Upstash. The chief of staff replaces these estimates with billed numbers once Isaiah connects billing exports.
