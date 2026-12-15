/**
 * Real-league integrity smoke: runs the live hub pipeline over every league
 * in the committed real-league snapshot (evals/fixtures/real-leagues) and
 * fails on any SEVERE engine-integrity issue.
 *
 *   npx tsx --tsconfig tsconfig.json evals/real-league-integrity.test.ts
 *
 * Why (2026-11-26): Isaiah tapped a trade chip in the weekly email and
 * landed on his Europa league page under a red "ENGINE INTEGRITY ISSUE ·
 * POSITION UNKNOWN" banner. Travis Hunter is listed by Sleeper as
 * `position: "DB"` with `fantasy_positions: ["DB", "WR"]`; the engine read
 * only `position`, so a rostered fantasy WR counted as nothing. Every unit
 * test passed because none of them used a real roster. This test runs the
 * same snapshot -> priced pool -> integrity suite the hub runs, against the
 * real leagues our users play in, so that class of bug fails CI instead of
 * reaching a user.
 *
 * Offline: Sleeper + FantasyCalc are replayed from the snapshot
 * (scripts/lib/snapshot-replay.ts). Supabase-backed signals are absent, so
 * the rubric reads market + age only (same as evals/value-sanity.test.ts).
 * A stale snapshot is allowed here (logged) so CI does not go red on a
 * calendar date; the weekly capture keeps it fresh.
 */

import { loadRealLeagueSnapshot, listRealLeagueSnapshots, isStale } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  // Quiet the pipeline's own console noise (missing Supabase env, etc.) so
  // the test output reads as a checklist. Errors are still captured below.
  const origWarn = console.warn;
  console.warn = () => {};
  const origError = console.error;
  console.error = () => {};

  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { runEngineIntegrityChecks } = await import("../src/lib/players/integrity");

  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    if (isStale(snap.captured_at)) console.log(`  (note: ${username} snapshot is stale, captured ${snap.captured_at})`);
    const restore = installSnapshotFetch(snap);
    try {
      for (const entry of snap.leagues) {
        const leagueId = entry.league.league_id;
        const name = `${username} / ${entry.league.name.trim()}`;
        try {
          const [league, rosters, users] = await Promise.all([
            getLeague(leagueId),
            getRosters(leagueId),
            getLeagueUsers(leagueId),
          ]);
          const draftState = await resolveDraftState(leagueId, snap.user.user_id);
          const ctx = await buildLeagueContext({
            league,
            rosters,
            users,
            draftState,
            mySleeperUserId: snap.user.user_id,
          });
          const report = runEngineIntegrityChecks({
            snap: ctx.snapshot,
            available: ctx.pricedPool.available,
            playerValues: ctx.pricedPool.valueMap,
            decision: null,
            rosterPositionsRaw: league.roster_positions ?? [],
            playersFetchedAt: Date.now(),
            viewer: {
              sleeperUserId: snap.user.user_id,
              isLeagueMember: users.some((u) => u.user_id === snap.user.user_id),
            },
          });
          // position_unknown is a warning in the UI but a data-shape fault here.
          const severe = report.issues.filter((i) => i.severity === "severe" || i.kind === "position_unknown");
          check(
            `${name}: no severe or position_unknown integrity issue`,
            severe.length === 0,
            severe.map((i) => `${i.kind}: ${i.headline} [${i.evidence}]`).join("; ") || undefined,
          );
          // Incident #432 (2026-12-05): a visitor whose Sleeper name is not in
          // this league (a journey run as ladovina11 on 12 Man.) has no roster
          // to find. That is a missing identity, not a data fault: no severe
          // roster_not_found, so no incident and no red banner. Checked on the
          // first league of each snapshot to keep the run short.
          if (entry === snap.leagues[0]) {
            const stranger = "0";
            const strangerCtx = await buildLeagueContext({
              league,
              rosters,
              users,
              draftState,
              mySleeperUserId: stranger,
            });
            const strangerReport = runEngineIntegrityChecks({
              snap: strangerCtx.snapshot,
              available: strangerCtx.pricedPool.available,
              playerValues: strangerCtx.pricedPool.valueMap,
              decision: null,
              rosterPositionsRaw: league.roster_positions ?? [],
              playersFetchedAt: Date.now(),
              viewer: {
                sleeperUserId: stranger,
                isLeagueMember: users.some((u) => u.user_id === stranger),
              },
            });
            const notFound = strangerReport.issues.filter((i) => i.kind === "roster_not_found");
            check(
              `${name}: a visitor not in the league gets roster_not_found as a warning, never severe`,
              notFound.length === 1 && notFound[0].severity === "warning",
              notFound.map((i) => i.severity).join(",") || "none",
            );
          }
        } catch (err) {
          check(`${name}: pipeline runs`, false, err instanceof Error ? `${err.message}\n${err.stack}` : String(err));
        }
      }
    } finally {
      restore();
    }
  }

  console.warn = origWarn;
  console.error = origError;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
