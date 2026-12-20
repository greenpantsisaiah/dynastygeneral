/**
 * Issue #917: a dynasty value never takes points off a player for being young.
 *
 * The rubrics started from the market price and then applied a single-season
 * production curve, so every pre-peak WR, RB and TE (and QB under 26) read
 * below market from age alone. Carnell Tate (21, Finders Keepers) read
 * "Age -7.6 pts" and fell out of the 3-keeper slate behind Lamar Jackson,
 * a 29-year-old QB on IR, though the market prices Tate above Lamar.
 *
 * Real-league snapshot (izzydabomb), production value mode (rubric with the
 * captured signal rows):
 *   1. Tate's age row moves nothing, and his value is not below market from age.
 *   2. Tate makes Finders Keepers' keeper slate ahead of Lamar Jackson.
 *   3. Class: no pre-peak player in any real league gets a negative age row,
 *      and the age row still bites past the peak (the curve is not switched off).
 *
 *   npx tsx --tsconfig tsconfig.json evals/young-player-dynasty-value.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { dynastyAgeMultiplier, isPrePeak, ageMultiplier } from "../src/lib/players/age-curve";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const TATE = "13279";
const AGE_SIGNALS = new Set(["age_curve", "qb_tier_conditional_aging"]);

async function main() {
  console.log("0. The dynasty age term");
  for (const [pos, age] of [["WR", 21], ["RB", 21], ["TE", 22], ["QB", 23]] as const) {
    check(`${pos} at ${age}: no age discount on a dynasty value`, dynastyAgeMultiplier(pos, age) === 1 && isPrePeak(pos, age));
  }
  check("WR at 32: the curve still bites past the peak", dynastyAgeMultiplier("WR", 32) < 1 && dynastyAgeMultiplier("WR", 32) === ageMultiplier("WR", 32));
  check("RB at 29: the curve still bites past the peak", dynastyAgeMultiplier("RB", 29) < 0.9);

  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const userId = snap.user.user_id;
  const players = (snap as never as { players: Record<string, { full_name?: string; age?: number; position?: string }> }).players;
  const quiet = { warn: console.warn, error: console.error };

  let prePeakRows = 0;
  let prePeakNegative: string[] = [];
  let pastPeakBites = 0;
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

    for (const [id, out] of Object.entries(pool.evaluationById)) {
      const row = out?.evidence_stack?.find((e) => AGE_SIGNALS.has(e.signal));
      if (!row) continue;
      const pos = String(players[id]?.position ?? "").toUpperCase();
      const age = players[id]?.age ?? null;
      const young = pos === "QB" ? age != null && age < 26 : isPrePeak(pos, age);
      if (young) {
        prePeakRows++;
        if (row.value < 0) prePeakNegative.push(`${players[id]?.full_name} (${pos}, ${age}) ${row.value.toFixed(1)} in ${name}`);
      } else if (row.value < 0) pastPeakBites++;
    }

    if (name.startsWith("Finders Keepers")) {
      console.log(`\n1. Carnell Tate in ${name}`);
      const tate = pool.evaluationById[TATE];
      const ageRow = tate?.evidence_stack?.find((e) => e.signal === "age_curve");
      check("Tate has a rubric read", !!tate);
      check("Tate's age row moves nothing (was -7.6 pts)", ageRow != null && ageRow.value === 0, ageRow ? `${ageRow.value.toFixed(1)} pts` : "no row");
      const market = pool.valueMap.get(TATE)?.value ?? null;
      const scored = pool.playerValuesById[TATE];
      check("Tate's value is within 3 points of his market price (no youth discount)", market != null && scored >= market - 3, `scored ${scored?.toFixed(1)}, market ${market?.toFixed(1)}`);

      console.log("\n2. The keeper slate (top max_keepers of the roster by the scoring value, as the league page sorts it)");
      const me = ctx.snapshot.rosters.find((r) => r.is_me)!;
      const ranked = (me.player_ids ?? [])
        .filter((id) => typeof pool.playerValuesById[id] === "number")
        .sort((a, b) => pool.playerValuesById[b] - pool.playerValuesById[a]);
      const k = ctx.snapshot.max_keepers ?? 3;
      const slate = ranked.slice(0, k);
      const lamar = ranked.find((id) => players[id]?.full_name === "Lamar Jackson");
      check(`Tate is in the ${k}-keeper slate`, slate.includes(TATE), slate.map((id) => `${players[id]?.full_name} ${pool.playerValuesById[id].toFixed(1)}`).join(", "));
      check("Tate ranks ahead of Lamar Jackson (29, IR)", lamar != null && ranked.indexOf(TATE) < ranked.indexOf(lamar), lamar ? `Tate ${pool.playerValuesById[TATE].toFixed(1)}, Lamar ${pool.playerValuesById[lamar].toFixed(1)}` : "Lamar not on the roster");
    }
  }

  console.log("\n3. Every real league");
  check("pre-peak players were read", prePeakRows > 20, `${prePeakRows} rows`);
  check("no pre-peak player gets a negative age row", prePeakNegative.length === 0, prePeakNegative.slice(0, 5).join("; "));
  check("past-peak players still get the age curve", pastPeakBites > 10, `${pastPeakBites} rows`);
  finish();
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
