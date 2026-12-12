# Decisions log

Isaiah's decisions, newest first, with where he made them. Agents read this before acting on anything that touches a past decision.

| Date | Decision | Where | Recorded by |
|---|---|---|---|
| 2026-12-07 | Email open and click tracking: "the answer is yes. We need to have data" (privacy line and tracking, PR #464). Closes #473. DNS record still owed (#509) | Project chat 14:14 UTC, quoted in PR #464 | Chief of staff, 2026-12-07 brief |
| 2026-12-07 | Remove the WIP cap: "This is not yet a performing and money-making product and I need it to move fast." Every quality gate stays (PR #486) | Quoted in `docs/team/CHANNELS.md` | Chief of staff, 2026-12-07 brief |
| 2026-12-07 | Tuesday brief layout from his review of the Dec 8 preview: week recap and rival shifts first, plans last, hindsight and Checked waivers removed, map link opens the map (PR #322) | Project thread, quoted in PR #322 | Chief of staff, 2026-12-07 brief |
| 2026-12-06 | Founder Pro go-live "go" (01:25 UTC) and "ship now" freeze waiver (01:27 UTC); flag on, checkout open (PR #435). Covers the live Stripe prices asked in #427 (closed) | Project thread, quoted in the reviewer's merge note on #435 | Chief of staff, 2026-12-07 brief |
| 2026-12-05 | Approved Game Day design option A (`docs/design/approved/2026-12-05-game-day-option-a.html`); shipped output must match it (PRs #453, #454) | Project thread, quoted in PR #454 | Chief of staff, 2026-12-07 brief |
| 2026-12-04 | Meta test: "Go: $200 on Meta, Reddit on hold"; he tapped Launch in Mako | Decision card 4:38 PM CT, recorded in `ledger/spend.md` | Chief of staff, 2026-12-07 brief |
| 2026-12-04 | Four creator pitches approved as written ("I'm good with all those"), to send after checkout opens; he sends them himself (#404 to #407) | Project thread 4:37 PM CT, recorded on #404 | Chief of staff, 2026-12-07 brief |
| 2026-12-03 | Track activation and week-2 return with first-party events: "Track events. Oh my gosh, of course." (#101, spec #365); merged migrations apply automatically (#350) | Project thread, recorded on #101 | Chief of staff, 2026-12-07 brief |
| 2026-12-03 | Approved the new /privacy text that lists every record we keep: "I approve all of this... act, and ship it" (PR #359). Closes #364 and #170 | Project thread 13:09 and 13:17 UTC, quoted in PR #359 | Chief of staff, 2026-12-07 brief |
| 2026-12-02 | Founder Pro offer: $10 a month, $90 a year, 100 seats | Decision card, cited in claims C-028 and `src/lib/billing/founder-pro.ts` | Chief of staff, 2026-12-07 brief |
| 2026-12-02 | Coach scoring in CI at up to $20 a run (PR #388). Closes #96 | Quoted in PR #388 | Chief of staff, 2026-12-07 brief |
| 2026-12-01 | Auto-send unless he holds it, for brief, game day and welcome (PR #295). UNCONFIRMED: quoted by the PR author only; #303 asks him to confirm | PR #295 body | Chief of staff, 2026-12-07 brief |
| 2026-12-03 | FantasyCalc and checkout (#360): open Founder Pro checkout Dec 7 under FantasyCalc's free tier (terms effective 2026-10-10: free under 1,000 monthly active users with a linked credit on every value page and email). Move the value prior off FantasyCalc before 1,000 MAU; Dynasty Dealer (free for commercial use) is the named swap. Credit shipped in PR #369 | Decision card, thread "Remove FantasyCalc legal risk before checkout", 13:21 UTC | FantasyCalc thread |
| 2026-11-29 | Approved PR #234 (signup funnel, privacy page bullet, migration 0020) and PR #235 (sign-in email): "Approved" | Project traffic thread, 18:04 UTC, quoted in the reviewer's post-merge note on #234 | Chief of staff, 2026-11-30 brief |
| 2026-11-26 | Approved $200 of traffic tests (GROW-T4 Reddit Ads $100, GROW-T5 Meta via Mako $100, $75 stop rule each); not spent | Thread "Start driving traffic", recorded in `ledger/spend.md` | Chief of staff, 2026-11-30 brief |
| 2026-11-23 | Billing live in early April; Day Pass $4; Pro at least $15 a month | Recorded in `BUSINESS_PLAN.md` ("Isaiah, 2026-11-23") | Chief of staff, 2026-11-30 brief |
| 2026-11-21 | Adopted the agent team charter: ten roles, $500 monthly ceiling, permission ladder, agents merge to production through the reviewer gate | Charter doc | Chief of staff setup |

## Open decisions awaiting Isaiah (as of brief 2026-11-23)

No comments from Isaiah on #93, #96, #101, or #108 by 2026-11-23 evening, so no new decisions recorded. Open: #93 (migration 0019), #96 (Coach eval API key, $20 per run), #101 (activation and return events), #108 (`/vs-fantasypros`), PR #89 vs #95 (test-set schema), routine network allowlist and `main` branch protection. See `docs/team/briefs/2026-11-23.md`.

## Open decisions awaiting Isaiah (as of brief 2026-11-30)

No comment from Isaiah on the 2026-11-23 brief (#111) or on #93, #96, #101, #108. #236 and #242 are closed as answered by his Nov 29 approval. PR #89 was closed as stale by the reviewer, which settles last week's decision 5 in favor of #95's schema. Open: weekly brief desk18 approval for the Dec 1 send, `HEALTH_TOKEN` (#169), #93, #101, #96, branch protection plus a reviewer-verdict check (#284), confirm migration 0020 and `RESEND_API_KEY` (#286), PR #246, the DRAFT business plan. See `docs/team/briefs/2026-11-30.md`.

## Open decisions awaiting Isaiah (as of brief 2026-12-07)

No human comment on brief #288 or any decision issue on GitHub this week; every decision above was made in project threads and quoted by the PR that acted on it. Closed as answered: #96, #364, #427, #473, #170, #304. Open: #504 (Meta stop rule, interrupt), #509 (tracking DNS record), #498 (December calibration), #93 (prediction ledger, 15 days), #303 (confirm auto-send), #404 to #407 (send pitches), business plan lock, PR #246 (close as superseded), #108 (default noindex). See `docs/team/briefs/2026-12-07.md`.
