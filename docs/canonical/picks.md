# Canonical sources: Picks, drafts and pick value

One function owns each computation below. Import it; never write a parallel one. The index of every domain is `CANONICAL_SOURCES.md` (generated from these files by `scripts/canonical/render-index.ts`). Add a new entry to the file that fits, using the template in `docs/canonical/README.md`.

### Pick owner resolution (trade-aware)

- **Canonical**: `rosterAtPickNo(args)` in `src/lib/sleeper/pick-resolution.ts`
- **Returns**: `number | null` (effective roster_id, after applying season-matched traded_picks override)
- **Inputs**: `pickNo`, `totalTeams`, `season`, `draft: { type, reversal_round, slot_to_roster_id, picks_made?, traded_picks }`
- **Bootstrap exceptions** (allowed to construct the override map directly, because they produce the snapshot shape downstream consumes): `resolveDraftState.effectiveRosterIdForPickNo` in `src/lib/sleeper/draft-state.ts`, `buildMyPickSchedule` in `src/lib/strategy/league-state/snapshot.ts`
- **Anti-pattern**: building a `Map<\`${round}:${original_owner}\`, current_owner>` lookup inline in any other file. Lint rule "no inline traded_picks override-map construction" enforces this.
- **Bug class avoided**: 2026-05-06 "Decision title says 2 ahead but banner says 11 ahead." Three independent implementations drifted; we patched two and the third stayed wrong.

### Projected rookie-draft slot (where a held 1st lands)

