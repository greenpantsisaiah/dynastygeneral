# Invariants: Design lessons (carry forward across refactors)

Part of the invariants, the hard-won knowledge about our data, architecture and workflow. The index of every rule is `INVARIANTS.md` (generated from these files by `scripts/invariants/render-index.ts`). A lesson edits the rule that owns it; never append a dated rule.

These are the principles every future refactor MUST preserve. When you change how a surface gets its data, where math lives, or how the user expresses judgment, the new architecture must satisfy every lesson below. Each one was born from a specific incident; renaming or "simplifying" them in a refactor without reading their justification is how regressions get reintroduced.

### Meta-principles (the reasons we refactor)

- **Tuning capacity is the reason to consolidate.** [2026-04-27] Refactors exist so the founder can tune ONE place when something feels off and have the change propagate. Code-cleanliness without consolidation of sources-of-truth is decorative, not load-bearing. A "refactor" that moves code around but leaves three implementations of the same concept is a net negative: the same bug class can still hide in three places.
- **Lessons-preservation is a first-class refactor step.** [2026-04-27] Before any architectural move, survey what we've learned and ensure the new design satisfies each lesson. Lessons get lost when commit messages or memory files capture them but the code doesn't enforce them. This register is the canonical source.

### Strategy framing

Synthesis over panels and density as a context modifier are pillars in `docs/invariants/architecture.md`.

- **Lanes over declarations for timeline.** [2026-04-27, planned] A user's strategy is REVEALED by their picks, not COMMITTED upfront. The Decision card should show top candidates per timeline lane (win-now / balanced / future) and reflect the emergent doctrine back to the user. Don't force a binary "lean heavily win-now" declaration that then drives constraint penalties on candidates the user might prefer. The Soundboard's Horizon dial is an OPTIONAL bias on lane weighting, never an override that boxes the user in.
- **Lanes are the strategy declaration.** [retired 2026-05-12] User-declared windows (`declared_window`, WindowsBar, WindowWeightingPrompt, `penalizeForConstraint`) are RETIRED. A roster's strategy is REVEALED by what the user picks. Lane membership (`aggregateRosterIdentity` over the user's actual roster) IS the declaration. The historical "soft penalty" rule below is also retired; the engine no longer applies a window-aware penalty layer.

### Engine sources of truth

One strategy engine, pool completeness, the Coach context contract and the LLM trade-pricing contract are pillars in `docs/invariants/architecture.md`.

- **Engine starter-need binds to LLM contract.** When the LLM contract has a derived field (`qb_starters_max`, `te_starters_max`), the engine MUST consume the same helper (`buildStarterDemand` / `effectiveStarterReqs` from `lib/engine/llm-contract.ts`). Never branch on `starter_slots.hard.X` directly. SF QB starter bug (3c61992) was caused by exactly this drift. Lint rule in `evals/anti-patterns.test.ts` flags `hard.QB` reads in `decision-synthesis/` and `swot/`.
- **KTC harmonization across the FULL pool.** `resolvePlayerValues` runs against the whole available pool, not capped at top 100 by Sleeper search_rank. Players with weaker NFL relevance but real KTC dynasty value (Khalil Shakir, Sam LaPorta) must reach the rerank cascade.
- **Three-tier ranking cascade.** KTC value first (descending), ADP second (ascending), heuristic dynasty_rank third. Strategic Forks rerank uses the same cascade as the hub.

### LLM correctness (durable invariants beat soft prompts)

- **Three-layer fixes for LLM hallucinations.** When Coach claims something structurally wrong (format-blind reasoning, trade math without anchors), DO NOT patch with prompt nudges. Ship: (1) explicit context field (`format_rules.second_qb_starts: true`, `pricing.player_values_present: boolean`), (2) hard system-prompt rule referencing the field by name, (3) pre-LLM precondition that injects `[GUARD]` if context insufficient. All three layers, not one.
- **Opponent rosters are named, not just counted.** Every entry in `<current_state>.opponents[]` ships a `roster` array with every named player on that opponent's team plus KTC value, position rank, and age. Without this, Coach can read "Saquonatraitor has 8 WRs and 2 TEs" but not WHICH WRs and TEs, which makes specific trade-target conversations impossible. Founder report 2026-05-14 surfaced exactly this gap: Coach kept saying "I don't have their specific roster in the snapshot" while the user was trying to plan trades with named opponents. The fix is the per-opponent named-roster field plus the "Opponent rosters are KNOWN. Name specific players" system-prompt rule. Never let Coach claim absence of opponent roster data that exists in its context.
- **Per-league doctrine overrides (DESIGN, not yet wired).** A user's Rankings Lab dials are global (judgment_profiles row, migration 0006). A user with multiple dynasty leagues will reasonably want different doctrines per league: their Win-Now Maxer veterans team plays differently from their Patient Contender rookie team. The data model lives at `league_doctrines` (migration 0013) with sparse dial-override storage + per-league WHY notes + an `enabled_at` flag distinguishing "never opted in" from "opted in and then zeroed." Resolution rule: at read time, start with the global judgment_profile's dials, then overlay any dial explicitly set in the per-league row. Unset dials cascade through. UI plan: a "League-specific tuning" toggle on the league hub header; when off, the global doctrine renders; when on, each dial can be overridden inline. The override storage exists today; the read-time resolver + UI ship in Phase 2.4 follow-up.

