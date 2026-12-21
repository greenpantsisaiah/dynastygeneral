/**
 * The build cutoffs and the counts the copy prints ("the youngest 29 of the 92 rosters we measured",
 * "92 rosters in 8 Sleeper leagues") are one measurement, taken on the Dec 15 2026 capture
 * (PLAYOFF_WEEK_PIN). They are a dated fact, so they are recounted on that pin, never on the live
 * snapshot: the Dec 19 refresh moved rosters and recounted 28/33/31 and 30/32/30 against copy that
 * correctly describes the Dec 15 measurement (incident #854). If the cutoffs are re-measured on a new
 * capture, pin that capture, update the constants in bands.ts and this pointer in the same PR.
 * A change to the value scale moves rosters across the same cutoffs, so it recounts here too: #917 (young
 * players no longer marked down for age) moved age 30/33/29 to 31/32/29 and star 30/34/28 to 30/33/29.
 * #965 (no dynasty rubric on one-season rosters) moved age 31/32/29 to 29/34/29; star unchanged.
 *
 *   npx tsx --tsconfig tsconfig.json evals/team-build-measured.test.ts
 */
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { BUILD_AGE_ORDER, BUILD_STAR_ORDER, AGE_BAND_COUNT, STAR_BAND_COUNT, BUILD_ROSTERS_MEASURED, BUILD_LEAGUES_MEASURED } from "../src/lib/strategy/build/bands";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

async function main() {
  const snap = loadPlayoffWeekSnapshot();
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const base = { username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now: new Date(snap.captured_at) };
  const first = await loadLeagueScout(base);
  const scouts = [];
  if (first.ok) {
    for (const l of first.leagues) {
      const r = await loadLeagueScout({ ...base, leagueId: l.leagueId });
      if (r.ok && r.scout) scouts.push(r.scout);
    }
  }
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  console.log("The measurement behind the build copy (Dec 15 capture)");
  const all = scouts.flatMap((s) => s.builds);
  const count = (f: (b: (typeof all)[number]) => boolean) => all.filter(f).length;
  check("the measured capture is the 92 rosters in 8 leagues the copy names", all.length === BUILD_ROSTERS_MEASURED && scouts.length === BUILD_LEAGUES_MEASURED, `${all.length} in ${scouts.length}`);
  check(
    "the printed band counts are the measured capture's own (stats steward: the bands are not exact thirds)",
    BUILD_AGE_ORDER.every((a) => count((b) => b.ageBand === a) === AGE_BAND_COUNT[a]) && BUILD_STAR_ORDER.every((s) => count((b) => b.starBand === s) === STAR_BAND_COUNT[s]),
    `age ${BUILD_AGE_ORDER.map((a) => count((b) => b.ageBand === a)).join("/")} star ${BUILD_STAR_ORDER.map((s) => count((b) => b.starBand === s)).join("/")}`,
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
