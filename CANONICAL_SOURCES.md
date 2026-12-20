# Dynasty General · Canonical Sources

This file is the index of "for each computation class, the one function that owns it." A fresh Claude session lands here BEFORE writing any code that touches the same domain. Read the relevant section before introducing a new helper. If you can't find a domain that fits, ADD an entry to this file before merging the new helper.

The bug class this prevents: two parallel implementations of the same concept, drifting independently. We've shipped at least four of these (ADP filters, pick-owner resolution, gap-text classifiers, survival pct buckets) and each one cost user trust. CI now backs this file via `evals/anti-patterns.test.ts`.

## Rules of engagement

1. Before adding a helper that returns a number, label, or boolean used in user-facing copy or scoring, search this file for the domain.
2. If the domain has a canonical, IMPORT it. Do not re-implement.
3. If the domain has no canonical, decide whether yours becomes the canonical (add an entry here) or whether you can extend an existing one. Don't ship a new helper without a decision recorded.
4. If you find an existing duplicate not yet listed here, treat it as a bug. Consolidate; add the entry.

## Computation classes

### Pick owner resolution (trade-aware)

- **Canonical**: `rosterAtPickNo(args)` in `src/lib/sleeper/pick-resolution.ts`
- **Returns**: `number | null` (effective roster_id, after applying season-matched traded_picks override)
- **Inputs**: `pickNo`, `totalTeams`, `season`, `draft: { type, reversal_round, slot_to_roster_id, picks_made?, traded_picks }`
- **Bootstrap exceptions** (allowed to construct the override map directly, because they produce the snapshot shape downstream consumes): `resolveDraftState.effectiveRosterIdForPickNo` in `src/lib/sleeper/draft-state.ts`, `buildMyPickSchedule` in `src/lib/strategy/league-state/snapshot.ts`
- **Anti-pattern**: building a `Map<\`${round}:${original_owner}\`, current_owner>` lookup inline in any other file. Lint rule "no inline traded_picks override-map construction" enforces this.
- **Bug class avoided**: 2026-05-06 "Decision title says 2 ahead but banner says 11 ahead." Three independent implementations drifted; we patched two and the third stayed wrong.

### Player position normalization (DEF = DST)

- **Canonical**: `normalizePosition(raw)` in `src/lib/strategy/archetypes/schema.ts` (with `FANTASY_POSITIONS`, the runtime companion to the `Position` type)
- **Returns**: `Position | null` (uppercases, merges `DEF` -> `DST`, returns the Position union or null for non-fantasy positions like IDP / junk)
- **Consumers**: snapshot `is_me` depth annotation + every player-position read that feeds counts/depth (`snapshot.ts`, `leagues/[leagueId]/page.tsx`, `api/coach/[leagueId]/route.ts`, `contender-outlook/forecast.ts`, `scout/score.ts`).
- **Distinct (NOT this canonical)**: slot-parsing over `league.roster_positions` (`p === "DEF"` mapping a DEF slot to the DST counter, in `snapshot.ts` / `scout/score.ts` / `llm-contract.ts`) and FantasyCalc-vs-Sleeper cross-ref matching (`players/integrity.ts`) legitimately use the bare string; they are not player-position normalization. `contender-outlook/forecast.ts` also keeps a local 4-position `FANTASY_POSITIONS` (`["QB","RB","WR","TE"]`, the rookie mix) which is a different list, not this one.
- **Anti-pattern**: an inline `position.toUpperCase() === "DEF"` normalizer, or a hand-rolled `normPos` closure that maps DEF -> DST. Lint rule "no inline DEF->DST position normalizer (use normalizePosition)" bans the `.toUpperCase() === "DEF"` shape outside `schema.ts`.
- **Bug class avoided**: 2026-05-23 architecture audit found 4 near-identical DEF -> DST normalizers (two byte-identical `normPos` closures in the hub and Coach route, plus `forecast.toPosition` and a scout inline). Code checking `=== "DST"` without the merge silently misses `DEF` and vice versa.

### Player position (two-way players)

- **Canonical**: `playerPosition(p)` in `src/lib/strategy/archetypes/schema.ts`
- **Returns**: `Position | null`. `position` through `normalizePosition`, else the first fantasy-relevant entry of `fantasy_positions`, else null.
- **Consumers**: snapshot per-roster counts + named players (`league-state/snapshot.ts`), the priced pool depth lookup, contender-outlook forecast, contend-or-sell verdict loader, scout scoring, game-day lineup.
- **Anti-pattern**: `normalizePosition(p.position)` on a raw Sleeper player record. It drops two-way players from every count.
- **Bug class avoided**: 2026-11-26 Europa hub "POSITION UNKNOWN" banner. Travis Hunter is Sleeper `position: "DB"`, `fantasy_positions: ["DB", "WR"]`; a rostered WR counted as no position. Locked by `evals/real-league-integrity.test.ts` (live pipeline on every real-league fixture) and `evals/incidents.test.ts`.

### Plan vocabulary (the six postures, one set of words)

