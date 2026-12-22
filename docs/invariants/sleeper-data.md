# Invariants: Sleeper data shapes (the gotchas that bit us)

Part of the invariants, the hard-won knowledge about our data, architecture and workflow. The index of every rule is `INVARIANTS.md` (generated from these files by `scripts/invariants/render-index.ts`). A lesson edits the rule that owns it; never append a dated rule.

These are not in the schemas. They are runtime quirks that have caused trust-breaking bugs.

- **`roster.players` is empty during active drafts.** Mid-draft picks live in `/draft/{draft_id}/picks`, NOT in the roster object. Use `resolveDraftState` to hydrate. The active hub does this; surfaces that don't (e.g., scout) will show drafting rosters as "0 players" when the user actually has six picks made.
- **The pick log is ownership only while the draft is live; after completion it is history.** `/draft/{draft_id}/picks` keeps every pick forever, including players later dropped or traded. Once `draft.status` is `complete`, Sleeper has written picks onto `roster.players` and that object is the truth. Unioning the pick log into rosters unconditionally resurrects dropped draftees (2026-09-15: five phantom players, Coach read five QBs vs Sleeper's three). Canonical: `ownedPlayerIds` in `src/lib/sleeper/roster-ownership.ts`; lint-enforced.
- **`roster.owner_id` may be null** for orphan rosters. Always handle null.
- **`roster.co_owners`** exists. A user can be a co-owner without being primary owner. `find(r.owner_id === uid)` misses co-ownership cases.
- **`league.roster_positions` is the source of truth** for starter requirements. The literal string `"SUPER_FLEX"` marks superflex format. K and DST appear only if the league rosters them. Never hard-code roster requirements; parse this list.
- **`league.previous_league_id`** chains league history across seasons. Use it to walk back through prior years.
- **`traded_picks` reroutes draft picks.** Apply this override map on top of snake order, not after.
- **One trade-aware pick resolver.** Every surface that asks "who owns pick N?" goes through `rosterAtPickNo` in `src/lib/sleeper/pick-resolution.ts`. Three independent implementations (banner, decision-card title, gap-walker) was the 2026-05-06 "4.5 · 2 ahead" bug class: a fix in one path silently left two others stale. Do not re-implement the slot + traded_picks override loop inline. The bootstrap inside `resolveDraftState` (draft-state.ts:effectiveRosterIdForPickNo) is the only acceptable copy because it produces the normalized snapshot shape the canonical resolver consumes; everything downstream of that uses the canonical resolver.
- **ADP variant keys** (on the cached players blob): `adp_dynasty_1qb`, `adp_dynasty_2qb`, `adp_dynasty_superflex`, `adp_dynasty_te_premium`, `adp_rookie`. Match the variant to league format. `adp_rookie` is the variant for rookie-only drafts and rookie-only ADP context.
- **Pre-NFL-draft rookies** have `team: null` and `years_exp: 0`. Their `search_rank` is unreliable and varies wildly. Filtering candidates by `team != null` will silently exclude every pre-draft rookie (Shedeur Sanders, Cam Ward, etc.). Either let them through, or admit them via the `adp_rookie` path explicitly.
- **`nfl_state.season_type`** distinguishes pre/regular/post; `nfl_state.season` is the year string.
- **Sleeper player `position` casing**: usually uppercase, but normalize defensively. `DEF` and `DST` both appear depending on era; treat as the same position.
- **`league.settings.taxi_*`** fields exist for taxi squad rules. Don't assume they're absent.
