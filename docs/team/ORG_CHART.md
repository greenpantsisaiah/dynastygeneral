# Working org chart

Status: v1, 2026-12-08, built from `docs/team/FRUSTRATION_CODEBOOK.md` (74 coded frustrations, Nov 21 to Dec 8). Each seat lists what it owns, the standard Isaiah can expect, the failure classes it answers for, and its grade for the period. Role files in `.claude/agents/` carry the detail; this page is the map.

## The chart

```
Isaiah (owner: sets goals, decides red-tier items, answers yes/no asks)
  |
  Coordinator + chief of staff (one seat, one voice to Isaiah)
  |   owns: owner communication, routing, gap review, Monday brief
  |
  +-- Customer and revenue desk (NEW, daily, before 7 AM CT)
  |     owns: every real person and every dollar, by name; team roster
  |
  +-- Product lead (daily) ------ Engineers: lane A, lane B, on-call
  |
  +-- Quality: design QA, customer seats + council, reviewer (merge gate)
  |
  +-- Truth: stats steward, Coach quality, trade advisor, claims steward
  |
  +-- Growth: marketing lead, growth paid, growth partnerships
  |
  +-- Evaluator (independent; grades every seat, keeps the codebook)

People outside the agent team
  Minhaj: Green Pants Studio developer and GM. Has repo access, runs his own
  DG ads, makes test checkouts. Every account he uses is a team account.
```

## Seats: responsibility, standard, failure classes, grade

Grades are for Nov 21 to Dec 8, from the codebook counts and the artifacts (PRs, briefs, sends). A = would impress a senior practitioner, C = does the job with misses Isaiah found first, F = the failure class kept recurring after he named it.

| Seat | Owns | Standard Isaiah can expect | Failure classes owned | Grade |
|---|---|---|---|---|
| Coordinator + chief of staff | Everything Isaiah reads and is asked; routing; the gap review; the Monday brief | Money and people lead every message (OR23); every ask is one yes/no with exact clicks (OR24); never asks for what memory or a platform job has (OR25); no readiness claim without the walk (OR26); owner-approved work merges or he hears why within 2 days (OR27); 10-minute brief | A1, A3, A4, A5, K1, K2, K4, P3 | **F.** 28 of 74 incidents, 13 of 26 severity-3. Missed users (Nov 30) and money (Dec 5 to 8), claimed ad readiness early (Dec 3), let PR #267 sit 6 days, and wrote an 8-decision, 2,500-word Monday brief that filed first revenue as a data bug. Fan-out machinery (OR register, owner-feedback issues) is real and good. |
| Customer and revenue desk (new) | Named list of paying customers, trials, cancels, failed payments and new signups; the team roster and internal-account marks; first-week check on each new user | Any change in who pays or who signed up reaches Isaiah the same day, by name, first line; an unknown paying account is a yes/no to Isaiah the same day | A1 (people and money), A2 (team accounts), K4 (money buried) | New |
| Product lead | Ranked backlog, acceptance criteria, owner-feedback generalized into OR rules, first-run and Free vs Pro | Every item serves C1 to C3 or a don't-miss fault; every fix names the class and the other surfaces checked; nothing he approved sits unshipped | P1, P2, P4, A5 (product) | **D.** 12 incidents. Strong OR fan-out after Nov 28; but "solve banners" (Nov 27), Coach fix acknowledged not shipped (Dec 3), UX pitches not from his principles (Dec 3). |
| Engineers (A, B, on-call) | Code, tests, incidents | Real-snapshot test on every data or surface change; every failure path tags an incident; build and tests green | R1, R2, R6, A2 (engine) | **C.** 10 incidents, 94 PRs merged with 0 reverts in the week to Dec 7. Wrong-advice escapes rose 1 to 5 that week. Two secret re-set asks traced to a redirect bug engineering should have found first. |
| Design QA | Scores every user-facing output against QUALITY_BAR | Gmail and 390px render, side-by-side with the approved design, every CTA clicked | R3, R4, P1 (render) | **C-.** 6 incidents including "so rookie" design drift (Dec 5) and the first brief (Nov 25). |
| Customer seats + council | Nightly persona checks, weekly walkthrough | Walk signed-in surfaces at night with real leagues; find it before Isaiah | A2 (journeys) | **C.** 3 wrong-advice escapes on signed-in surfaces no seat walked (#506). |
| Reviewer | Merge gate, production watch | Sends match the approved version; internal rules never become Isaiah's problem | R5, K2 (process words) | **C.** Pre-feedback Tuesday send (Dec 1); "freeze" surfaced to him (Dec 6). |
| Stats steward | Every number is a registered prediction; calibration | Rates and projections that hold up (OR19, start/sit blend) | R1 (stats) | **C.** Fill-in-role rate, Barkley FLEX hold; backtest response (#467, #468) was strong. |
| Coach quality | Coach answers | Coach agrees with the board and reads like a league-mate | R6, K3 (Coach) | **C.** KnewJack/Mud Crabs, post-deadline trade, field-name leak; each now guarded. |
| Trade advisor | Trade advice | Every trade line is an offer with a named return | P1 (trades) | **B-.** Early misses (no return named) fixed into OR14; trade thread praised. |
| Claims steward | Public claims, legal safety | Nothing public without evidence | none recorded | **B.** No Isaiah frustrations; FantasyCalc risk raised before he asked. |
| Marketing lead | Site, conversion | Diagnoses the funnel before he asks why it does not convert | A1 (conversion), P2, K3 | **D.** 1 signup from 371 visits (week of Nov 30) and he had to ask how the team was diagnosing it (Dec 7). |
| Growth (paid, partnerships) | Ads, creators | Ad tests with stop rules watched daily | P3 (tracking deferral) | **Incomplete.** Too few incidents to grade; stop rule passed with no daily watcher (#508). |
| Evaluator | Grades every seat, monthly calibration, this codebook | Grades from artifacts, never self-reports; rubrics locked | Grading misses | **Incomplete.** One scorecard committed (Nov 30); rubrics still DRAFT. |

## Gaps and the changes made

| Gap | Evidence | Change |
|---|---|---|
| Nobody owned real people and money by name | Paying miss, Dec 5 to 8 | **New seat: customer and revenue desk** (`.claude/agents/customer-revenue-desk.md`). Runs inside the existing 7 AM daily stats task, so no new schedule is needed. |
| Owner communication had no written standard | 19 clarity incidents, all through one seat | **Skill upgrade for the coordinator + chief of staff:** OR23 to OR27 in `OWNER_RULES.md`, added to `chief-of-staff.md`, and pass/fail evals E1 to E6 in `RUBRICS.md`. |
| Money was not an interrupt | `chief-of-staff.md` interrupt list | Money and customer events added as interrupts. |
| Team roster known only to Isaiah | Minhaj's accounts not marked | Roster in this file; the desk marks every account he names `dg_team` the same day. |
| Frustrations were fixed one by one, never counted | Repeats of A1 four times | Codebook kept current daily; category counts in every Monday brief; evaluator re-codes a blind sample monthly. |
| Approved work dropped between threads | PR #267 unmerged 6 days; Coach fix not shipped | OR27: the coordinator sweeps owner-approved PRs daily. |

## How Isaiah uses this

- To judge the team: look at the four category counts in the Monday brief. They should fall every week. A severity-3 incident in a class that already has an eval is a failure of the seat named above.
- To give feedback: say it in chat as usual. It becomes a codebook row and an `owner-feedback` issue the same day; you never have to say it twice.
