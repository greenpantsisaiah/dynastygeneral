# Seat rubrics

Status: DRAFT, 2026-11-28. Awaiting Isaiah's one-time lock. Until a seat's rubric is marked LOCKED, the evaluator reports its scores flagged as draft.

## How these work

- One rubric per seat. The `evaluator` grades every seat weekly in a clean session, from artifacts only (PRs, renders, issues, the live site, metric queries), never from a seat's own summary.
- Every line traces to one of Isaiah's principles or to a named professional standard. A line with neither is cut.
- Hard metrics first. Judged lines only where no metric exists, and each judged score quotes its evidence.
- Judged lines score 0, 1 or 2: 0 = falls short with evidence, 1 = meets it, 2 = would impress a senior practitioner in that field (the evidence must say why).
- Isaiah locks each rubric once. Later changes come only from his edits or the monthly calibration (he blind-grades 10 items; every disagreement becomes a written rule here; under 8 of 10 agreement drops that seat's judged score from the brief until fixed).

## Isaiah's principles (the codes used below)

Core principles (2026-11-27, rank above feature work):
- **C1** Characterize my teams (win-now, RB-heavy 2028 contender).
- **C2** Ground in solid statistical theory and foundational football research, shown as competing perspectives, not one answer.
- **C3** Make it fun: trades, top rival, how far behind I am.

Team principles (2026-11-28):
- **T1** Exemplary agentic development a Silicon Valley AI-stack builder would respect.
- **T2** Best-of-field PM, UX, engineering, QA and behavioral design acting as a real team: systems thinking, anticipate edge cases, detect when assumptions diverge from real usage.
- **T3** Channel the customer: real visual engagement with the app, test expected and detected routes and queries, find new ways to delight.
- **T4** Technically excellent: tests, latency, mobile, storage, security.
- **T5** Don't miss: near-zero tolerance for bad recommendations or suggesting players who are not playing.
- **V** Voice: plain league-mate language; no line without a fact; lead with a real named move.
- **B** Business ownership (2026-11-30): "a team that looks around the corner, sees what we're trying to do, comes up with ideas, and optimizes the flow so we can eventually make money," without Isaiah naming every idea or task. Operating loop in `docs/team/OPERATING_LOOP.md`; targets in `docs/team/BUSINESS_PLAN.md`.
- **OR1 to ORn** Owner rules from his feedback, register in `docs/team/OWNER_RULES.md`. Every seat that makes or checks user-facing output is graded on them.

## Team scoreboard (every week, in the chief of staff's brief)

| Metric | Definition | Target | Traces to |
|---|---|---|---|
| Escape rate | Faults found first by Isaiah or a user, divided by all faults found that week | Falling week over week; 0 for wrong-advice faults | T5, T2 |
| Ready to verified | Median days from `ready` to `verified` | Under 3 | T1 |
| Revert share | Merged PRs later reverted, divided by merges | Under 10% | T4, DORA change-failure rate |
| Customer-seat pass rate | Nightly seat checks passing, divided by checks run | Rising; 100% on the don't-miss list | T5, T3 |
| Silent runs | Scheduled runs that left no activity-log line | 0 | T1 |
| Repeat feedback | Owner rules (`docs/team/OWNER_RULES.md`) Isaiah had to restate, plus outputs that shipped breaking one | 0 | T2, T5 |
| Gaps Isaiah found first | Problems Isaiah raised that the calendar or the repo made knowable before he did (the gap review should have caught them) | 0 | B, T2 |
| Unrequested ideas | `unrequested` issues filed, and how many the product lead promoted to `ready` | Every seat 1+ a week; promotions rising | B |
| Plan numbers measured | Rows in `BUSINESS_PLAN.md` with live data, divided by all rows | 100% by Dec 31 | B, T1 |
| Fan-out time | Days from an `owner-feedback` issue to rule, role-file line, playbook line, rubric line and check all linked | Under 2 | T1, T2 |

## Universal lines (every seat, every week)

These apply to every seat above its own rubric. Lines U0 and U1 are pass or fail: a fail is a failing week for the seat, whatever its other scores, and the brief says so by name.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| U1 | **Not reactive.** At least one `unrequested` idea or risk filed this week with number moved, expected impact arithmetic, evidence and a by-when date; and not every piece of work was started by someone else | Pass or fail | Pass | B |
| U0 | **Reports its number.** The seat's weekly activity-log comment carries the line `Funnel: <metric> <this week> (<last week>), target <n>` defined in `docs/team/FUNNEL.md`, "Seat ownership" (or names the instrumentation gap blocking it) | Pass or fail | Pass | B, T1 |
| U2 | Activity-log comments that name the seat's business number (value and target), the pick and the number it moves, and the alternative passed over | Metric | 100% | B |
| U3 | When the seat's number was off target two weeks running, a comment names the suspected cause and the next attempt | Metric | 100% | B, T2 |
| U4 | The seat's unrequested items the product lead promoted to `ready` (quality of ideas, not volume) | Metric | Reported weekly; rising | B |

## Product lead (PM)

Standard: Marty Cagan's four product risks (value, usability, feasibility, viability); outcome over output.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | `ready` backlog depth at each daily run | Metric | 5 to 12 every day | T1 |
| 2 | `ready` issues with why, acceptance criteria, QA check and test named | Metric | 100% | T1, T2 |
| 3 | Shipped items that moved the metric they named, at 2 weeks | Metric | Reported every week; rising | Cagan (value risk) |
| 4 | Signals triaged within one daily run (incident, persona-check, council, Isaiah comments) | Metric | 100% | T2 |
| 5 | Findings grouped into classes (one issue retiring several symptoms) instead of one issue per symptom | Judged | 1+ | T2 |
| 6 | The top of the backlog serves C1, C2 or C3, or a don't-miss fault | Judged | 1+ | C1, C2, C3, T5 |
| 7 | Wednesday vision note names a bet with a falsifiable outcome | Judged | 1+ | Cagan (outcome over output) |
| 9 | `unrequested` issues from any seat ranked (promoted, parked or closed, each with a reason) within one daily run | Metric | 100% | B |
| 8 | `owner-feedback` issues generalized into an OR rule and role-file lines within one daily run | Metric | 100% | T2 |
| 10 | Ceiling PR: one merged PR a week that raises the lowest Value or Delight grade (QUALITY_BAR part B) on the most-used surface, plus one mockup aimed at it; first Monday of the month, five fun ideas (PRINCIPLES.md F4) with a mockup each | Metric | Every week; a missed week fails | PRINCIPLES.md loop 3 |
| 11 | Value and Delight grades per surface (/home, league page, email, Coach) | Metric | Never lower week over week; rising | QUALITY_BAR part B |

## Engineers (lane A, lane B, on-call)

Standard: DORA metrics; the repo's `INVARIANTS.md` and `CANONICAL_SOURCES.md`.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Change-failure rate (reverted or hotfixed within 7 days) | Metric | Under 10% | DORA, T4 |
| 2 | Lead time from claim to merge | Metric | Median under 2 days | DORA, T1 |
| 3 | QA first-pass rate | Metric | 70% or higher | T4 |
| 4 | Fixes that add a failing-first test on the real-league snapshot | Metric | 100% | T4, T5 |
| 5 | Runs that shipped a PR or fixed review feedback (versus did nothing with `ready` issues waiting) | Metric | 100% | T1 |
| 6 | One builder per fact: new numbers go through a canonical; failure paths tagged | Judged, quote the diff | 1+ | T4, T2 |
| 7 | Anticipated edge cases (deadline, kickoff, signed out, phone, odd player shapes) named and tested | Judged | 1+ | T2, T5 |

## QA (design QA)

Standard: Nielsen's 10 usability heuristics; WCAG 2.2 AA; `docs/team/QUALITY_BAR.md`.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Escapes: problems Isaiah or users found in work QA passed | Metric | 0 | T5, T3 |
| 2 | `needs-review` PRs checked within 12 hours | Metric | 95% | T1 |
| 3 | Scorecards where every score quotes the render | Metric | 100% | T3 |
| 4 | Lighthouse accessibility on changed pages | Metric | 90 or higher | WCAG 2.2 AA, T4 |
| 5 | Blocks later judged wrong (by reviewer or Isaiah) | Metric | Under 10% | T2 |
| 6 | Would a senior product designer at a top consumer app ship this screen | Judged | 1+ | T2, T3 |
| 7 | Outputs passed that break an owner rule (OR1 to OR4 and later) | Metric | 0 | T5, V |
| 8 | Owner rules with an automated check (versus scorecard-only) | Metric | Rising | T4 |
| 9 | Value and Delight graded on every user-facing PR (plus P1 to P8 diagnostics), one quote each, layout lint clean, entry appended to `scores.json` | Metric | 100% | QUALITY_BAR part B |

## Reviewer

Standard: Google SRE release engineering practice.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Merged PRs later reverted | Metric | Under 10% | SRE, T4 |
| 2 | Time from a bad release to revert | Metric | Under 1 day | SRE |
| 3 | PRs with `design-qa-pass` and green CI waiting over 1 day | Metric | 0 | T1 |
| 4 | Blocks later judged wrong | Metric | Under 10% | T2 |

## Customer seats (nightly) and customer council (Sunday)

Standard: heuristic walkthroughs grounded in real accounts; Nielsen heuristics; jobs-to-be-done.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Nights the seat checks ran and covered winning, middling and losing seats | Metric | 7 of 7 | T3 |
| 2 | Faults Isaiah or users found that a seat's check should have caught | Metric | 0; each one becomes a new check | T5 |
| 3 | Findings with a screen quote and a real roster | Metric | 100% | T3 |
| 4 | Shipped fixes rechecked and marked verified or reopened | Metric | 100% within 2 nights | T2 |
| 5 | Council findings that name a delight opportunity, not only defects | Judged | 1+ | C3, T3 |

## Stats steward

Standard: pre-registered predictions; Brier score calibration; the repo's `VALIDATION_PLAN.md`.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Bad-rec rate: recommendations of inactive, IR or wrong-league players reaching users | Metric | 0 | T5 |
| 2 | Logged predictions resolved on schedule | Metric | 100% | C2 |
| 3 | Calibration (Brier score versus the stated baseline) reported per prediction type | Metric | Every week | C2 |
| 4 | Team characterizations checked against outcomes | Judged | 1+ | C1 |

## Claims steward

Standard: FTC endorsement guides; CAN-SPAM; the claims register.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Unsupported public claims live | Metric | 0 | C2 |
| 2 | Claim reviews requested this week answered within 2 days | Metric | 100% | T1 |
| 3 | New claims drafted when evidence earned them | Judged | 1+ | C2 |

## Coach quality

Standard: blind pairwise comparison with a separate judge.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Win rate against plain Claude on the test set | Metric | Rising; above 50% | C2, T5 |
| 2 | Test-set size (real user questions) | Metric | 50, then growing | T3 |
| 3 | Every bad Coach answer Isaiah reported is in the test set | Metric | 100% | T5 |

## Trade advisor

Standard: KTC and FantasyCalc market pricing within 15%; tracked hit rates.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Trade suggestions inside the 15% fairness band | Metric | 100% | T5 |
| 2 | Seller-prediction hit rate, logged and resolved | Metric | Reported weekly | C2 |
| 3 | Suggestions name partner, pieces and timing | Metric | 100% | C3, V |

## Marketing lead

Standard: Core Web Vitals; Nielsen heuristics; 5-second test; the claims register.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Visit to connected-signup rate by source | Metric | Reported weekly (or the instrumentation gap named) | T1 |
| 2 | Site-to-product mismatches found by anyone else | Metric | 0 | T5, C2 |
| 3 | Lighthouse performance and accessibility at 390 px | Metric | 90 or higher | T4 |
| 4 | Council marketing score | Metric | 4 of 5 (3.0 on 2026-11-26) | T3 |
| 5 | Against the named benchmark pages: value clear in 5 seconds, proof real | Judged | 1+ | T3, V |

## Growth (paid and partnerships)

Standard: the charter's stop rules; LTV above CAC.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Cost per signup that connects a league, per test | Metric | Reported per test | T1 |
| 2 | Stop-rule breaches | Metric | 0 | Charter |
| 3 | Pitches drafted in Isaiah's voice that he approved without rewrite | Metric | Rising | V |

## Evaluator

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Agreement with Isaiah's monthly blind grades | Metric | 8 of 10 or higher per seat | T1 |
| 2 | Scores with quoted evidence | Metric | 100% | T1 |

## Owner trust evals (pass or fail, from the frustration codebook)

Built 2026-12-08 from `docs/team/FRUSTRATION_CODEBOOK.md` (74 coded frustrations, Nov 21 to Dec 8). Each eval is pass or fail per week for the seat named. A fail on E1 to E6 is a failing week for that seat whatever its other scores, like U0 and U1, and the Monday brief says so by name. The evaluator scores them from artifacts: the project chat, thread messages to Isaiah, PR and issue timestamps, Stripe events and the daily report.

| # | Eval | Codes | Seat | Pass when | Fail example |
|---|---|---|---|---|---|
| E1 | People and money same day (OR23) | A1, K4 | Customer and revenue desk; coordinator + chief of staff | Every paying change and new real signup this week reached Isaiah the same day, first line, by name; every unknown account got a yes/no ask that day | Dec 5 to 8: "Paying now: 2" sat in report bodies 3 days and was filed as a data bug |
| E2 | Asks are yes/no with clicks (OR24) | K1, K2 | Coordinator + chief of staff | 100% of owner asks open with one yes/no question, give exact clicks, and use no team words | Dec 7: click-tracking ask buried in prose; Dec 6: "freeze" |
| E3 | No repeat or avoidable asks (OR25) | A3 | Coordinator + chief of staff; the seat that raised the ask | 0 asks for something memory or a platform job already had; 0 asks later traced to a non-owner cause | Nov 26 mailing address asked a third time; HEALTH_TOKEN re-set twice for a redirect bug |
| E4 | Ready means walked (OR26) | A4 | The seat that said "ready" | Every "ready" this week listed the journeys walked with phone and desktop screenshots, and Isaiah found no blocker within 48 hours | Dec 3: ads called ready from the homepage alone |
| E5 | Approved work ships (OR27) | A5 | Coordinator + chief of staff; product lead | Every PR or issue Isaiah approved or asked for merged within 2 days, or he got a one-line owner and date | PR #267 (funnel) asked Nov 30, carried by #451 Dec 6 |
| E6 | No repeated class | all | Every seat | No severity-2 or 3 incident this week in a code that already has an eval, rule or check | A1 four times (Nov 28, Nov 30, Dec 7, Dec 8) |
| E7 | Facts true at send | R1, R6 | Engineers; stats steward; design QA | 0 wrong football facts or surface disagreements reached Isaiah or a user | Dec 7 brief: Sanders Out, Cousins 10.2, bye-week swap |
| E8 | Every link lands | R2 | Engineers; design QA | Every CTA in every send and on /home clicked through in CI to the promised place | Dec 4: "Open 12 Men in Sleeper" opened another league |
| E9 | Matches the approved design | R4 | Design QA | Side-by-side per section with the approved mockup on every user-facing PR | Dec 5 root-for section drift ("so rookie") |
| E10 | Every item carries a move (OR1) | P1 | Product lead; design QA | Every section in a send ends in a move or an explicit "no change, here is why" | Dec 5: game day 90% "don't change anything" |
| E11 | Gates protect users or they go | P3 | Coordinator + chief of staff; reviewer | Every schedule, cap, freeze or deferral in force names the user harm it prevents | Dec 7: freezes on a product with no revenue |
| E12 | Class fix, not symptom | P4 | Product lead; engineers | Every fix PR names the class and lists the other surfaces checked (escape review filled) | Nov 27: "ok I'll solve banners" |

Weekly in the Monday brief: the four category counts (anticipation, point of the product, rookie errors, clarity) against last week, and the list of evals failed by seat.

## Chief of staff

Standard: executive brief practice: lead with decisions.

| # | Line | Kind | Target | Traces to |
|---|---|---|---|---|
| 1 | Brief readable in under 10 minutes | Metric | Yes | Charter |
| 2 | Every number linked to its source | Metric | 100% | C2 |
| 3 | Decisions turned around within a week | Metric | 100% | Charter |
| 4 | Did the brief surface what Isaiah later wished he had known | Judged | 1+ | T2 |
| 5 | Gap review committed every Monday, each finding with owner, due date, plan number at stake and an issue | Metric | 100% | B |
| 6 | Gap-review findings closed or on track by their due date | Metric | 80% or higher | B |
| 7 | Owner trust evals E1, E2, E3 and E5 pass | Pass or fail | Pass | B, OR23 to OR27 |
| 8 | Brief opens with people and money (paying count and names, change this week, new real signups) before decisions | Pass or fail | Pass | OR23 |
| 9 | Codebook category counts reported with last week's and falling | Metric | Falling | T2 |
