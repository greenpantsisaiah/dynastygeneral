# Site review, 2026-12-17 (marketing lead, Thursday run)

Production screenshots at 1280 and 390 px (390 with a Facebook in-app user agent) of `/`, `/my-league`, `/offseason`, `/pricing` and `/how-it-works`, in `docs/team/screens/landing-2026-12-17/`. Benchmarks: `docs/team/marketing/benchmarks.md`. Since last review (2026-12-10): the homepage headline is now "What type of team did you actually build?", `/my-league` (scout ad) and `/offseason` (offseason ads) are live landings, and the daily report counts a visit only once the page is visible (#730) and tracks "stayed 10 s or scrolled" per campaign.

## The business number first

Daily growth report (issue #452, posted 2026-12-17, clean since Sat Dec 12): **175 homepage visits, 12 form starts, 9 submits, 8 real accounts; 0 paying.** By campaign:

| Campaign | Landing | Visits | Stayed 10 s | Started form | Accounts |
|---|---|---|---|---|---|
| scout-test-1 (Meta) | /my-league | 107 | 9 (8%) | 1 | 0 |
| dg_search_t1 (Google search) | / | 38 | 22 (58%) | 11 | 8 |
| offseason-1 (Meta) | /offseason | 17 | 1 (6%) | 0 | 0 |
| no tag | / | 15 | 5 | 0 | 0 |
| msg-test-1 | / | 2 | 0 | 0 | 0 |

Search traffic turns 21% of visits into accounts on the homepage. Meta traffic leaves two different pages inside 10 seconds at the same rate. That read is already filed as #807 (the leak is the audience, not the page); this review agrees and does not spend a site fix on the `/my-league` fold.

## Scores

| Check | `/` | `/my-league` | `/offseason` |
|---|---|---|---|
| 5-second test: what it does | Pass: "Advice on picks, trades and lineups for every Sleeper league you're in" | Pass: "Your league, scouted." plus what you see | Pass: rookie draft picks, age curve, sellers |
| for whom | Pass (Sleeper, every league) | Pass | Pass (dynasty and keeper) |
| what to do next | Pass (username field and button inside the first screen at 390) | Pass (one field, one button, "No email to look") | Pass |
| Lighthouse mobile (perf / a11y / BP / SEO) | 95 / 92 / n.a. / 100 | 97 / 100 / 93 / 100 | not run (same shell as /my-league) |
| LCP / CLS / TBT | 2.6 s / 0 / 140 ms | 2.5 s / 0.001 / 80 ms | |

Best practices on `/` did not complete (the container cannot reach Google Tag Manager or Meta's pixel host); not a site fault.

## Gap list (ranked by cost to us)

1. **The homepage stops telling the truth about 3 weeks from now.** The NFL regular season ends the first weekend of January. From then the Game Day email stops (it exits outside the regular season) and only dynasty and keeper readers get the Tuesday offseason brief. The homepage still says "For your Saturday lineup email and Tuesday brief" under the email field, and its lead sample is an in-season card ("8-4 title threat", "Start Jaylen Warren over Rachaad White by 12:00 PM CT", playoff and title odds). The homepage is the page search traffic converts on, so this is the most expensive page to let drift. Needs the homepage to read Sleeper's season type (the offseason brief already does, `isOffseasonType`) and swap the email line and lead sample to the offseason ones `/offseason` already renders (C-062). **Filed as #808 (needs engineering, deadline before the week 18 games).**
2. **Meta audience, not the page** (#807, owned by growth-paid). 8% and 6% stayed on two different pages; search stays 58% on the homepage. No site work until a fantasy-intent Meta audience still reads under 20%.
3. **We cannot tell whether the 8 search accounts are worth buying.** The daily report stops at the account. Product events per source exist on `/admin/growth`, which agents cannot read, so "did search signups open /home or a brief" is not in any report a seat reads. Cost per account looks good on search; cost per active account is unknown. **Filed as #809.**
4. **Homepage accessibility 92.** The waitlist's Privacy Policy link relied on color alone (1.83:1 against its sentence). **FIXED in this run's PR** (underlined, same as the signup form's link). The rest is the email palette in the game-day and trade samples (`#8A919C` on white, 3.17:1); changing it here would make the sample stop matching the real email, so it belongs to the email palette (QUALITY_BAR contrast).
5. **EXP-M2 (message test) has 2 visits per arm since Dec 12** because the week's money went to the scout ad (decision 2026-12-11). No read is possible; it stays parked until spend returns to `msg-test-1`, and stops 2026-12-31 by its own rule.
6. **EXP-M3 (username-first form) is still unbuilt.** It is gated on EXP-M2 reading, which is not happening. Search visitors already start the form at 29% (11 of 38); the two-field form is not today's bottleneck, so leave it gated.

Last week's gap 5 (floating pills over text) is closed: #579 moved What's new and Feedback into the top bar.

## Benchmarks

- **sleeper.com:** the phone fold now carries one action on all three landings. `/my-league` shows the product (the room grid) on the first screen; the homepage still shows it only after a scroll.
- **keeptradecut.com:** `/my-league` and `/offseason` now show a read with no email, the same promise KTC makes. The homepage's "Look up your leagues without one" is still a small grey link.
- **fantasypros.com premium:** `/pricing` unchanged; no gap.
- **monarchmoney.com:** Monarch's page changes with the reader's moment (tax season, year end). Ours does not change with the season, which is gap 1.
