# Site review, 2026-12-10 (marketing lead, Thursday run)

Production screenshots at 1280 and 390 px of `/` (default and message-test arms A and D), `/how-it-works` and `/pricing`. Benchmarks: `docs/team/marketing/benchmarks.md`. Since last review (2026-12-03): EXP-M1 shipped the one-line phone subhead, the founder-story page (arm D, #575) merged, and EXP-M2 went live about 19:00 UTC today (#589).

## The business number first

Daily growth report (issue #452, Wed Dec 9), 7 days: **959 homepage visits, 18 form starts (1.9%), 9 submits, 0 new real accounts** (4 ok results were team or test accounts, 4 were existing emails). By campaign since Dec 2:

| Campaign | Visits | Form starts | Start rate |
|---|---|---|---|
| no tag | 715 | 10 | 1.4% |
| launch-test-2 (Meta) | 262 | 2 | 0.8% |
| t3 | 52 | 0 | 0% |
| launch-test-1 | 32 | 6 | 19% |
| msg-test-1 | 25 | 0 | 0% (went live today) |

The leak is the hero: 98 of 100 visitors never touch the form. Paid traffic starts it at half the organic rate. That is exactly what EXP-M2 (four headlines, quantitative) measures, so this week's site fix does not touch the hero and confound it.

## Scores

| Check | `/` (default) | `/how-it-works` (before) | `/pricing` |
|---|---|---|---|
| 5-second test: what it does | Pass at 390 since EXP-M1 ("Advice on picks, trades and lineups for every Sleeper league you're in") | Fail: "One engine. One decision per pick. Five years of trajectory." | Pass |
| for whom | Pass (Sleeper, every league) | Partial | Pass |
| what to do next | Pass (username field first, button above the fold at 390) | Weak: the only button is at the bottom and goes to /connect, not the form | Pass |
| Lighthouse mobile (perf / a11y / BP / SEO) | 93 / 92 / 93 / 100 | 91 / 100 / 93 / 100 | not rerun (98 / 100 / 89 / 100 last week, page unchanged) |
| LCP / CLS / TBT | 2.6 s / 0 / 220 ms | 2.1 s / 0 / 340 ms | |

Best practices 93 includes the Google Tag Manager request this test container cannot reach; not a site fault.

## Gap list (ranked by cost to us)

1. **`/how-it-works` describes a product we no longer ship** (issue #379, open since Dec 3; the product lead asked for the MyFantasyLeague lines to go the same week and they did not). It is the first link under the signup form at 390 px. It promised "MyFantasyLeague next" three times, walked through the Decision Quadrant and Live Strategy Board (both retired), said "RB cliff at 27" (the engine curve is smooth and C-053 says RBs drop from 28 to 29), and claimed the screenshots were the live app. Every sentence is a site-to-product mismatch, and a visitor who clicks to learn more meets the wrong product. **FIXED in this run's PR**: page rebuilt from approved register rows only, with the homepage's real sample components; retired phrases added as R-013 and blocked by CI.
2. **Hero converts 1.9% to a form start, 0.8% on paid.** Owned by EXP-M2 (live today). Read it in the daily report; do not touch the hero copy until it reads.
3. **Two fields before any payoff.** Monarch (benchmark) asks for one identifier and shows your data; we ask for username and email together before showing anything. Isaiah approved bet 2 (username-first form) on 2026-12-08; nobody has built it. Registered as EXP-M3 and filed for engineering.
4. **Accessibility 92 on `/`:** the game-day and trade samples use the email palette (`#8A919C` on white, 3.17:1). Changing it would make the sample stop matching the real email, so the fix belongs in the email palette itself (QUALITY_BAR contrast). Terms / Privacy / no-email links relied on color alone: FIXED in this PR (underlined).
5. **Floating "What's new" and "Feedback" pills cover body text at 390 px** on every marketing page (seen on the new /how-it-works step 1). Same class as #260, still open.
6. **Funnel by source stops at the form.** League connected and first brief opened per source are still not counted; folded into #365 on Dec 4, which has not been built. Commented on #365 with this week's numbers.

## Benchmarks

- **sleeper.com:** our phone fold now has one action and a real product sample below it. Still short: Sleeper shows the product in the first screen; we show it after scrolling.
- **keeptradecut.com:** KTC shows values with no signup. Our "Look up your leagues without one" link does the same but is a small text link in grey legal copy.
- **fantasypros.com premium:** /pricing reads clearly in one screen. No gap this week.
- **monarchmoney.com:** one identifier in, personal read out. We ask two fields first (gap 3).