- **Canonical**: `planName(category)`, `planDefinition(category)`, `planMeans(category)`, `planJob`, `planLineupNote`, `PLAN_NAME` in `src/lib/strategy/posture/plan.ts`; the rule itself is `postureFromRanks` in `src/lib/strategy/posture/rules.ts` (the decision tree `classifyRosterPosture` applies to a snapshot).
- **Returns**: the plan name a reader sees (Contender, Win-now push, Middle, Patient build, Teardown, Tank), a one-line definition stated in the classifier's own thresholds ("bottom third in both roster value and future picks"), and the plan's job. The internal category ids (`rebuilder`, `win_now`, `balanced`) never reach a screen.
- **Out of the race**: `planJobFor(category, { outOfRace, tradesClosed, reopenLabel })`, `planJobLine` and `planLineupNoteFor` (`plan.ts`) replace Middle's "choose a direction" and Win-now's "spend picks" with a build or sell job once a team is out of the title race (`posture.out_of_race`, `PlanClock.outOfRace`). The plan name does not change. The job sentence carries its own reason ("This season is decided, so the job is to build for next season. Trades reopen about Mon Jan 4.") and the reopen date comes from `tradeReopens` through `PlanClock.reopenLabel`, never a literal. `PlanCard.job` / `jobLine` feed the league page card; Coach gets `posture.plan_job` (no date, "Trades are closed."). Issue #258.
- **Distance to the next plan**: `distanceToNextPlan({ valueRank, futureRank, totalTeams, recentChampion })` and `distanceLine(step)` ("6th in roster value reads Middle, 2 spots up"). It climbs one rank at a time through `postureFromRanks`, so a threshold change moves it. This replaces any confidence percent: posture confidence is not shown to users and is dropped from Coach's context. `rankBar` draws the same distance on the league card; `planMap` lays the classifier's rules out as the brief's map.
- **Tank cut in ranks (#816)**: `bottomThirdCount(n)` in `rules.ts` is the one bottom-third cut (ranks above 2n/3: 4 of 10, 4 of 12); `postureFromRanks` and `planDefinition(category, { totalTeams })` both read it, so a sized definition prints "bottom 4 of 10 in both roster value and future picks", never "the bottom third" beside ranks that read otherwise (Europa, 7th of 10). `planMeansFor` reads the size from `posture.future_capital.rank_total`; `planLine` and the plan card pass `PlanRead.totalTeams`. Locked by `evals/plan-definition-cut.test.ts` (grid n 6 to 16, real-league snapshot).
- **Season overrides**: a team in the title race never reads a build plan (season_reason, #615); a Middle team out of the race (playoff odds under 2%, or out of the bracket) with top-half future picks reads Patient build, with `season_reason` naming the decided season (#258). Middle with bottom-half picks stays Middle.
- **Verdict**: `planVerdict(...)` (rules written at the top of `plan.ts`): Ahead of plan, On plan, On plan with a leak, Waiting on the offseason, Behind plan. Middle has none.
- **Facts and copy**: `buildPlanRead` (`plan-read.ts`: pick ownership through `computeOwnedFuturePicks` / `ownedPicksWithOrigin`, names through `managerLabel`, age bands through `peakPosition` in `age-curve.ts`) and `buildPlanCard` (`plan-card.ts`: every sentence the brief and the league page print for a plan, odds through `formatOdds`, title race through `titleRace`). `planCardFor` (`email/trade-desk/plans.ts`) adds the league's clock: `tradeReopens` (`verdict/trade-window.ts`, next to `tradeWindow`) gives the date a closed trade window reopens (after the league's last game).
- **Consumers**: the weekly brief section "Your dynasty plans" (`email/trade-desk/plans.ts`, render.ts, text twin), the league page "Your plan" card (`components/league/plan-card.tsx`, id `plan`), `PostureBanner`, the /home tile chip (`POSTURE_LABEL` in `decisions/character.ts` is `PLAN_NAME`), the `headlineFor` banner headline, and Coach `posture.plan` / `plan_means` / `next_plan`.
- **Anti-pattern**: a string literal "Patient build" or "Win-now push" outside `plan.ts` (lint "no hardcoded plan name literal (use planName)"), a second ranks-to-plan rule, a confidence percent next to a plan.
- **Bug class avoided**: 2026-12-05. The banner printed REBUILDER and BALANCED while /home printed Rebuilder, Balanced and the headline said Patient build; the tank lens said "Evaluate teardown" for a team that is not tearing down. Locked by `evals/dynasty-plans.test.ts` (real-league snapshot).

### Season plan (redraft and best-ball leagues)

- **Canonical**: `buildSeasonPlan(league, { claim, hold, named })`, `isOneSeasonKind(kind)`, `titleField(...)`, `roomsLine(build)` in `src/lib/strategy/posture/season-plan.ts`.
- **Returns**: `SeasonPlanCard` = `{ name, means, lead, standing, path, rooms, move }`. `means` is the team's read (`readLine`): the game ahead, the thinnest room and whether waivers fix it, never the format's rule every redraft team shares (design-qa on #739). `lead` is the one-league section headline, a fact (title-field rank, or "over at 6-8"), never the chip repeated; the card then prints only `path`, so the field is said once. The league page passes the brief's hold through `seasonPlanHold`. Name: Title run, Title game, Champion, Playoff team, Bubble, Long shot, Season over (bracket status first, else printed playoff odds). Standing: the bracket path (`playoffPath`, no numbers) and the title field in rank words (`titleStanding`), naming the rival. Rooms: strongest and thinnest starting room from `TeamBuild.rooms`. Move: the brief's claim, else its checked-waivers hold, plus who sets the lineup and against whom.
- **Consumers**: the brief's plans section (`email/trade-desk/plans.ts`: "Your season plan" alone, "Your plans" with dynasty leagues), the league page card (`components/league/season-plan-card.tsx`, id `plan`). `DeskLeague.titleField` is set once in `build-brief.ts` from the bracket odds or the verdict's league odds.
- **Rule**: a one-season league always gets a plan; it never reads "no plan to track". A reader whose leagues are all one-season gets no builds map (age means nothing when nothing carries over). One league is named, never counted (`acrossLeagues` / `yourLeagues` in `voice/count-noun.ts`).
- **Anti-pattern**: a surface writing its own one-season strategy line, "your 1 league", a slogan headline ("All in on this title"), or a colon straight after a league name ending in "." ("No claim in 777.: checked"; `beforeMark` in `voice/end-sentence.ts`, caught by the brief lint).
- **Bug class avoided**: 2026-12-15 Isaiah, a one-league 777. brief with no strategy, a meaningless build label and "across your 1 league". Locked by `evals/season-plan.test.ts` (real-league snapshot, each league alone, regular season and bracket week).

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

### Team build (how a roster is built, the builds map)

- **Canonical**: `classifyLeagueBuilds({ snap, valueOf, playerOf })` in `src/lib/strategy/build/classify.ts`; words and cutoffs in `bands.ts` (client-safe: `BUILD_AGE_BANDS`, `BUILD_STAR_BANDS`, `buildNameLine`, `ROOM_WORD`); map projection and dot colors in `geometry.ts` (`mapPoint`, `mapBandLines`, `placeLabels`, `BUILD_DOTS`); the signed image payload in `map-image.ts` (`mapPayload`, `signedMapQuery`, `readMapQuery`).
- **Returns**: `TeamBuild[]` per league: value-weighted age of the top 15 and the top-3 share (two axes, fixed bands), four room chips (rank in the league, share against the league's mean share, Elite / Strong / Middle / Light), the lead room, light rooms and the name line ("Prime, WR-led, stars, light at RB"; no lead reads "no standout room", never the retired id "balanced").
- **Rule**: bands are FIXED cutoffs at the thirds of the 92 rosters in the committed real-league snapshot, so one team reads the same in the brief, its image and /home; `evals/team-build.test.ts` recomputes the thirds. Values come from `pricedPool.playerValuesById` (the scoring seam), rooms are `getHardStarterReqs` + 1, labels `managerLabel`. A roster with fewer than 8 valued players gets no build. The build never reads record, odds or picks (that is the plan, `planName`).
- **Consumers**: `DeskLeague.builds` (`email/build-brief.ts`), the brief section "How your teams are built" (`email/trade-desk/builds.ts`, render.ts, text twin), the image route `/api/img/build-map` (draws only a signed payload; logs `[build-map:img]`), and the /home map (`components/home/build-map.tsx`, id `builds`). League colors: `buildDots` (plan leagues keep their plan color). The league page's Team identity card prints the reader's own line through `myBuildLine` (`strategy/build/classify.ts`), in its Build block and headline; the archetype names (`analyzeTeamIdentity` `primary_name`) stay engine-side and never print as the build, and the shape comparator prints no fit percent (OR4). Locked by `evals/team-identity-build-name.test.ts`.
- **What a build means (2026-12-19)**: `AGE_BAND_MEANS` + `STAR_BAND_MEANS` (joined as `BUILD_MEANS`, nine, `BUILD_COUNT`) and `buildRead(build, { age })` in `bands.ts` state only the two measurements, with the cutoffs printed from the constants and each age band's real roster count out of "the 92 rosters we measured" (`AGE_BAND_COUNT`, `BUILD_ROSTERS_MEASURED`; the bands are not exact thirds, so no line says "third", and `BUILD_MEASURED_NOTE` says what the 92 rosters are), never the reader's league; a number at a cutoff prints with enough decimals to sit in its own band, never a moved one; `buildRead` prints the team's own core age and top-3 share. Direction comes from the plan (`planMeansFor` + `planJobFor`, shipped as `ScoutTeam.planMeans` for the reader's own team). Rendered by `BuildMeaning` (`components/scout/league-scout-view.tsx`) on the reader's card at /my-league and on the /team-type sample; with no plan (redraft, best ball) only the top-3 sentence prints. Anti-pattern: a build line that claims quality, depth, injury cover, a forecast or a buy/sell direction (stats steward on #852), or a surface writing its own. Locked by `evals/team-type.test.tsx` (real-league snapshot; claims C-073 to C-075).
- **Room calls (2026-12-14, #692 round 2)**: `roomCalls(build)` in `bands.ts` is the only source of "strongest room" (the build's Elite lead) and "room to address" (the worst of its light rooms) for the league page card (`analyzeTeamIdentity.position_room`) and the /home tile (`buildLeagueCharacter({ build })`). No surface ranks rooms by its own sum. Locked by `evals/team-identity-build-name.test.ts` on every real league.
- **Anti-pattern**: a new build / archetype / "team identity" string computed in a surface, per-league thirds, or an image route that fetches Sleeper or draws unsigned input.
- **Bug class avoided**: 2026-12-05 builds research found about 61 build strings from 8 labelers and none that placed a team against its league. Locked by `evals/team-build.test.ts` (real-league snapshot).
- **Size fallback (#534)**: at compact step 4 (no picture) the builds section is its headline fact plus a "See the map" link (no sentence describing dots); at step 5 the link carries a short HMAC token (`mapToken` in `map-image.ts`, 22 chars, content-addressed) instead of the signed payload. The cron saves the payload before sending (`mapTokenRow`, kind `build_map`, table `emailed_decision_items`) and `/home?item=builds&m=<token>` reads it back with `loadEmailedMapByToken` (service role, signed out works; a mismatched row logs `[build-map:token]`, a failed save logs `[build-map:token-save]`). Locked by `evals/brief-size.test.ts`.

### League scout (every team in one league, and how to beat each)

- **Canonical**: `loadLeagueScout(args)` in `src/lib/scout/league-scout.ts`; the angle rules `scoutAngles` / `theyNeed` / `askThem` / `sparePiece` / `sellerVeteran` / `bestAngles` in `src/lib/scout/angles.ts`.
- **Returns**: one league for a Sleeper username: every roster's build (`classifyLeagueBuilds`), plan (`classifyRosterPosture` per roster, with its season standing from one sim run or the bracket), title and playoff odds (`loadContendOrSellVerdict` league_odds), roster value rank (`rosterValueRank`), trade window (`tradeWindow` / `tradeReopens`), and per opponent up to three angles, each naming a player when one fits: they need (their room Light, yours Strong or Elite: offer your first healthy spare past the starters), ask them (the reverse: ask for theirs), and the plan (a seller's most valuable player past his peak years via `peakPosition`; for a buyer, your spare in their thinnest other room; Middle gets no sentence). `best` holds the widest room gaps, one per opponent, for the line above the cards.
- **Consumers**: `/my-league/[username]` (the "Scout every team" ad landing, username first, issue #591). Renders through `RoomGrid` / `TeamScoutCard` / `ScoutOpponents` (`components/scout/league-scout-view.tsx`) and the /home `BuildMap`.
- **One pitch per piece (#867)**: `capPieceAngles(teams, me)` runs over the whole league after `scoutAngles`: a player of yours (`ScoutAngle.mine`) is named on at most `MAX_PIECE_OPPONENTS` (2) cards, the widest room gaps, and the second says "if <first> passes on him". A buyer plan line fires only for their room in the bottom half (rank above n/2). Bug: 12 Man., Dec 20, Brenton Strange shopped to five of eleven opponents, three into mid-pack TE rooms.
- **Anti-pattern**: a surface that characterizes opponents or writes "how to beat them" copy from anything but these facts, prints trade moves as "now" after the deadline, or prints one plan sentence under every team on that plan (design-qa on #592, AI1).
- **Bug class avoided**: 2026-12-10, the scout ad promised "my league, scouted" and landed on a page that asked for an email before showing anything (ad visitors started the form at 0.8% vs 1.9%). Locked by `evals/league-scout.test.tsx` (real-league snapshot: builds and your plan match the brief, every angle has its fact, no title-race team reads as a sell-off, no angle sentence repeats across cards, every plan line names a player).

### Season phase (in season, after the deadline, NFL postseason, new season)

- **Canonical**: `seasonPhase({ seasonType, nflWeek, rules })`, `offseasonReadShows(phase, kind)` and `isOffseasonType(seasonType)` in `src/lib/strategy/verdict/season-phase.ts` (`email/offseason-brief.ts` re-exports `isOffseasonType`).
- **Returns**: `{ phase: "in_season" | "after_deadline" | "offseason" | "new_season", window: TradeWindow }`. Sleeper's "post" is the offseason whatever week it prints: a dynasty or keeper league's games are over and its trades are open again, a redraft league's stay done (rosters reset), best ball never trades. "off" is the new season's leagues (trades on their own clock, no offseason card). In the regular season the window is `tradeWindow(rules, nflWeek)`. `isOffseasonType` (post or off) stays the brief's send test.
- **Consumers**: the league scout (`loadLeagueScout`: its trade window, the reopen date, and the "Your offseason" card through `offseasonReadShows`) and the brief (`buildBriefLeagues`: the league's trade window and the offseason facts' `tradesOpen`). The homepage gate (`offseasonCardShows`, C-078) shows the card on the same days.
- **Anti-pattern**: reading the trade window from the NFL week in the postseason, or a surface with its own season-type test.
- **Bug class avoided**: issue #264 slice 3 (2026-12-20). In "post" the scout read trades as closed, "when trades reopen (about Mon Jan 4)" after that date, while the offseason brief read them open; a redraft league read open in the brief's offseason facts. Locked by `evals/season-phase.test.tsx` (real-league snapshot, regular, post at two week numberings, off).

### Offseason read (top rookie picks, age watch, who is selling)

- **Canonical**: `offseasonRead(args)`, `draftTop(args)`, `draftFirstLine(f)`, `shortAt(...)` in `src/lib/scout/offseason.ts`; computed once per league by `loadLeagueScout` as `LeagueScout.offseason`; rendered by `OffseasonCard` (`components/scout/league-scout-view.tsx`).
- **Returns**: the next rookie draft's top 1sts by current standings with each holder (through `projectedDraftSlots` / `ownedPicksWithOrigin`), the veterans the age curve hits hardest by August (exactly the brief's `offseasonDrops`), the non-selling teams most short at each one's position, and seller-plan opponents' `sellerVeteran` in rooms where you are Middle or Light.
- **Rule**: only dynasty and keeper leagues past the trade deadline or in the NFL postseason (`offseasonReadShows`; while trades are open in season the keep-or-sell call owns the move). Age loss is the registered hypothesis `offseason_value_decay@v2`, aged over the years from today to August 20 (`offseasonYears(now)` through `decayYearsFor(horizon, now)` in `verdict/decay.ts`; `now` is required, so no surface uses a fixed horizon; v1's fixed 0.75 years overstated every drop after November, #908; locked by `evals/offseason-decay-horizon.test.ts` on the real-league snapshot): printed as "Age watch", never as a sell instruction. No line promises an offseason email (#264).
- **Consumers**: `/my-league/[username]` (card after your team), the `/offseason` landing sample (`components/landing/sample-offseason.tsx`) and the offseason ad creatives.
- **Anti-pattern**: sorting rosters by wins inline to say who holds the top picks, or a second offseason sell list.
- **Bug class avoided**: 2026-12-14, the scout page had nothing to say to a team whose season was over. Locked by `evals/offseason-scout.test.tsx` (real-league snapshot).

### Site origin (www, never the apex)

- **Canonical**: `SITE_ORIGIN`, `siteOrigin()`, `siteUrl(path)` and `normalizeOrigin(raw)` in `src/lib/site-url.ts`.
- **Returns**: `https://www.dynastygeneral.app`, the origin Vercel serves (the apex 307s to it). A `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL` value naming the apex or http is normalized to www; previews and localhost pass through.
- **Consumers**: metadata base, sitemap, robots, JSON-LD, email links (brief, Game Day, welcome, AAR, sign-in link, feedback, money alert), share URLs, checkout and billing-portal return URLs, the Stripe webhook check.
- **Monitor**: the hourly incident watch opens an incident when any URL the homepage, robots or sitemap advertises answers 3xx (`scripts/ops/redirect-check.mjs`).
- **Anti-pattern**: a literal `https://dynastygeneral.app` or a raw `process.env.NEXT_PUBLIC_APP_URL ?? ...` fallback. `evals/site-url.test.ts` fails on either.
- **Bug class avoided**: issue 169 (HEALTH_TOKEN dropped across the apex redirect), the Dec 8 to 11 Stripe webhook failures, and on Dec 11 a live canonical tag, sitemap and every email link pointing at a redirecting URL.

### Stripe webhook delivery (inbound webhooks never redirect)

- **Canonical**: `canonicalWebhookUrl`, `endpointIssues`, `judgeProbe`, `undelivered`, `unsyncedSubscriptions` in `src/lib/stripe/webhook-health.ts`; the one subscription write path `upsertSubscription` in `src/lib/billing/subscription-sync.ts` (webhook and reconcile both); the check and repair `/api/ops/stripe-webhook` (HEALTH_TOKEN; GET reports, POST repairs), called hourly by the incident watch.
- **Rule**: an inbound webhook URL is the final origin (`https://www.dynastygeneral.app`), never a URL that redirects or sits behind auth or deployment protection. The watch points a drifted Stripe endpoint back at www, resends undelivered events (the webhook dedups by event id and sends the money alert), writes any paid subscription the webhook missed, and opens an incident if still unhealthy. A failed webhook handler releases its dedup row so Stripe's retry runs again.
- **Anti-pattern**: a webhook endpoint on the apex host, a proxy matcher or redirect over `/api`, a second subscription writer, or a dedup that turns a retry of a failed event into a 200.
- **Bug class avoided**: 2026-12-11 Stripe email: endpoint "Dynasty Copilot Production" on the apex failed 11 times since Dec 8 (307 to www, which Stripe does not follow); Stripe was the only detector. Same root as issue 169 (#291). Locked by `evals/stripe-webhook-health.test.ts`.

### Production incident log

- **Canonical**: `recordIncident` / `recordIncidentSoon` / `withCronIncidents` in `src/lib/ops/incidents.ts`; read by `/api/ops/incidents` and the hourly incident watch. Contract: `docs/team/INCIDENTS.md`.
- **Rule**: production faults are recorded here, deduped by fingerprint. Tagged `console.error("[stage]", ...)` lines are captured automatically; crons are wrapped; severe integrity issues record per kind.
- **Anti-pattern**: a surface-specific alert path, an unwrapped cron, an untagged silent catch, or showing raw engine diagnostics to users instead of recording them.

### Roster identity (is this my roster, co-owner-aware)

- **Canonical**: `isRosterOwnedBy(roster, sleeperUserId)` in `src/lib/sleeper/roster-identity.ts`
- **Returns**: `boolean` (true if the user is the primary owner OR a co-owner; false for a null/absent user id, so orphan rosters never false-positive)
- **Inputs**: a raw Sleeper roster (`{ owner_id, co_owners }`) and a sleeper user id. In leagues without co-owners this behaves identically to a plain `owner_id` match (no-op there, fix in co-owned leagues).
- **Consumers**: the snapshot `is_me` (`snapshot.ts`), and every "find my roster" resolution (`leagues/[leagueId]/page.tsx`, `scout/[username]/page.tsx`, `engine/context.ts`, `sleeper/draft-state.ts`, `sleeper/history.ts`, `rankings/league-context.ts`, `posture/champion-history.ts`).
- **Anti-pattern**: `roster.owner_id === userId` inline for identity resolution (skips `co_owners`). Lint rule "no raw owner_id identity resolution (use isRosterOwnedBy)" bans `.owner_id ===` outside the canonical.
- **Bug class avoided**: 2026-05-23 architecture audit found 5 identity resolutions with 3 different co-owner behaviors; the snapshot's own `is_me` omitted `co_owners` despite INVARIANTS.md flagging co-ownership as a trust-breaking class (a co-owner viewing their hub got `is_me: false` on their own team, cascading wrong identity to the Decision card, Coach context, and position counts).

### Manager identity + player ownership for Coach (one manager, several names)

- **Canonical**: `managerIdentities(rosters)`, `buildIdentityCheck({ message, identities, players, fetchedAt })`, and `findOwnershipContradictions(reply, identities, players)` in `src/lib/coach/league-identity.ts`. Source fields: `team_name`, `manager_name`, `co_manager_names` on `RosterSnapshot` (`league-state/snapshot.ts`); `owner_name` stays the display label every other surface reads.
- **Returns**: per roster every label it answers to (team name, handle, co-managers) plus a "Team (handle)" display; a pre-model `[IDENTITY CHECK]` block placing each manager and player the user named on a live roster; post-model `wrong_owner` / `alias_split` issues.
- **Display label (every surface)**: `managerLabel(roster)` in the same file is THE one string a surface prints for a manager: "Team (handle)" when the team name and the handle differ, the one name otherwise, "Roster N" only when Sleeper has no name. It equals `managerIdentities(...).display`. Consumers: the trade buyer label (`verdict/load.ts`), the email week (`email/build-brief.ts`), the /home rival (`decisions/character.ts`), the league page standings and draft banners, opponent characterizations / observations, trade opportunities, pick approach, the game-day `teamLabel`, and the Coach opponent `owner`. Lint "no inline manager label fallback (use managerLabel)" bans `owner_name ?? \`Roster` outside the canonical; `evals/surface-parity.test.ts` checks every manager name on the email, /home and page paths is a roster's identity display (issue #187).
- **Use**: the Coach route ships `also_known_as` / `team_name` / `manager` per opponent, injects the identity block into the user turn, and appends a correction plus logs `[coach:ownership]` (opens an incident) when a reply contradicts the rosters.
- **Anti-pattern**: shipping a manager to an LLM under one name only, or letting the model state "X rosters Y" from web search, chat history, or draft history instead of the live rosters.
- **Your roster**: `findOwnershipContradictions` also reads "you have X", "your X", "X is your starter" and "He's your ..." (one player named in the sentence before) and flags a player not on the user's roster (2026-12-14: Stroud called "your scoring engine" after he was traded). Proposed moves are never read; "your X deal" is a trade, not a roster spot.
- **Bug class avoided**: 2026-11-28 founder report (The Final Countdown). "KnewJack offered me Waller"; Coach said Waller was on "Mud Crabs, not KnewJack, per the snapshot". KnewJack is Mud Crabs. Locked by `evals/coach-league-identity.test.ts` (real-league snapshot).

### Roster ownership (which players a roster owns right now, draft-status-gated)

- **Canonical**: `ownedPlayerIds({ rosterPlayers, draftedForRoster, draftStatus })` in `src/lib/sleeper/roster-ownership.ts`, with `isLiveDraft(status)` and `draftedIdsByRoster(picks)`
- **Returns**: `string[]` of de-duplicated player ids. `roster.players` (Sleeper's server of record) plus the pick log ONLY while `draftStatus` is `drafting` / `paused`. For `pre_draft`, `complete`, and `no_draft`, `roster.players` alone.
- **Inputs**: the raw `roster.players`, the ids this roster DRAFTED (from `draftState.picks_so_far`, grouped by `draftedIdsByRoster`), and `draftState.status`.
- **Rule**: the pick log is ownership only while the draft is live. Once complete it is history: a drafted player who was later dropped or traded still appears under the drafting roster. Sleeper writes picks onto `roster.players` at completion, so from then on the roster object is the truth. Mirrors the available-pool rule (picks-only exclusion during a live draft, `roster.players` otherwise).
- **Consumers**: the snapshot per-roster `player_ids` + `position_counts` (`league-state/snapshot.ts`, which feeds Coach `my_roster`, opponent named rosters, startable depth, and every position count), scout per-team scoring (`scout/score.ts`), and the rankings league context (`rankings/league-context.ts`, both `myPlayerIds` and the leaguewide `drafted` set).
- **Anti-pattern**: `new Set([...(r.players ?? []), ...draftedForRoster])` inline, or iterating `picks_so_far` into an owned / claimed set without a status gate. Lint "roster.players + picks_so_far union goes through ownedPlayerIds" in `evals/anti-patterns.test.ts` fails any file that reads both the pick log and `roster.players` without importing the canonical.
- **Bug class avoided**: 2026-09-15 founder report (izzydabomb / Finders Keepers, in-season, draft complete). The unconditional union resurrected five dropped draftees (Shedeur Sanders, Anthony Richardson, Eli Stowers, Devin Neal, Dylan Sampson) onto the user's roster; Coach insisted on five QBs "confirmed in the snapshot" while Sleeper showed three, then flip-flopped when corrected. Locked by `evals/roster-ownership.test.ts` (fixture is the live roster + pick log from that league).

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

### Starter requirements

- **Canonical**: `effectiveStarterReqs(snap)` and `buildStarterDemand` in `src/lib/engine/llm-contract.ts`; re-exported via `getHardStarterReqs` in `src/lib/engine/roster-fit.ts`
- **Returns**: `Record<Position, number>` of REALISTIC starter counts (folds in superflex, te_premium, k/dst, etc.)
- **Anti-pattern**: reading `starter_slots.hard.QB` directly. SF / 2QB leagues put the second QB slot in `starter_slots.superflex`, not in `hard.QB`. Lint rule "no raw starter_slots.hard.QB or hard[pos]" enforces this.
- **Bug class avoided**: 2026-04-26 SWOT "QB room locked (3 bodies for 1 starter slot)" in a SF league.

### Format rules block (LLM contract)

- **Canonical**: `buildFormatRulesFromSnapshot(snap)` in `src/lib/engine/llm-contract.ts`
- **Returns**: `{ qb_starters_max, rb_starters_max, wr_starters_max, te_starters_max, second_qb_starts, te_premium, is_superflex, ... }`
- **Use**: every endpoint where the LLM might reason about format (Coach, decision/trade, briefings) must ship this block alongside `starter_slots`
- **Anti-pattern**: relying on the LLM to infer format from raw counts. The system prompt rule "Respect league format" references these field names; missing them = LLM falls back to inference and hallucinates.

### League position scarcity (per-position demand across rosters)

- **Canonical**: `buildLeaguePositionContext(snap)` in `src/lib/strategy/decision-synthesis/synthesize.ts`, surfaced as `decision.league_position_context`
- **Returns**: `Record<Position, { teams_light, total_teams, avg_per_team, over_rostered }>` (teams_light = count of rosters below their starter requirement at that position)
- **Use**: the board's "trade leverage" micro-note AND the Coach leverage/scarcity claims must both read these numbers. One scarcity computation, two surfaces, identical numbers.
- **Anti-pattern**: estimating "QB is scarce" from a separate read of the rosters in any surface, or letting the Coach LLM infer scarcity from raw counts. Cite `teams_light` / `over_rostered`.
- **Bug class avoided**: 2026-05-22 founder wanted the "Penix is QB trade leverage because the league overprioritized WRs" note grounded, not flavor.

### LLM trade-pricing block

- **Canonical**: pricing block constructed in `src/app/api/coach/[leagueId]/route.ts` (Coach) and `src/lib/engine/context.ts` (decision endpoints)
- **Shape**: `{ pick_values, player_values, player_values_present: boolean }` with KTC-anchored format-multiplied pick values and FantasyCalc-normalized player values
- **Use**: every LLM endpoint that might propose trades
- **Anti-pattern**: shipping `starter_slots` without `pricing` to a trade-capable endpoint. The `player_values_present: false` flag is the GUARD signal; a pre-LLM injection prepends `[GUARD]` to forbid numeric trade math.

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

### Roster-fit math (position room health, starter need scoring)

- **Canonical**: `src/lib/engine/roster-fit.ts` (`buildPositionRoomHealth`, `flexShareForPosition`, `getRealisticStarterMax`, etc.)
- **Anti-pattern**: re-defining any of these functions outside `roster-fit.ts`. Lint rule "no re-derived roster-fit functions" enforces this.
- **Bug class avoided**: 2026-04-27 Mac Jones / Schultz misclassification.

### Startable / stable depth (quality-calibrated position counts)

- **Canonical**: `buildPositionDepth({ snap, valueOf, positionOf })` and the applier `annotateStartableDepth(...)` in `src/lib/engine/roster-fit.ts`
- **Returns**: per roster, per position `{ body, startable, stable }`. `body` = raw rostered count. `startable` = players whose value places them in the leaguewide STARTABLE TIER (top `total_teams × realistic starters at the position` by value, the jobs that actually start somewhere). `stable` = the tier one starter deeper (`× (realistic + 1)`, bench insurance above replacement). `annotateStartableDepth` writes `startable_counts` + `stable_depth_counts` onto `snapshot.rosters[]`.
- **Inputs**: snapshot, a value lookup (FantasyCalc-normalized, same map trade pricing uses), a position lookup (Sleeper players blob). Annotated at the entry points that have both: the hub (`page.tsx`) and Coach (`route.ts`).
- **Rule**: depth is STARTABLE QUALITY, not headcount. "Do I have enough at X / am I deep at X / is the room saturated" must read `startable_counts[pos]` (with body fallback when unannotated), never raw `position_counts[pos]`. Rank-based, not an absolute KTC cutoff (the only constants are structural: starters × teams, +1 for depth). K / DST carry no value scale, so their startable == stable == body. Per-position fallback: a position with bodies but no resolved values keeps its body count rather than reading 0.
- **Consumers**: `buildPositionRoomHealth` (room + surplus, drives the Decision card saturation penalty); the `fill_starter` / `push_path` / counter-view gates in `decision-synthesis/synthesize.ts` (via `startableHaveFor`); the SWOT statistician count-ranks + surplus/deficit opportunities + dominator threats in `swot/compute.ts` (via `cnt`). The SWOT coach "bench depth" reads intentionally stay body-based (injury insurance is about warm bodies, a different question).
- **Anti-pattern**: reading `me.position_counts[pos] >= reqs[pos]` to decide "starter hole filled," or ranking teams by `position_counts[pos]` for a "deep / thin at X" claim. Six replacement-level WRs are not "deep at WR."
- **Bug class avoided**: 2026-05-16 founder report: "strategy advice over-weights total RB/WR counts instead of startable quality and stable depth." A roster stacked with low-value bench bodies read as saturated / deep, suppressing real starter recommendations and producing body-count SWOT reads. Locked by `evals/startable-depth.test.ts`.

### Opportunity profile (earned-role usage read)

- **Canonical**: `buildOpportunityProfile(stats)` in `src/lib/players/season-stats.ts`
- **Returns**: `OpportunityProfile` = `{ snap_share, targets_per_game, adot, drop_rate, rz_targets_per_game, targets }`, every field nullable (graceful when a season carries no usage row)
- **Inputs**: one `PlayerSeasonStats` (or `undefined`) from the free Sleeper `/stats` feed. Pure, no fetch. Clamps `snap_share` to 0-1 and guards a zero-snap denominator.
- **Use**: the per-player earned-role read anywhere it surfaces (inflection opportunity signal, Coach `my_roster.players[].opportunity`, Stage 2 candidate / player cards). Per the dynasty-canon-keeper grounding (2026-05-25, ARCHITECTURE_UNIFICATION_PLAN.md "data right" addendum): opportunity (target / weighted-opportunity share, sticky ~0.70 YoY, ~0.95 corr with PPR) is the research-defensible usage signal. It informs a PROJECTION read, never a value-scale multiplier.
- **Denominator rule (2026-11-28)**: `snap_share` is over the team's WHOLE season (`team_season_off_snaps`, the largest `tm_off_snp` on that team, filled by `attachTeamSeasonSnaps`), because Sleeper's `tm_off_snp` counts only the games the player played. `snap_share_basis` says which denominator was used (`season`, or `games_played` when the team join is missing); `snap_share_in_games_played` + `games_played` carry the in-games view as context. Bug: Coach told Isaiah Shedeur Sanders "ran a 60% snap share" in 2025 (376 of 625 snaps in his 8 games); over Cleveland's 1,031 snaps it was 36%.
- **Anti-pattern**: dividing player snaps by `team_off_snaps` inline (re-derives snap share without the clamp / zero-guard), or re-computing aDOT / drop rate / RZ-per-game in a surface. Lint rule "no inline snap-share derivation (use buildOpportunityProfile)" bans the `/ ...team_off_snaps` signature outside the canonical.
- **Bug class avoided**: the value-scale trap. A rookie / proven multiplier on FantasyCalc value is indefensible (Brill-Wyner 2024; same lesson as the data-disproven TE down-multiplier). The defensible lever is age-adjusted opportunity wired as a projection prior, position-conditioned. Locked by `evals/opportunity-profile.test.ts`.

### Opportunity role read (trend + display string)

- **Canonical**: `readOpportunity({ prev, prevPrev })` (with `describeRole`) in `src/lib/players/opportunity-read.ts`
- **Returns**: `OpportunityRead | null` = `{ line, trend, detail }` where `line` is the role string ("49% snaps, 4.6 tgt/g, 5 aDOT"), `trend` is `"rising" | "falling" | "flat" | "single_season"`, and `detail` is the plain-English trend ("snap share up 14 pts from 35%"). `null` when the prior season carries no role data (rookie / injury year), so callers hide the line or render `data_missing`.
- **Inputs**: the most-recent two `OpportunityProfile`s (from `buildOpportunityProfile`). Pure; type-only dependency on season-stats so it is safe to import server-side without the fetch/zod weight.
- **Roles an upside story may name**: `hadLeadRole(profiles)` (a lead role: 50%+ snaps in games played, either of the last two seasons) and `wrFinishRanker(stats, positionOf)` + `hadWr1Season(finishes)` (a top-`WR1_FINISH` (12) WR finish in PPR points, either season; positions through `playerPosition` over the full players blob, an unknown counts as a WR). The aging-cliff RB and WR cards offer "Continued lead role" / "Continued WR1 production" only on these, else "Keeps his role" with cliff-side comparators only (issues #718, #722).
- **Owns**: the single rising/falling threshold (snap share >= 7 pts, or targets >= 1.0/g fallback) AND the role-description string. Also owns the lead-role test `hadLeadRole(profiles)` (`LEAD_ROLE_SNAP_SHARE` 0.5, on in-games snap share; null when no role data): the aging-cliff RB card offers "Continued lead role" only when it is true, else "Keeps his role" (issue #718, Justice Hill at 47 and 18 carries). Both the inflection opportunity signal and The Call candidate-card `RoleLine` consume it, so the scorecard, chat, and the board never disagree on the trend call or the numbers.
- **Anti-pattern**: re-implementing the snap-share / target trend or the role string in a surface, or hardcoding a second material-change threshold. One read, every consumer.
- **Bug class avoided**: drift between the inflection card's trend and the candidate card's trend for the same player. Locked by `evals/opportunity-read.test.ts`.

### Inflection card split, room and examples (every aging and rookie card)

- **Canonical**: `blendPrior`, `compsForLean` and `roomRead(position, ahead)` in `src/lib/engine/inflection/resolve.ts`; the example rows in `src/lib/engine/inflection/comparators.ts`.
- **Rule**: a card with no directional signal keeps its window's prior; the move toward the signals scales with the share of signals that have data. A card shows the examples of the side it leans first, and none when that side has none. A rookie's room is worded by position (a QB behind an established QB is a backup). A "Cliff" or bust example is a production drop, never a retirement.
- **Anti-pattern**: a per-surface split or example picker, receiver wording on a QB card, or a retirement row as a cliff.
- **In season**: `productionSplit` (`rookie-season.ts`) prints the registered chance (`rookie_breakout_odds@v1`) that his whole regular season ends at or above the startable line at his position: the preseason split sets a normal prior on his rate (spread from `PPG_PRIOR`), his games update it, and the games left (`gamesLeftThisSeason`) are drawn from it with the banked games fixed, so the preseason read fades out as the season ends. The preseason split stays as provenance. Rank among rookies prints from 3 games and never sets the odds. Once he has a snap share the room row reads it (`roomReadInSeason`), not the head count. Rookie examples come from his own draft tier (`draftTierOf`: Round 1, Day 2, Day 3 or undrafted; rows carry the nflverse pick), named by `rookieGroupLabel` on the card and on any pointer to another card's block.
- **Decided season (#797)**: `productionSplit` (`weeksLeftThisSeason`): `decided` when 3 games are out of reach prints `seasonDecidedRead` (null odds, `season_decided`); `short` prints `seasonShortRead` (null odds, `season_short`). Room: established players ahead on `nfl_room`'s depth chart. Locked by `evals/rookie-decided-season.test.ts`.
- **Startable line**: `startableLines` / `leagueStartableLines` (`engine/inflection`): points a game of the (teams x `getRealisticStarterMax`)th best rostered player with 3+ games (`buildPositionDepth`'s tier). Read by the rookie split and Coach's taxi read (`assessTaxiAdvisable`: at or above it keeps a player off taxi). Anti-pattern: a hand-typed points cutoff. Bug: #743 (Matt Hibner, 56% at 2.4 a game).
- **Two rates, labelled**: the card's "points a game over N games this season" is his whole NFL season; Coach `lineup_call` `ppg` is his weeks for this roster in league scoring (`ppg_games`, `PPG_BASIS` in `coach/lineup-call.ts`). Locked by `evals/coach-ppg-labels.test.ts`.
- **Bug class avoided**: 2026-12-15 Coach card check: Jalon Daniels "clear secondary role", a retirement as a cliff, a "Keeps his role" card showing only cliffs, Carnell Tate (1st of 23 rookie WRs) at a 39% preseason split in week 15, and two unlabelled points-a-game rates. Locked by `evals/inflection-card-labels.test.ts` and `evals/coach-ppg-labels.test.ts`.

### Inflection opportunity signal (aging-cliff role trend)

- **Canonical**: `buildOpportunitySignal({ position, prev, prevPrev })` in `src/lib/engine/inflection/opportunity-signal.ts`
- **Returns**: one `InflectionSignal`. Wraps `readOpportunity` and maps its trend onto the window's stories: rising role -> `story_a`, eroding -> `story_b`, flat / single_season -> `neutral`; `data_missing` when the prior season has no role data.
- **Inputs**: position (RB / WR / TE) and the most-recent two `OpportunityProfile`s (from `buildOpportunityProfile`). Consumed by the aging-cliff RB / WR / TE resolvers in `resolve.ts`; threaded by `buildInflectionsFromSnapshot` from the same `/stats` maps that feed the workload signal (zero extra fetch).
- **Anti-pattern**: re-deriving an opportunity direction inline in a resolver, or re-implementing the snap-share / target trend (use `readOpportunity`). One signal builder, consumed by every aging window.
- **Bug class avoided**: aging-cliff cards that rendered `data_missing` for role even though the snap-share / target data was sitting in the `/stats` feed we already fetch (the "data right" Stage 1 gap). Locked by `evals/inflection.test.ts`.

### Inflection cards by league type (one-season leagues drop aging cards in-season)

- **Canonical**: `keepForLeague(ctx, { thisSeasonOnly, seasonClock })` and `dropsAgingCliffs(args)` in `src/lib/engine/inflection/from-snapshot.ts`, applied inside `buildInflectionsFromSnapshot` (arg `thisSeasonOnly`, from `isThisSeasonOnly(league)`).
- **Rule**: in a redraft or best-ball league during the regular season or playoffs, `aging_cliff_*` windows are dropped (a career age curve answers a dynasty question). Rookie and injury windows stay. Preseason, offseason and every dynasty or keeper league keep all windows.
- **Consumers**: the league page and Coach (`coach/build-prompt.ts`), so both show the same cards.
- **Anti-pattern**: filtering inflection cards by league type in a surface.
- **Bug class avoided**: issue #770 (2026-12-15): Imaginary Football (redraft, week 15) showed career aging-cliff cards. Locked by `evals/one-season-aging-cards.test.ts` (real-league snapshot).

### Route participation (WR / TE, per-season nflverse proxy)

- **Canonical**: `buildRouteParticipation(season, xwalk)` (fetch + aggregate) and `aggregateRouteParticipation(rows, xwalk, minTeamDropbacks?)` (the pure half) in `src/lib/signals/nflverse.ts`.
- **Returns**: `Map<sleeper_id, RouteParticipation>` (`{ route_rate 0..1, position, team, dropbacks_on_field, team_dropbacks }`). Route rate = dropback plays the player was on the field for (a dropback is a play with non-null `time_to_throw`) over his team's dropbacks in those games. WR / TE only (RB pass-block snaps would inflate the read). Mid-season trades attribute each game's denominator to the team the player lined up for that week. GP floor `MIN_TEAM_DROPBACKS` (100) guards the denominator. Capped at 1.0.
- **Inputs**: a season string and the DynastyProcess `Crosswalk`. Sourced from nflverse `pbp_participation` (CC-BY-4.0), per-season (2021-2024+), so the value is temporally blinded by construction: the backtest reads year-(Y-1), the live ingest reads the latest completed season.
- **Consumers**: `buildSeasonSignals` writes `route_participation_prior_year` on `ComputedPlayerSignal` (so the WR/TE backtest cohort and the live ingest both read one compute). The WR rubric (`rubrics/wr.ts`, volume floor, MODEL_CARD 4.3 weight 0.07) and TE rubric (`rubrics/te.ts`, ~60% hard threshold, MODEL_CARD 4.4 weight 0.15) read it via `EvaluationContext.route_participation`. The live ingest is `scripts/ingest-route-participation.ts` -> `player_signals.route_participation_prior_year`.
- **Anti-pattern**: a surface that re-aggregates `pbp_participation` inline, or charts per-player routes from the `route` column (it is the targeted receiver's route only, NOT a per-player flag). One compute, one proxy definition.
- **Validation**: backtest INCONCLUSIVE (directionally correct, not significant): WR +0.009 over the A4 baseline (CI includes 0), TE +0.004 (CI includes 0); see `negative-results.md` and `scripts/backtest-route-participation.ts`. The signal is a volume FLOOR collinear with target share / market value, so a small marginal lift on top of KTC is the expected shape. Locked by `evals/route-participation.test.ts`.

### Draft capital (`draft_pick_overall`)

- **Canonical**: `getDraftPickMap()` in `src/lib/players/draft-capital.ts`
- **Returns**: `Promise<Map<string, number>>` of `Sleeper player_id -> NFL overall draft pick`, sourced from production `player_signals.draft_pick_no`. 24h in-process cache; in-flight requests dedupe.
- **Inputs**: none (reads the table). Server-only via `getAdminClient()`; never import in client components.
- **Use**: threaded by the hub and Coach into `buildInflectionsFromSnapshot` as `draftPickByPlayerId`, which sets `InflectionInputs.draft_pick_overall`. Consumed by `resolveRookieDebut` for the "Draft capital" scorecard row (tier-graded story_a / neutral / story_b). The eventual `EnrichedPlayer` resolver (Phase 3b/3c) reads through this canonical too.
- **Anti-pattern**: a surface that reads `player_signals.draft_pick_no` directly, re-implementing its own caching / draft-pick lookup. One read, one cache. Data populated by `scripts/ingest-unlock-signals.ts` (founder-authorized 2026-05-26).
- **Bug class avoided**: rookie-debut cards rendering `data_missing` for draft capital even though the data is now in `player_signals`. Locked by `evals/inflection.test.ts` section 7.

### Market divergence (ADP vs trade-value rank)

- **Canonical**: `readMarketDivergence({ adp, valueRank })` in `src/lib/players/market-divergence.ts`
- **Returns**: `MarketDivergence | null`. Non-null only when the gap between the two markets is at least `MEANINGFUL_GAP_PICKS` (15 picks). The shape carries `gap` (absolute pick gap), `lean` (`"adp_earlier"` or `"value_earlier"`), and pre-formatted Voice-A `line` ("ADP 196 · value rank 242") + `detail` ("ADP 46 earlier"). Pure function, no IO, safe in client components.
- **Inputs**: `adp` (the player's draft-market consensus pick number, e.g. Sleeper format-aware ADP) and `valueRank` (the trade-market overall rank from FantasyCalc / KTC; on candidates this is `ktc_overall_rank`). Both must be present; either null returns null.
- **Use**: The Call's `DivergenceLine` renders on the standing-call card + each candidate row. Stage 2c of the "data right" on-ramp. Surfaces the founder's Adonai Mitchell case (ADP 196 vs value rank 242 = ADP 46 earlier) neutrally; the user decides whether ADP is overpaying or the trade market is sleeping.
- **Anti-pattern**: a surface that subtracts ADP from value rank inline, picks its own threshold, or invents a "draft market overpaying" verdict in copy. One helper, one threshold, neutral framing.
- **Bug class avoided**: drift between surfaces on what "the two markets disagree" means, and editorializing the disagreement. Locked by `evals/market-divergence.test.ts`.

### Player + team signals readers (production `player_signals` / `team_signals`)

- **Canonical**: `getPlayerSignalsMap()` and `getTeamSignalsMap()` in `src/lib/players/player-signals.ts`
- **Returns**: `Promise<Map<player_id | team, row>>`, fetched server-side via `getAdminClient()` (service role), cached 24h with in-flight dedupe.
- **Inputs**: none. Reads the whole table (both are small).
- **Use**: every consumer of `evaluate()` (the rubric pipeline) reads through these. The hub fetches both once per render and threads them into `evaluateForPlayer`. Future Coach + EnrichedPlayer wiring reads the same maps.
- **Anti-pattern**: a surface that reads `from("player_signals")` or `from("team_signals")` inline. One read, one cache. Data populated by `scripts/ingest-unlock-signals.ts` plus admin manual coding.
- **Bug class avoided**: each surface paying its own DB round-trip + drifting on what columns to select.
- **Unreadable reads as empty for the inflection cards**: `buildInflectionsFromSnapshot` reads a signal table that throws (no Supabase client in an eval or test, an outage) as no rows, because the cards run on Sleeper usage first. The priced pool keeps its market fallback on the same failure. Bug: 2026-12-15, the throw took Coach's inflections and ev_bank out of every eval request. Locked by `evals/coach-inflections.test.ts` (real-league snapshot, no env, every league must ship inflections).
- **Season-aware twin (BACKTEST ONLY)**: `getTeamSignalsHistoryForSeason(sb, season)` in `src/lib/signals/team-signals-history.ts` reads `team_signals_history` (migration 0018, keyed `(team, season)`) for ONE past season, shaped like the live `TeamSignalsRow` so the backtest cohort can hand it to the rubric unchanged. The live `getTeamSignalsMap()` (current snapshot) is left untouched; this exists so the WR/QB/TE rubric backtests can join the per-season scheme/coaching the rubrics read (Phase B sig-history). Takes the Supabase client from the caller (no client-construction side effects); never imported by an app surface. `ol_continuity_score` is NOT in the history table (the cohort hydrates it from the per-season nflverse snap-counts pass), so this reader leaves it null. Data populated by `scripts/extract-team-coaching-scheme-history.ts` (LLM, per season, founder-validated) + `scripts/derive-team-metrics.ts --season` (nflverse pbp) merged by `scripts/ingest-team-signals-history.ts` (dry-run default, founder-authorized `--write`). Locked by `evals/team-signals-history.test.ts`.

### Historical OL-grade reader (vintage PFF run/pass grades for backtest)

- **Canonical**: `loadHistoricalOlGrades(sb, predictionYear, knowledgeThrough?)` in `src/lib/signals/historical-ol-grades.ts` (with `normalizePffGrade` + `coerceGrade`). Phase B6 of `MODEL_LIVE_PLAN.md`.
- **Returns**: `Promise<Map<team, { ol_grade_run, ol_grade_pass }>>`, keyed by upper-cased team, values on the rubric-facing 0..1 scale. Empty map when no rows exist (the honest no-data path, so callers run unchanged on free signals).
- **Inputs**: a service-role Supabase client, the decision year, and an optional vintage cutoff (`coded_with_knowledge_through <= cutoff`) for temporal blinding. Reads `historical_signal_codes` (migration 0010), the season-dimensioned backtest store, NOT the current-snapshot `team_signals`.
- **Two stores, one scale**: PFF grades are a LICENSED paid feed (not in nflverse), so the per-season cohort builders cannot derive them like `ol_continuity_score`. The vintage backtest store is `historical_signal_codes` keyed `(team, prediction_year, signal_name)`; the live-read store is `team_signals` (single row per team, no season). A season-S grade writes `prediction_year = S+1`. Both stores hold the NORMALIZED 0..1 value; `normalizePffGrade` divides PFF's native 0..100 at ingest, never at read. `coerceGrade` rejects an un-normalized 0..100 leak (>1).
- **Consumers**: the QB backtest `--with-ol` pass (`scripts/backtest-qb-rubric.ts`), threaded into `buildPositionCohort` via its optional `olGrades` argument. Data populated by two source-distinct ingests, each stamping its own `coded_by` so the audit trail and the idempotent delete-then-insert never cross: `scripts/ingest-pff-ol-grades.ts` (licensed PFF charted grade, `coded_by=ingest:pff-ol-grades:v1`, reads a founder-exported file, normalizes 0..100 -> 0..1) and `scripts/ingest-espn-ol-grades.ts` (FREE ESPN PBWR/RBWR win-rate share, `coded_by=ingest:espn-ol-winrate:v1`, reads the `scrape-espn-block-winrate.ts` output already normalized 0..1). Both founder-authorized write, dry-run default. The QB rubric's `ol_grade_pass` branch is the only rubric consumer today (RB specs it as a variance-band modifier per MODEL_CARD 8.4 but does not yet wire it; WR reads no OL signal). The ESPN proxy is construct-distinct from a PFF grade (win rate, not a charted grade); read its backtest as a rank proxy. Backtest verdict 2026-06-10: ESPN-DB marginal OL lift +0.002 (noise on n=70), confirms no QB OL lift through the live DB read path; see `negative-results.md`.
- **Anti-pattern**: reading `historical_signal_codes` OL rows inline without the vintage filter (a temporal leak), or passing PFF's native 0..100 into a rubric branch that expects 0..1 centered at 0.5. One reader, one normalization point.
- **Bug class avoided**: a backtest that "shows lift" from OL grades coded with hindsight (knowledge after preseason Y), or from a current-only snapshot stamped onto past seasons. Locked by `evals/historical-ol-grades.test.ts`.

### Live rubric wiring (`evaluate()` per player)

- **Canonical**: `evaluateForPlayer(args)` in `src/lib/engine/evaluation/wiring.ts`; honest-framing helper `isRubricPriorDriven(out)` in the same file.
- **Returns**: `EvaluationOutput | null`. Null only when position is unknown; otherwise the rubric's point estimate + variance band + evidence stack + market delta + confidence. Pure adapter: builds an `EvaluationContext` from already-fetched `player_signals` + `team_signals` + meta and calls `evaluate()`.
- **Use**: Every player's scoring value, through the value seam (`buildPricedPool`, `scoringValueByIds`) since `VALUE_MODE` became "rubric" (see "Priced decision pool"), plus the Layer-3 footer on the inflection rookie-debut card. `isRubricPriorDriven` flags reads dominated by the Bayesian prior so the UI footer renders an honest caveat instead of a confident projection it isn't.
- **Anti-pattern**: building an `EvaluationContext` inline in a surface, or calling `evaluate()` outside this wrapper without consuming `getPlayerSignalsMap`. One adapter, one read.
- **Bug class avoided**: surfaces drifting on how they hydrate the rubric, and value-scale wiring that the 2b evidence doesn't support. Locked by `evals/evaluation-wiring.test.ts`.

### Rubric evidence labels (evidence rows in plain words)

- **Canonical**: `evidenceLabel(signal)`, `marketBase(stack)` and `visibleEvidence(stack, limit)` in `src/lib/engine/evaluation/evidence-labels.ts` (map `EVIDENCE_LABELS`, `MARKET_BASE_SIGNALS`)
- **Returns**: the plain-words label for a rubric evidence id ("Two-TE sets" for `personnel_12_rate`), or null. `marketBase` is the market price the rubric started from (the prior row's `value`); `visibleEvidence` keeps the other labelled rows whose `value` (points the row moved the rubric's read, 0 to 100 scale) is at least 0.05, largest first. Surfaces print "Starts from the market price, N of 100, then:", each row as "+3.2 pts", and that the engine blends the read back with the market price. A row's `contribution` (weight x value) is an internal weight and never prints as points (design-qa on #490: "+3.3 pts" with no base read as a log).
- **Consumers**: the league page rookie-card value block (`RubricProjection` in `components/league/inflection-panel.tsx`). `/admin/evaluate` keeps raw ids on purpose (debug).
- **Anti-pattern**: rendering `e.signal` on a user surface. An unlabelled id is hidden, never printed.
- **Bug class avoided**: issue #194 (2026-11-28 to 2026-12-07): "MACRO personnel_12_rate +3.2" and "Point estimate 0" on every league page. Locked by `evals/rubric-evidence-labels.test.tsx` (every id parsed from the rubric sources has a label; real-league snapshot render has no snake_case token).

### Enriched player resolver (identity + market + signals + health + inflection in one object)

- **Canonical**: `resolveEnrichedPlayer(player_id, args?)` and `resolveEnrichedPlayers({ playerIds, ... })` in `src/lib/players/enriched-player.ts`. Phase C2 of `MODEL_LIVE_PLAN.md`; the foundation Phase D wires `evaluate()` over.
- **Returns**: `EnrichedPlayer | null` (single) or `Map<player_id, EnrichedPlayer>` (batch). Each row carries identity (Sleeper meta), market (FantasyCalc `value` + ADP + ranks), `signals` (the wide `PlayerSignalsRowWide` the rubric reads), `team_signals`, `health` (production `player_health`), `inflection_inputs` (the full 10-arg payload the bifurcation engine consumes), and a `missing: MissingFieldFlag[]` list naming every null field with the reason (`table_empty` / `row_missing` / `column_null` / `not_acquired` / `not_provided`) and the one-line consumer impact.
- **The `missing` list is the no-silent-null contract.** A consumer that reads a null field knows WHY and what that means for the surface (e.g. "rubric falls back to position base rate", "trade-pricing math has no anchor"). Removes the ambiguity behind the audit's Leak 4.
- **Inputs**: `playerIds[]` plus optional pre-fetched maps (`playersMap`, `valueMap` / `valueLookup`, `playerSignalsMap`, `teamSignalsMap`, `playerHealthMap`, `prevSeasonStats`, `prevPrevSeasonStats`, `careerUsage`, `draftPickByPlayerId`), an optional `rosterContext: HumanPlayer[]` for the same-team-same-position grouping, and an optional `valueFormat` (`isSuperflex` / `isPpr` / `isHalfPpr` / `isTePremium`) used to fetch FantasyCalc when no value source is provided. The resolver fetches only what is not pre-provided.
- **Consumers**: the hub rookie-debut rubric path (`leagues/[leagueId]/page.tsx`), `buildInflectionsFromSnapshot` (`engine/inflection/from-snapshot.ts`), and `assembleContext` (`engine/context.ts`). Phase D will migrate the other seven `resolvePlayerValues` consumers + the Coach pricing block + the priced-pool prelude.
- **Anti-pattern**: a surface that reads `player_signals` / `team_signals` / `player_health` directly, calls `resolvePlayerValues` outside the priced-pool canonical, or builds an `InflectionInputs` inline. One resolver, one cache, one missing-field contract. Phase G's lockdown lint enforces this once the remaining consumers migrate.
- **Bug class avoided**: the audit's Leak 4 (the `engine/context.ts` inflection call passed only 2 of 10 args; the other 8 were null even when the underlying maps existed). The Phase D / G migration also closes the "8 disagreeing `resolvePlayerValues` consumers" (A5 inventory). Locked by `evals/enriched-player.test.ts`.

### Strategy windows + archetype lean

- **Canonical**: `buildLeagueSnapshot → rankArchetypes → computeWindows`
- **Use**: every surface that needs a window, lean, or phase consumes the engine output. No surface re-derives.
- **Anti-pattern**: computing "are you win-now" from roster age in a new surface. Plumb from the snapshot/rank/windows pipeline.

### Available player pool

- **Canonical**: `getAvailablePlayers(...)` (filtered by `picks_made` during a live draft, `isLiveDraft`; by the rosters' `player_ids` alone otherwise) + KTC harmonization across the FULL pool
- **Rule**: same gate as `ownedPlayerIds`. Once the draft is complete the pick log is history, so a drafted-then-dropped player is a free agent. The integrity check "drafted_in_available" reads the same gate. Bug class: 2026-12-15 (QA on #739), Jayden Daniels and Matthew Stafford, QB1s on no roster in Imaginary Football, and Pat Bryant in Europa were never offered as adds because the pool still excluded every drafted player all season. Locked by `evals/waiver-pool-starts.test.ts` (real-league snapshot, every league).
- **Anti-pattern**: filtering by `team != null`. Pre-NFL-draft rookies have `team: null`; the filter silently excludes them. Lint rule "no team!=null player-pool filter" enforces this.

### Per-request league context (one snapshot + strategy + priced pool)

- **Canonical**: `buildLeagueContext(args)` in `src/lib/engine/league-context.ts`
- **Returns**: `{ snapshot, ranked, windows, pricedPool }`. Composes the existing canonicals once per request: `buildStrategySnapshot` (snapshot, ALWAYS enriched with `lastSeasonStats + projections` so the enrichment is structural, not per-caller discipline) -> `rankArchetypes` -> `computeWindows` -> `buildPricedPool` (which annotates startable / stable depth on the snapshot in place).
- **Inputs**: `{ league, rosters, users, draftState, mySleeperUserId }` (identical to `buildStrategySnapshot`).
- **Companion**: `summarizeStrategy(ranked, windows)` returns the prompt-facing `StrategyRead` (`{ state, confidence, signals }`) derived from the SAME windows + archetype lean the board renders. It replaced the retired `inferStrategyFromRoster` heuristic.
- **Consumers**: the hub board (`leagues/[leagueId]/page.tsx`), Coach (`api/coach/[leagueId]/route.ts`), and the decision endpoints via `assembleContext` (`engine/context.ts`, used by `/pick` `/trade` `/strategy`). All three read one builder, so the snapshot, values, and depth cannot diverge between surfaces.
- **Anti-pattern**: a surface that calls `buildLeagueSnapshot` directly to re-derive strategy / a priced pool, or runs a parallel strategy engine (the retired `inferStrategyFromRoster`). Lint rule "no direct buildLeagueSnapshot call (use buildLeagueContext)" enforces this; the bootstrap / standalone callers (snapshot definition, the `buildStrategySnapshot` wrapper, scout per-team, after-action, briefings, debug, league adapters) are the allowlist.
- **Bug class avoided**: ARCHITECTURE_UNIFICATION_PLAN.md Leak 2 (the `/pick` `/trade` `/strategy` endpoints ran `inferStrategyFromRoster` with `currentPickNo: null`, a second strategy engine that was draft-blind) and Leak 3 (Coach building a snapshot without `lastSeasonStats + projections`). One builder closes both structurally.

### Priced decision pool (the synthesize prelude)

- **Canonical**: `buildPricedPool(snap)` in `src/lib/strategy/decision-synthesis/priced-pool.ts`
- **Returns**: `{ available, valueMap, playerValuesById, ktcOverallRanksById, evaluationById, priorDrivenById, valueMode }`. Fetches the realistic available pool (`getAvailableForRequest`), prices EVERY rostered player across the league PLUS the full available pool (`resolvePlayerValues`), resolves the rubric inputs for the same ids via `resolveEnrichedPlayers` (handing down the just-fetched `valueMap`, so NO second FantasyCalc fetch), runs `evaluateForPlayer` per player, selects the SCORING number through the `scoringValueFor(v, out, VALUE_MODE)` seam, reranks `available` by the consensus cascade (`rerankByConsensus`), and annotates the snapshot in place with value-calibrated startable / stable depth (`annotateStartableDepth`).
- **The one value seam (`VALUE_MODE`)**: `playerValuesById` is the single scoring number every surface reads (rerank + startable depth + synthesize). It is produced by `scoringValueFor`. `VALUE_MODE === "rubric"` is the LIVE default (FLIPPED 2026-06-19, the Phase 4 gate): it returns `evaluate().point_estimate`, the four position rubrics blended with the FantasyCalc market prior at `DEFAULT_PRIOR_WEIGHT` (0.55, market-dominant per MODEL_CARD 8.1; blends back to the market prior when signals are absent, never garbage). `VALUE_MODE === "market"` is the SHADOW / revert path: it returns `v.value` LITERALLY (float-identical to the pre-seam FantasyCalc passthrough, ignoring the rubric output), so flipping back to "market" in an incident restores the exact pre-flip numbers. The flip was the ONLY number-changing step and shipped as its own gated PR (dynasty-canon-keeper CRITIQUE + dynasty-assumption-auditor, both GO-with-adjustments; the value-flip snapshot diff `scripts/value-flip-diff.ts` founder-eyeballed). Governance scope (corrected 2026-07-06): those are SAFETY gates (the numbers barely move, nothing breaks). They are NOT the MODEL_LIVE_PLAN Phase D "D3 beats-market" gate, which the flip did NOT clear for any position (no Phase B signal beat the market; `negative-results.md`). The flip is a reversible ARCHITECTURE ship, not evidence the board beats the market; the 0.55 market-dominant weight exists precisely because nothing beat the market. Do not cite the flip as clearing Phase D or FORWARD_EV_PLAN Stage 3a; see the value-pipe deviation entry in MODEL_LIVE_PLAN.md and the Stage 3a note in FORWARD_EV_PLAN.md. The audits' adjustments shipped with the flip: prior weight raised 0.3/0.4 -> 0.55 (matches the card, compresses every mover), TE route-floor slope-discontinuity at 0.60 smoothed to one continuous slope, rookie/year-1 TEs (`years_exp <= 1`) lean harder on the prior (0.7), and the RB cliff-breaker check added to the diff harness (Henry ships at -7: coded `lead_back` not `strict_bellcow`, founder-accepted with the wide RB band). `evaluationById` carries the full per-player `EvaluationOutput`; `priorDrivenById` carries `isRubricPriorDriven(out)` for the "leaning on the market" honesty badge (rendered on the candidate cards + standing call since Phase 3). The seam (both modes) is locked by `evals/priced-pool-shadow.test.ts`: live default is rubric, and market mode still returns `v.value` `Object.is`-identically (the revert guarantee).
- **The seam lives in `src/lib/players/value-mode.ts` (the light module); `priced-pool` re-exports it.** `value-mode` owns `VALUE_MODE`, `scoringValueFor`, and `scoringValueByIds` (the seam for value sites that are NOT the pool: trade pricing, class strength, draft-paths fallback, after-action). It depends only on `values` + `enriched-player` + `evaluation/wiring`, NONE of which cycle back, so the low-level LLM trade-pricing contract (`engine/llm-contract.ts`) can read the seam without the `priced-pool` -> `engine/roster-fit` -> `engine/llm-contract` import cycle. `priced-pool` re-exports the three names so its existing importers + the shadow test are unchanged (the test asserts the re-export is function-identical). Phase 2 (2026-06-19) routed 5 value sites through `scoringValueByIds` (context.ts + llm-contract trade pricing keep FantasyCalc `overall_rank`/`position_rank`, scalar value through the seam; class-strength, draft-paths fallback, aar lane-identity). `admin/evaluate` is the ONE principled exception: it feeds its raw value INTO `evaluate()` as the prior (migrating it is circular), so it stays on `resolvePlayerValues` and will be allowlisted in the Phase G lockdown lint.
- **Inputs**: the league snapshot. MUTATES it (startable-depth annotation), the same in-place contract the inline callers relied on.
- **Consumers**: the hub board (`leagues/[leagueId]/page.tsx`) and Coach (`api/coach/[leagueId]/route.ts`). BOTH must build the synthesize inputs through this helper so their `synthesizeDecision` calls receive identical pool + values + depth and the standing call cannot diverge between surfaces.
- **Load-bearing detail**: pricing ALL rosters (not `me + available`) is required because the startable-depth tier is built from priced bodies only; omitting opponents inflates the user's own startable counts and silently flips the `fill_starter` + saturation gates. It also keeps the leaguewide rank metric honest (unpriced opponents -> "Lead X pts (100%)").
- **Anti-pattern**: a hand-rolled `getAvailableForRequest` -> `resolvePlayerValues` -> `rerankByConsensus` -> `annotateStartableDepth` prelude inline in any surface, or pricing only `me + available` before synthesizing/annotating. Import `buildPricedPool`.
- **Phase G lockdown lint (2026-06-19)**: now that `VALUE_MODE === "rubric"` is live, the leaf player value has ONE door. The lint "no direct resolvePlayerValues call (use buildPricedPool / the value seam / EnrichedPlayer)" in `evals/anti-patterns.test.ts` bans the `resolvePlayerValues(` CALL outside the canonical boundary (`players/values.ts` definition, `players/value-mode.ts` seam, `players/enriched-player.ts` resolver, `decision-synthesis/priced-pool.ts` pool) plus the ONE documented circular exception (`app/admin/evaluate/page.tsx`, which feeds its raw value INTO `evaluate()` as the prior). It matches the call paren only, so imports, `typeof ...["resolvePlayerValues"]` type references, and prose are unaffected. A new surface that wants a player value builds the priced pool or calls the seam / EnrichedPlayer; it never reaches the raw FantasyCalc fetch again.
- **Tests price like production (#738)**: the real-league snapshot carries the rubric signal rows (`evals/fixtures/real-leagues/signals/rubric-signals.json`, captured read-only by `scripts/ops/capture-rubric-signals.sh` in capture-snapshot.yml) and `installSnapshotFetch` serves them, so evals and the Coach eval export run `VALUE_MODE` "rubric" like production instead of falling back to market-only when Supabase is unreachable. `evals/priced-pool-production-values.test.ts` fails if the pool reads market-only. Bug class: every test and eval before Dec 15 priced players market-only, so wrong production values could never fail a test.
- **Cards replay like production**: the snapshot also carries Sleeper season stats (`evals/fixtures/real-leagues/seasons/season-stats.json`, `scripts/capture-season-stats.ts` in capture-snapshot.yml, this season and six back) and `installSnapshotFetch` serves `/stats/nfl/<season>`, so Coach's aging and rookie cards in evals carry the workload, snap share, WR finish, career mileage and rookie line production prints. `evals/coach-inflections.test.ts` fails when they read "data missing". Bug class: 2026-12-15 Coach card check, every eval card blank where production printed numbers.
- **Bug class avoided**: 2026-05-24 the hub board recommended Jaylin Noel while Coach recommended Adonai Mitchell for the same pick; Coach priced only `me + available` so its startable annotation inflated and suppressed the WR fill that the hub fired. Two hand-copied preludes had drifted on the opponent-pricing line.

### Standing decision (single production path)

- **Canonical**: `resolveStandingDecision(args)` in `src/lib/strategy/decision-synthesis/decision-bundle.ts`
- **Returns**: `Decision | null`. The ONE production entry point that calls `synthesizeDecision`. Both the hub board and Coach call this; `synthesizeDecision` is never called directly in app code.
- **Inputs**: `{ snap, ranked, available, windows, picksUntilMe, playerValues, ktcOverallRanks, dials }`. The `available` + `playerValues` + `ktcOverallRanks` MUST come from `buildPricedPool` (all-rosters priced).
- **Anti-pattern**: a direct `synthesizeDecision(...)` call in any surface. A new decision surface that hand-builds the prelude can feed a divergent value map or dials, the board/Coach divergence class. Lint rule "no direct synthesizeDecision call (use resolveStandingDecision)" bans the call paren outside `synthesize.ts` (the definition) and `decision-bundle.ts` (the wrapper).
- **Bug class avoided**: 2026-05-24 board/Coach divergence. With one door fed by the canonical priced pool, a future surface cannot reintroduce a parallel decision derivation.

### Structural constraint state (hold-pick-equity gating)

- **Canonical**: `analyzeLeagueRead(args)` in `src/lib/strategy/league-read/analyze.ts`. Returns `StructuralConstraint[]` with fields `positions_unfilled`, `starter_gap_by_position`, `total_starter_gap`, `picks_remaining`, `unrecoverable_severity`, `early_round_pick_equity`, `is_active`, `guardrail_message`.
- **Returns**: structured data. `is_active: true` only when (unrecoverable_severity AND early_round_pick_equity AND a real positions_unfilled gap) all hold; this is the narrow Massey-Thaler-supported case.
- **Inputs**: `userState.position_counts`, `formatRules` starter maxes, `currentPickNo`, `userPicksRemaining` (from `snap.draft.my_pick_schedule` post-traded_picks).
- **Anti-pattern 1**: re-deriving "is the user below starter requirement at any position → should they hold picks" inline in any other surface. The check has no useful signal as a binary; consume the canonical's structured fields and respect the conditional.
- **Anti-pattern 2**: appending a prescriptive "hold pick equity" sentence to trade evaluations or pick recommendations when `is_active: false`. The COMMON case of `positions_unfilled.length > 0` with `is_active: false` is recoverable; standard ±15% fairness band governs. Lint rule "no structural-guardrail prescription when is_active: false" enforces the conditional.
- **Bug class avoided**: 2026-05-20 founder report on the lincolnenglish/izzydabomb offer. Coach correctly declined a 2.3:1 lopsided trade but appended "you are below starter requirement at RB, WR, TE → hold pick equity until those holes fill," which is tautological in mid-draft and contradicts the EV-arbitrage thesis (Principle 8). Three independent reports (dynasty-canon-keeper DEBUNK, dynasty-assumption-auditor, founder critique) agreed the prior binary was research-indefensible. Sources: Massey-Thaler 2013, Stuart Football Perspective AV chart, KTC FAQ repricing latency.

### Decision-rule scoring (multi-candidate differentiation)

- **Canonical**: every `push({ rule, score })` in `src/lib/strategy/decision-synthesis/synthesize.ts` must produce a `score` that varies based on signals already computed for that candidate (survival pct, ADP-extremeness via `adpGapModifier`, KTC value rank, position-saturation penalty, drift score). A flat literal score across multiple candidates of the same rule leaves V8's stable sort + position iteration order (`["QB", "RB", "WR", "TE"]`) as the tiebreaker. RB then always wins over TE / WR / QB regardless of relative value.
- **Returns**: `score: number` whose magnitude differentiates candidates within and across positions for the same rule.
- **Inputs**: at least one candidate-specific signal. Existing patterns to mirror:
  - `fill_starter_urgent`: `100 + adpGapModifier(top.adp, currentPickNo).adjustment`
  - `fill_starter`: `60 + adpGapModifier(top.adp, currentPickNo).adjustment`
  - `position_steal`: `85 - positionRank * 5` then capped on saturation
  - `earned_value`: `45 - i * 1.5 - sat.penalty + adpGap.adjustment`
  - `push_path`: `50 + r.drift_score * 25 + adpGapModifier(matching.adp, currentPickNo).adjustment`, gated so it never fires for a position whose starter need is already met (`me.position_counts[pos] >= reqs[pos]` = executing, take value not a forced push) and never for a reach (`currentPickNo - adp <= PUSH_PATH_REACH_LIMIT`, the adpGapModifier reaching boundary). Bug class avoided: 2026-05-21 Mark Andrews (starter-met TE, ~40-pick reach, -3 EV) won THE CALL via a flat push_path score when all quotas were met and fill_starter could not fire. Locked by `evals/push-path-reach.test.ts`.
  - `future_stash`: `50 - i * 2`
- **Anti-pattern**: `score: <literal>` with no per-candidate term. If a new rule's score doesn't naturally differentiate, the rule needs another signal, not a flat number with stable-sort fallback.
- **Bug class avoided**: 2026-05-08 Warren-vs-Judkins incident. Both candidates fired `fill_starter_urgent` at flat 100; stable sort picked Judkins (RB iterates before TE) over Warren despite Warren being ADP-extreme + lower survival + higher value in TE-premium SF. Coach correctly re-derived Warren when prompted, proving the data was present but ignored at scoring time. Locked by `evals/fill-starter-urgent.test.ts`.

### Play state (the Plays panel)

- **Canonical**: `derivePlayState(snap, play, userOptIn)` (to be added at `src/lib/strategy/plays/state.ts`)
- **Returns**: `PlayState` = `"suggested" | "tracking" | "auto_active" | "committed" | "dismissed" | "achieved" | "dead" | "morphed"`
- **Inputs**: snapshot (for roster signals + format_rules), play definition (with anchor + partners + format_gates), user opt-in record (commit / track / dismiss state from storage), stage (draft / in-season)
- **State transitions**: documented in `REDESIGN_INTENTIONS.md` under "Plays panel" → "Play state model"
- **Anti-pattern**: deriving state inline in render components. The render reads `play.state`; the engine derives.

### Play urgency (per-partner survival rolled up)

- **Canonical per-partner survival**: `survivalPctFor` from `decision-synthesis/synthesize.ts` (the existing canonical), consumed once per partner per play card render.
- **Canonical play urgency**: `derivePlayUrgency(partners)` (to be added at `src/lib/strategy/plays/urgency.ts`)
- **Returns**: `Urgency` = `"act_now" | "this_round" | "two_round_cushion" | "no_rush"`
- **Math**: per-partner urgency from `urgencyFromSurvival(survival_pct_to_next_pick)` (`act_now` if <25%, `this_round` if 25-50%, `two_round_cushion` if 50-75%, `no_rush` if 75%+). Play urgency = urgency of the partner with the highest `(ev_contribution × urgencyScalar)` where `urgencyScalar` weights `act_now` partners much more than `no_rush` partners. A high-EV anchor at 18% survival pulls the play to `act_now` regardless of fallback comfort.
- **Anti-pattern 1**: hardcoded "next N picks" copy in play cards. The urgency comes from the canonical above; the follow-through copy names a specific deadline pick number, not a generic window. Bug: 2026-05-20 "Your active plays" shipped with identical "next 4 picks" framing on every play card.
- **Anti-pattern 2**: deriving play urgency in a render component instead of consuming `play.play_urgency`. The engine derives; the render reads.

### Play coverage (built / missing read off the user's roster)

- **Canonical**: `derivePlayCoverage(args)` in `src/lib/strategy/plays/coverage.ts`
- **Returns**: `PlayCoverage | null` = `{ verdict: "covered" | "partial" | "thin", built: PlayCoverageBuiltPiece[], missing: string | null, summary: string }`. Per-archetype branch (qb_wr_stack, anchor_handcuff, bridge_qb, qb_hoard, lane_path) reads the user's rostered players against the play's anchor + partner template.
- **Inputs**: `{ play: PlayCommitment, ownedPlayers, valueMap, laneMemberships?, formatRules? }`. `ownedPlayers` is the same `OwnedRosterPlayer[]` the hub builds for `suggestPlaysFromRoster`; `laneMemberships` is required for `lane_path` (the play's primary_player.player_id is `lane:{lane_id}` and coverage reads off the live `LaneMembership` for that lane).
- **Use**: the active-play card in `decision-board.tsx` consumes this so a well-built play reads "Built: A (val X), B (val Y) · covered" instead of the empty "No target on the board yet." Founder report 2026-05-26: "It feels empty when I'm doing well at one." Voice A: numbers carry units (val N), no em dashes, no hedging.
- **Anti-pattern**: a render component that walks the roster inline to decide whether a play is "covered" or counts QBs against starter need outside this helper. One canonical, every play card.

### Play format gates (engine emission gate)

- **Canonical**: `playFormatGates: Record<PlayType, FormatGates>` (to be added at `src/lib/strategy/plays/catalog.ts`) + `canEmitPlay(snap, playType)` consumer
- **Returns**: boolean (whether a play type is eligible for the league's format)
- **Inputs**: snapshot (for `buildFormatRulesFromSnapshot(snap)` access), play type
- **Use**: `canEmitPlay` consults the matrix + `format_rules` before emitting a play. The engine MUST NOT emit a play whose gates are unsatisfied.
- **Anti-pattern**: per-play-type if/else format checks scattered across emission code. One matrix, one gate.
- **Bug class avoided**: 2026-05-20 founder report "The platform has been over-prioritizing TEs in my no-TEP league." Two-pronged fix: (1) gate TE-Premium Double-Up play at emission via `requires_te_premium: true` matrix entry; (2) fix non-TEP TE EV overweighting in scoring (tracked separately via the debug workflow).

### Companion beat classification (the emotional ROI loop)

- **Canonical**: `classifyBeats(args)` in `src/lib/strategy/companion/classify.ts`
- **Returns**: `Beat[]` (grounded emotional reactions; see `companion/types.ts` for `Beat` / `BeatKind` / `BeatTone`)
- **Inputs**: snapshot plus the existing canonical readouts (`computeWhatIfReadout`, `detectPlanDisruption`, survival via `survivalPctFor`, `analyzeLeagueEvBank`) and resolved `ExpectationRecord[]` from the ledger. The classifier is a thin grounded adapter over existing canonicals; it does NOT re-derive any number.
- **In-season members** (the draft-only beats are blind after the draft; these keep the check-in alive in-season, all grounded): `classifySeasonStandingBeat(standing, stage)` (a record-based milestone over `calcStanding`, the in-season twin of the draft EV-bank milestone; fires only in-season with games played); `classifyCallbackBeats({ openBets, valueOf, ... })` (the running-story head-to-head over OPEN ledger bets, current value via the FantasyCalc `valueOf` map, NON-destructive, never marks a bet resolved); `buildPickResolutions({ openBets, valueOf })` (turns a decisively separated value race, `>= DECISIVE_VALUE_GAP`, into an `ExpectationResolution` for the terminal reconcile); `expectationFromMatchup({ leagueId, season, week, opponentLabel, myPpg, oppPpg })` (the in-season WRITE: a pregame weekly `matchup` bet, metric `points`, `expected_value` = my season ppg, `alternative_value` = the opponent's, the grounded favored signal with no fabricated win-prob model; returns null on a bye / missing ppg); `buildMatchupResolutions({ openBets, currentWeek, resultByBetId })` (the in-season RESOLVE: resolves only PRIOR-week matchup bets from final scores, sets `good` from win/loss and `variance_flag` + `flipped_by` when a favorite lost close or an underdog won close, within `MATCHUP_VARIANCE_MARGIN`). Both feed the same honest-first `reconcileExpectation` trio; a weekly matchup is NEVER `tookContrarian` (you do not choose your opponent, so an underdog loss is neutral, never a critique). The hub (`leagues/[leagueId]/page.tsx`) reads the ledger, reconciles + persists, writes a divergent pick AND this week's matchup as new bets, fetches `getMatchups` for the current + open-bet weeks, and passes `seasonStanding` / `openExpectations` / `valueOf` / `resolvedBeats` to `classifyBeats`.
- **Anti-pattern**: emitting a beat with no `source` provenance, or computing a reaction from anything other than an existing canonical. A beat is a phrasing of a grounded delta, never a new derivation. Lint candidate: every `Beat` must carry a non-empty `source.signal`. A callback that marks its bet `resolved` (a season-long dynasty race is not settled mid-season) is bug-class; only `buildPickResolutions` + `reconcileExpectations` resolve, and only on a decisive separation.
- **Bug class avoided**: the slime quadrant. 2026-05-21 founder direction: companionship must deliver Eyal's Hooked loop "without being slimy." Grounding every beat in a real signal is the Facilitator-quadrant guarantee, the same discipline as no-hardcoded-numbers. AND 2026-05-25 founder report: the companion was invisible in-season because every wired beat was draft-gated (the milestone was fed by draft-pick EV, empty in-season) and the ledger was built but never read/written. Locked by `evals/companion.test.ts`.

### Beat phrasing (Voice A, scoped 'we')

- **Canonical**: `phraseBeat(beat)` in `src/lib/strategy/companion/voice.ts`
- **Returns**: `{ headline, body? }` Voice A strings (deterministic templates; scoped 'we' allowed per BRAND_VOICE "Companion register"; no em dashes, no exclamation points, numbers carry units)
- **Anti-pattern**: phrasing beats via the LLM (hallucination risk plus cost) or hardcoding "next N picks" windows. Beats are templated from grounded fields; the LLM enters only on the Coach debate handoff (pull).

### Beat priority (what surfaces first)

- **Canonical**: `rankBeats(beats)` / `topBeat(beats)` in `src/lib/strategy/companion/priority.ts`
- **Returns**: beats ordered by `tone-weight × magnitude × recency`; mirrors `urgentPartnerOf` in `plays/urgency.ts`
- **Anti-pattern**: rendering beats in classifier emission order. The check-in surface leads with the most resonant grounded beat.

### Expectation ledger (companion memory)

- **Canonical**: `ExpectationRecord` rows in the `expectations` table (migrations 0015 + 0016 `alternative_player_id`), read/write via `src/lib/companion/ledger.ts`; reconciled by `reconcileExpectations(records, resolved)` in `src/lib/strategy/companion/classify.ts`
- **Returns**: persisted bets (expected metric / value / CI, alternative label + value + `alternative_player_id`, thesis, resolution condition, horizon, resolved / outcome) and, on reconciliation, typed beats (vindication / bad_beat / critique)
- **Wired from the hub** (`leagues/[leagueId]/page.tsx`, best-effort + RLS-scoped to `authUser`): the WRITE side logs a divergent pick via `expectationFromPickDeviation` + `upsertExpectation` (idempotent on `bet_id`, never re-write an existing id or it resets a resolved row to open); the READ side feeds the callback running-story; the RECONCILE side runs `buildPickResolutions` + `buildMatchupResolutions` -> `reconcileExpectations` -> `persistResolved` only when the value race separates decisively (pick) or a prior week's games are final (matchup). `alternative_player_id` (0016) is required so the callback + reconcile read the call's CURRENT value, not just the draft-time `alternative_value`. The in-season fuel is the weekly matchup loop: `getMatchups` (previously defined but never called) is fetched for the current week (to log the pregame bet) and for any open-matchup-bet week (to resolve it); the pregame write is `expectationFromMatchup` (idempotent on `matchup-{season}-{week}`).
- **Honesty rule**: `bad_beat` fires ONLY when `expected_value` showed the user ahead (high win prob / positive EV) and the outcome flipped on variance; `critique` fires ONLY when the user chose the lower-EV option and a real gap was left. The record's `expected_value` plus `alternative_value` make the distinction computable. A pick deviation is contrarian by construction (the user took the lower-EV side), so its terminal outcome is vindication (won the value race) or critique (lost it), never a bad_beat. Counterfactual attribution ("the injury cost you the win") fires only when the outcome actually flips the result (reuse the `computeWhatIfReadout` counterfactual pattern).
- **Anti-pattern**: commiserating on a loss the user was never favored to win (sycophancy), or attributing a loss to an event that did not flip the result (false drama). Also: marking a season-long bet `resolved` on the first post-draft hub load (a mid-season value read is a checkpoint, not a verdict); only a decisive separation resolves.

### Debate-beat reconstruction (the "you took Y over the call X" beat)

- **Canonical**: `reconstructPickDebate(args)` in `src/lib/strategy/companion/debate.ts`
- **Returns**: `{ whatIf: WhatIfReadout; chosenId } | null` (null = no trustworthy divergence, stay silent)
- **Inputs**: the last-visit cookie's `standing_call_id` + `total_picks_made`, the user's `roster_id`, `picks_made`, the CURRENT decision's candidate id set, and a POOL-AWARE name resolver (available pool + rostered + drafted) plus value / ADP lookups
- **Honesty gates** (all required to fire): anchor to the user's FIRST post-visit pick (not the latest); freshness (`pick_no - total_picks_made <= COMPANION_DEBATE_FRESH_PICKS`, the cookie call is only the call the user faced when the pick followed the render closely); corroboration (the cookie call must still be a current decision candidate, re-pointing the beat at the live Decision Board); name resolution (both ids resolve, else suppress)
- **Anti-pattern 1**: comparing the user's pick to a stale cookie `standing_call_id` without the freshness + corroboration gates. After several intervening picks (or a pre-refactor cookie) the call shifted; a "divergence" is a false chide. Honest-first: a missed debate is benign, a false chide kills trust.
- **Anti-pattern 2**: resolving the call / chosen names through a rostered-only lookup (e.g. `playersMap` built from `allRosterIds`). A real divergence is available-vs-available, so the standing call is an undrafted player absent from a rostered-only map, and the raw id reaches copy + the Coach seed. `classifyDebateBeat` carries a backstop: a beat whose standing-call `player_name === player_id` does not ship.
- **Bug class avoided**: 2026-05-23 founder report. "I picked Elijah because it was the call, then I felt chided for it" (stale 12h/9-pick cookie call drove a false debate beat) + "no idea who 13320 is" (the available standing call leaked its raw Sleeper id into the headline and Coach handoff). Locked by `evals/companion.test.ts`.

### Age effect (position-conditioned aging curve)

- **Canonical**: `ageRetention(position, age)` in `src/lib/players/age-curve.ts`, with three adapter shapes derived from the SAME smooth core: `ageMultiplier(position, age)` (production multiplier, = retention), `ageCurveSigned(position, age)` (signed [-1,+1] youth-dial signal, smooth tanh), and `ageFactor(position, age)` (rank multiplier, lower = better asset; `projectedAgeFactor` ages it forward N seasons). Phase C3 of `MODEL_LIVE_PLAN.md`.
- **Returns**: `ageRetention` is a [0,1] production-retention value, 1.0 across a flat peak shelf `[peakLow, peakHigh]` with C1-smooth Gaussian shoulders (zero slope at the shelf edges, so value AND first derivative are continuous; no stepwise breakpoints). Per-position shapes (peak windows, shoulder sigmas, floors, signed center/spread) live in `AGE_SHAPES`.
- **Inputs**: a position string (QB/RB/WR/TE; non-skill K/DST return the no-op identity) and an age (null returns the no-op: 1.0 for retention/multiplier, 0 for signed, 1.2 for the ageFactor aging prior).
- **Dynasty value adapter (issue #917, 2026-12-20)**: `dynastyAgeMultiplier(position, age)` and `isPrePeak(position, age)` in the same file. The rubrics price a DYNASTY value whose market prior already prices youth, so a player before his position's peak shelf gets 1.0 (no production discount); at and past the shelf it is `ageMultiplier`. The RB, WR and TE rubrics call it; the QB rubric's tier curve (`qbAgeMultiplier`) no longer discounts under 26 for the same reason. The note reads "pre-peak, priced by the market". `ageMultiplier` stays the single-season production curve for anything that projects this year's points. Anti-pattern: `ageMultiplier` on a dynasty value. Bug: Carnell Tate (22, WR) read -7.6 pts for age in Finders Keepers and fell out of the 3-keeper slate behind Lamar Jackson (29, on IR). Locked by `evals/young-player-dynasty-value.test.ts` (real-league snapshot, every league).
- **Consumers**: `ageMultiplier` -> the RB/WR/TE rubrics (`engine/evaluation/rubrics/`, via a re-export in `engine/evaluation/util.ts`). `ageFactor`/`projectedAgeFactor` -> the available-player pool 3rd-tier dynasty_rank tiebreak (`players/available.ts`), the scout ranking (`scout/score.ts`), and the contender-outlook future projection (`contender-outlook/forecast.ts`; its 1.4/1.8 forecast bands read this scale). `ageCurveSigned` -> the youth_weight Soundboard dial in `decision-synthesis/synthesize.ts` (dial-gated; contributes zero at neutral dials, so the board standing call is unchanged by the curve unless the user moves the dial).
- **Grounding**: peak windows + decline calibrated to RESEARCH_CORPUS.md (Apex per-position peak-age series; Northwestern 2020 RB 28->29 = 25.2% PPG, matched at 24.0%; WR 32+ steepened per MODEL_CARD section 12 named busts; QB base is the population/mid-tier curve respecting the Stathole/Harstad/Apex cliff debunk). dynasty-canon-keeper CRITIQUE 2026-05-29 verdict Defensible/USE; dynasty-assumption-auditor `audit:age-curves` no Indefensible.
- **Distinct (NOT this canonical)**: (1) `qbAgeMultiplier` in `engine/evaluation/rubrics/qb.ts` is a TIER-CONDITIONAL QB curve (the QB rubric never calls `ageMultiplier`); folding QB into one base curve would re-commit the cliff-debunk error the corpus warns against, so it stays separate by design. (2) `winNowAgeSignal` / `futureAgeSignal` (also in `age-curve.ts`, consumed by `windows/compute.ts`) are ROSTER-AGGREGATE signals over a single average age, not the per-player position curve; they live in the same module so all age math is in one tunable home, but they answer a different question. (3) `horizonScore` in `synthesize.ts` is a pool-relative age-vs-median axis, not an aging curve. (4) `positionAgeMult` in `strategy/lane-identity/lanes.ts` is a stepwise lane-membership threshold (FIXME #782): folding it onto `ageRetention` changes lane identity and needs the age-curve gates; no user copy cites its bands. The /rankings Youth dial reads `ageCurveSigned` and its copy prints `agePeakBand` (#782), so /rankings and /methodology show one set of peak bands.
- **Anti-pattern**: a new stepwise/binned age curve anywhere (`if (age < 27) return ...` ladders), or re-deriving a position aging multiplier outside this module. Categorical age bins where reality is continuous are at minimum Weak per the assumption-auditor; the canonical is smooth (INVARIANTS.md "Smooth curves, not breakpoints"). Import the adapter you need; do not re-implement.
- **Bug class avoided**: 2026-05-29 architecture audit (Phase C3) found four drifted age-curve implementations: the rank multiplier here, a stepwise production multiplier in `evaluation/util.ts`, a signed [-1,+1] dial curve in `synthesize.ts`, and the roster-aggregate signals in `windows/compute.ts`. A calibration change had to be made in up to four places, and the three per-player curves disagreed (e.g., util's TE bins cliffed at 0.50 by 33 while the rank curve declined gently). Locked by `evals/age-curve.test.ts`.

### Season simulator (playoff and title odds, in-season)

- **Canonical**: `simulateSeason(input, opts)` in `src/lib/strategy/verdict/season-sim.ts`, fed by `buildSimInputFromSleeper(args)` in `src/lib/strategy/verdict/from-sleeper.ts`
- **Returns**: `SimResult`: per roster `{ playoff_pct, title_pct, mean_wins, weekly_mean }` plus the model provenance (league mean, weekly sd, shrink games, sims, seed). `{ ok: false, reason }` when there are too few scored weeks to estimate weekly variance (it declines; it never guesses).
- **Inputs**: this season's scored weeks and remaining schedule from Sleeper matchups (`getMatchups`), `playoff_week_start`, `playoff_teams`. Optional `meanShift` for a what-if move; baseline and move runs share a seed (common random numbers) so the delta is not simulation noise.
- **Known absences**: `buildSimInputFromSleeper({ ..., players })` runs `computeKnownAbsences` (`verdict/from-sleeper.ts`): a starter Sleeper lists as Out / IR / PUP / suspended today comes off his roster's mean for the weeks he will miss (`SimInput.weeklyShift`, provenance in `SimInput.absences`). Loss per week = his start share x (started ppg minus the next healthy non-starter at his position, else league bench level). Absence lengths are rule floors (`KNOWN_ABSENCE_WEEKS`: IR/PUP 4 games minus games already missed, Out/suspended 1) pending a measured table, read through `knownAbsenceGames(status, gamesAlreadyMissed)`, which the rookie card's `gamesLeftThisSeason` reads too (incident #772: Jadarian Price, IR in week 15, read a 44% breakout on games he could not play; locked by `evals/rookie-injured-games-left.test.ts`). Every caller passes the players map; omitting it is the 2026-11-29 bug (injured starters kept full credit). Locked by `evals/known-absences.test.ts`.
- **Players map (one per league)**: `loadSimPlayers({ rosterPlayerIds, matchupsByWeek })` in `src/lib/strategy/verdict/load.ts` over `simPlayerIds` in `from-sleeper.ts`: every rostered player plus every player in the season's matchup rows (players cut or traded since included), resolved once. The verdict loader, the weekly brief / /home league week (`build-brief.ts`) and Game Day (`email/game-day/load.ts`) all pass this map, so they print the same playoff and title odds. A matchup player missing from the map logs `[sim:players-missing]` (opens an incident). Anti-pattern: resolving `rosters.flatMap(r => r.player_ids)` alone for a sim call; the league bench level reads every bench week, so a roster-only map moved 777. from 90% to 95% and split 12 Man. 45% (Game Day) vs 50% (/home) (#297, #299). Locked by `evals/sim-players.test.ts` and the odds checks in `evals/surface-parity.test.ts`.
- **Prediction types**: `playoff_odds@v2`, `title_odds@v2`, `title_odds_delta@v2` (in the bracket, `title_odds@v3`; see "Playoff title odds (live bracket)") (v1 retired 2026-11-29 when the known-absence correction landed) in `src/lib/predictions/registry.ts`. Every number it produces is a registered hypothesis until the ledger moves it.
- **Anti-pattern**: estimating "you are a contender" from standings, record, or roster age in a surface; a second Monte Carlo; or a hardcoded odds band in copy. Read the simulator.
- **Bug class avoided**: the mid-season keep-going-or-sell decision answered by vibes or by the draft-time win-now score, which never saw a single game result.

### Playoff title odds (live bracket)

- **Canonical**: `simulateBracket(input, opts)` and `bracketSeeds(rosters)` in `src/lib/strategy/verdict/bracket-sim.ts`; the title path is `titlePathMatches(winners)` in `src/lib/sleeper/playoff-status.ts`; one loader `loadPlayoffOdds(args)` in `src/lib/strategy/verdict/playoff-odds.ts`.
- **Returns**: per bracket roster `{ title_pct, alive, weekly_mean }`, the current round, and (with `track`) this week's game for one roster: opponent (null while a reseed has not happened), week, win chance, final flag. `{ ok: false, reason }` before the playoffs, on an unposted bracket (quiet), or on a bracket the engine cannot read (logs `[playoff-sim]`).
- **Rule**: from `playoff_week_start` until the final, title odds come from Sleeper's `winners_bracket` (byes, decided games, `from` links, a two-week final). Leagues with `playoff_seed_type` 1 reseed: Sleeper leaves the round-2 slot open with no link, and the sim gives the best remaining seed the worst (seeds by `bracketSeeds`, wins then points). Placement games (p 3, 5, 7) and loser-fed games are off the title path; `playoffStatus` reads them as consolation. Same weekly model as the season simulator (`scoreModel`, known absences). Prediction type `title_odds@v3`; `title_odds@v2` still owns the regular season. The next title-path game chance (`teamPlayoffOdds` `game_win_pct`) is `matchup_win_odds@v2` (`PLAYOFF_GAME_TYPE`); `matchup_win_odds@v1` stays regular-season only.
- **Per team (surfaces)**: `teamPlayoffOdds(po, { rosterId, aheadWeek })` in the same loader file returns `{ title_pct, alive, game_win_pct }` (game chance only for this week's title-path game with a known opponent). The Tuesday brief prints it after the bracket status line (`playoffOddsText` in `email/trade-desk/render.ts`, through `fmtPct`), only for a team still in the title race. Locked by `evals/playoff-brief-odds.test.ts` (real-league snapshot, every bracket roster). Coach reads the same numbers as `playoff_odds` (`loadCoachPlayoffOdds` / `coachPlayoffOddsFrom` in `src/lib/coach/playoff-odds.ts`: the printed sentence, title rank among teams still alive, and each alive rival's printed odds), lint-mirrored in `REQUIRED_IN_COACH`; locked by `evals/coach-playoff-odds.test.ts` (Coach equals the brief in every real league).
- **Anti-pattern**: running `simulateSeason` after the playoffs start, guessing the bracket from standings, or reading a game as "win and you advance" from its round alone.
- **Bug class avoided**: issue #324. The contend-or-sell loader stands down at `playoff_week_start`, so every surface lost title odds the week they matter most; 777.'s consolation games read as alive. Locked by `evals/playoff-odds.test.ts` (real-league snapshot, all 8 leagues, The Final Countdown reseed).

### Playoff game chance basis and the lineup read

- **Canonical**: `GAME_CHANCE_BASIS` and `gameChancePhrase(p, opts)` in `src/lib/strategy/verdict/format-odds.ts` (every printed playoff game chance carries "by season strength": `playoffOddsSentence`, `playoff-path.ts`, the /home chip in `decisions/character.ts`, the league page `season-strip.tsx`); `lineupGameRead(args)` and `LINEUP_GAME_TYPE` in `src/lib/strategy/verdict/lineup-game.ts`; `lineupBlindSpot(g)` in `src/lib/email/game-day/games.ts`; `normCdf` in `src/lib/strategy/verdict/norm-cdf.ts` (re-exported by `game-day/lineup.ts`).
- **Returns**: `lineupGameRead` gives each side's projected points as set (a starter Sleeper projects 0, or not at all, replaced by his best healthy bench player at the position), the named 0-projected starters, and `win_pct` (`matchup_win_odds@v3`, spread from `scoreModel`'s weekly sd). Game Day carries it on `WeekGame.playoff.lineups`. Each 0 carries a reason (`ZeroReason`: out, bye, questionable, doubtful, projected_zero, no_projection); `uncounted` is the opponent's zeros minus "out" (the season model already takes Out / IR / PUP / suspended starters off, `KNOWN_ABSENCE_WEEKS`), and is empty in an auto-sub league (`readAutoSubPolicy`). `lineupBlindSpot` prints only when something is uncounted and our own lineup has no uncounted 0 (the lineup fixes change our number first): "By Sleeper's projections for the lineups as set, X leads A to B, counting Name (reason) at 0." (the basis line is said once, never a second "That chance"). `countedOutLine` names every Out / IR / PUP / suspended starter on either lineup that the game chance already counts: "The game chance already has Bucky Irving (Out) off yardmaster9000's lineup." (Isaiah, Imaginary Football, Dec 19). The emailed `matchup_forecast` row saves v2 and v3 together (`playoff_game`).
- **Rule**: the printed number stays `matchup_win_odds@v2` (season strength) and always names that basis. v3 is a registered hypothesis and is not printed until the stats steward clears its bar in `registry.ts`.
- **Anti-pattern**: a bare "N% to win this game", a surface summing projections for its own game chance, or printing v3 before its bar.
- **Bug class avoided**: OR39 / #861 (2026-12-19). Imaginary Football printed 55% to win while yardmaster9000 started Bucky Irving, projected for 0 points, a fact the season-strength number cannot see. Locked by `evals/playoff-game-chance-lineups.test.ts` (real-league snapshot).

### Printed odds (one rounding rule for every simulated chance)

- **Canonical**: `formatOdds(p, { style? })` and `printedPct(p)` in `src/lib/strategy/verdict/format-odds.ts`; `formatShare(p)` for definitional shares.
- **Returns**: `formatOdds` gives the printed chance: nearest 5, held inside 5..95, "under 2%" / "over 98%" at the ends (`style: "symbol"` gives "<2%" / ">98%"), and "under 5%" / "over 95%" for the 2.0 to 2.5% and 97.5 to 98% bands that would otherwise print as 5% / 95%. `printedPct` gives the same value as a 0..1 number for labels and arrows gated on what the reader sees. `formatShare` prints an average team's 1 in N or a retained-value share to the whole percent; those are definitions, not estimates.
- **Consumers**: the brief (`fmtPct` / `printedPct` in `email/trade-desk/league-week.ts` delegate here; `playoffDelta` in `model.ts`), the three voices (`verdict/voices.ts`), game-day (`pctOf` in `email/game-day/panel.ts`, the game line and the weekend forecast in `games.ts`), and every UI that imports `fmtPct`.
- **Rank follows the printed numbers**: `titleStanding(myPct, othersPct)` in `verdict/title-race.ts` ranks title odds on `printedPct`, ties shared; `titleRankWords` ("tied for the best chance") and `titleRankOf` ("tied 1st of 12") print it. The plan card (`plan-read.ts`), the keep-or-sell verdict (`rank_by_title_odds` + `tied_by_title_odds`), the brief trade card and Coach read it. Bug class: issue #531, The Final Countdown printed 30% beside GrogansHeroes 30% and called itself "2nd best, not yet the favorite". Locked by the rank grid in `evals/format-odds.test.ts` and the real-league replay in `evals/dynasty-plans.test.ts`.
- **Words follow the printed numbers**: `titleVsFair(title_pct, teams)` in `verdict/voices.ts` compares the printed odds to the printed average-team share; every Gambler stance and the Strategist's "real window" key on it, so two lines that print the same numbers always get the same verdict (grid-checked in `evals/format-odds.test.ts`).
- **Anti-pattern**: `Math.round(x.title_pct * 100)%` or any second rounding of a simulated chance, or a verdict word keyed on the raw chance while the line prints the rounded one. Lint "no inline odds percent (use formatOdds / printedPct)" in `evals/anti-patterns.test.ts`.
- **Bug class avoided**: issue #255 (2026-12-03). One card printed 777.'s league-win chance as "15%" in the headline (5-step) and "17%" in the Gambler line (1-step). The game-day forecast bar printed "52%" while the game line under it would say "50% to win". Locked by `evals/format-odds.test.ts`.

### Week clock and offseason drop wording (home kicker, keep-or-sell)

- **Canonical**: `weekPhase(now)`, `weekKicker(...)`, `resultsWeekLabel(...)` in `src/lib/decisions/week-clock.ts` (Tuesday/Wednesday results, Sunday from 7 AM CT and Monday in progress, otherwise pregame; the results week still comes from `lastCompletedWeek`). `dropPointsWords(lost)` in `src/lib/strategy/verdict/decay.ts` is the one wording of an offseason drop ("under 1 value point", "about 1.6 value points"), read by the league-call line, the keep-or-sell card and the Moneyballer voice.
- **Last-visit digest**: the cookie is keyed by league and viewed roster (`cookieNameFor`, `priorForRoster` in `src/lib/last-visit/cookie.ts`), so viewing another manager never diffs against someone else's visit; the draft-only value-vs-ADP delta is dropped once the draft is complete.
- **Anti-pattern**: printing the threshold (`MIN_CARD_VALUE_KEPT`) where the player's own drop belongs; a "Week N ahead" kicker while that week is being played; a per-league cookie that ignores which roster was viewed.
- **Bug class avoided**: issues #256, #216, #570. Locked by `evals/home-week-clock-last-visit.test.ts` and `evals/keep-or-sell-drop-number.test.ts` (real-league snapshot).

### Contend-or-sell verdict (sell package, buyers, three voices)

- **Canonical**: `buildContendOrSellVerdict(args)` in `src/lib/strategy/verdict/compose.ts`, composed from `offseasonValueDecay` (`verdict/decay.ts`, reads `ageRetention`), `rankBuyers` (`verdict/buyers.ts`, reads `startable_counts` + realistic starter need) and `convene` (`verdict/voices.ts`).
- **Returns**: `ContendOrSellVerdict`: my odds, title rank, sell candidates (decay, weekly points lost, title odds if sold, ranked buyers with reasons), the package delta, roster retained share, the voice panel (Moneyball, Gambler, Strategist; consensus flag; headline), `contender_premium: 0 / unknown`, provenance listing the prediction types it cites.
- **Title rivals**: `titleRivalIds` / `isContending` / `titleRace` in `src/lib/strategy/verdict/title-race.ts`. A seller at or above an average team's title share (1 in N, the voices' line) never gets a buyer that is level with or ahead of it on printed odds, or the best-odds other team (`rankBuyers` takes the seller's odds, required). `decisions/character.ts` re-exports `titleRace`. Bug: #274, The Final Countdown (13.6%, 4th) was told to sell Jonathan Taylor to the 38.6%, 21.9% and 17.9% teams ahead of it. Locked by `evals/scenario-matrix.test.ts` on the real-league snapshot and `evals/contend-or-sell.test.ts`.
- **Rule**: one verdict object feeds the hub card, Coach, and the weekly email. The results week (which week just finished) is `lastCompletedWeek`, resolved inside `loadContendOrSellVerdict` and returned as `resultsWeek`; surfaces label the call with that value, never `nflWeek - 1`. Locked by `evals/surface-parity.test.ts`. Voices are policies over the same registered facts; they may not cite a number that is not in `VoiceFacts`. Copy never implies a contender should overpay (`contender_premium@v1` is unknown).
- **Anti-pattern**: a surface that re-runs the simulator with its own inputs, re-derives decay from age, or writes its own sell / push call. Consume the verdict.
- **Bug class avoided**: board, Coach and email giving three different contend-or-sell answers for one roster.
- **No read**: when the loader declines, its `reason` is a log string and never prints. `noReadNote(...)` (`verdict/load.ts`) is the reader's sentence, and it always names a fact (a roster count or a week). A league where no roster is the reader's logs `[<tag>:no-roster]`. Bug class: #883 (2026-12-19). "No read this week (regular season is over; playoff brackets are not simulated mid-bracket yet)." printed under seven leagues and held the brief lint. Locked by `evals/brief-no-read-note.test.ts` (real-league snapshot).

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

### League standings (record and place)

- **Canonical**: `sortedStandings(rosters)`, `calcStanding(rosters, rosterId)`, `recordLabel`, `standingLabel` in `src/lib/strategy/standings.ts` (wins, ties, points for: Sleeper's order).
- **Consumers**: the league page strip and standings table; Coach `me.record` / `me.standing` and every `opponents[i].record` / `standing` / `in_playoff_spot`.
- **Anti-pattern**: a surface sorting rosters by wins inline, or an LLM context that carries the user's record but not the other teams'.
- **Bug class avoided**: 2026-12-10, Coach called Sweat91 (10-2, 1st) "0-13", the user's own record. Locked by `evals/coach-trade-pricing.test.ts`.

### Your picks held by others (counterparty motive)

- **Canonical**: `yourPicksHeldByOthers(args)`, `slotTier`, `findOwnPickAsks`, `ownPickAskCorrection` in `src/lib/players/pick-stakes.ts`.
- **Returns**: per opponent that owns one of the user's own future picks (next three seasons): the picks, the next draft's projected slot (`projectedDraftSlots` on the league's basis, labelled by `slot_basis`), its price at that band and at early / mid (`pricing.future_pick_values`), and one motive sentence: they gain when the user loses, so asks come from their other assets.
- **Consumers**: Coach `opponents[i].holds_your_picks` (lint-mirrored in `REQUIRED_IN_COACH`), the system-prompt rule "Model the other side", and the route's post-model check (`[coach:own-pick-ask]`, opens an incident, appends a correction).
- **Sell card asks (#612)**: `askablePicks({ buyerRosterId, sellerRosterId, ... })` is the one list of a buyer's picks a seller may ask for: the seller's own picks are never in it. `attachAskLadders` (`verdict/load.ts`) builds every pick rung from it with `AskRung.from` (the original owner) and puts `BuyerRead.stake` on a buyer who holds the seller's picks; the card prints `stakeCardLine` (`askLine` and the no-ladder `verdictLine` in `trade-desk/render.ts`). The brief lint fails a card whose rung is the seller's own pick and logs `[trade-desk:own-pick-ask]`. Locked by `evals/ask-ladder-pick-stakes.test.ts` (real-league snapshot, Dynasty Disasters).
- **Anti-pattern**: a trade ask that tells the user to get their own pick back from the manager who holds it, or that prices a deal with that manager at player value alone.
- **Bug class avoided**: 2026-12-11 Isaiah, Dynasty Disasters: Chris (Tight Cheeks Shop) held Isaiah's 2027 1st (1.01) and wanted Stroud so Isaiah would score less; Coach told Isaiah to ask for that 1st back. Locked by `evals/coach-counterparty-motive.test.ts` (real-league snapshot) and test-set row r016.

### Role opening (a teammate's injury opens the job)

- **Canonical**: `roleOpenings({ players, pool })` in `src/lib/players/role-opening.ts`: a player whose NFL depth chart has every player ahead of him at his position in `UNAVAILABLE_STATUSES`.
- **Consumers**: Coach `me.players[].role_opening` and `opponents[i].roster[].role_opening`.
- **Anti-pattern**: reading a player's role from last season's snap share alone while Sleeper already lists the starter ahead of him on IR.
- **Bug class avoided**: 2026-12-10, David Montgomery went on season-ending IR and Coach pitched Woody Marks off 2025 usage without naming the opening. Locked by `evals/coach-trade-pricing.test.ts`.

### Trade offer construction (what to ask, what to give)

- **Canonical**: `buildAskLadder(args)` (the sell side: what to ask a buyer for) and `offerablePieces(args)` + `offerFairness(give, target)` (the buy side: what to offer a seller) in `src/lib/strategy/verdict/ask.ts`, with `FAIR_BAND` (0.15) and `UNAVAILABLE_STATUSES`.
- **Returns**: `offerablePieces` returns the user's tradeable pieces inside +/-15% of the target's value, closest first. Redraft: never a player who is Out / IR / PUP / Suspended / NA. Dynasty or keeper: an injured piece only to a rebuilding seller (under 50% playoffs), and the line names the status ("Jayden Higgins, on IR"); to a rebuilder, no piece older than the target. `offerFairness` returns the card wording ("about even by the engine's trade values", "you add 9%...", "9% under his value, so expect a counter").
- **Side**: `offerFairness(give, target, side?)` defaults to "outgoing" (the user made the offer; short reads "expect a counter"). "incoming" (a pasted offer: give = what the user sends, target = what he receives) measures the gap against what he sends, the block's "+36%", and reads "you receive 36% more / 27% less than you send", never "expect a counter" (design-qa on #686). The pasted-offer check's rebuilt analyst voices (`analyst-templates.ts`) read it, the Strategist's roster read comes from the lineup canonical (`SLOT_ELIGIBLE`, `startersAtSend`) and compares recent points a game (`recentProductionReader`), never trade value, naming no slot verb; with no points it says a value comparison plainly (design-qa round 3 on #686, the #332 class), and only a voice with its own stance counts in `analystHeader`.
- **Consumers**: the brief's seller line (`shiftAction` in `email/trade-desk/league-week.ts`), the sell card ask ladder (`verdict/load.ts`). The seller line's trade-by is stamped in `buildTradeDeskModel` from the same `tradeBy` clock as the cards.
- **Anti-pattern**: an inline `* FAIR_BAND` filter that picks a trade piece. Lint "no inline fairness-band offer filter (use offerablePieces / buildAskLadder)" in `evals/anti-patterns.test.ts`.
- **Bug class avoided**: issue #326 (2026-12-02). The seller line was a second offer builder that checked only the target's health, so 777. (redraft) was told to offer Drake Maye, listed Out, for Omarion Hampton. Locked by `evals/seller-line-offers.test.ts` on the real-league snapshot.

### Recent production (is he actually playing)

- **Canonical**: `recentProductionReader({ matchupsByWeek, throughWeek, statsByWeek? })`, `hasRecentRole(r)` and `fetchWeekPoints(season, week, rec)` in `src/lib/players/recent-production.ts`
- **Returns**: per player over the last `RECENT_WEEKS` finished weeks: known weeks, weeks at `SCORED_WEEK_PTS`+, mean, per-game mean (zero weeks skipped), last week's points. League matchup points first, Sleeper weekly stats (league reception scoring) second; a week with neither is unknown, never zero.
- **Consumers**: the game-day free agent (`freeAgentFor` in `email/game-day/lineup.ts`: own backup, depth starter, or `hasRecentRole`, ranked by recent points, reason in the line) and the brief seller line's "he would start over your X" (`shiftAction` in `email/trade-desk/league-week.ts`, per-game comparison).
- **Anti-pattern**: naming a pickup or a "would start over" claim from trade value alone.
- **Bug class avoided**: #332 design-qa (2026-12-02). The game-day email named Kendre Miller (no depth slot, 0 points weeks 8-12) and Nicholas Singleton (TEN RB2) because the pool was ranked by dynasty value; a seller line said Kaelon Black (0.6 points) would start over Jordan Mason (16.2). Locked by `evals/recent-production.test.ts`, `evals/game-day.test.ts` and `evals/seller-line-offers.test.ts`.

### Start/sit comparison (bench vs starter, this week)

- **Canonical**: `swapEdge(starter, bench)` and `expectedPts(p)` in `src/lib/email/game-day/lineup.ts` (with `PROJ_BLEND`, `PROBIT_SCALE`, `SWAP_GAP_PTS`; the season-rate path is `swapZ` / `SWAP_Z`).
- **Returns**: `SwapEdge` = `{ basis: "projection" | "rate", bench, starter, p_higher, clears }`. With Sleeper's projection for both: expected points = 75% projection + 25% shrunk season rate (projection alone under `MIN_GAMES` on the roster), chance = `normCdf(gap / scale)` (FLEX 8, QB 10.5), a swap needs a 2-point gap. Without: the season-rate z.
- **Inputs**: each player's `ppg` (`shrinkPpg`) and `proj` (`fetchWeekProjections`, the league's reception scoring, threaded as `buildLeagueLineup({ projections })`; a map under `MIN_PROJECTED_ENTRIES` is a failed read).
- **Consumers**: the Moneyballer swap loop, hole fills (`bestFor`), `benchAtSend` (Coach's bench comparisons), the Game Day swap copy (`swapWhy`, `swapRowWhy`).
- **Evidence**: `scripts/backtest-start-sit.ts` (PR #467): 2024 to 2026 weeks 4 to 17, every same-group pair projected within 6 points. Season rate 58.4%, blend 61.8% (+3.4 pts, CI +2.9 to +3.9), stable each season; where the two disagree, rate 42.8% vs blend 57.2%. Calibration: 1-point gap 53%, 2 points 58%, 4 points 67%.
- **Anti-pattern**: a start/sit, "would start over", or hole-fill ranking on season rate alone when this week's projection is known; a second calibration.
- **Bug class avoided**: 2026-12-06 Isaiah, 12 Man.: Barkley stayed benched while Sleeper projected him 10.8 to Josh Cameron's 8.4 and Malachi Fields's 7.9 at FLEX. Cameron (1 game for this roster) and Fields (0) were never compared at all, because the rate needs 3 games. Locked by `evals/game-day.test.ts` ("projection blend", real-league snapshot).
- **Blind spot (OR39 slice 1, #861)**: `vacatedLead(args)` in `lineup.ts` sets `LineupPlayer.roleGrowth` for a QB, RB or TE whose last `ROLE_GROWTH_GAMES` (2) games for this roster came with the lead at his position out now (Out / IR / PUP / suspended, MIN_GAMES scoring games at a rate no lower than his earlier games, not scored since before those games), when replacing his season rate with those games would move the season-rate share of `expectedPts` by `SWAP_GAP_PTS` or more and at least as many games came before. `blindSpotLine(pair)` (`panel.ts`) appends one sentence to the swap and close-call reasons (Game Day, `collectMoves`), `blindSpotShort` rides the /home and league-page row when it fits `ROW_MAX_CHARS`, and Coach gets `lineup_call.swaps[].blind_spot` / `close_calls[].blind_spot`. It never changes a call; a term moves `expectedPts` only after slice 2's backtest. Bug class: Isaiah 2026-12-19, Imaginary Football, Nabers over Allgeier with nothing saying the engine did not weigh Allgeier's role since Jeremiyah Love went on IR. Locked by `evals/start-sit-blind-spot.test.ts` (Dec 19 pin, `loadOr39Snapshot`).
- **Early game-time calls**: `earlyCallFor(starter, fallback)` and `PLAY_RATE` in the same file. When the only bench fit kicks off before a questionable starter's inactives, the call is made now on one measure (`expectedPts ?? ppg.shrunk` for both, the measure `bestFor` ranks on), with the starter's number times his chance to play (Questionable 0.707, Doubtful 0.069: Footballguys injury index, 2017 to 2024, 2,000+ cases). Start the fallback when his number is higher; otherwise it is an early hold (`isEarlyHold`), printed by `earlyReason` (one sentence, at most 30 words): with projections, the numbers compared, labeled "expected" ("Price 6.8 points expected counting a 7 in 10 chance he plays, Bryant 8.5 points expected, Monangai 8.4 next best"); rate only, the approved "Monangai averages 14.2 points a game; Price averages 8.6" plus the clock, only when the raw averages make the call alone. "Averages" is only ever a raw average, and a runner-up within `SWAP_GAP_PTS` is named (`earlyCall.runnerUp`). Holds use `earlyHoldLine` (email) and `earlyHoldShort` (/home row). Never an if-out check: that news comes after the fallback has locked. Bug class: design-qa round 2 on #468, Finders Keepers printed "keep Jadarian Price in unless he is out" against Kyle Monangai's 1:00 PM label while Pat Bryant kicked off first, with the fallback ranked on projection and the decision on season rate. Locked by `evals/game-day-early-calls.test.ts` (real-league snapshot).

- **Close calls (held, shown)**: `closeCallsFor({ starters, bench, fits })` in the same file returns `LeagueLineup.closeCalls` (at most `MAX_CLOSE_CALLS`, 2): a healthy starter kept over a bench player who is ahead on both expected points and Sleeper's projection, but by less than `SWAP_GAP_PTS` once a Questionable tag is counted (`PLAY_RATE`). Printed by `closeCallTitle` / `closeCallWhy` / `closeCallShort` (`panel.ts`): both names, both expected numbers, Sleeper's two projections, the chance through `formatOdds`, and "A coin flip. Either is fine." when the printed chance is under 55% (`isCoinFlip`). Consumers: the Game Day "Close calls" part under Your moves (`moves.ts`, `closeCallsOf`), the /home and league-page row (`rowLine` appends the top call when it fits `ROW_MAX_CHARS`), and Coach `me.lineup_call.close_calls`. Anti-pattern: a surface that recomputes which holds were close, or prints a held call without both numbers. Bug class: the same 2026-12-06 Barkley report (a held call nobody could see). Locked by `evals/game-day-close-calls.test.ts` (real-league snapshot at the Saturday send clock).

### Expected-points inputs sentence (what the engine's number was built from)

- **Canonical**: `blendInputs(a, b)` and `blendsRate(side)` in `src/lib/email/game-day/expected-words.ts`.
- **Returns**: the one sentence that follows an expected-points comparison: "It blends Sleeper's projections (19.4 and 17.8) with the engine's season rates (17.4 and 25.0 a game)." / "It blends Sleeper's 10.8 for Barkley with his season rate of 8.8 a game; Fields has no games for you, so his 7.9 is Sleeper's alone." / "...so both are Sleeper's projections (A 9.3, B 1.1)." The rate printed is the shrunk rate `expectedPts` blends, called "season rate", because "averages" is only ever a raw average.
- **Consumers**: `projectionSwapReason` (Moneyballer card, moves rows, Coach `lineup_call.swaps`), `closeCallWhy`, `seasonLeaderLine`, and the waiver claim reasons and hold lines (`startInputs` in `trade-desk/waivers.ts`).
- **Anti-pattern**: a line that names Sleeper's projections as the inputs when one side also blended his rate, or prints a raw average beside a number built from the shrunk rate.
- **Bug class avoided**: design-qa on #858 (2026-12-19): "expects Mitchell to score 8.6 ... reads Sleeper's projections (8.2 and 3.9)" while 8.6 also blended his 10.4 a game. Locked by `evals/lineup-engine-reason.test.ts` and `evals/waiver-pool-starts.test.ts` through `evals/expected-trace.ts`.

### Lineup move order (which move prints first)

- **Canonical**: `moveOrder(a, b)` in `src/lib/email/game-day/panel.ts`: earliest lock first, then fixes before game-time fallbacks before swaps and matchup calls.
- **Consumers**: `lineupMoves` (the /home and league-page row through `rowLine`, `lineupVerdict`, `firstLineupMove`, the lineup page steps, Coach `lineup_call.moves` / `verdict`) and `collectMoves` (the Game Day moves list and order box, which breaks a same-time tie by stakes first).
- **Anti-pattern**: a surface that prints moves in the order they were built (fixes, then swaps) or sorts them its own way.
- **Bug class avoided**: #844 (customer seats, Sat Dec 19, Dynasty Disasters): the league page printed a 3:05 PM move first and "Then" the move that locks at 12:00 PM, while the Game Day box sorted by lock time. Locked by `evals/move-order.test.ts` (unit plus real-league snapshot at the Saturday send).

### Ending a sentence on a name (one period)

- **Canonical**: `endSentence(t)` in `src/lib/voice/end-sentence.ts` (re-exported from `email/game-day/panel.ts`).
- **Returns**: the text with exactly one terminal mark: a name that already ends in a period ("Brian Thomas Jr.", "D.J. Moore", "12 Man.") keeps it, anything else gets one.
- **Relationship to `tidy`**: `tidy` (`game-day/panel.ts`) collapses a doubled period that a name ending in "." leaves in the middle of a string ("12 Man.." before a space). `endSentence` prevents the double at the end of a sentence; use it wherever a sentence's last word is a player, manager or team name, and `tidy` where a league name is joined into the middle of a line.
- **Anti-pattern**: `${name}.` on a name from Sleeper.
- **League names ending in "." (#828, #829)**: a league name like "12 Man." or "777." never sits mid-sentence or before a colon or question mark. End the sentence on it (`endSentence`, "your lowest-value bench player in 12 Man.") or bridge it (`beforeMark`). The weekly brief lint holds the rest (`leagueNameMarkFindings` in `email/trade-desk/lint.ts`: a colon, "?" or "bench" straight after the name). Locked by `evals/league-name-marks.test.ts`.
- **Bug class avoided**: issue #695 (2026-12-14), "Brian Thomas Jr.." in the Game Day check rows. Locked by `evals/game-day-check-clocks.test.ts`.

### Short player names (surname only when it is unique on the roster)

- **Canonical**: `shortNamer(scope, { suffix? })`, `bareSurname(full, { suffix? })` and `surnameKey(full)` in `src/lib/players/short-name.ts`; the lineup copy reads it through `namerFor(l)` in `src/lib/email/game-day/panel.ts`, scoped to `LeagueLineup.rosterNames` (starters, bench, IR, taxi).
- **Returns**: a namer that prints the surname ("Mason", "Thomas Jr.") only when no other name in scope shares it, else the full name ("Javonte Williams").
- **Consumers**: every lineup line (`rowLine` for /home, the league page and Coach `lineup_call.verdict`; `collectMoves` short forms and reasons; `panelHeadline`; `gameDaySubject`; `earlyReason`; `swapWhy`; `roleHoldLine`), the brief's look-back pair and trade card (`trade-desk/render.ts`), the contend-or-sell package line, and the Coach name matchers (`lineup-call.ts`, `league-identity.ts`, through `bareSurname`).
- **Anti-pattern**: `name.split(" ").slice(1)`, `.slice(-1)` or `.pop()` to shorten a player name. Lint "no inline surname shortening (use shortNamer)" in `evals/anti-patterns.test.ts`.
- **Bug class avoided**: issue #530 (2026-12-08). The Final Countdown row read "start Mason for Williams ... If Williams is ruled out ... start Kincaid" with Javonte and Jameson Williams both starting. Locked by `evals/short-name.test.ts` (real-league snapshot, MacCheese13's roster and every izzydabomb league).

### Signup source attribution (which channel sent a signup)

- **Canonical**: `parseSignupSource(input)` and `signupSourceFromLanding({ search, referrer, ownHost })` in `src/lib/growth/signup-source.ts`
- **Returns**: `SignupSource | null` (lowercased `utm_source` / `utm_medium` / `utm_campaign` / `utm_content` / `ref` / `referrer_host`, each `[a-z0-9_.-]`, max 64 chars; null when nothing usable)
- **Inputs**: the landing URL query string + `document.referrer` (client), or the untrusted `source` body field (server). Stored on the account as `user_metadata.signup_utm` by `/api/brief-signup`.
- **Rule**: attribution never blocks a signup; parse per field (same salvage discipline as `parseCoachRequest`).
- **Anti-pattern**: reading `utm_*` params inline in another signup surface, or putting `source` inside the strict body schema so a bad tag 400s the signup.
- **Bug class avoided**: 2026-11-26 traffic plan had no way to count signups per channel (league chats, Reddit, podcasters, paid tests). Locked by `evals/signup-source.test.ts`.

### Signup funnel events (visits to accounts, per channel)

- **Canonical**: `src/lib/growth/funnel.ts` (`outcomeForBranch`, `buildFunnelRow`, `parseClientFunnelEvent`, `recordFunnelEvent`, `summarizeFunnel`, THE step count `tallyFunnel`, which `summarizeFunnel`, the weekly report and the daily report's form steps and per-campaign table all count through, issue #461, and THE submit-to-account rate `submitToAccount`: real `landing_brief` accounts over submits minus the team's own form signups, because a funnel row carries no email, issue #535), table `funnel_events` (migration 0020), client beacon `POST /api/funnel`, server `signup_result` written inside `/api/brief-signup`, read at `/admin/growth`.
- **Returns**: per UTC day and channel (utm_source, else referrer_host, else direct): distinct visits, form starts, submits, results by outcome (ok / existing / bad_username / invalid / rate_limited / sleeper_down / server_error), and accounts (auth users with `signup_source: landing_brief`, grouped by `signup_utm`).
- **Rule**: writes are fire-and-forget and never throw; a failed insert is logged (message + stack) and dropped, so measurement can never fail a signup. Source fields reuse `signup-source.ts`. No email, IP or Sleeper username is stored; service role only (RLS on, no policies).
- **Clean cutoff (#639)**: every report counts `funnel_events` only from `FUNNEL_CLEAN_SINCE` through `cleanFunnelEvents` (`src/lib/growth/clean-since.ts`): before it our own browser journeys were stored as visits. A day or week before it prints "not clean". A second cutoff (the message-test arms once had their own while the visits line had none: 1,083 "visits" in 7 days, mostly ours) is the anti-pattern; `evals/daily-funnel.test.ts` locks it.
- **Anti-pattern**: counting signups from GTM only, a second outcome mapping inside a route, storing PII on a funnel row, or a submit-to-account rate built from raw `ok` results (they include journey tests and reviewer logins: 7 ok vs 1 real account, week of 2026-11-30).
- **Bug class avoided**: 2026-11-29 nobody on the team could read GTM/GA, so channel conversion was unmeasurable before any ad spend (issue #231). Locked by `evals/funnel.test.ts`.

### Deliverable recipient (can this address get mail)

- **Canonical**: `isDeliverableAddress(email)` in `src/lib/email/recipient.ts`
- **Returns**: `boolean`. False for reserved names that never deliver (RFC 2606 / 6761): `example.com` / `.net` / `.org` and their subdomains, anything under `.example`, `.test`, `.invalid`, `.localhost`, and malformed addresses. Resend's test inbox (`delivered+label@resend.dev`) stays deliverable.
- **Consumers**: every send to a user's own address: the weekly brief and game-day crons (counted as `undeliverable`, no error), the welcome (`no_account`), the sign-in link, the AAR notice.
- **Anti-pattern**: a new `emails.send(` to a user address without the check. `evals/email-recipient.test.ts` fails any file that calls `emails.send(` and is not classified as a user send (checked) or an admin send (exempt).
- **Bug class avoided**: incident #445 (2026-12-06). An account signed up with an example.com address; Resend refused it with a validation_error, which logged as a failed game-day send and opened an incident on every broadcast.

### Email list subscriptions (who gets which email)

- **Canonical**: `LISTS`, `optOutKinds(list)`, `optedOutUsers(rows, list)`, `isSubscribed(kinds, list)`, `preferences(kinds)`, `sendAllowed(...)`, `setListPreference`, `recordOptOut` and `parseUnsubscribeLink` in `src/lib/email/subscriptions.ts`; links from `unsubscribeUrl(appUrl, userId, list)` in `src/lib/email/unsubscribe.ts`.
- **Returns**: per list (`weekly_brief`, `game_day`, `welcome`; channel, legal class, default) whether a user gets it. Storage is `notifications` rows (league "*"): `optout_<list>` turns one list off; `weekly_brief_optout` (`STOP_ALL_KIND`, the pre-#371 kind) stops every marketing list, so earlier opt-outs carry over.
- **Rule**: every sender reads its own list through this module and calls `sendAllowed` before the send (logs `[subscriptions:sent-to-opted-out]`, opens an incident). An unsubscribe link stops its own list (`v=2`); its confirm page also offers "Stop all emails"; a link sent before #371 (no `v`) stops everything, as it promised. /account toggles each list (`EmailLists`). Sign-in links never read list state. A new email or channel is a `LISTS` entry.
- **Anti-pattern**: `OPT_OUT.kind(...)` read inline in a sender. Lint "no inline email opt-out kind" in `evals/anti-patterns.test.ts`.
- **Bug class avoided**: issue #371 (Isaiah, 2026-12-03). One opt-out row stopped both the brief and Game Day, and no email had its own control. Locked by `evals/subscriptions.test.tsx`.

### Email audience (test account or customer, one copy per person)

- **Canonical**: `audienceFor(email, cfg)`, `planAudience(rows, cfg)` and `markForAudience(email, audience)` in `src/lib/email/audience.ts`; `loadAudiencePlan(admin, profiles)` in `src/lib/email/audience-load.ts` loads every auth email once per run.
- **Returns**: per account `{ audience: "customer" | "test", duplicateOf }`. Test = `isInternalAccount` over the team list (ADMIN_EMAILS, FUNNEL_EXCLUDE_EMAILS, EMAIL_PREVIEW_TO, EMAIL_REPLY_TO, plus the journey account's inbox), except an exact team address, which is that person's real account. Duplicate = same inbox (plus tag and Gmail dots ignored) and same Sleeper user as an account already sending, or a test account on a customer's Sleeper user.
- **Rule**: a test account's email starts "[Test]" and opens with a banner naming the account and Sleeper user; a duplicate is not sent. Consumers: weekly brief and game-day crons (mark + skip duplicates), welcome send (mark).
- **Anti-pattern**: a content send that uses the rendered subject directly, or a second test-account filter. `evals/email-audience.test.ts` checks the three content sends.
- **Bug class avoided**: 2026-12-08 Week 13 brief. Isaiah got six briefs in a minute, four to test aliases under customer subjects, and could not tell whether anything was wrong.

### Email render drift (preview notice vs broadcast)

- **Canonical**: `renderFingerprint` / `renderFingerprints` in `scripts/lib/render-fingerprint.cjs` (stamped at build by `next.config.ts` as `EMAIL_RENDER_FP_WEEKLY_BRIEF`, `EMAIL_RENDER_FP_GAME_DAY`, `EMAIL_RENDER_SHA`); `recordRenderStamp`, `checkRenderDrift`, `judgeRenderDrift` in `src/lib/email/render-drift.ts`.
- **Returns**: a 16-hex hash of every local source file the email's cron route imports. A notice stores it per admin (`email_render:<email>:<version>:<slot>`). The broadcast compares and reports `render_drift` in the send report.
- **Rule**: a different fingerprint logs `[email:render-drift]` (opens an incident) with the version, both stamps and the GitHub compare page, and the send still goes. A missing stamp in production logs `[email:render-stamp]`. Data never moves the fingerprint; only code does.
- **Anti-pattern**: trusting the hand-set template version to say what rendered, or hashing the rendered HTML (scores and odds change between notice and send, so it would drift every week).
- **Bug class avoided**: #696 (Tue Dec 15 brief). Seven render-changing PRs merged after the preview, under the same version, and nobody could tell. Locked by `evals/render-drift.test.ts`.

### Email send slots by season (which notices are due, Game Day off after the regular season)

- **Canonical**: `approvalSlots(now, nfl)` in `src/lib/email/approval-slots.ts`; `gameDayRuns(nfl)` and `GAME_DAY_OFF_SEASON_NOTE` in `src/lib/email/game-day/season.ts`.
- **Returns**: the send slots the approvals check expects a notice for. The weekly brief slot carries `OFFSEASON_BRIEF_TEMPLATE_VERSION` when Sleeper's season type is post or off; the Game Day slot has no next send outside the regular season (`gameDayOff`), so `/api/ops/email-approvals` marks it `standing_down` and the incident watch skips it. A null NFL state keeps the in-season check.
- **Rule**: the Game Day cron, the approvals check, the incident watch and Send now all read the same season test.
- **Anti-pattern**: a surface that decides "Game Day runs this week" from its own season check, or an approvals slot that assumes the in-season brief version in the offseason.
- **Bug class avoided**: issue #264 slice 2 (2026-12-20). After the regular season the watch would alert every Saturday for a Game Day notice that can never be sent, look for the offseason brief's notice under the wrong version, and Send now printed "refused (unknown)". Locked by `evals/game-day-stand-down.test.ts` (real-league snapshot, post and off).

### Weekly brief send time (next brief day)

- **Canonical**: `nextBriefSend(now)` / `nextBriefDayLabel(now)` in `src/lib/email/brief-schedule.ts` (`BRIEF_CRON`)
- **Returns**: the next Tuesday 13:00 UTC send, and its Central-time label ("Tue Dec 1").
- **Use**: any copy that says when the next brief reprices something (the /home closed-trade note).
- **Anti-pattern**: hardcoding "Tuesday" or a date in copy. `evals/decision-home.test.tsx` fails if `BRIEF_CRON` drifts from the `vercel.json` cron.

### Product usage events (activation and week-2 return)

- **Canonical**: `recordPageView(args)` / `recordProductEvents(rows)` / `buildProductEventRow(args)` (write) and `summarizeProductEvents(events, accounts, nowMs)` (read) in `src/lib/growth/product-events.ts`; table `product_events` (migration 0022); flag `product_events`.
- **Returns**: per signup week (Central Monday) and per signup source (`channelOf`): accounts, activated (a home or league view within `ACTIVATION_HOURS` of signup), opened a brief or welcome link, week-2 returned (any event on days `WEEK2_FROM_DAY` to `WEEK2_TO_DAY`), Coach users. Shown on `/admin/growth`; printed by `scripts/report-product-events.ts`.
- **Rule**: signed-in events only, written server-side (`home_view` on /home, `league_view` on the league page, `coach_turn` after a Coach reply, `email_open_click` when the landing URL carries `src=email_brief|email_game_day|email_welcome`; the Game Day lineup page and the Coach page write only the click through `recordEmailClick`). Every email link into our pages gets its `src` from ONE pass over the finished body, `tagEmailLinks(body, appUrl, source, { html })` in `src/lib/email/link-source.ts` (skips `/api/` links and other sites), called by the brief, Game Day and welcome composers; `untaggedAppLinks` is the test check. Anti-pattern: a `src=` hand-added in one link builder. Writes never throw and never block a render or a reply; failures log `[product-events]`; a missing table is silent. No email, IP, Sleeper username or chat text on a row. Kept `PRODUCT_EVENTS_RETENTION_DAYS` (400), purged by the daily growth report, which also logs `[product-events:silent]` when the activity sets saw signed-in accounts but no rows were written.
- **Anti-pattern**: a second usage counter per surface, a client beacon for a signed-in view the server already knows, or counting activation from `chat_history` or the activity sets directly.
- **Bug class avoided**: decision #101 (2026-12-03). `funnel_events` stops at `signup_result`, so nobody could tell whether a paid-test signup ever opened /home or came back in week 2. Locked by `evals/product-events.test.ts`.

### Weekly growth funnel (visits, signups, usage, email, paid)

- **Canonical**: `buildWeeklyFunnel(input)` + `renderFunnelMarkdown(f)` + `isInternalAccount(email, excluded)` in `src/lib/growth/weekly-funnel.ts`; rows loaded by `GET /api/ops/funnel` (Bearer `HEALTH_TOKEN`); weekly active sets written by `recordActiveUser` / `recordActivePreview` in `src/lib/growth/activity.ts`. Contract and seat ownership: `docs/team/FUNNEL.md`.
- **Returns**: per Central week (Monday start) counts for the five stages plus named gaps (`notes`). Counts only, never an email or id.
- **Rule**: every team number about users (the Monday brief, seat reports, growth claims) comes from this one count, with test, agent and team accounts excluded by `isInternalAccount`.
- **Anti-pattern**: a seat counting users by hand from auth, a second test-account filter, or a report that pastes emails.
- **Bug class avoided**: 2026-11-30 nobody on the team could answer "how many new users this week". Locked by `evals/weekly-funnel.test.ts`.

### Paid count (paying vs free trial, both growth reports)

- **Canonical**: `customerPaidRows`, `summarizePaid`, `paidStarts`, `payingNowLine` in `src/lib/growth/paid.ts`; rows from `loadStripePaid` (`funnel-load.ts`).
- **Returns**: per real account, paying (`active`, `past_due`), trialing (`trialing`), monthly revenue from paying only, would-be trial revenue apart, Pro starts in a window, and the one "Now:" sentence.
- **Consumers**: the daily report (`daily-funnel.ts`) and the weekly funnel stage 5 (`weekly-funnel.ts`, `/api/ops/funnel`).
- **Anti-pattern**: counting a free trial as paying, reading paid from the `subscriptions` table, or a second status set in a report.
- **Bug class avoided**: #505 (2026-12-07). Daily said "Paying now: 2, $28 a month"; weekly said "Paid: 0, 3 trialing", for the same accounts. Locked by `evals/funnel-paid.test.ts`.

### Daily growth stats (Isaiah's morning report)

- **Canonical**: `buildDailyFunnel(input)` + `renderDailyMarkdown(f)` in `src/lib/growth/daily-funnel.ts`; rows loaded by `GET /api/ops/funnel/daily` through the shared loaders in `src/lib/growth/funnel-load.ts`; Resend tracking kept on by `readResendTracking({ ensure: true })` in `src/lib/growth/resend-tracking.ts` (`POST /api/ops/email-tracking`).
- **Returns**: per Central day signups, visits, paid (from Stripe), checkouts, active accounts, Coach questions, sends per email type; 7-day opens and clicks per email type; paying total and monthly revenue; named gaps.
- **Rule**: paid conversions come from Stripe, never `subscriptions.created_at` (the signup time). Opens and clicks are attributed to an email type by matching each Resend email to the send ledger row for the same recipient within `MATCH_WINDOW_MS`; unverified tracking prints "not tracked", never 0%. Same internal-account filter as the weekly count.
- **Anti-pattern**: counting purchases from the `subscriptions` row's creation time, a second open-rate calculation per surface, or turning tracking on by hand in a dashboard.
- **Bug class avoided**: 2026-12-05 Isaiah asked for daily stats the night Founder Pro went live; the weekly count would have dated every purchase to the buyer's signup day. Locked by `evals/daily-funnel.test.ts`.

### Feature flags and experiments

- **Canonical**: the registry `FLAGS` in `src/lib/flags/registry.ts`, evaluated by `variantFor` / `isEnabled` in `src/lib/flags/evaluate.ts`, read server-side via `flagVariant(key, unitId)` / `flagOn(key, unitId)` in `src/lib/flags/server.ts`.
- **Returns**: the variant string (first variant = control = today's shipped behavior) or a boolean for on/off flags.
- **Inputs**: a registered flag key and a stable unit id (Sleeper username, league id, or user id). `FLAG_OVERRIDES` env is the kill switch and beats rollout; an override naming an unknown variant is ignored.
- **Rules**: control first and equal to current behavior (a flag never hides a feature users rely on by default); deterministic FNV-1a bucketing salted by flag key; every flag carries `owner` + `expires`, and `evals/flags.test.ts` fails CI on an expired flag.
- **Anti-pattern**: an ad-hoc `process.env.SOMETHING_ENABLED` toggle, a `Math.random()` split, or a client-only experiment assignment that can flicker between renders. Register the flag instead.
- **Bug class avoided**: experiments that cannot be turned off without a revert, users flipping between arms, and stale experiments piling up.

### Founder Pro price (every surface that prints or charges a Pro price)

- **Canonical**: `FOUNDER_PRO`, `founderProPrice(plan)`, `stripePriceMismatch(plan, price)`, `founderProFull(n)` and `FOUNDER_PRO_FLAG_UNIT` in `src/lib/billing/founder-pro.ts`
- **Returns**: the decided offer ($10 a month, $90 a year, 100 seats; Isaiah decision card 2026-12-02), button labels, and the reason a Stripe price does not charge exactly that.
- **Rule**: /account buttons, /pricing (C-028 text) and `/api/checkout` read these numbers and the one flag `founder_pro_offer` (unit "pricing"), so every surface flips together. Checkout refuses a closed offer (403) and a full set of seats (409). The Stripe price is resolved by `ensureFounderProPrice(stripe, plan)` in `src/lib/billing/founder-pro-stripe.ts`: the active price under lookup key `founder_pro_{monthly,annual}_v1` that passes `stripePriceMismatch`, else the env price if it passes, else a new price created on the Pro product with that key. The webhook knows these prices by `isFounderProLookupKey`. `/api/ops/stripe-prices` (HEALTH_TOKEN; GET reports, POST ensures) is called hourly by the incident watch, which opens an incident when the prices are not ready or the key is in test mode.
- **Seats**: `founderProSeatsTaken()` / `founderProSoldOut()` in `src/lib/billing/founder-pro-seats.ts` is the one seat count; /api/checkout gates on it; once it is full /pricing and /account print `FOUNDER_PRO_SOLD_OUT` instead of buttons (the /pricing ticker says sold out) and the /home strip hides entirely. A signed-out buyer is sent to sign in with `next` set to `GET /api/checkout?plan=...` (`checkoutLoginPath`), so sign-in lands in Stripe; a new account's `dg_signup` flag rides through Stripe's return URLs so GA4 `sign_up` still fires.
- **Anti-pattern**: a literal Pro price in a page, email or tracking event, a checkout that trusts the Stripe price id without checking the amount, or a price made by hand in the Stripe dashboard.
- **Bug class avoided**: 2026-12-04 funnel audit. /account offered "$99/yr" and "$14" while the decided offer was $90 / $10. Locked by `evals/founder-pro-price.test.ts`.

### Model spend accounting (cost per call, per user)

- **Canonical**: `costUsd(args)` and `recordSpend(args)` in `src/lib/budget.ts`; per-user month total via `getUserMonthSpend(userId)`.
- **Returns**: USD for one Anthropic response: uncached input at the model rate, cache reads at 0.1x, cache writes at 1.25x, output at the output rate, plus web-search fees. `recordSpend` adds it to the daily global budget and, when `userId` is passed, to the user's UTC-month total.
- **Consumers**: every Anthropic call site (`coach` route, `engine/anthropic.ts`, `scout/verdict.ts`); the free-tier spend ceiling in `consumption/track.ts` (`checkCap`).
- **Anti-pattern**: pricing tokens inline, or recording spend from `input_tokens` alone once prompt caching is on (cache reads and writes are reported separately and would vanish from the budget).
- **Bug class avoided**: 2026-11-24 cost review. The global counter could not answer "what does one user cost," and cached tokens were invisible to the budget.

### Spend pace (month to date against each approved cap)

- **Canonical**: `SPEND_CAPS`, `buildSpendReport(reads, nowMs)`, `renderSpendMarkdown`, `alertSpendPace` in `src/lib/growth/spend-pace.ts`; Anthropic month to date from `readMonthSpend()` in `src/lib/budget.ts` (key `dg:spend:month:YYYY-MM`, written by `recordSpend`, with a `:since` marker for a partial first month).
- **Returns**: per approved item (Meta ads, Anthropic production, Anthropic CI, Mako) month to date, its cap scaled to the month, and the straight-line pace to month end; all read items against the $700 monthly ceiling. An item with no source prints "not read (reason)", never $0. Pace at 80% of the cap or more logs `[spend:pace]` once per item per UTC day.
- **Consumers**: the daily growth report (`/api/ops/funnel/daily`, markdown and JSON `spend`).
- **Anti-pattern**: a cap or ceiling number written in a report or seat prompt, or an unread source printed as $0.
- **Bug class avoided**: issue #703 (2026-12-16). Spend was checked weekly from a hand-kept ledger while three things spend daily; 16 paid Coach-eval CI runs (Dec 4 to 11) spent about $310 against $80 approved, and Isaiah found it on his card first (#595). Locked by `evals/spend-pace.test.ts`.

### Daily model budget pause (what users see, who hears)

- **Canonical**: `checkBudget()`, `budgetPausedBody(feature)`, `budgetPausedMessage(feature)`, `budgetReopensLabel()` in `src/lib/budget.ts`.
- **Returns**: when the day's Anthropic spend reaches `ANTHROPIC_DAILY_USD_CAP`, every LLM route answers 503 with `budgetPausedBody`: `error` is the sentence a person reads ("Coach is paused until 6:00 PM CT. Today's analysis budget is used up."), `code` is `budget_exceeded`. The reopen time is the next UTC midnight printed in Central time. The cap writes one tagged `[budget:cap-reached]` line per instance per 10 minutes, which the incident log records as one incident for on-call; it never emails the owner.
- **Rule**: no automated check spends model budget on a deployment. Browser journeys stub every Coach POST unless `JOURNEY_MODEL_CALLS=1` (nightly and manual dispatch only).
- **Anti-pattern**: a route that writes its own "capacity reached" line or puts the code in `error`; "Try again tomorrow" (the cap resets at 6 PM CT); `alertOps` for a condition that is not an outage of enforcement itself; a journey or CI step that asks production Coach a real question per deployment.
- **Bug class avoided**: 2026-12-15. About 100 deployments a day each ran a journey that asked production Coach a real question; the $30 cap was spent by 10:14 AM CT, Coach printed "budget_exceeded", and Isaiah got three "budget_cap_reached" emails in ten minutes (one per warm server). Locked by `evals/budget-paused.test.ts`, `evals/journeys-workflow.test.ts` and journey `coach-budget-paused`.

### League auto-sub policy (lineup advice)

- **Canonical**: `readAutoSubPolicy(settings)` in `src/lib/sleeper/auto-sub.ts`
- **Returns**: `AutoSubPolicy` = `{ best_ball, auto_sub, max_subs, sub_start_time_eligibility, sub_lock_if_starter_active }`. `auto_sub` is true only when `max_subs > 0` and the league is not best ball. The last two flags are surfaced as-is; their Sleeper semantics are unconfirmed, so copy must not explain them yet.
- **Inputs**: raw Sleeper `league.settings`.
- **Consumers**: game-day lineup (`email/game-day/lineup.ts`, `LeagueLineup.autoSub`).
- **Anti-pattern**: reading `settings.max_subs` inline to decide whether a league auto-subs.
- **Bug class avoided**: owner rule OR10 (2026-11-28): the gameday4 email told Isaiah to swap Tez Johnson in Dynasty Disasters, a league with 3 auto-subs a week. Locked by `evals/owner-rules.test.ts` on the real-league snapshot.

### Emailed claims on /home (one claim set per week)

- **Canonical**: `claimItems(model, season)` in `src/lib/decisions/items.ts` (the email's "Worth claiming" copy as `ClaimItem`s), saved by `briefItemRows` (`decision_kind: "claim"`, deadline = `nextBriefSend`), read back by `loadEmailedClaims` / `emailedClaimsFromRows` and applied by `pinEmailedClaims` in `src/lib/decisions/emailed-claims.ts`.
- **Rule**: once a brief names claims, /home shows those claims (headline and cards) until the next brief, each only while it can still be made (`claimStillOpen`: the add is on no roster, every drop is still the user's). No live claim replaces one until the next brief. Each pinned claim must also still pass today's rules (`claimStillRuled`): when today's waiver check ran (`DeskLeague.waiversChecked`) and makes no claim for that add or position, the emailed claim comes off and the league's own hold (it names what was checked) carries what the brief said (`changedFrom`); only a league with no hold gets a new line naming the position and the add, logged `[emailed-claim:stale]`. A failed live check keeps the email's claim.
- **Anti-pattern**: /home rebuilding claims live and showing a different add than the email, or a headline that counts claims the page never shows.
- **Bug class avoided**: 2026-12-01 Isaiah: the email said add Dulcich and Shedeur Sanders, /home later named Sam Roush and Anthony Richardson Sr., and /home's headline counted claims it never rendered. Locked by `evals/emailed-claims.test.ts` (real-league snapshot) and `evals/decision-home.test.tsx` 2e. 2026-12-15 incident #752: /home kept an emailed Imaginary Football claim (add Baker Mayfield, drop Raheim Sanders) that today's rules no longer make; locked by `evals/emailed-items-recheck.test.ts` (real-league snapshot).

### The week's decisions (/home and the league page)

- **Canonical**: `loadWeekInputs(args)`, `composeWeekDecisions(args)`, `leagueWeekMoves(args)` and `hasWeekMove(m)` in `src/lib/decisions/week-decisions.ts`
- **Returns**: the brief leagues plus the lineup panel; the decision items (trade desk model, emailed claims pinned, `buildDecisionItems`, emailed trades overlaid) with the digest and the waiver check lines; one league's slice in page order (lineup row, claims, then the trade or the call).
- **Rule**: the brief leagues are always all of the user's leagues, because claims and trade cards are ranked and capped across leagues (`topClaims`, `MAX_CARDS`); `onlyLeagueId` narrows only the lineup panel. On the league page a lineup change, a claim or a trade leads; "Nothing to trade" never does (the season strip's call line and the call card stand down). Outside the regular season the page keeps `leagueDecision` (the keep-or-sell call).
- **Consumers**: `/home` (`app/home/page.tsx`) and the league page (`app/leagues/[leagueId]/page.tsx`).
- **Anti-pattern**: a page that builds its own trade desk model or a one-league model for the week. Lint "no app-side trade desk model outside week-decisions" in `evals/anti-patterns.test.ts`.
- **Bug class avoided**: launch gate 2026-12-04 (issue #298 class). 6 of 8 of Isaiah's league pages led with "Nothing to trade this week" while /home named lineup moves (LeQuint over Bigsby, Monangai over Price, the Caleb Douglas contingency). Locked by `evals/league-page-parity.test.ts` on the real-league snapshot.

### Eliminated-team read (out of the fantasy playoffs)

- **Canonical**: `eliminatedRead(args)`, `eliminatedFacts(args)` and `offseasonDrops(args)` in `src/lib/email/trade-desk/eliminated.ts`; the model adds the reopen date in `withReopenDate` (`trade-desk/model.ts`, through `tradeReopens`).
- **Returns**: `{ lead, hold, line, when }`. `when` is the one clock phrase ("when trades reopen (about Mon Jan 4)"); `dropLine(d)` gives each loss its base ("about 4 of his 21 value points", no percent: a percent in the brief is a simulated chance); `firstOffseasonMove(rows)` names the largest drop across leagues for the brief hero subline when every league is out. Dynasty and keeper: "Next season starts now: shop <up to 2 veterans with the largest offseason drop> <when>", when = before the deadline while trades are open, else when trades reopen after the league's last game with the date; no veteran over the trade card's bar (`MIN_CARD_VALUE_KEPT`) reads "hold the core and check again <when>". Redraft and best ball: "Season over at <record>: ... no move left in this league."
- **Inputs**: the snapshot's `is_me` roster, the scoring value seam, Sleeper player facts (`playerPosition`), `tradeWindow` for the week ahead.
- **Consumers**: the brief's week table and text twin (`DeskPlayoff.line` / `eliminated.hold`), /home (the model's league note), and the Game Day / lineup-page skip reason (`buildLeagueLineup`, which points dynasty and keeper teams to the brief by `nextBriefDayLabel`). `playoffStatusLine` says only "Out of the playoffs." for this state.
- **Anti-pattern**: "nothing to set until next season" (or any no-move line) for an eliminated dynasty or keeper team; a second decay ranking for offseason sells.
- **Bug class avoided**: issue #265 (2026-11-30 gap review): every eliminated team, most accounts by Jan 4, read "nothing to set until next season" right when dynasty selling season starts. Locked by `evals/scenario-matrix.test.ts` (`playoffs_all_out`, real-league snapshot).

### Offseason brief (after the NFL regular season)

- **Canonical**: `offseasonFacts(args)` in `src/lib/email/build-brief.ts` (sets `DeskLeague.offseason` when `isOffseasonType(seasonType)`), `offseasonLeagueRead(league)` and `composeOffseasonBrief(args)` in `src/lib/email/offseason-brief.ts`.
- **Returns**: per league the final record and place (`calcStanding`), the champion (the winners bracket's p 1 game, `managerLabel`), the veterans to shop (`offseasonDrops`), trades open (`tradeWindow` with no NFL week) and the user's own next 1st with its slot (`projectedDraftSlots`); the read adds the plan (`planJob`, `ranksLine`), the next draft's 1sts held (`PlanRead.nextFirsts`) and the move or hold (`eliminatedRead`).
- **Rule**: the weekly brief cron sends this when Sleeper's season type is "post" or "off" (issue #264), under `OFFSEASON_BRIEF_TEMPLATE_VERSION` with the same notice and Hold flow. Dynasty and keeper readers get it every Tuesday; a reader whose leagues all reset gets it once a season. Game Day exits before its send gate outside the regular season. Slots always say "by final record".
- **Anti-pattern**: a cron that exits silently outside the regular season, or offseason copy that computes its own standings, slots or sells.
- **Bug class avoided**: issue #264 (gap review 2026-11-30): both email crons exited on any season type but "regular", so every account went silent from mid-January to September. Locked by `evals/offseason-brief.test.ts` (real-league snapshot, post and off).

### Keep-or-sell card under a hold (league page)

- **Canonical**: `keepOrSellView({ verdict, call, seasonStartDate })` in `src/lib/decisions/keep-or-sell-view.ts`, rendered by `ContendOrSellCard` (`components/league/contend-or-sell-card.tsx`, prop `view`).
- **Returns**: `{ held, label, voices, condition, axis }`. The verdict's lean prints as a move only when the week's call is a sell trade card, the same test the plan card's `planSale` uses. Otherwise the card is a hold: the league call's chip ("Hold"), its voices (sell leans as dissents through `holdVoice`), what would flip it, and the trade clock from `tradeBy` (the plan card's clock).
- **Anti-pattern**: a card that prints `v.panel.headline` or the raw voice stances beside a plan card that holds.
- **Bug class avoided**: issue #564 (2026-12-08, Dynasty Disasters): "Lean sell ... cash the chips" over "Hold. No sale clears the bar." Locked by `evals/league-page-parity.test.ts` (real-league snapshot).

### /home move count (the headline when lineups lead)

- **Canonical**: `lineupLeadHeadline({ lineupMoves, when, claims })` in `src/lib/decisions/home-headline.ts`
- **Returns**: the /home headline when this week's lineups lead the page (no trade card): one count of every move rendered under it, named lineup moves (`LineupDesk.count`) plus the waiver claims on the page ("4 decisions: 2 lineup changes today and 2 waiver claims."), or null when there is nothing to count (the lineup desk's own headline leads).
- **Anti-pattern**: a headline count built from one kind of move while another kind renders under it.
- **Bug class avoided**: issue #221 (AI3). On game day /home read "2 lineup decisions today." with 2 claims rendered below (izzydabomb, Dec 6). Locked by `evals/home-move-count.test.tsx` (real-league snapshot).

### Roster room + drop candidates (add/drop advice)

- **Canonical**: `rosterRoom(args)`, `activeRosterSpots(rosterPositions)`, `dropCandidates(args)` and THE drop order `compareDrops(a, b)` (with `dropRoleOf`) in `src/lib/roster/roster-room.ts`; "lost his job" is `lostRole({ recent, out, yearsExp })` in `src/lib/players/recent-production.ts`.
- **Returns**: `RosterRoom` = `{ active, spots, over_by, open, drops_for_one_add }` (unknown spots assume a full roster: 1 drop); `dropCandidates` returns the lineup-safe drops (never this week's needed starters, IR / reserve, taxi, or K / DST) in the drop order, each flagged `out` and `lost_role`.
- **The drop order**: a player who will not score goes first, in two tiers, each only when the add outvalues him (the brief gates on the add; Coach passes the best free agent's value as `addValue`). First `lost_role`: a healthy veteran (years_exp 2+) Sleeper projects for none of the next `PROJECTED_WEEKS` (2) weeks (`loadProjectedReader` / `projectedReader`), or, when projections are missing, one with no recent points (scored in at most 1 of his last 4 weeks, last 2 quiet). Then `no_return` (`noReturn`): a hurt veteran (Out / IR) projected for none of those weeks (Deshaun Watson, IR after ACL surgery, Dec 3). Projections only CLEAR a lost job for anyone else: a rookie or second-year stash or a hurt player is never flagged because he projects 0 (reviewer on #357), and anyone projected to play has a job (Jake Ferguson, DAL TE1 back from injury, Dec 3). The phrase every surface prints is `wontScoreLine`. Then the least scoring value. A value stash claim (a hurt starter's slot already covered) never costs a player projected to score: with projections known and no open spot, its drop must be from those two tiers and worth less than the add, or the claim is not made and the brief and /home print one "Checked waivers" line saying what was checked (`ClaimHold`, OR16) (Isaiah, Dec 3: "keep Jalen McMillan, he's finally about to play"; locked in `evals/drop-call.test.ts` on his live Europa roster). Coach gates on the add the user names, else the best free agent. A projections week with fewer than `MIN_PROJECTED_ENTRIES` entries is unknown and logs `[week-projections:empty]`.
- **Inputs**: the user's rostered, reserve and taxi ids, `league.roster_positions`, realistic starter needs (`getHardStarterReqs`), a facts lookup (with `yearsExp`), `pricedPool.playerValuesById`, and `recentOf` = `recentProductionReader` over this season's matchups.
- **Emailed claims**: /home keeps the email's add until the next brief but follows the engine's drop (`withLiveDrop` in `decisions/emailed-claims.ts`), printing "Updated since the brief, which said drop X."
- **Consumers**: the brief's `waiverClaims` (`email/trade-desk/waivers.ts`, so the email and /home), and Coach `me.roster_room` + `me.drop_candidates` (system-prompt rule "Adds and drops", lint-mirrored in `REQUIRED_IN_COACH`).
- **Anti-pattern**: sorting a drop list by value alone, deciding a drop count from a boolean "open spot or not", or letting Coach infer the roster limit or the drop from what the user typed.
- **Bug class avoided**: 2026-12-01 Isaiah, 12 Man.: 1 over the limit, the brief named one drop and Coach re-derived two different pairs. 2026-12-03 Isaiah, Europa: the brief cut Jalen McMillan (IR, about to return) by value while Deshaun Watson sat healthy without a job; Coach hedged, then flipped. Locked by `evals/roster-room.test.ts` and `evals/drop-call.test.ts` (real-league fixture).

### The three analysts on a drop (one engine path)

- **Canonical**: `dropVoices(candidates, count)` in `src/lib/roster/drop-voices.ts`
- **Returns**: `DropVoices` = `{ count, call, voices[], agree, summary }`. `call` is the list's own order (`compareDrops`), the call the brief prints and Coach opens with. Moneyballer: least trade value. Strategist: a lost job first, then value aged on `ageRetention` (`STRATEGIST_HORIZON_YEARS`). Gambler: a lost job first, then lowest points per game (a one-week Out tag never puts a player with a role first). `summary` is one line: "All three analysts agree." or who dissents and what they would cut instead.
- **Inputs**: the `dropCandidates` list (plus age, injury status, optional ppg) and `rosterRoom(...).drops_for_one_add`. No analyst builds its own list.
- **Rule (Isaiah, 2026-12-01)**: every decision runs all three analysts through one engine; the display collapses on agreement. No per-surface or per-item rule for which items get voices.
- **Consumers**: Coach `me.drop_voices` (lint-mirrored in `REQUIRED_IN_COACH`) and the brief's claim card (`WaiverClaim.dropVoices`, printed by `claimDrop`). The card's Coach link pre-fills the brief's exact call (`claimAsk`).
- **Anti-pattern**: an analyst read on a drop written in a template or by the LLM from scratch; a surface choosing whether to show voices by item type.
- **Bug class avoided**: 2026-12-01, 12 Man.: the email, Coach turn 1 and Coach turn 2 named three different drop answers with no visible reason. Locked by `evals/roster-room.test.ts` and `evals/drop-call.test.ts`.

### Coach injured-player check (no Out / IR player called a starter)

- **Canonical**: `findInjuredStarterClaims(reply, players)`, `injuredStarterCorrection(issues)`, `isUnavailable(status)` in `src/lib/coach/injured-starter.ts`; the unavailable set is `UNAVAILABLE_STATUSES` (`strategy/verdict/ask.ts`), the trade desk's.
- **Returns**: one issue per unavailable player a reply calls a starter or usable piece this week without saying his status; the route logs `[coach:injured-starter]` (opens an incident) and appends the correction.
- **Inputs**: `CoachPrompt.statusedPlayers`: `me.players[]` and every `opponents[i].roster[]` entry, each with `injury_status` from the same Sleeper read (`resolvePlayers`) the lineup call uses. Prompt rule "Injured players in trades" names the field; lint-mirrored in `REQUIRED_IN_COACH`.
- **Anti-pattern**: an opponent roster entry shipped to Coach without `injury_status`, or a second "can he play" status set.
- **Bug class avoided**: issue #563 (coach-quality r003, Dynasty Disasters): a trade answer called Drake Maye a usable starter while Sleeper listed him Out. Locked by `evals/coach-injured-starter.test.ts` (real-league snapshot).

### Coach trade direction (a stated offer's sides, checked after the reply)

- **Canonical**: `buildLiveOffer({ message, players, identities, myRosterId, valueOf })`, `findOfferDirectionIssue(reply, offer)` and `offerDirectionCorrection(issue)` in `src/lib/coach/live-offer.ts`; built in `buildCoachPrompt` as `CoachPrompt.liveOffer`.
- **Returns**: for a turn that names a trade, which named players the user sends (his roster) and receives (one other roster), both sums on the trade-pricing scale (`pricing.player_values`), the direction through `offerFairness(..., "incoming")`, and who gains past `FAIR_BAND`. Sides come from ownership, never grammar; a surname alone counts only capitalized and unambiguous; a pick named beside the received side marks the offer incomplete, and an incomplete offer never fires the check.
- **Rule**: a reply that calls the deal one-sided for the wrong side logs `[coach:offer-direction]` (opens an incident) and gets the correction appended. The offer is NOT shown to the model: a `[LIVE OFFER]` block lost the paired gate 6 of 6 (2026-12-20), because Coach padded the user's side to "balance" a deal that favored him.
- **Anti-pattern**: a second "who wins this trade" reader, or reading sides from "for" / "send" wording.
- **Bug class avoided**: issue #761 (test-set r019): Coach priced 28.0 sent for 42.6 received and called it "lopsided in Chris's favor". Locked by `evals/coach-live-offer.test.ts` (real-league snapshot).

### Coach conversation boundary (what history Coach reads)

- **Canonical**: `conversationStartIndex(messages, { now, startedAt })` and `currentConversation(messages, opts)` in `src/lib/coach/conversation.ts` (`CONVERSATION_GAP_MS`, 6 hours).
- **Returns**: the messages of the current conversation: after the last pause of 6 hours or more, after the New conversation tap (`conversation_started_at`), and after any untimed message ahead of timed ones; nothing when the last message is older than the gap. A history with no times is kept whole (older clients).
- **Consumers**: the Coach route (the history sent to the model) and the chat (`coach-chat.tsx`, the "Coach does not read the messages above" divider and the New conversation button). Messages carry `ts`; `parseCoachRequest` keeps it.
- **Anti-pattern**: sending a league's whole stored chat to the model, or a client-only trim the server does not enforce.
- **Bug class avoided**: 2026-12-14 Isaiah, Dynasty Disasters: a Loveland offer answered with his Dec 11 Stroud talk. Locked by `evals/coach-conversation.test.ts`.

### Coach reply hygiene (no field names on a phone)

- **Canonical**: `scrubFieldNames(reply, keys)` + `contextKeys(payload)` in `src/lib/coach/reply-hygiene.ts`, run on every Coach reply; leaks log `[coach:field-leak]` (opens an incident). Prompt rule "Write for a phone" in the Coach route.
- **Anti-pattern**: a reply that cites a context key (`taxi_advisable`) instead of plain words.
- **Bug class avoided**: 2026-12-03 Isaiah, Europa: "it's almost incomprehensible". Locked by `evals/drop-call.test.ts`.
- **Stock framing lines**: `stripStockFraming(reply)` in the same file drops any sentence that restates or reframes the question ("the question behind the question", "what you're really asking", "great question", "here's both"); removals log `[coach:stock-opener]`. Prompt rule "Answer first, no framing line". The route, `coach-eval.ts` and `coach-probe.ts` all run it, so the scored reply is the shipped one. Bug: 2026-12-14 Isaiah, "the question behind the question" literally every time; the old prompt rule mandated it. Locked by `evals/coach-stock-opener.test.ts`.

### Trade window and season clock for Coach (league_state)

- **Canonical**: `tradeWindow(rules, nflWeek)` in `src/lib/strategy/verdict/trade-window.ts`, wrapped for Coach by `buildLeagueState` + `tradeClosedGuard` / `seasonClockGuard` / `replyRecommendsClosedTrade` in `src/lib/coach/trade-closed.ts`.
- **Returns**: `LeagueState` = `{ season, week, season_type, trade_window }`, shipped to Coach as `league_state` on every turn.
- **Rule**: while `trade_window.open` is false, no surface recommends a trade, partner, offer or ask; Coach gets a pre-model [GUARD] on every turn and a post-model check logs `[coach:trade-closed]` (opens an incident) and appends a correction. During the season Coach never names training camp as the next checkpoint.
- **Anti-pattern**: reading the trade window only from a flagged object (`contend_or_sell.trade_window`), or re-parsing `settings.trade_deadline` in a surface.
- **Bug class avoided**: 2026-12-01 Isaiah, Europa: Coach said "offer Waller to jonfromchicago" after the week-12 deadline, and "hold through training camp" on December 1. Locked by `evals/coach-trade-closed.test.ts`, lint-mirrored in `REQUIRED_IN_COACH`, eval case r009.

### Waiver claims (weekly brief "Worth claiming")

- **Canonical**: `waiverClaims(args)` and `topClaims(all)` in `src/lib/email/trade-desk/waivers.ts` (with `waiverRuns`, `isOut`, `MAX_EMAIL_CLAIMS`, `MAX_EMPTY_SLOT_CLAIMS`, `CLOSE_DROP`)
- **Returns**: `WaiverClaim[]` per league: the add, the drop (or none when a roster spot is open), why that player is the drop and a close second, the plain-fact reason, `reasonKind` (`empty_slot` / `starter_out` / `thin`), the value gain and the league's waiver timing. `topClaims` picks the email set: every empty starting slot (up to `MAX_EMPTY_SLOT_CLAIMS`), then the best upgrades up to `MAX_EMAIL_CLAIMS`. Order is `claimRank`: an empty slot, then a lineup fix for a team still in the title race (a thin claim whose add Sleeper projects at least `SWAP_GAP_PTS` over the weakest player in the projection lineup at his position, `startsThisWeek`, the same starts-check that makes a non-starting thin add a stash in #750; plus `inTitleRace`, set by `rankableClaims` in model.ts), then a stash for a hurt starter, then other upgrades (2026-12-15, #739: a playoff team wins this week's decision; a stash can wait. A thin add that would not start is never a lineup fix: incident #752, Mayfield 17.3 under Bryce Young's 19.1). A league the cap leaves out gets `rankedOutHolds`, whose line names the kind that went first, never "same size" for different gains.
- **Inputs**: the user's rostered, reserve and taxi ids, realistic starter needs (`effectiveStarterReqs`), canonical startable depth (`startable_counts`), the unrostered pool best first, a facts lookup, the scoring value seam and `rosterSpots`. Pure; `email/build-brief.ts` passes everything in.
- **Rule**: a claim fires only from facts the engine has (an empty slot, a hurt top starter, or startable depth below need). An empty starting slot always gets a claim (owner rule OR13). An upgrade that costs a bench player fires only when its value gain over the drop is at least `minClaimGain(addValue)` = max(`CLOSE_DROP`, `evenGap(addValue)`, which is `FAIR_BAND` of the add value in ask.ts): the same two "these are even" rules the drop call and the trade desk use, not a new number (FIXME until stats-steward measures value noise). Below it the league gets one checked line naming the add, the bench player and both numbers (#321). The add is on an NFL team, healthy and Active. No FAAB amount until bids are graded.
- **Would it start (projection rule, 2026-12-15)**: "would not start" is printed only from a comparison of Sleeper's projection for the add against the weakest player in the projection lineup at his position (`startWords`, printed as "your best QB by Sleeper's projection", never "your starting", because the lineup the user set can differ), with both numbers. A healthy free agent projected `SWAP_GAP_PTS` or more over a starter is a claim (`reasonKind` "thin", `startsThisWeek`) even when no spot is empty or thin, and a hurt starter's cover goes through the same comparison before the value-stash path (#805: 777.'s TE1 Out, Brevyn Spann-Ford covering at 1.1, Chig Okonkwo 9.3 on waivers); under that gap the checked line names the closest free agent and both projections. A claim made for this week's lineup never drops another player in the lineup the user set or the projection lineup, and never the hurt starter it covers; the player whose spot the add takes (the projection lineup's weakest at that position) may go, and the drop line says so. With no other drop and no open spot it is not made. A week that does not count (bye, consolation, eliminated) gets no this-week comparison. Without projections the line says the add is no lineup fix because no spot is empty, hurt or thin, never "would not start". Locked by `evals/waiver-pool-starts.test.ts` and `evals/waiver-hurt-starter-projection.test.ts` (real-league snapshot, thomas798354's seat, brief and Game Day).
- **One measure (2026-12-20, #860, OR39)**: the start comparison is the engine's expected points (`expectedPts`, the lineup row's own number), never raw Sleeper: the add (his rate when he has `MIN_GAMES` games for this roster, else Sleeper's projection alone) against the weakest of the expected-points lineup at his position, printed "is expected to score X points this week, G over your best QB, Name (Y)". Every claim, hold and checked line then names its inputs through `blendInputs`. The claim card and the lineup row never measure one player two ways (flaw F2). `build-brief.ts` passes `ppgOf` from the same `seasonPpg` + `shrinkPpg` the lineup reads. Locked by `evals/waiver-pool-starts.test.ts` (`evals/expected-trace.ts`).
- **Hold wording (one checked line, 2026-12-17, #798)**: in a counting week with projections, a league with no claim gets one checked line that names the free agent closest to the lineup by Sleeper's projection with both numbers (built once in `waiverClaims`, `checkedHold`); it replaces value-stash holds when no free agent clears `SWAP_GAP_PTS`, and never leads with an unprojected free agent over a projected one. A player is named to keep only as the stash's would-be drop, and the line says so ("Keep X, the would-be drop"); when that player is the starter the line already measures the add against, no keep is named (in the line, `ClaimHold.keep` and the Coach ask alike). Weeks that do not count keep the stash lines (#784, #754). Locked by `evals/waiver-hold-line.test.ts`. A stash line that names its would-be drop gives his reason alone (projected points, a young stash, or worth at least the add), never a bench scan beside him, and on a playoff bye it names the week it checked ("No claim in Europa for week 16", `forWeek` from `playoffStatus` in `build-brief.ts`) (#818, `evals/waiver-bye-hold.test.ts`).
- **Flex covers (2026-12-18, #817)**: `flexCovers` (waivers.ts) fills the league's lineup slots (`league.roster_positions`, single-position slots first, then the narrowest flex) and returns, per position, the healthy players of another position holding a flex spot that position's starter count includes (a SUPER_FLEX is in the QB count). Such a spot is not empty (no empty-slot claim); with projections, a QB add is measured against that player ("your superflex by Sleeper's projection, Malachi Fields (WR, 7.4)") and is a claim only past `SWAP_GAP_PTS`, and he is never the drop. A claim that starts this week goes before a value upgrade (`claimRank`). Bug: 12 Man. read "a QB spot is empty" with George Pickens in the superflex. Locked by `evals/superflex-cover-claims.test.ts` (real-league snapshot).
- **Claim clock (#796)**: `claimTiming(claim, now, { kickoffOf })` and `claimActionChip` (waivers.ts). After the run a claim is an add now before the add's kickoff (`addKickoff`), never a bid; after it, `locked`: `openClaims` drops it and `lockedClaimHolds` says so (OR35). Locked by `evals/claim-timing.test.ts`.
- **Anti-pattern**: a second pickup / waiver recommender for the brief or /home. (PR #308's `pickups.ts` was one: fold such work onto `waiverClaims`.)
- **Bug class avoided**: 2026-12-01 Isaiah, 12 Man.: both TEs Out and the brief named no pickup; two pickup engines would let the email and /home disagree on the add and the drop. Locked by `evals/look-back.test.ts`.

### Market-value credit (FantasyCalc attribution)

- **Canonical**: `FANTASYCALC_URL`, `VALUES_CREDIT_TEXT`, `VALUES_CREDIT_PLAIN`, `valuesCreditHtml(color)` in `src/lib/attribution/values-credit.ts`
- **Rule**: every page and email that shows a player value or a number built from one carries a visible "FantasyCalc" credit linking to fantasycalc.com, with at least one link outside login (the site footer, rendered on every page). FantasyCalc's terms (effective 2026-10-10) allow free use under 1,000 monthly active users on those conditions; at or above 1,000 needs written permission. Decision record: issue #360.
- **Usage limit**: `countMau` / `mauLine` / `alertMau` in `src/lib/growth/fantasycalc-mau.ts` count real accounts active in the last 30 Central days (activity sets, `isInternalAccount` removed) against `FANTASYCALC_MAU_LIMIT` (1,000); the daily growth report prints "N of 1,000 FantasyCalc limit" and `[fantasycalc:mau]` opens an incident from 500, once a day (#583, `evals/fantasycalc-mau.test.ts`).
- **Consumers**: the site footer (`components/landing/footer.tsx`), the weekly brief (`email/trade-desk/render.ts`), Game Day (`email/game-day/email.ts`), the welcome email (`email/welcome-brief.ts`).
- **Anti-pattern**: a new email or value surface without the credit, or wording that implies FantasyCalc endorses Dynasty General.
- **Bug class avoided**: 2026-12-03 checkout review found no credit anywhere while every value starts from FantasyCalc. Locked by checks in `evals/weekly-brief.test.ts`, `evals/game-day.test.ts`, `evals/welcome-brief.test.ts`.

### Look-back grading (last week's calls, checked)

- **Canonical**: `gradeGameDayCalls(args)` and `scoresFinal(args)` in `src/lib/email/trade-desk/look-back.ts`; the keep-your-stud test is `isStudKeep(starter, fallback)` in `src/lib/email/game-day/lineup.ts` (written on the fix as `studKeep`, saved on the game-day row as `stud_keep`).
- **Rule (OR18, #316)**: grade against the starters saved at send (a call the user had already made, or a "fill the empty slot" when that slot was filled, gets a neutral "No credit" pill and counts as neither right nor wrong); a keep-your-stud call (the starter beats his fallback by `SWAP_Z` combined standard errors, the swap bar mirrored) is neither graded nor listed, and the game-day email names only the fallback for it; a league whose results week is not final (a game not `GAME_FINAL_HOURS` past kickoff, a played starter with no score, or most played starters at 0) gets no look-back and logs `[lookback:not-final]`. The brief lint blocks "not final" / "final games".
- **Anti-pattern**: grading against the lineup after the user changed it, a second "is this a close call" threshold, or printing a look-back on live scores.
- **Bug class avoided**: 2026-12-01 look-back mockup: credit for Zvada already in K, "Obviously I'll play JSN", Dynasty Disasters graded at 14.4 on Monday night. Locked by `evals/look-back.test.ts` and `evals/game-day.test.ts`.

### Free agent for a hole (one player per empty or lost starting spot)

- **Canonical**: `pickHoleFreeAgent(candidates, ctx)` / `rankHoleFreeAgents` in `src/lib/roster/free-agent-pick.ts`.
- **Returns**: the free agent for one hole with `reason`, `basis` (`backup` / `projection` / `role` / `depth`), `points` and `pointsFrom`, or null.
- **Backups stepping in**: a free agent who is his team's next man behind a ruled-out starter carries `startsFor` (set once in `loadWaiverPool` from `depthStarters()` in `players/cache.ts`) and is ranked on that starter's projection. That rule is unmeasured (routed to stats-steward): copy never prints the starter's number as the backup's. `pointsFrom` names the starter and the copy says Sleeper still projects him and has no projection for the backup.
- **Bench vs free agent**: `holeFill` in `email/game-day/lineup.ts` names the hole's free agent over a healthy bench fit only when he is projected `SWAP_GAP_PTS` above it (`FreeAgentPick.overBench`, printed by `benchWhy` / `benchSentence` in `game-day/panel.ts`), so a claim and a lineup fix never split one hole.
- **Rule**: qualifies only with a job this week (the ruled-out starter's backup, a depth-chart starter, a recent role, or projected above 0), healthy, Active, on a team, at a slot position, kicking off after the slot's clock when one is given. Order: backup first, then this week's projection when the read is known, then recent points.
- **Consumers**: the brief's empty-slot claim (`waiverClaims`, this week's projection from `projectedReader.next`) and the lineup fix (`freeAgentFor` / `holeFill`), and through `loadLineupPanel` the Game Day email, /home, the league page, /lineup and Coach `me.lineup_call`. Upgrade claims (stash, thin) stay ranked by value.
- **Anti-pattern**: a second free-agent ranking for a lineup hole, or naming an empty-slot add by dynasty value alone.
- **Bug class avoided**: 2026-12-07 capture: the Game Day fix named Marcus Mariota and the claim named Mason Rudolph for the same 12 Man. QB hole; Finders Keepers claimed Mariota while the fix put WR Pat Bryant in the same superflex spot. Locked by `evals/one-free-agent-pick.test.ts` (real-league snapshot).

### Coach lineup call (this week's start/sit for Coach)

- **Canonical**: `loadCoachLineupCall(args)` / `coachLineupCall(l, week)` in `src/lib/coach/lineup-call.ts`, a thin adapter over the game-day canonicals (`loadLineupPanel`, `rowLine`, `lineupMoves`, `actionVerb`).
- **Returns**: `{ week, verb, verdict, moves, locks, starters }`, shipped to Coach as `me.lineup_call`; `verdict` is the exact line /home's lineup card prints beside the league's button, `moves` the Game Day email's moves.
- **Rule**: Coach opens a lineup answer with this call and never says the lineup or matchup is out of its context while it is present; the unread-surface guard skips lineup questions then. Every `me.players` entry carries `injury_status`. Lint-mirrored in `REQUIRED_IN_COACH`.
- **Anti-pattern**: Coach re-deriving a start/sit, or a Coach payload with no lineup call while /home shows one.
- **Bug class avoided**: launch gate 2026-12-04 (Dynasty Disasters, 390px): /home said start LeQuint Allen over Tank Bigsby; Coach said the matchup was not in its context and listed Jayden Higgins (IR) as a starter. Locked by `evals/coach-lineup-call.test.ts`.

### Coach prompt (system prompt, current_state payload, guards)

- **Canonical**: `buildCoachPrompt(args)` in `src/lib/coach/build-prompt.ts` (with `COACH_CONTRACT`, `CONTEND_OR_SELL_PROMPT`)
- **Returns**: `{ system, contextPayload, guards, identities, rosteredPlayers, leagueState, nextPickLabel, standingCallName }`, or `{ ok: false, status, error }` when the league is missing.
- **Consumers**: the Coach route (`api/coach/[leagueId]/route.ts`, which keeps auth, caps, the model call and post-model checks) and the Coach eval harness (`scripts/coach-eval.ts`, CI `coach-eval.yml`).
- **Anti-pattern**: building Coach context or prompt text inside the route, or a harness that re-creates the prompt. The scored prompt must be the shipped prompt. `evals/coach-prompt.test.ts` checks the route calls the builder, builds no payload of its own, and that the harness uses the route's model, sampling and tools.
- **Bug class avoided**: 2026-12-01 Coach could not be scored: the route built the prompt inline, so nothing outside an HTTP request could produce it (PR #89 closed stale), and every Coach PR merged without a score.

### Count nouns and joined lists (singular or plural, long lists capped)

- **Canonical**: `countNoun(n, singular, plural?)` ("1 week", "2 weeks"), `pluralize(n, singular, plural?)` (the word alone) and `joinList(items, { max?, conjunction? })` in `src/lib/voice/count-noun.ts`.
- **Returns**: the count with its noun in the right number; a joined list ("A, B and C"). `joinList` past `max` prints the first `max` and "and N more"; `conjunction: null` is commas only, for names that may themselves contain "and" (league names).
- **Anti-pattern**: `n === 1 ? "" : "s"` on a count noun, or a league or player list joined by hand. Lint "no hand-rolled count plural (use countNoun / pluralize)" in `evals/anti-patterns.test.ts` fails any new file with the pattern; the allowlist there (draft-only surfaces and verb agreement) only shrinks.
- **Plan footer**: `otherPlansRead` names every other league up to `OTHER_PLANS_INLINE_MAX` (6), because the named line is as short and says which league is which; past it, counts by plan, plan first ("Patient build 7, Contender 7"), never "7 Patient build". No link out: the "Each league" list holds every name. Game Day (`email.ts`, `moves.ts`, `panel.ts`) counts through `countNoun`; `panel.ts` `andList` keeps its semicolon rule for items with commas and otherwise delegates to `joinList`; league names there use `conjunction: null`.
- **Bug class avoided**: issue #633 (2026-12-13): "1 regular-season weeks left" on every league page in week 14. Issue #572 (2026-12-09 to 14): 14 league names joined with "and" on the plan card. Locked by `evals/copy-class.test.tsx` (real-league snapshot at week 14 plus a 20-league fixture).

### Client fetch errors (no raw "Failed to fetch" on a screen)

- **Canonical**: `friendlyFetchError(err, { action, retry })`, `isNetworkError(err)`, `isTimeoutError(err)` in `src/lib/http/fetch-error.ts`; Coach's time budget `coachModelTimeoutMs(elapsedMs)` and `COACH_CLIENT_TIMEOUT_MS` in `src/lib/coach/time-budget.ts`.
- **Returns**: the sentence a person sees when a request gets no answer ("The connection dropped before Coach's answer came back. Your question is still in the box; tap Send again."). A server's own reason passes through unchanged.
- **Rule**: every client component that calls `fetch()` and shows the error routes it through `friendlyFetchError`. Coach's model call gets only the time left in its 60 s function after the context build, with no retries, so a slow turn returns a clean reply instead of being killed; a turn over 40 s logs `[coach:slow]`. After a dropped connection Coach looks for a reply the server already saved (`/api/coach/[leagueId]/history`, every signed-in user, newest messages) before showing the error.
- **Anti-pattern**: `err instanceof Error ? err.message : ...` on a screen after a fetch; a fixed model timeout or SDK retries inside a time-limited function; a history read gated on a tier the write is not.
- **Bug class avoided**: 2026-12-11 Isaiah, Dynasty Disasters: a red "Failed to fetch" and no reply under a Stroud trade question. Locked by `evals/fetch-error.test.ts` and the browser journey `coach-connection-drops` (390px and desktop).

## Adding a new entry

Use this template:

```
### <Domain name>

- **Canonical**: `funcName(args)` in `src/path/to/file.ts`
- **Returns**: <type + meaning>
- **Inputs**: <what it needs>
- **Bootstrap exceptions**: <files allowed to compute this differently because they produce the canonical shape>
- **Anti-pattern**: <the duplicate signature to ban>
- **Bug class avoided**: <the incident that motivated consolidation, with date>
```

If the anti-pattern is mechanically detectable (regex-able), add a rule to `evals/anti-patterns.test.ts`. The lint rule is what makes the canonical actually load-bearing; the doc is what makes a fresh session discover it.
