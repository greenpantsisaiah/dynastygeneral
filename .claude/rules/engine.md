---
paths:
  - "src/lib/strategy/**"
  - "src/lib/engine/**"
  - "src/lib/players/**"
  - "src/lib/sleeper/**"
  - "src/lib/signals/**"
  - "src/lib/roster/**"
  - "src/lib/scout/**"
  - "src/app/api/**"
---

# Engine and data code

Purpose served: one decision, computed once, true everywhere (`decision-engine`).

Before you edit engine or data code:

1. State the bug as one sentence: "the bug is X because Y." Verify Y in the runtime data at the boundary, not the schema or memory. If you can't in two minutes, use the `debug` / `dynasty-bug-investigator` agent first.
2. A helper that returns a number, label or boolean a user sees: find the domain in the `CANONICAL_SOURCES.md` index, then read only that entry in `docs/canonical/<file>.md`. Import the canonical; never write a parallel one. No canonical yet: add one entry to the domain file (template in `docs/canonical/README.md`) and regenerate the index with `npx tsx scripts/canonical/render-index.ts`, or flag `// FIXME: hardcoded, no canonical yet`.
3. Sleeper data quirks, architecture pillars and known anti-patterns are indexed in `INVARIANTS.md`. Find the rule for what you touch (`roster.players`, `co_owners`, `traded_picks`, `hard.QB`, `team != null`, Coach context) and read only that part in `docs/invariants/`.
4. Model, rubric, value-seam, backtest or ingest work: read the matching phase in `MODEL_LIVE_PLAN.md` first.

Renaming a flag is not a fix. A fallback for a value that should never be missing is not a fix. Many of these rules are enforced by `evals/anti-patterns.test.ts`; when it fails, it names the canonical to use.
