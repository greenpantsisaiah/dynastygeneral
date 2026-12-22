# Real-league snapshots

Committed captures of real Sleeper leagues, so cloud sessions (which cannot reach Sleeper) can render user-facing outputs with real data. See `docs/team/QUALITY_BAR.md`, "The real-league snapshot".

## Refresh (weekly, before the Monday brief)

The `capture-snapshot` workflow (`.github/workflows/capture-snapshot.yml`) now does this every Monday from GitHub's runners and opens a PR; dispatch it by hand from the Actions tab at any time. To capture manually, on a machine that can reach Sleeper, from the repo root:

```
npx tsx scripts/capture-real-leagues.ts <sleeper_username>
```

Then commit the updated `<username>.json` through the normal PR flow.

## Rules

- A render against a snapshot older than 8 days does not count. `loadRealLeagueSnapshot()` in `load.ts` refuses a stale file.
- Contents: league settings, rosters, public user fields, matchups so far, traded picks, drafts and picks, nfl_state, trimmed player records, and FantasyCalc values per format.
- Never add emails, auth tokens, or postal addresses. Sleeper's public API returns none of them.

## Live snapshot vs the regular-season pin

Two kinds of real-league fixture (incident #724, 2026-12-15):

- **Live** (`loadRealLeagueSnapshot`): this folder, refreshed weekly. Use it for checks of the current phase of the season (playoff brackets now, the offseason from January). It must stay under 8 days old.
- **Regular-season pin** (`loadRegularSeasonSnapshot`, `REGULAR_SEASON_PIN` in `load.ts`): `evals/fixtures/pinned/izzydabomb-2026-12-12-week14.json` plus the Sleeper weeks file captured the same day. The last capture before the fantasy playoffs. Use it for checks of regular-season behavior (keep-or-sell cards, season sims, open trade windows, emailed trades, game lines) and for any check that names a specific player, record or plan. It never moves, so those checks never go red on a refresh.

A check that would need "update on each refresh" belongs on the pin. `evals/snapshot-pins.test.ts` enforces that.

## The playoff-week pin

- **Playoff-week pin** (`loadPlayoffWeekSnapshot`, `PLAYOFF_WEEK_PIN` in `load.ts`): `evals/fixtures/pinned/izzydabomb-2026-12-15-week15.json` plus the Sleeper weeks file captured the same day (NFL week 15, the first fantasy playoff week). Use it for playoff-week cases that name a player, projection or hold line (the #798 hold lines, the #805 hurt-starter claim). Incident #854 (Dec 19): the refresh moved Jake Ferguson from hurt to Questionable and four suites failed on facts, not code.

## The Dec 19 pin

- **Dec 19 pin** (`loadOr39Snapshot`, `OR39_PIN` in `load.ts`): `evals/fixtures/pinned/izzydabomb-2026-12-19-week15.json` plus its Sleeper weeks file and its 2026 season totals (`season-stats-2026-12-19.json`; the replay reads finished seasons from the live file). The OR39 blind-spot checks read it, and so do the week-15 checks that name a projection, lineup, snap share or late game (#971). The Dec 20 capture moved those facts, and six suites failed against it; the Dec 21 capture failed five more (#1009: Mason Rudolph, Adam Randall and Jam Miller ruled out left izzydabomb with no claim, and Elijah Sarratt played his third game). A check that reads a Sleeper weeks file by path reads `OR39_PIN.weeksFile`, not the live file.
