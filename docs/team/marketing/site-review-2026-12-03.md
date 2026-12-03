# Site review, 2026-12-03 (marketing lead, Thursday run)

Production screenshots at 1280 and 390 px of `/`, `/how-it-works` and `/pricing` (in the PR). Benchmarks: `docs/team/marketing/benchmarks.md`.

## Scores

| Check | `/` | `/pricing` | `/how-it-works` |
|---|---|---|---|
| 5-second test: what it does | Partial. The H1 is a question; the answer is in a 7-line paragraph | Fail before this PR ("Pricing lands when calibration ships" says nothing a stranger can use) | Fail: "Five years of trajectory" |
| 5-second test: for whom | Pass ("Sleeper · every league you're in", dynasty) | Pass | Partial |
| 5-second test: what to do next | Pass (username field, one button) | Pass ("Open the app") | Weak (CTA at the bottom) |
| Lighthouse mobile (perf / a11y / best practices / SEO) | 93 / 92 / 93 / 100 | 98 / 100 / 89 / 100 | not run |
| LCP / CLS / TBT (mobile) | 2.6 s / 0 / 230 ms | 2.4 s / 0 / 30 ms | not run |

## Gap list (ranked by what it costs us)

1. **`/pricing` carries retired claims.** "Pricing lands when calibration ships", "82-roster calibration cohort" (C-003 says never "calibrated"), an unqualified "engine v1 Spearman 0.421" receipt (C-005 allows only v0 0.399 with its full qualifier), "KTC-anchored trade math" (unregistered; values come from FantasyCalc), and "Alpha" while every other page says beta. Every paywall fallback lands here. FIXED in this PR, plus a CI check that walks every live marketing page for retired claim phrases.
2. **Phone fold shows no product.** At 390 px the hero is H1 + 7 lines of copy + form; the sample team tile starts below the fold. KeepTradeCut and Sleeper show the product first. Experiment EXP-M1 (flag `landing_hero_short_sub`) tests a one-line phone subhead, qualitative.
3. **`/how-it-works` describes the old product.** H1 "Five years of trajectory", "MyFantasyLeague next" (the MFL adapter is a stub), Steps 3 to 4 on retired surfaces, "screenshots below are the live app". Needs a rewrite around the team page and the emails; filed as an idea issue.
4. **Floating "What's new" and "Feedback" pills cover copy at 390 px on marketing pages** (seen on `/pricing` over the feature list). Same class as #260 on `/home`; evidence added there.
5. **Email placeholder truncates at 390 px** ("Email (for the Sunday and Tuesday e"). Nielsen 6 (recognition): the reason for the field is cut off.
6. **Accessibility 92 on `/`:** `#8A919C` 10 px mono labels on the sample tiles fail contrast; "Terms" / "Privacy" links rely on color alone.
7. **Funnel by source stops at signup.** We can count visits and signups per `utm_source`, not which sources produce a league read or an opened brief. Filed as an idea issue.
