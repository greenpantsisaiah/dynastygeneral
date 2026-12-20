# Dynasty General · Canonical Sources

Generated from `docs/canonical/*.md` by `scripts/canonical/render-index.ts`; CI fails if stale. Edit the domain file, never this index.

For each computation class, the one function that owns it (116 domains). Find your domain below, then read only that entry in its file (`grep -n '^### ' docs/canonical/<file>.md`). CI backs the canonicals with `evals/anti-patterns.test.ts`.

## Rules of engagement

1. Before adding a helper that returns a number, label, or boolean used in user-facing copy or scoring, find the domain here.
2. If the domain has a canonical, IMPORT it. Do not re-implement.
3. If the domain has no canonical, decide whether yours becomes the canonical (add an entry to the domain file that fits, template in `docs/canonical/README.md`) or whether you can extend an existing one.
4. An existing duplicate not listed here is a bug. Consolidate; add the entry.

## Growth, billing, spend and operations (`docs/canonical/business.md`)

- Site origin (www, never the apex): `SITE_ORIGIN` in `src/lib/site-url.ts`
- Stripe webhook delivery (inbound webhooks never redirect): `canonicalWebhookUrl` in `src/lib/stripe/webhook-health.ts`
- Production incident log: `recordIncident` in `src/lib/ops/incidents.ts`
- Signup source attribution (which channel sent a signup): `parseSignupSource` in `src/lib/growth/signup-source.ts`
- Signup funnel events (visits to accounts, per channel): `outcomeForBranch` in `src/lib/growth/funnel.ts`
- Product usage events (activation and week-2 return): `recordPageView` in `src/lib/growth/product-events.ts`
- Weekly growth funnel (visits, signups, usage, email, paid): `buildWeeklyFunnel` in `src/lib/growth/weekly-funnel.ts`
- Paid count (paying vs free trial, both growth reports): `customerPaidRows` in `src/lib/growth/paid.ts`
- Daily growth stats (Isaiah's morning report): `buildDailyFunnel` in `src/lib/growth/daily-funnel.ts`
- Feature flags and experiments: `FLAGS` in `src/lib/flags/registry.ts`
- Founder Pro price (every surface that prints or charges a Pro price): `FOUNDER_PRO` in `src/lib/billing/founder-pro.ts`
- Model spend accounting (cost per call, per user): `costUsd` in `src/lib/budget.ts`
- Spend pace (month to date against each approved cap): `SPEND_CAPS` in `src/lib/growth/spend-pace.ts`
- Daily model budget pause (what users see, who hears): `checkBudget` in `src/lib/budget.ts`

## Coach (`docs/canonical/coach.md`)

- Coach injured-player check (no Out / IR player called a starter): `findInjuredStarterClaims` in `src/lib/coach/injured-starter.ts`
- Coach trade direction (a stated offer's sides, checked after the reply): `buildLiveOffer` in `src/lib/coach/live-offer.ts`
- Coach conversation boundary (what history Coach reads): `conversationStartIndex` in `src/lib/coach/conversation.ts`
- Coach reply hygiene (no field names on a phone): `scrubFieldNames` in `src/lib/coach/reply-hygiene.ts`
- Trade window and season clock for Coach (league_state): `tradeWindow` in `src/lib/strategy/verdict/trade-window.ts`
- Coach lineup call (this week's start/sit for Coach): `loadCoachLineupCall` in `src/lib/coach/lineup-call.ts`
- Coach prompt (system prompt, current_state payload, guards): `buildCoachPrompt` in `src/lib/coach/build-prompt.ts`

## Companion beats and look-back (`docs/canonical/companion.md`)

- Companion beat classification (the emotional ROI loop): `classifyBeats` in `src/lib/strategy/companion/classify.ts`
- Beat phrasing (Voice A, scoped 'we'): `phraseBeat` in `src/lib/strategy/companion/voice.ts`
- Beat priority (what surfaces first): `rankBeats` in `src/lib/strategy/companion/priority.ts`
- Expectation ledger (companion memory): `ExpectationRecord` in `src/lib/companion/ledger.ts`
- Debate-beat reconstruction (the "you took Y over the call X" beat): `reconstructPickDebate` in `src/lib/strategy/companion/debate.ts`
- Look-back grading (last week's calls, checked): `gradeGameDayCalls` in `src/lib/email/trade-desk/look-back.ts`

## Copy helpers (`docs/canonical/copy.md`)

- Ending a sentence on a name (one period): `endSentence` in `src/lib/voice/end-sentence.ts`
- Count nouns and joined lists (singular or plural, long lists capped): `countNoun` in `src/lib/voice/count-noun.ts`
- Client fetch errors (no raw "Failed to fetch" on a screen): `friendlyFetchError` in `src/lib/http/fetch-error.ts`

## Email (`docs/canonical/email.md`)

- Deliverable recipient (can this address get mail): `isDeliverableAddress` in `src/lib/email/recipient.ts`
- Email list subscriptions (who gets which email): `LISTS` in `src/lib/email/subscriptions.ts`
- Email audience (test account or customer, one copy per person): `audienceFor` in `src/lib/email/audience.ts`
- Email render drift (preview notice vs broadcast): `renderFingerprint` in `scripts/lib/render-fingerprint.cjs`
- Email send slots by season (which notices are due, Game Day off after the regular season): `approvalSlots` in `src/lib/email/approval-slots.ts`
- Weekly brief send time (next brief day): `nextBriefSend` in `src/lib/email/brief-schedule.ts`
- Offseason brief (after the NFL regular season): `offseasonFacts` in `src/lib/email/build-brief.ts`

## Decision engine: context, pool, standing decision, plays (`docs/canonical/engine.md`)

- LLM trade-pricing block: `src/app/api/coach/[leagueId]/route.ts`
- Per-request league context (one snapshot + strategy + priced pool): `buildLeagueContext` in `src/lib/engine/league-context.ts`
- Priced decision pool (the synthesize prelude): `buildPricedPool` in `src/lib/strategy/decision-synthesis/priced-pool.ts`
- Standing decision (single production path): `resolveStandingDecision` in `src/lib/strategy/decision-synthesis/decision-bundle.ts`
- Structural constraint state (hold-pick-equity gating): `analyzeLeagueRead` in `src/lib/strategy/league-read/analyze.ts`
- Decision-rule scoring (multi-candidate differentiation): `push` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- Play state (the Plays panel): `derivePlayState` in `src/lib/strategy/plays/state.ts`
- Play urgency (per-partner survival rolled up): `survivalPctFor` in `decision-synthesis/synthesize.ts`
- Play coverage (built / missing read off the user's roster): `derivePlayCoverage` in `src/lib/strategy/plays/coverage.ts`
- Play format gates (engine emission gate): `playFormatGates: Record<PlayType, FormatGates>` in `src/lib/strategy/plays/catalog.ts`

## /home, keep-or-sell, adds and drops (`docs/canonical/home-and-adds.md`)

- Emailed claims on /home (one claim set per week): `claimItems` in `src/lib/decisions/items.ts`
- The week's decisions (/home and the league page): `loadWeekInputs` in `src/lib/decisions/week-decisions.ts`
- Eliminated-team read (out of the fantasy playoffs): `eliminatedRead` in `src/lib/email/trade-desk/eliminated.ts`
- Keep-or-sell card under a hold (league page): `keepOrSellView` in `src/lib/decisions/keep-or-sell-view.ts`
- /home move count (the headline when lineups lead): `lineupLeadHeadline` in `src/lib/decisions/home-headline.ts`
- Roster room + drop candidates (add/drop advice): `rosterRoom` in `src/lib/roster/roster-room.ts`
- The three analysts on a drop (one engine path): `dropVoices` in `src/lib/roster/drop-voices.ts`
- Waiver claims (weekly brief "Worth claiming"): `waiverClaims` in `src/lib/email/trade-desk/waivers.ts`

## Lineups and start/sit (`docs/canonical/lineups.md`)

- Start/sit comparison (bench vs starter, this week): `swapEdge` in `src/lib/email/game-day/lineup.ts`
- Expected-points inputs sentence (what the engine's number was built from): `blendInputs` in `src/lib/email/game-day/expected-words.ts`
- Lineup move order (which move prints first): `moveOrder` in `src/lib/email/game-day/panel.ts`
- League auto-sub policy (lineup advice): `readAutoSubPolicy` in `src/lib/sleeper/auto-sub.ts`
- Free agent for a hole (one player per empty or lost starting spot): `pickHoleFreeAgent` in `src/lib/roster/free-agent-pick.ts`

## Odds, verdicts and trade offers (`docs/canonical/odds-and-trades.md`)

- Season simulator (playoff and title odds, in-season): `simulateSeason` in `src/lib/strategy/verdict/season-sim.ts`
- Playoff title odds (live bracket): `simulateBracket` in `src/lib/strategy/verdict/bracket-sim.ts`
- Playoff game chance basis and the lineup read: `GAME_CHANCE_BASIS` in `src/lib/strategy/verdict/format-odds.ts`
- Printed odds (one rounding rule for every simulated chance): `formatOdds` in `src/lib/strategy/verdict/format-odds.ts`
- Week clock and offseason drop wording (home kicker, keep-or-sell): `weekPhase` in `src/lib/decisions/week-clock.ts`
- Contend-or-sell verdict (sell package, buyers, three voices): `buildContendOrSellVerdict` in `src/lib/strategy/verdict/compose.ts`
- Trade offer construction (what to ask, what to give): `buildAskLadder` in `src/lib/strategy/verdict/ask.ts`

## Picks, drafts and pick value (`docs/canonical/picks.md`)

- Pick owner resolution (trade-aware): `rosterAtPickNo` in `src/lib/sleeper/pick-resolution.ts`
- Projected rookie-draft slot (where a held 1st lands): `projectedDraftSlots` in `src/lib/players/future-picks.ts`
- Draft-order rule (how a league orders its next rookie draft): `detectDraftOrderRule` in `src/lib/players/draft-order-rule.ts`
- User pick schedule (trade-aware, density-classified): `snap.draft.my_pick_schedule` in `src/lib/strategy/league-state/snapshot.ts`
- Survival probability + availability bucket: `survivalPctFor` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- Survival window (which slot survival is computed TO): `computeSurvivalWindow` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- Opponent gap analysis (per-position demand in the gap before user's next pick): `analyzeOpponentsInGap` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- KTC-anchored pick values: `startupPickValue(round, slot, format)` (and `SUPERFLEX_PICK_MULTIPLIER`) in the pricing layer
- Per-pick EV (EV-bank delta math): `perPickEv` in `src/lib/strategy/ev-bank/formula.ts`
- Opponent pick-trade signature (pick_seller / pick_hoarder / pick_flipper / pick_quiet): `buildOpponentTradeHistory` in `src/lib/strategy/opponents/trade-history.ts`
- Available player pool: `getAvailablePlayers(...)` (filtered by `picks_made` during a live draft, `isLiveDraft`; by the rosters' `player_ids`...
- Future rookie pick market value (trade asks): `resolveFuturePickValues` in `src/lib/players/values.ts`
- Your picks held by others (counterparty motive): `yourPicksHeldByOthers` in `src/lib/players/pick-stakes.ts`

## Plan, team build, season phase and standings (`docs/canonical/plan-and-season.md`)

- Plan vocabulary (the six postures, one set of words): `planName` in `src/lib/strategy/posture/plan.ts`
- Season plan (redraft and best-ball leagues): `buildSeasonPlan` in `src/lib/strategy/posture/season-plan.ts`
- Team build (how a roster is built, the builds map): `classifyLeagueBuilds` in `src/lib/strategy/build/classify.ts`
- League scout (every team in one league, and how to beat each): `loadLeagueScout` in `src/lib/scout/league-scout.ts`
- Season phase (in season, after the deadline, NFL postseason, new season): `seasonPhase` in `src/lib/strategy/verdict/season-phase.ts`
- Offseason read (top rookie picks, age watch, who is selling): `offseasonRead` in `src/lib/scout/offseason.ts`
- Strategy windows + archetype lean: `buildLeagueSnapshot → rankArchetypes → computeWindows`
- League standings (record and place): `sortedStandings` in `src/lib/strategy/standings.ts`

## Player value, signals and the rubric (`docs/canonical/player-value.md`)

- Market divergence (ADP vs trade-value rank): `readMarketDivergence` in `src/lib/players/market-divergence.ts`
- Player + team signals readers (production `player_signals` / `team_signals`): `getPlayerSignalsMap` in `src/lib/players/player-signals.ts`
- Historical OL-grade reader (vintage PFF run/pass grades for backtest): `loadHistoricalOlGrades` in `src/lib/signals/historical-ol-grades.ts`
- Live rubric wiring (`evaluate()` per player): `evaluateForPlayer` in `src/lib/engine/evaluation/wiring.ts`
- Rubric evidence labels (evidence rows in plain words): `evidenceLabel` in `src/lib/engine/evaluation/evidence-labels.ts`
- Enriched player resolver (identity + market + signals + health + inflection in one object): `resolveEnrichedPlayer` in `src/lib/players/enriched-player.ts`
- Market-value credit (FantasyCalc attribution): `FANTASYCALC_URL` in `src/lib/attribution/values-credit.ts`

## Players: position, role and age (`docs/canonical/players.md`)

- Player position normalization (DEF = DST): `normalizePosition` in `src/lib/strategy/archetypes/schema.ts`
- Player position (two-way players): `playerPosition` in `src/lib/strategy/archetypes/schema.ts`
- Opportunity profile (earned-role usage read): `buildOpportunityProfile` in `src/lib/players/season-stats.ts`
- Opportunity role read (trend + display string): `readOpportunity` in `src/lib/players/opportunity-read.ts`
- Inflection card split, room and examples (every aging and rookie card): `blendPrior` in `src/lib/engine/inflection/resolve.ts`
- Inflection opportunity signal (aging-cliff role trend): `buildOpportunitySignal` in `src/lib/engine/inflection/opportunity-signal.ts`
- Inflection cards by league type (one-season leagues drop aging cards in-season): `keepForLeague` in `src/lib/engine/inflection/from-snapshot.ts`
- Route participation (WR / TE, per-season nflverse proxy): `buildRouteParticipation` in `src/lib/signals/nflverse.ts`
- Draft capital (`draft_pick_overall`): `getDraftPickMap` in `src/lib/players/draft-capital.ts`
- Age effect (position-conditioned aging curve): `ageRetention` in `src/lib/players/age-curve.ts`
- Role opening (a teammate's injury opens the job): `roleOpenings` in `src/lib/players/role-opening.ts`
- Recent production (is he actually playing): `recentProductionReader` in `src/lib/players/recent-production.ts`
- Short player names (surname only when it is unique on the roster): `shortNamer` in `src/lib/players/short-name.ts`

## Rosters, managers and league format (`docs/canonical/roster.md`)

- Roster identity (is this my roster, co-owner-aware): `isRosterOwnedBy` in `src/lib/sleeper/roster-identity.ts`
- Manager identity + player ownership for Coach (one manager, several names): `managerIdentities` in `src/lib/coach/league-identity.ts`
- Roster ownership (which players a roster owns right now, draft-status-gated): `ownedPlayerIds` in `src/lib/sleeper/roster-ownership.ts`
- Starter requirements: `effectiveStarterReqs` in `src/lib/engine/llm-contract.ts`
- Format rules block (LLM contract): `buildFormatRulesFromSnapshot` in `src/lib/engine/llm-contract.ts`
- League position scarcity (per-position demand across rosters): `buildLeaguePositionContext` in `src/lib/strategy/decision-synthesis/synthesize.ts`
- Roster-fit math (position room health, starter need scoring): `buildPositionRoomHealth` in `src/lib/engine/roster-fit.ts`
- Startable / stable depth (quality-calibrated position counts): `buildPositionDepth` in `src/lib/engine/roster-fit.ts`