- **Canonical**: `projectedDraftSlots(rosters, basis?)`, `slotLabel(slot)`, `draftSlotBasisFor(snap)` and `slotBasisWords(basis, { final? })` in `src/lib/players/future-picks.ts`
- **Returns**: `Map<roster_id, { lo, hi }> | null`: the slot each team's next 1st projects to from current standings (worst record first, a tie counts half a win). Teams level on record share a range ("1.02 or 1.03"); the snapshot has no points tiebreak, so no order is guessed. Null before any game is played.
- **Consumers**: `PlanRead.nextFirsts` (`posture/plan-read.ts`, the next draft's 1sts a team holds with their original owner's record) and `pickSlotsLine` (`posture/plan-card.ts`), printed in the plan's hold while trades are closed for a build, a team out of the race, or a team holding another team's 1st. The brief and the league page both render that hold.
- **Basis (#786, 2026-12-20)**: the order follows the league's own rule. `buildStrategySnapshot` sets `snap.draft_order` from `draftOrderRuleFor(league)` (`players/draft-order-rule.ts`, cached 6 hours, no fetch for a league with no prior season or a redraft league) and every roster carries `max_points` (Sleeper `ppts` + `ppts_decimal`). `draftSlotBasisFor(snap)` reads "max_points" only when the rule detected is max points and every roster has the number; otherwise "record". Under max points the lowest max points picks first, the standing prints as "1,956.3 max points", and the label is `slotBasisWords`: "by max points so far" (final: "by final max points"), else "by current standings" (final: "by final record"). Every consumer passes the basis: the plan read (`PlanRead.slotBasis`, `nextFirsts[].standing`), the plan card, the brief and offseason brief, the scout offseason card (`DraftTop.basis`, `offseasonDraftNote`), the welcome email and Coach `holds_your_picks` (`slot_basis`).
- **Rule**: always labelled with its basis. It is a projection, not the league's draft order (Sleeper leagues may order by playoff finish, lottery or max points; only max points is projected differently today).
- **Distinct**: `tierOf` in `verdict/load.ts` prices a buyer's next 1st as Early / Mid / Late from the simulator's mean wins (FantasyCalc's three price bands), a market tier, not a slot.
- **Anti-pattern**: sorting rosters by wins inline to say where a pick lands, or projecting by record in a league `draftSlotBasisFor` reads as max points.
- **Bug class avoided**: #786 (Dynasty Disasters drafts by max points; the plan card said Mt. St. Henry's 1st lands 1.02 to 1.04 by record, when it lands 1.05), locked by `evals/draft-order-slots.test.tsx` (real-league snapshot plus the draft-order history fixture). Council #258 (Sam, Vic, Kelsey): losing dynasty teams holding 2027 1sts saw no read on where those picks land. Locked by `evals/dynasty-plans.test.ts` section 8 (real-league snapshot).

### Draft-order rule (how a league orders its next rookie draft)

- **Canonical**: `detectDraftOrderRule({ pairs })` (pure) and `loadDraftOrderRule({ leagueId, source? })` (walks `previous_league_id`, up to 3 seasons) in `src/lib/players/draft-order-rule.ts`.
- **Returns**: `DraftOrderRuleResult` = `{ rule: "reverse_record" | "max_points" | "toilet_bowl" | "playoff_finish" | "unknown", basis: "detected" | "detected_tie" | "no_history" | "no_match", season?, matched_slots?, total_slots?, tied_with?, toilet_bowl_order?, note? }`. A rule is detected only when it reproduces every non-playoff slot of the rookie draft that followed the prior season (ties on record then points for count as a group; a tie is half a win). Among detected rules the one matching more slots wins; equal ranks go to the most specific (toilet_bowl, playoff_finish, max_points, reverse_record) with `basis: "detected_tie"`. Fewer than 3 non-playoff teams is `no_match` (too thin to tell rules apart).
- **Inputs**: the prior season's rosters (`settings.wins/losses/ties/fpts/ppts`), its winners and losers brackets, and the draft whose `season` is the prior season plus one (`draft_order`, else `slot_to_roster_id`). `draft_order` names the ORIGINAL slot owner, so traded picks do not move a slot.
- **Rule**: a league with no usable history reads `unknown` / `no_history`; callers print "by record, not confirmed". `projectedDraftSlots` stays the reverse-record projection of where a pick lands; this says which rule the league plays by. Every failure path logs `[draft-order-rule:*]`.
- **Fixture**: `evals/fixtures/real-leagues/draft-order-history/<username>.json`, captured by `scripts/capture-draft-order-history.ts` in the weekly capture-snapshot workflow.
- **Anti-pattern**: a surface that assumes reverse record, or sorts rosters by wins to say which way "optimize the pick" points, without asking this.
- **Bug class avoided**: #833 (2026-12-19). The rule decides the direction of the advice (a loss helps under reverse record, a win helps when the consolation winner picks first, lineups move nothing under max points); Sleeper has no setting for it. Locked by `evals/draft-order-rule.test.ts`.

### User pick schedule (trade-aware, density-classified)

- **Canonical**: `snap.draft.my_pick_schedule` (built by `buildMyPickSchedule` in `src/lib/strategy/league-state/snapshot.ts`)
- **Returns**: `PickScheduleEntry[]` ordered by pick_no, traded-away picks already filtered out, traded-in picks included, density classifications attached
- **Anti-pattern**: walking `1..maxPicks` and re-deriving "which picks are mine" with traded_picks lookups. Use `my_pick_schedule[i]` directly.

### Survival probability + availability bucket

- **Canonical pct**: `survivalPctFor(args)` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- **Canonical bucket**: `availabilityFromPct(pct)` in the same file (re-derives `likely_here` / `coin_flip` / `probably_gone` from the pct so text and badge always agree)
- **Math**: `P(survives) = ∏ (1 - position_demand[pos] × within-position-rank-share[rankIdx])` across every pick in the gap. Per-position rank shares calibrated to dynasty mock-draft observation.
- **Fallback**: when the player is not ranked at a skill position, falls back to a 90/50/15 ADP bucket lookup (the legacy path) gated by `availabilityAt`. The fallback is internal to `survivalPctFor` and not visible to callers.
- **Anti-pattern 1**: hardcoded `90 : 50 : 15` ternary lookups outside the canonical. Lint rule "no hardcoded 90/50/15 survival-pct bucket lookup" enforces this.
- **Anti-pattern 2**: deriving the bucket from anything other than the pct (e.g., re-classifying gap arithmetic in a body-text template). The bucket comes from the pct; the pct comes from the canonical. One probability, one classifier.
- **Bug class avoided**: 2026-05-06 "every lane shows 50% even with very different position-need contexts." 2026-04-25 "ADP -3 in round 15 rendered 15% bar but is actually ~50/50." 2026-04-29 "available pool past consensus rendered probably_gone but should have been likely_here."

### Survival window (which slot survival is computed TO)

- **Canonical**: `computeSurvivalWindow(snap, schedule)` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- **Returns**: `SurvivalWindow` = `{ live_pick_no, target_pick_no, from_pick_no, to_pick_no, kind: "pre_turn" | "at_turn" }`
- **Rule**: `from_pick_no` + `to_pick_no` are the (exclusive, exclusive) bounds for the opponent gap walk. `target_pick_no` is what the rest of the engine treats as "the user's next slot" for ADP-gap copy and downstream consumers.
- **Pre-turn** (live pick on the clock < user's first upcoming pick): walks live → user's first pick. The user's question is "will this player be there when my turn comes."
- **At-turn** (live === user's first upcoming pick): walks user's first pick → first CONTESTED next slot. Back-to-back consecutive picks (snake wraparound, traded slots) are skipped because they contribute zero opponent contention.
- **Anti-pattern**: setting `nextUserPickNo = schedule[1]?.pick_no` inline without going through this helper. That was the old broken behavior: pre-turn showed 100% survival on candidates with 37 picks of cushion before the user's turn; at-turn back-to-back ownership showed trivial 100% on every candidate.
- **Bug class avoided**: 2026-05-19 founder report (lincolnenglish / Finders Keepers). Skattebo "coin flip 40%" with 37 picks of cushion (real ~3%); DeVonta Smith "likely here 100%" with 2-3 opponents about to pick (real ~70%); every Win-Now-lane candidate trivially 100% for back-to-back owners. Locked by `evals/survival-window.test.ts`.

### Opponent gap analysis (per-position demand in the gap before user's next pick)

- **Canonical**: `analyzeOpponentsInGap(args)` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- **Returns**: `OpponentGapAnalysis` with per-opponent `position_demand` (normalized 0..1 across QB/RB/WR/TE), aggregate demand, and primary opponent
- **Inputs**: snapshot, `fromPickNo`, `toPickNo` (the half-open window from `computeSurvivalWindow`). Pass the window directly; do not pass `current` or `nextUserPickNo` shapes.
- **Internal**: uses `rosterAtPickNo` (the canonical above) to attribute pick numbers to rosters
- **Anti-pattern**: re-walking the gap to compute "what does opponent X need" anywhere else. Consume the gap analysis result. Also: deriving `fromPickNo` / `toPickNo` inline rather than going through `computeSurvivalWindow`.

### KTC-anchored pick values

- **Canonical**: `startupPickValue(round, slot, format)` (and `SUPERFLEX_PICK_MULTIPLIER`) in the pricing layer
- **Use**: every place a pick number needs a market value (Coach pricing block, trade routes, decision/trade endpoint)

### Per-pick EV (EV-bank delta math)

- **Canonical**: `perPickEv(value, pickNo, adp)` in `src/lib/strategy/ev-bank/formula.ts` (with the shared `round2`)
- **Returns**: `number` (RAW, unrounded) = `(value / 100) * (pickNo - adp)`. The ADP-noise envelope passes a shifted adp (`adp + shift`); there is no separate shifted function.
- **Rounding rule**: `perPickEv` does NOT round. Callers round where they currently do: the EV bank rounds the summed total (`analyze.ts`, `league.ts`) while per-candidate surfaces round each value (`whatif.ts`, `candidate-bits.tsx`, `companion/debate.ts`). One formula, caller-owned rounding, so the two rounding regimes stay exact.
- **Consumers**: `ev-bank/analyze.ts`, `ev-bank/league.ts`, `decision-synthesis/whatif.ts`, `the-call/candidate-bits.tsx`, `companion/debate.ts`.
- **Anti-pattern**: writing `(value / 100) * (pick - adp)` inline, or re-defining a local `round2`. Lint rule "no inline per-pick EV formula (use perPickEv canonical)" bans the `/ 100) * (` signature outside `formula.ts`.
- **Bug class avoided**: 2026-05-23 architecture audit found 5 independent copies of the formula and 5 of `round2`; the hub's inline copy had drifted enough to warrant a comment admitting it duplicated the EV bank. A calibration change to the EV math would have had to be made in five places. Note `aar/page.tsx` `adp_delta = pick_no - adp` (the signed ADP distance) and `companion/classify.ts` `expected_value / 100` (a stored-value normalization) are DISTINCT metrics, not this formula.

### Opponent pick-trade signature (pick_seller / pick_hoarder / pick_flipper / pick_quiet)

- **Canonical**: `buildOpponentTradeHistory({ rosterId, tradedPicks, currentSeason })` in `src/lib/strategy/opponents/trade-history.ts`; read `.signature` (type `TradeSignatureLabel`).
- **Returns**: `OpponentTradeHistory` (picks sent / received, net, future vs current split, `signature`, plain-text `summary`). Skips traded_picks entries where `original_owner === current_owner`; flipper = volume >= 4 with |net| <= 1; quiet below volume 2; hoarder net >= 2; seller net <= -2.
- **Consumers**: Coach opponent cards (`api/coach/[leagueId]/route.ts`), hub opponent cards (`leagues/[leagueId]/page.tsx`), the AAR dossier, and the Trade Opportunities partners (`trade-opportunities/detect.ts`, via `pickTradeSignature`, a thin wrapper).
- **Anti-pattern**: a local function that re-counts `traded_picks` and returns a signature literal. Lint "no local pick-trade signature derivation (use buildOpponentTradeHistory)" bans a `tradeSignature*` function or a `return "pick_seller|hoarder|flipper"` outside the canonical.
- **Bug class avoided**: 2026-11-23 `detect.ts` carried a private `tradeSignatureFor` fork (no self-owned skip, single volume >= 4 gate, no flipper net band), so the Trade Opportunities panel labeled an opponent (for example sent 3 / received 0: quiet vs seller) differently from Coach and the hub. Locked by `evals/opponent-trade-history.test.ts` and the lint.

### Available player pool

- **Canonical**: `getAvailablePlayers(...)` (filtered by `picks_made` during a live draft, `isLiveDraft`; by the rosters' `player_ids` alone otherwise) + KTC harmonization across the FULL pool
- **Rule**: same gate as `ownedPlayerIds`. Once the draft is complete the pick log is history, so a drafted-then-dropped player is a free agent. The integrity check "drafted_in_available" reads the same gate. Bug class: 2026-12-15 (QA on #739), Jayden Daniels and Matthew Stafford, QB1s on no roster in Imaginary Football, and Pat Bryant in Europa were never offered as adds because the pool still excluded every drafted player all season. Locked by `evals/waiver-pool-starts.test.ts` (real-league snapshot, every league).
- **Anti-pattern**: filtering by `team != null`. Pre-NFL-draft rookies have `team: null`; the filter silently excludes them. Lint rule "no team!=null player-pool filter" enforces this.

### Future rookie pick market value (trade asks)

- **Canonical**: `resolveFuturePickValues({ isSuperflex, isPpr, isHalfPpr })` in `src/lib/players/values.ts`, keyed by `futurePickKey(season, round)`
- **Returns**: `Map<"season:round", number>` on the SAME 0-100 scale as player values: FantasyCalc prices picks in its player feed, so `normalizeFantasyCalcValues` runs one normalization (top-3 average) over both. Only the slot-unknown entry ("2027 1st") is read; the Early/Mid/Late variants need a draft slot we do not know.
- **Inputs**: league format. Ownership comes from `computeOwnedFuturePicks` (traded_picks aware).
- **Scoring alignment**: players are priced through the `VALUE_MODE` blend, picks have no rubric, so `alignPicksToScoring` (value-mode.ts) shifts each pick by the median scoring-minus-market of players with a market value within 15% of it. In market mode the shift is 0. Without it a pick would read slightly rich next to a player of equal market value in the "about even" band.
- **Emailed trades**: the weekly brief saves each emailed trade item (`emailedTradeRows` / `saveEmailedTrades`, table `emailed_decision_items`, migration 0019); `/home` and the league page show it as emailed until its trade-by time (`loadEmailedTrades` + `overlayEmailedTrades` in `src/lib/decisions/emailed.ts`). Each emailed trade is re-checked against today's rosters first (`emailedTradeOff`: the lead player still the user's, the opening ask's players still on the buyer's roster via `DeskLeague.playersByManager`); one that is off is not shown, today's read in that league drops the email chip, and an "Emailed trade" card in that league (`EmailedTradeNote`, returned by `composeWeekDecisions` as `tradeNotes`, rendered by /home and the league page through `HoldCard`) says what the brief said and the fact that changed, logged `[emailed-trade:stale]` (#727, locked by `evals/emailed-items-recheck.test.ts`). Anti-pattern: re-deriving an emailed trade live in the app before its deadline, or pinning one whose pieces have moved.
- **Scored price (THE one every surface reads)**: `scoredFuturePickValues(args)` in `src/lib/players/value-mode.ts` = `resolveFuturePickValues` + `alignPicksToScoring`; `futurePickPriceList(values, season)` turns it into the LLM list ("2028 1st", "2027 1st (late)"). LLM pricing blocks build picks through `buildPickPricing` (`engine/llm-contract.ts`): `future_pick_values` always (none in redraft), startup-slot `pick_values` only while the current draft is pre_draft / drafting / paused.
- **Consumers**: `attachAskLadders` in `strategy/verdict/load.ts`, so a sell card can ask for "their 2028 1st plus their 2028 4th" when no bench player fits (Isaiah, 2026-11-27: "what would I trade Warren for?"); the pasted-offer check (`engine/offer-pricing.ts`); Coach and the decision endpoints (`pricing.future_pick_values`).
- **Bug class avoided (2026-12-10)**: Coach had no future-pick prices, so it priced Sweat91's 2028 1st at "~60" and a 2027 2nd at "~48" from a hand table in the system prompt (R1=100, R2=60, year decay) plus the startup curve, while this canonical said 22 and 16; its "fair" Woody Marks offer overpaid by about a third. Locked by `evals/coach-trade-pricing.test.ts` (real-league snapshot), which also fails if a surface calls `resolveFuturePickValues(` directly.
- **Distinct (NOT this canonical)**: `startupPickValue` (startup draft slots) and `valueForFuturePick` (the scout's 180-point roster-strength scale). Neither composes with player values in a trade ask.
- **Anti-pattern**: pricing a future pick for a trade ask from the scout scale or a hand-written round table.
- **Bug class avoided**: a trade card that names a buyer but no return, or tells the user to "ask for their draft picks" with no pick named.

### Your picks held by others (counterparty motive)

- **Canonical**: `yourPicksHeldByOthers(args)`, `slotTier`, `findOwnPickAsks`, `ownPickAskCorrection` in `src/lib/players/pick-stakes.ts`.
- **Returns**: per opponent that owns one of the user's own future picks (next three seasons): the picks, the next draft's projected slot (`projectedDraftSlots` on the league's basis, labelled by `slot_basis`), its price at that band and at early / mid (`pricing.future_pick_values`), and one motive sentence: they gain when the user loses, so asks come from their other assets.
- **Consumers**: Coach `opponents[i].holds_your_picks` (lint-mirrored in `REQUIRED_IN_COACH`), the system-prompt rule "Model the other side", and the route's post-model check (`[coach:own-pick-ask]`, opens an incident, appends a correction).
- **Sell card asks (#612)**: `askablePicks({ buyerRosterId, sellerRosterId, ... })` is the one list of a buyer's picks a seller may ask for: the seller's own picks are never in it. `attachAskLadders` (`verdict/load.ts`) builds every pick rung from it with `AskRung.from` (the original owner) and puts `BuyerRead.stake` on a buyer who holds the seller's picks; the card prints `stakeCardLine` (`askLine` and the no-ladder `verdictLine` in `trade-desk/render.ts`). The brief lint fails a card whose rung is the seller's own pick and logs `[trade-desk:own-pick-ask]`. Locked by `evals/ask-ladder-pick-stakes.test.ts` (real-league snapshot, Dynasty Disasters).
- **Anti-pattern**: a trade ask that tells the user to get their own pick back from the manager who holds it, or that prices a deal with that manager at player value alone.
- **Bug class avoided**: 2026-12-11 Isaiah, Dynasty Disasters: Chris (Tight Cheeks Shop) held Isaiah's 2027 1st (1.01) and wanted Stroud so Isaiah would score less; Coach told Isaiah to ask for that 1st back. Locked by `evals/coach-counterparty-motive.test.ts` (real-league snapshot) and test-set row r016.
