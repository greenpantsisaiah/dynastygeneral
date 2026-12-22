# Canonical sources: Rosters, managers and league format

One function owns each computation below. Import it; never write a parallel one. The index of every domain is `CANONICAL_SOURCES.md` (generated from these files by `scripts/canonical/render-index.ts`). Add a new entry to the file that fits, using the template in `docs/canonical/README.md`.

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

- **Canonical**: `ownedPlayerIds({ rosterPlayers, draftedForRoster, draftStatus })` in `src/lib/sleeper/roster-ownership.ts`, with `isLiveDraft(status)`, `draftedIdsByRoster(picks)` and `isUndraftedLeague` (no team yet, #1059; `noTeamYet` words it)
- **Returns**: `string[]` of de-duplicated player ids. `roster.players` (Sleeper's server of record) plus the pick log ONLY while `draftStatus` is `drafting` / `paused`. For `pre_draft`, `complete`, and `no_draft`, `roster.players` alone.
- **Inputs**: the raw `roster.players`, the ids this roster DRAFTED (from `draftState.picks_so_far`, grouped by `draftedIdsByRoster`), and `draftState.status`.
- **Rule**: the pick log is ownership only while the draft is live. Once complete it is history: a drafted player who was later dropped or traded still appears under the drafting roster. Sleeper writes picks onto `roster.players` at completion, so from then on the roster object is the truth. Mirrors the available-pool rule (picks-only exclusion during a live draft, `roster.players` otherwise).
- **Consumers**: the snapshot per-roster `player_ids` + `position_counts` (`league-state/snapshot.ts`, which feeds Coach `my_roster`, opponent named rosters, startable depth, and every position count), scout per-team scoring (`scout/score.ts`), and the rankings league context (`rankings/league-context.ts`, both `myPlayerIds` and the leaguewide `drafted` set).
- **Anti-pattern**: `new Set([...(r.players ?? []), ...draftedForRoster])` inline, or iterating `picks_so_far` into an owned / claimed set without a status gate. Lint "roster.players + picks_so_far union goes through ownedPlayerIds" in `evals/anti-patterns.test.ts` fails any file that reads both the pick log and `roster.players` without importing the canonical.
- **Bug class avoided**: 2026-09-15 founder report (izzydabomb / Finders Keepers, in-season, draft complete). The unconditional union resurrected five dropped draftees (Shedeur Sanders, Anthony Richardson, Eli Stowers, Devin Neal, Dylan Sampson) onto the user's roster; Coach insisted on five QBs "confirmed in the snapshot" while Sleeper showed three, then flip-flopped when corrected. Locked by `evals/roster-ownership.test.ts` (fixture is the live roster + pick log from that league).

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

### Roster-fit math (position room health, starter need scoring)

- **Canonical**: `src/lib/engine/roster-fit.ts` (`buildPositionRoomHealth`, `flexShareForPosition`, `getRealisticStarterMax`, etc.)
- **Anti-pattern**: re-defining any of these functions outside `roster-fit.ts`. Lint rule "no re-derived roster-fit functions" enforces this.
- **Bug class avoided**: 2026-04-27 Mac Jones / Schultz misclassification.

### Startable / stable depth (quality-calibrated position counts)

- **Canonical**: `buildPositionDepth({ snap, valueOf, positionOf })` and the applier `annotateStartableDepth(...)` in `src/lib/engine/roster-fit.ts`
- **Returns**: per roster, per position `{ body, startable, stable }`. `body` = raw rostered count. `startable` = players whose value places them in the leaguewide STARTABLE TIER (top `total_teams × realistic starters at the position` by value, the jobs that actually start somewhere). `stable` = the tier one starter deeper (`× (realistic + 1)`, bench insurance above replacement). `annotateStartableDepth` writes `startable_counts` + `stable_depth_counts` onto `snapshot.rosters[]`.
- **Inputs**: snapshot, the priced pool's values (per `valueSet`), a position lookup. Annotated once in `buildPricedPool`.
- **Rule**: depth is STARTABLE QUALITY, not headcount. "Do I have enough at X / am I deep at X / is the room saturated" must read `startable_counts[pos]` (with body fallback when unannotated), never raw `position_counts[pos]`. Rank-based, not an absolute KTC cutoff (the only constants are structural: starters × teams, +1 for depth). K / DST carry no value scale, so their startable == stable == body. Per-position fallback: a position with bodies but no resolved values keeps its body count rather than reading 0.
- **Consumers**: `buildPositionRoomHealth`, the `fill_starter` / `push_path` gates in `synthesize.ts` (`startableHaveFor`), SWOT counts in `swot/compute.ts` (`cnt`). SWOT "bench depth" stays body-based on purpose.
- **Anti-pattern**: reading `me.position_counts[pos] >= reqs[pos]` to decide "starter hole filled," or ranking teams by `position_counts[pos]` for a "deep / thin at X" claim. Six replacement-level WRs are not "deep at WR."
- **Bug class avoided**: 2026-05-16 founder report: "strategy advice over-weights total RB/WR counts instead of startable quality and stable depth." Bench bodies read as depth. Locked by `evals/startable-depth.test.ts`.

### Value set by league type

- **Canonical**: `valueSetFor(snap)` (`players/values.ts`), `valueModeFor(set)` (`players/value-mode.ts`), applied in `buildPricedPool`. Redraft and best ball price on the this-season market, no rubric; dynasty and keeper on the dynasty market.
- **Anti-pattern**: a league caller of `resolvePlayerValues` / `scoringValueByIds` without its `valueSet`. Incident #965; `evals/redraft-value-set.test.ts`.
