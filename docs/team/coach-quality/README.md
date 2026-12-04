# Coach quality evals

Owner: `coach-quality` agent. Gate: any Coach prompt, model, router, or context change must beat the last row of `scores.md` before the reviewer merges it.

- `test-set.jsonl`: one question per line (schema in `.claude/agents/coach-quality.md`). Target 50 by 2026-12-05, 200 by launch. Isaiah's real questions first.
- `runs/YYYY-MM-DD.jsonl`: per-question results for a run (Coach answer, baseline answer, judge verdict, reason). `runs/YYYY-MM-DD.md`: the run note.
- `scores.md`: one row per run.

## Running it

`npm run coach:eval -- --max-usd 20 --write` scores every row whose fixture is the committed real-league snapshot (`scripts/coach-eval.ts`). Coach's answer comes from `buildCoachPrompt` (`src/lib/coach/build-prompt.ts`), the same builder the Coach route calls, sent with the route's model, temperature, max tokens and web search, then the route's post-model checks. The baseline is the same model with only the question and the league's public Sleeper data. The judge is a different model and sees both answers blind. Each run writes `runs/<date>.jsonl` and `runs/<date>.md`; `--write` adds the `scores.md` row. Flags: `--ids r010,isaiah-017`, `--limit N`, `--layout cached` (scores the `coach_state_cache` layout), `--dry-run` (builds every prompt, calls no model).

CI: `.github/workflows/coach-eval.yml` runs it every Monday, on demand, and on a PR labelled `coach-eval`. It stops at $20 a run. Without the `ANTHROPIC_API_KEY` secret it builds every prompt and skips scoring without failing. The run's files are a workflow artifact; commit `runs/` and the `scores.md` row from it.

Not yet scored: `synthetic:` rows (their fixtures are not built), and OR22 (opening on the brief's call) is judged, not hard-failed.

The judge is always a separate subagent from whatever produced either answer, sees the two answers in random order, and is spot-checked by Isaiah five calls per week.

## Fields beyond the role schema

- `category`: `regression` (a bad answer Isaiah reported, rebuilt as a question), `real` (Isaiah's own Coach question, verbatim from `chat_history`), `real_followup` (his correction of a bad Coach answer, verbatim), `acceptance` (synthetic, covers an INVARIANTS acceptance criterion or format rule).
- `origin`: the report, rule or incident the row guards.
- `prior_answer_fault`: on `real_followup` rows, what the earlier Coach answer got wrong. The runner seeds history with an assistant turn that makes that mistake, then asks the question.
- `league_fixture`: `evals/fixtures/real-leagues/izzydabomb.json#<league_id>` (the committed real-league snapshot) or a `synthetic:` context.
- `fixture_note`: set when the committed snapshot cannot replay the question as asked (draft-time questions against a post-draft capture).

## Rule

Every bad Coach answer Isaiah reports goes in as a `regression` row the same week, with `must_not` holding the wrong claim.
