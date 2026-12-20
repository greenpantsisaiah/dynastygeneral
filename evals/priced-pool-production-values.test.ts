/**
 * Tests price players the way production does (#738).
 *
 * Production runs VALUE_MODE "rubric": every player's scoring value is the
 * rubric's read over the player_signals / team_signals rows, blended with
 * the market prior. Until 2026-12-15 every replayed test and Coach eval ran
 * with no Supabase env, so the signal read threw and the priced pool fell
 * back to market-only values. No test had ever checked the numbers users
 * see (found while root-causing #737).
 *
 * The weekly capture (capture-snapshot.yml, scripts/ops/capture-rubric-signals.sh)
 * now commits the signal rows, and the snapshot replay serves them. This check
 * builds every real league's priced pool and fails when it falls back to
 * market-only: no rubric reads, every value equal to the market value, or no
 * read backed by a captured signal row.
 *
 *   npx tsx --tsconfig tsconfig.json evals/priced-pool-production-values.test.ts
 */
import { existsSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch, RUBRIC_SIGNALS } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("1. The capture is committed");
  check("rubric-signals.json is in the real-league fixtures", existsSync(RUBRIC_SIGNALS), "run the capture-snapshot workflow");
  if (!existsSync(RUBRIC_SIGNALS)) return finish();

  console.log("\n2. Every dynasty and keeper league prices with the rubric, not market-only");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { getPlayerSignalsMap } = await import("../src/lib/players/player-signals");
  const signalRows = await getPlayerSignalsMap();
  check("the replay serves the captured player_signals rows", signalRows.size > 0, `${signalRows.size} rows`);
  const userId = snap.user.user_id;
  const quiet = { warn: console.warn, error: console.error };
  for (const entry of snap.leagues) {
    const league = entry.league as never as import("../src/lib/sleeper/schemas").SleeperLeague;
    const name = String(league.name).trim();
    console.warn = () => {};
    console.error = () => {};
    const ctx = await (async () => {
      const draftState = await resolveDraftState(league.league_id, userId);
      return buildLeagueContext({ league, rosters: entry.rosters as never[], users: entry.users as never[], draftState, mySleeperUserId: userId });
    })().finally(() => Object.assign(console, quiet));
    const pool = ctx.pricedPool;
    const ids = [...pool.valueMap.keys()];
    // Redraft and best ball price on this season's market with no dynasty rubric (#965,
    // evals/redraft-value-set.test.ts); the rubric checks below are for dynasty and keeper.
    if (pool.valueSet === "redraft") {
      check(`${name}: one-season league scores on the this-season market`, pool.valueMode === "market" && ids.length > 0, `${ids.length} priced`);
      continue;
    }
    const evaluated = ids.filter((id) => pool.evaluationById[id]).length;
    const moved = ids.filter((id) => pool.playerValuesById[id] !== pool.valueMap.get(id)!.value).length;
    const backed = ids.filter((id) => signalRows.has(id) && pool.evaluationById[id] && pool.priorDrivenById[id] === false).length;
    check(`${name}: rubric read on nearly every priced player`, ids.length > 0 && evaluated / ids.length >= 0.9, `${evaluated} of ${ids.length}`);
    check(`${name}: scoring values are not the market values`, moved > 0, `${moved} moved`);
    check(`${name}: some reads are backed by a captured signal row`, backed > 0, `${backed} evidence-backed`);
  }
  finish();
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
