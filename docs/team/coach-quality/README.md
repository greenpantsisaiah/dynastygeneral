# Coach quality evals

Owner: `coach-quality` agent. Gate: any Coach prompt, model, router, or context change must beat the last row of `scores.md` before the reviewer merges it.

- `test-set.jsonl`: one question per line (schema in `.claude/agents/coach-quality.md`). Target 50 by 2026-12-05, 200 by launch. Isaiah's real questions first.
- `runs/YYYY-MM-DD.jsonl`: per-question results for a run (Coach answer, baseline answer, judge verdict, reason). `runs/YYYY-MM-DD.md`: the run note.
- `scores.md`: one row per run.

The judge is always a separate subagent from whatever produced either answer, sees the two answers in random order, and is spot-checked by Isaiah five calls per week.

## Fields beyond the role schema

- `category`: `regression` (a bad answer Isaiah reported, rebuilt as a question), `real` (Isaiah's own Coach question, verbatim from `chat_history`), `real_followup` (his correction of a bad Coach answer, verbatim), `acceptance` (synthetic, covers an INVARIANTS acceptance criterion or format rule).
- `origin`: the report, rule or incident the row guards.
- `prior_answer_fault`: on `real_followup` rows, what the earlier Coach answer got wrong. The runner seeds history with an assistant turn that makes that mistake, then asks the question.
- `league_fixture`: `evals/fixtures/real-leagues/izzydabomb.json#<league_id>` (the committed real-league snapshot) or a `synthetic:` context.
- `fixture_note`: set when the committed snapshot cannot replay the question as asked (draft-time questions against a post-draft capture).

## Rule

Every bad Coach answer Isaiah reports goes in as a `regression` row the same week, with `must_not` holding the wrong claim.
