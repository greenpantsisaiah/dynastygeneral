# When the team runs, and why it is built this way

Rebuilt 2026-11-28 from the Agent Team Blueprint (claude.ai/artifact/32awQtrppoMjMKW2MgfFPx), which Isaiah approved. The old schedule fired eight roles in a chain every Monday and gave engineers no schedule of their own, so the team behaved like one weekly blob. Now each seat is its own scheduled agent with its own cadence, work flows through one ranked backlog (`docs/team/CHANNELS.md`, "The work pipeline"), and only the chief of staff writes a weekly report.

## The schedule

All times America/Chicago. Manage them at claude.ai/code/routines (Isaiah's "scheduled tasks"). Each run starts a fresh cloud session on a clean checkout of `main`.

### Daily seats

| Seat | Agent file | When (Central) | What one run does |
|---|---|---|---|
| Product lead (PM) | `product-steward` | Daily 6:37 am | Reads every signal since the last run, ranks the backlog, writes acceptance criteria, keeps 5 or more `ready` issues. Wednesday adds a vision note. |
| Engineer, lane A | `engineer` | Every 2 hours, 7 am to 11 pm | Claims the top `ready` issue, ships a PR with tests and real-data renders, labels it `needs-review`, and pulls the next one if time is left. No WIP cap. |
| Engineer, lane B | `engineer` | Every 2 hours, 8 am to midnight (on since 2026-12-07) | Same contract, second lane. Takes lane A's issues when its own lane is empty. |
| On-call engineer | `engineer` | 4:41 am, 1:41 pm, 7:41 pm | Fixes `incident` issues, failing reproduction first. Exits fast when there is none. |
| QA | `design-qa` | Every hour, 7 am to 11 pm | Clean-context check of every `needs-review` PR against its issue's acceptance criteria; scorecard for anything user-facing. |
| Reviewer | `reviewer` | On arrival (the merge thread), plus the scheduled backstop | Principles gate, merge, production watch, revert. Any day, any hour; the only timing rule is the email send-window guard in `reviewer.md` gate 15. |
| Customer seats (nightly) | `customer-council` | 2:17 am | Walks the winning, middling and losing seats on real rosters against production; files every miss as a backlog issue. |
| Marketing lead (daily sync) | `marketing-lead` | 8:43 pm | Keeps the site true to what shipped that day. |

### Weekly seats, spread across the week

| Seat | Agent file | When (Central) | Output |
|---|---|---|---|
| Stats steward | `stats-steward` | Tuesday 6:09 am | Resolved predictions, calibration, lab note; findings as issues |
| Coach quality | `coach-quality` | Tuesday 1:03 pm | Test-set growth, blind score; failures as issues |
| Trade advisor | `trade-advisor` | Wednesday 12:08 pm | Seller-flag scoring, one improvement spec as a `ready`-candidate issue |
| Claims steward | `claims-steward` | Thursday 6:02 am | Claims register, vetoes, legal checklist |
| Marketing lead (quality and experiments) | `marketing-lead` | Thursday 1:19 pm | Site scored against benchmark pages, funnel by source, one flagged experiment |
| Growth: paid | `growth-paid` | Friday 12:07 pm | Test pipeline inside stop rules |
| Growth: partnerships | `growth-partnerships` | Friday 1:08 pm | Creator list, pitch drafts for Isaiah's one-tap approval |
| Customer council (judged walkthrough) | `customer-council` | Sunday 7:17 pm | All seats, desktop and phone, scored for clarity, decision, fun, relevance, trust |
| Evaluator | `evaluator` | Monday 2:21 pm | Scorecard for every seat from artifacts, against `docs/team/RUBRICS.md` |
| Chief of staff | `chief-of-staff` | Monday 6:00 pm | The gap review (`docs/team/gap-reviews/`), then the only weekly report |

## How Isaiah hears from the team

- **Monday evening:** the chief of staff's brief, as a GitHub issue assigned to `greenpantsisaiah` (plus the project chat). It is the only weekly report. It is written from the week's activity log, the evaluator's scorecards, merged PRs and open decisions.
- **Anytime:** `interrupt` issues for red-tier approvals, tripwires, and replies from creators.
- **Nothing else.** Seats do not file their own weekly reports. Each run leaves one comment on the week's activity-log issue, and its findings become backlog issues for the product lead.

## Rollout gates (retired 2026-12-07)

The week-by-week gates (one engineer until the review queue stayed under 4, lane B off until week 3) were retired on 2026-12-07. Isaiah: "This is not yet a performing and money-making product and I need it to move fast and actually get there before we start pretending we're stable." The quality gates on each PR (tests, real-league renders, design-qa, reviewer, the post-deploy tripwire) stay; the throughput gates are gone.

## Why these harness choices (for the case study)

A harness is what wraps a model so it can act: the tools it can call, the files it can see, the permissions it runs under, and when it wakes up.

1. **Agent definitions as files in the repo** (`.claude/agents/*.md`). Every session on any machine, and every cloud run, reads the same team.
2. **Cloud routines for the schedule.** A routine starts a fresh cloud session with a clean checkout of `main`, runs whether or not Isaiah's Mac is awake, and leaves a log. Scheduled runs draw on Isaiah's Claude plan allowance the same way his own sessions do; the limit to watch is that allowance, not dollars.
3. **GitHub as shared memory and message bus.** Sessions share nothing but the repo, issues, PRs and labels. Every handoff is visible and durable.

**Why separate seats, not one session playing every role.** A failure in one seat does not stop the others; each run's log shows what that seat did; and QA, the reviewer and the evaluator are always different sessions from the author, so no agent grades its own work. That separation is the eval.

**Why two lanes, running often, and not more.** Parallel agents that write code make conflicting implicit decisions (Cognition, 2025 and 2026), and this repo's canonicals file exists because parallel implementations drifted. So the guard against drift is the canonicals lint, claiming an issue before building it, and the reviewer, not a cap on how much waits for review. Two lanes running every two hours keep the backlog moving; more writers at once is where the drift risk grows.

**Why customer seats run nightly on real rosters.** Isaiah wants winning, middling and losing managers ghosting real teams to catch edge cases. Each seat already stands in a real team's spot (`docs/team/council/PERSONAS.md`). Nightly checks catch the don't-miss class (inactive players recommended, expired deadlines, email and app disagreeing); the Sunday judged walkthrough covers feel. In week 2 the nightly checks move into CI as fixtures plus assertions, which costs nothing per run.

## Known limits

- Agents cannot open ad accounts, enter payment details, or send email as Isaiah.
- Cloud sessions cannot reach Sleeper (proxy 403); renders use the committed real-league snapshot. Production pages on dynastygeneral.app are reachable for the nightly seats unless the network policy changes.
- Routines are stored with a time zone, so they follow daylight saving automatically.
