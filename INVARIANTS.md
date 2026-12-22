# Dynasty General · Invariants

Generated from `docs/invariants/*.md` by `scripts/invariants/render-index.ts`; CI fails if stale. Edit the part file, never this index.

Hard-won knowledge about the data we read, the architecture we built and the mistakes we stopped making (87 rules). Find the rule for what you touch, then read only that part (`grep -n '<rule title>' docs/invariants/<file>.md`). The pre-fix checklist is `.claude/rules/engine.md`; canonicals are in `CANONICAL_SOURCES.md`.

## Sleeper data shapes (the gotchas that bit us) (`docs/invariants/sleeper-data.md`)

- `roster.players` is empty during active drafts
- The pick log is ownership only while the draft is live; after completion it is history
- `roster.owner_id` may be null
- `roster.co_owners`
- `league.roster_positions` is the source of truth
- `league.previous_league_id`
- `traded_picks` reroutes draft picks
- One trade-aware pick resolver
- ADP variant keys
- Pre-NFL-draft rookies
- `nfl_state.season_type`
- Sleeper player `position` casing
- `league.settings.taxi_*`

## Architecture pillars (do not violate) (`docs/invariants/architecture.md`)

- One strategy engine
- Decision Synthesis is the killer feature
- Plays are the cornerstone strategic frame (2026-05-20)
- Coach context contract
- Coach consumes the canonical engine outputs (no re-derivation, ever)
- LLM operational-rules contract (every endpoint that uses SYSTEM_PROMPT)
- K and DST are conditionally rostered; format reads BOTH directions
- LLM trade-pricing contract
- Window declaration is RETIRED (2026-05-12)
- Density (`my_pick_schedule`) is a CONTEXT MODIFIER
- PUSH vs EXECUTE phase
- Window-constraint penalty is RETIRED (2026-05-12)
- Per-team superlatives
- Rookie ADP variant
- Soundboard is additive, never a refactor
- Argue is parked until engine wiring lands; per-dial WHY notes are the live signal
- Roster identity must be ground-truth verified
- Pool completeness is non-negotiable
- Pool size must match league shape
- Coach top_available is the FULL realistic pool, two-tiered
- Never claim a player has been drafted without picks_made evidence
- Companion beats are grounded or they don't ship (2026-05-21)
- EnrichedPlayer is the canonical resolver for any per-player read combining identity + market + signals + health + inflection inputs (2026-05-27, Phase C2 of `MODEL_LIVE_PLAN.md`)

## Known anti-patterns and quality gates (`docs/invariants/anti-patterns.md`)

- Known anti-patterns (do not do these): Renaming a flag is not a fix; Filtering by `team != null` excludes pre-NFL-draft rookies entirely; Adding a panel for a new idea instead of folding it into the Decision card; Fabricated or always-on companion banter; Hardcoded "next N picks" or canned reactions in companion copy; Strict whole-body validation of LLM auxiliary context sourced from client localStorage; Collapsing every non-OK API response into one generic client error; Unbounded LLM call under a fixed Vercel function limit; Mocking Sleeper in tests when the bug class involves real-API edge cases; Recomputing strategy in a new surface; Adding a parallel "positional run" signal; Hedging in coach output; Reading `starter_slots.hard.QB` or `starter_slots.hard[pos]` as the QB starter count; Hardcoded windows or thresholds in user-facing copy; Adding a standard-league TE down-multiplier; Plays emitted ignoring `format_rules`; Binary starter-gap "hold pick equity" guardrail
- Quality gates worth automating: Em dash blocker; Build before claiming a fix is shipped; `npm test` before claiming a feature ships; For UI changes; For coach prompt changes; For new engine surfaces that compute starter math

## Design lessons (carry forward across refactors) (`docs/invariants/design-lessons.md`)

- Meta-principles (the reasons we refactor): Tuning capacity is the reason to consolidate; Lessons-preservation is a first-class refactor step
- Strategy framing: Lanes over declarations for timeline; Lanes are the strategy declaration
- Engine sources of truth: Engine starter-need binds to LLM contract; KTC harmonization across the FULL pool; Three-tier ranking cascade
- LLM correctness (durable invariants beat soft prompts): Three-layer fixes for LLM hallucinations; Opponent rosters are named, not just counted; Per-league doctrine overrides (DESIGN, not yet wired)
- In-season Coach acceptance criteria (trade questions): "Give me trades for these managers."; "Which of their [position] should I target?"; "Should I trade for player X?"; "What's [opponent]'s biggest hole?"; "Who has [position] depth I could pry loose?"; "What's a fair offer between X (mine) and Y (theirs)?"
- UI + framing principles: Confidence calibration patterns; Smooth curves, not breakpoints; Survival labels are unambiguous
- SWOT framework (the analyst voice): Three voices per quadrant; Rank-based, not absolute thresholds; Force-fill: ≥3 items per quadrant; Posture line anchored on composite rank
- Personalization (Soundboard): Tooltip surface lists are truthful
- Workflow rules: Silent catches must log message + stack; `?diagnose=1` for hub error surface
- Business model: Volume gates over feature gates; Intelligence-analyst positioning
