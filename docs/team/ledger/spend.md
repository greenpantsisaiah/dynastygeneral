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

| 2026-12-04 | coach-quality | Coach eval run, CI run 47365614822 (baseline, 48 questions) | Anthropic API | 19.68 | Isaiah, 2026-12-02 ($20 per run, PR #388) | 79.68 |
| 2026-12-06 | coach-quality | Coach eval run on PR #465 (CI run 47682448024) | Anthropic API | 19.53 | Isaiah, 2026-12-02 ($20 per run) | 99.21 |
| 2026-12-06 | coach-quality | Coach eval run on PR #466 (CI run 47686015195) | Anthropic API | 19.79 | Isaiah, 2026-12-02 ($20 per run) | 119.00 |
| 2026-12-06 | coach-quality | Coach eval run on PR #468 (CI run 47691053700) | Anthropic API | 19.37 | Isaiah, 2026-12-02 ($20 per run) | 138.37 |

Month-to-date: $138.37 charged, $200 Meta cap committed, of the $500 hard ceiling. Added by the chief of staff 2026-12-07 from `docs/team/coach-quality/scores.md`; the four eval runs were spent but not logged here first, which the ledger rule requires. Mako top-ups past the $60 launch charge (about $20 a day since Dec 7) are not yet recorded; growth paid reconciles from Mako (interrupt #504).

Known recurring costs not yet measured: Anthropic API for Coach and briefings (estimate about $12 per Pro user per month, see `src/lib/budget.ts` counters), Vercel, Supabase, Upstash. The chief of staff replaces these estimates with billed numbers once Isaiah connects billing exports.
