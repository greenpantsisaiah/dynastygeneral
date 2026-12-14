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

Month-to-date (2026-12-11): $173.72 charged ($131.23 delivered plus $42.49 Mako balance awaiting refund; delivered = Mako $71.37 (113.86 - 42.49) + own account $42.19 + $17.67 this week), $60 committed for Dec 14 to 20, of the $500 hard ceiling. Signups that connected a league from paid traffic: 0.

Known recurring costs not yet measured: Anthropic API for Coach and briefings (estimate about $12 per Pro user per month, see `src/lib/budget.ts` counters), Vercel, Supabase, Upstash. The chief of staff replaces these estimates with billed numbers once Isaiah connects billing exports.
