# Coach quality evals

Owner: `coach-quality` agent. Gate: any Coach prompt, model, router, or context change must pass the Coach gate below before the reviewer merges it.

## The Coach gate (gate 7)

**When a PR head is scored.** Coach-quality scores an open Coach PR at its head on its next run after the PR reaches `design-qa-pass` (or straight away for a PR with no user-facing change). It does not wait for another PR to merge. A rescore after merge only confirms the result. A Coach PR with `design-qa-pass` and no gate comment for 24 hours goes to the next engineer lane run, whose parent session runs the same team run (issue #788: five fixes for Isaiah's own reports sat 2 to 5 days because the reviewer waited for a score and coach-quality waited for a merge).

**What passes.** One run moves about 7 points either way on the same prompt (`scores.md`, Dec 6: 60%, 53%, 55%), so "beat the last row" decides on noise at n 5 (issue #651).
- **Targeted run** (only the rows the change touches): (a) no hard fail (OR21, OR22, OR29); (b) the paired head-vs-main judge gives no losing reason that cites a changed field; (c) every changed row is judged at least 3 times, in both answer orders, so a 5-row change is n 15. Post the paired counts and every losing reason on the PR.
- **A change that does not alter the request** on any row (a post-model check, a history cut): the paired score is a tie by construction. The gate evidence is the code test that covers the change, named in the gate comment.
- **Full-set run:** the win rate must be at least the mean of the last 3 comparable rows in `scores.md` (Max-plan rows with Max-plan rows), with no new hard fail.

- `test-set.jsonl`: one question per line (schema in `.claude/agents/coach-quality.md`). Target 50 by 2026-12-05, 200 by launch. Isaiah's real questions first.
- `runs/YYYY-MM-DD.jsonl`: per-question results for a run (Coach answer, baseline answer, judge verdict, reason). `runs/YYYY-MM-DD.md`: the run note.
- `scores.md`: one row per run.

## Running it (Max plan, no API cost)

Since 2026-12-11 scoring runs as a Claude Code team run on Isaiah's Max plan, never on the Anthropic API key. Dec 4 to Dec 11 the CI version billed about $310 to his card against an approved ~$80 a month, so CI holds no key at all (`evals/no-ci-api-key.test.ts`).

1. Export the requests: `npx tsx --tsconfig tsconfig.json scripts/coach-eval.ts --export /tmp/requests.jsonl` (add `--ids` or `--limit`; regression rows first when time is short). Each line has `coach.system` + `coach.messages` (the exact Coach request `buildCoachPrompt` builds), `baseline.messages` (question plus the league's public Sleeper data), `judge` (league data, `must_include`, `must_not`) and `coach_as` (A or B).
2. For each request, one subagent answers as Coach from `coach.system` and `coach.messages` only (model `sonnet`, the route's model family), and a separate subagent answers `baseline.messages` with no product context.
3. A third subagent that saw neither answer being written judges blind: answer A and B in the `coach_as` order, the judge rubric in `scripts/coach-eval.ts`, reply JSON `{"winner": "A" | "B" | "tie", "reason": "..."}`.
4. Write one line per question to `/tmp/answers.jsonl`: `{"id", "coach", "baseline", "winner", "reason"}`, then `npx tsx --tsconfig tsconfig.json scripts/coach-eval.ts --tally /tmp/answers.jsonl --write`. Tally runs the route's post-model checks (field-name scrub and OR21 hard fail, ownership, closed-trade and injured-starter corrections), writes `runs/<date>.jsonl` + `.md` and the `scores.md` row, and commits through a normal PR.

Caveat on comparability: subagent answers are a proxy for the route's exact model, temperature and token limit, so Max-plan rows are labelled as such in `scores.md` and compared with each other, not with the older API rows.

CI: `.github/workflows/coach-eval.yml` only builds every Coach prompt (`--dry-run`) on a PR labelled `coach-eval` or on demand. It makes no model call. The API path in `coach-eval.ts` (`--max-usd`) still exists for a person running it deliberately with their own key; no agent or workflow runs it.

Not yet scored: `synthetic:` rows (their fixtures are not built), and OR22 (opening on the brief's call) is judged, not hard-failed.

The judge is always a separate subagent from whatever produced either answer, sees the two answers in random order, and is spot-checked by Isaiah five calls per week.

## Fields beyond the role schema

- `category`: `regression` (a bad answer Isaiah reported, rebuilt as a question), `real` (Isaiah's own Coach question, verbatim from `chat_history`), `real_followup` (his correction of a bad Coach answer, verbatim), `acceptance` (synthetic, covers an INVARIANTS acceptance criterion or format rule).
- `origin`: the report, rule or incident the row guards.
- `prior_answer_fault`: on `real_followup` rows, what the earlier Coach answer got wrong. The runner seeds history with an assistant turn that makes that mistake, then asks the question.
- `league_fixture`: `evals/fixtures/real-leagues/izzydabomb.json#<league_id>` (the committed real-league snapshot) or a `synthetic:` context.
- `history`: earlier turns of the same conversation, verbatim (`[{role, content}]`), for multi-turn reports. The harness sends them before the question; it takes precedence over `prior_answer_fault`.
- `fixture_note`: set when the committed snapshot cannot replay the question as asked (draft-time questions against a post-draft capture).

## Rule

Every bad Coach answer Isaiah reports goes in as a `regression` row the same week, with `must_not` holding the wrong claim.

Lineup context in the eval (2026-12-14): the harness replays Sleeper weekly stats and projections and pins the lineup clock to the Saturday 10 AM CT Game Day send after the snapshot capture. Before this the lineup read used the wall clock (after kickoff every starter was locked) and no projections, so no held close call could ever show. r016 and r017 carry real held close calls on the snapshot.

Which capture rows replay on (2026-12-15): every row is a regular-season question, so the harness defaults to the week-14 pin (`REGULAR_SEASON_PIN`, Dec 12 capture: trades open in Dynasty Disasters, Stroud already on Chris). The weekly live snapshot moved into the playoffs on Dec 15, where every trade row would read "trades are closed". `--snapshot live` replays the live capture.
