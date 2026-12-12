# Case-study log

Isaiah is running this team partly to learn agent orchestration. The chief of staff adds one entry a week and writes short explainers on request.

| Date | Entry |
|---|---|
| 2026-11-21 | Chartering: founder interview in 5 rounds produced the charter. Lesson: agents act on written rules, so the charter is the team's constitution. |
| 2026-11-21 | Budget envelope with stop rules: limits are numbers agents check before spending, not judgment calls. |
| 2026-11-21 | Permission ladder: autonomy sorted by reversibility. |
| 2026-11-21 | Orchestrator plus specialists, with two veto agents acting as evals. |
| 2026-11-21 | Founder stopped using his own Coach; became the first eval target. |
| 2026-11-21 | Team stood up as files in the repo plus scheduled cloud routines. Each role is a separate session, so the author of a change is never the one grading it. See `docs/team/SCHEDULE.md` for why. |
| 2026-11-23 | First Monday brief. All 8 roles filed; none produced a score, because three founder-only approvals (an API key, two production migrations) block six roles. Lesson: in an agent team the human approvals become the critical path, so the brief batches them with a recommendation and a default for each. |
| 2026-11-30 | Second brief, first with a gap review and seat scorecards. 98 merges and 1 revert in a week, but 7 of 36 merges since go-live skipped the independent reviewer because every agent shares one GitHub account. Lesson: separation of duties in an agent team needs a mechanical required check; a rule in a role file is honor-system. |
| 2026-12-07 | Third brief. 95 merges, 0 reverts, merges without a reviewer verdict down from 19% to 4%, yet wrong-advice escapes rose from 1 to 5, and three sat behind sign-in where no checking seat looks. Also: every decision Isaiah made this week happened in chat threads, none on GitHub, so the decisions log is rebuilt from quotes in PR bodies. Lesson: a team's quality is bounded by where its checkers can stand, and its memory by where the founder actually talks. |

## Explainer queue

Short pieces, one per week or on request: harnesses (what wraps a model so it can act), evals and LLM-as-judge, routers and model upgrades, cost per user and prompt caching, why the author agent never grades its own work.