#### In-season Coach acceptance criteria (trade questions)

Founder direction 2026-05-14: in-season trade analysis is a load-bearing use case. Coach MUST answer these specific user questions without falling back to "I don't have the data." Each is a regression vector to test against on any Coach context refactor.

- **"Give me trades for these managers."** Coach names specific players on each opponent's roster, pairs them with players from the user's roster, cites both KTC values, and produces an offer shape inside ±15% fairness.
- **"Which of their [position] should I target?"** Coach lists 2-3 named players at that position with values, ranks them as dream / realistic / walk-away tiers, and explains why each tier.
- **"Should I trade for player X?"** Coach reads X's value from the opponent's roster entry, compares to the user's surplus, and produces a concrete return-side offer with named pieces.
- **"What's [opponent]'s biggest hole?"** Coach reads position_counts + roster to identify the shallowest position room AND names the bench/depth players that look most movable from the user's side.
- **"Who has [position] depth I could pry loose?"** Coach scans every opponent's roster, identifies surplus rooms at the position, and ranks 2-3 candidate trade partners by combined need-fit + trade signature (flipper > hoarder > seller > quiet for receptivity).
- **"What's a fair offer between X (mine) and Y (theirs)?"** Coach reads both values, sizes the gap, and constructs a balancing piece from one side's roster to bring the offer inside the fairness band.

Failure mode to ban (anywhere in Coach output): "I don't have [their roster / specific players / values] in the snapshot." Treat any such phrasing as a context-construction bug, not a prompt-tuning gap. Trace to the missing field and ship the three-layer fix.

### Roster + identity correctness

Roster identity, active-draft rosters and every Sleeper quirk live in `docs/invariants/architecture.md` ("Roster identity must be ground-truth verified") and `docs/invariants/sleeper-data.md`.

### UI + framing principles

- **Confidence calibration patterns.** ContenderOutlook gates conclusive tier labels by anchor count. DecisionCard fill_starter_urgent uses warning tone, not danger. ADP-based copy is probabilistic (gap-graduated), not deterministic.
- **Smooth curves, not breakpoints.** Age curves use Gaussian + sigmoid, not stepwise thresholds. Severity labels graduate with magnitude ("slightly past ideal" vs "well past ideal"), not binary fire-or-don't.
- **Survival labels are unambiguous.** Use "Survival likely / coin flip / unlikely" with a percentage that the user can read as "X% chance survives." Avoid framings that read both directions ("Probably gone · 15%" reads as "15% chance gone").

### SWOT framework (the analyst voice)

- **Three voices per quadrant.** Labeled as the one cast of analysts (2026-11-26): Moneyballer (internal id `statistician`: counts, ranks, percentiles), Strategist (internal id `coach`: roster construction, lineup math, starter-room health), Gambler (composite odds, market-implied risk). Voices CAN disagree on the same data.
- **Rank-based, not absolute thresholds.** Clustered league data never crosses absolute cutoffs (myCount >= median + 2). Use top-3 / bottom-3 of 12 so meaningful relative ordering always surfaces.
- **Force-fill: ≥3 items per quadrant.** If rule-based fires don't fill, surface next-tier candidates so briefings always have substance.
- **Posture line anchored on composite rank** (contender / longshot / mid-pack), not whether any rule fired.

### Personalization (Soundboard)

The Soundboard pillars (additive, never a refactor; Argue parked, WHY notes live) are in `docs/invariants/architecture.md`.

- **Tooltip surface lists are truthful.** Each dial's tooltip lists ONLY actual engine touchpoints. If a dial isn't wired, badge it "Pending wiring." Never fictionalize.

### Workflow rules

- **Silent catches must log message + stack.** Wide-pipeline try/catch must log `err.message + err.stack`, not just a tag. Parse external blobs per-entry so one bad row doesn't poison a 5MB cache.
- **`?diagnose=1` for hub error surface.** Append to a league hub URL to render captured silent-catch errors inline.

### Business model

- **Volume gates over feature gates.** Pro tier is "I want to use it a lot," not "I want to unlock features." Free tier gets every killer feature with a daily cap. Per-feature gates only for persistence (cross-device, GDPR export).
- **Intelligence-analyst positioning.** Insights arrive as briefings, not data dumps. User is the general; system is their analyst team. Founder advised generals/CEOs/Shark Tank investors; bake into product surfaces and marketing.
