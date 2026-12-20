/**
 * Issue #908: "gone by August" used a fixed 0.75-year horizon whatever the
 * date, so every Age watch drop was overstated more as the offseason went on.
 * offseason_value_decay@v2 runs the age curve from today to the next August 20
 * (offseasonYears), the same gap the registered metric scores.
 *
 *   npx tsx --tsconfig tsconfig.json evals/offseason-decay-horizon.test.ts
 *
 * Checks that:
 *   - offseasonYears is about 0.73 in late November, 0.59 in mid January,
 *     0.30 in early May, and rolls to next year after August 20;
 *   - the redraft horizon stays 0 at any date;
 *   - on the committed real-league snapshot (izzydabomb), the league scout's
 *     Age watch card read in January prints a smaller drop for every veteran
 *     than the same roster read in late November, and May smaller still;
 *   - v2 is registered and v1 is retired.
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { decayYearsFor, offseasonYears } from "../src/lib/strategy/verdict/decay";
import { PREDICTION_TYPES } from "../src/lib/predictions/registry";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;

const NOV = new Date("2026-11-25T15:00:00Z");
const JAN = new Date("2027-01-15T15:00:00Z");
const MAY = new Date("2027-05-01T15:00:00Z");

async function main() {
  console.log("1. The horizon follows the clock");
  check("late November is about 0.73 years", near(offseasonYears(NOV), 0.733), offseasonYears(NOV).toFixed(3));
  check("mid January is about 0.59 years", near(offseasonYears(JAN), 0.594), offseasonYears(JAN).toFixed(3));
  check("early May is about 0.30 years", near(offseasonYears(MAY), 0.30), offseasonYears(MAY).toFixed(3));
  check("after August 20 it rolls to next August", near(offseasonYears(new Date("2027-08-21T00:00:00Z")), 1, 0.01), offseasonYears(new Date("2027-08-21T00:00:00Z")).toFixed(3));
  check("redraft carries no decay at any date", decayYearsFor("this_season", JAN) === 0 && decayYearsFor("this_season", NOV) === 0);
  check("dynasty horizon is the clock", decayYearsFor("next_season", JAN) === offseasonYears(JAN));

  console.log("2. Registry");
  const v1 = PREDICTION_TYPES.find((p) => p.id === "offseason_value_decay@v1");
  const v2 = PREDICTION_TYPES.find((p) => p.id === "offseason_value_decay@v2");
  check("v1 is retired", v1?.status === "retired");
  check("v2 is a registered hypothesis", v2?.status === "hypothesis");
  check("v2's theory names the August 20 horizon", /August 20/.test(v2?.theory ?? ""));

  console.log("3. The real-league snapshot (izzydabomb): January prints a smaller drop than November");
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const base = { username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null };
  const at = async (now: Date) => {
    const first = await loadLeagueScout({ ...base, now });
    const out = new Map<string, Map<string, number>>();
    if (!first.ok) return out;
    for (const l of first.leagues) {
      const r = await loadLeagueScout({ ...base, now, leagueId: l.leagueId });
      if (r.ok && r.scout?.offseason) out.set(r.scout.leagueName, new Map(r.scout.offseason.sells.map((s) => [s.name, s.lost])));
    }
    return out;
  };
  const nov = await at(NOV);
  const jan = await at(JAN);
  const may = await at(MAY);
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  check("at least one league shows an Age watch in November", nov.size > 0, String(nov.size));
  let compared = 0;
  for (const [league, novSells] of nov) {
    const janSells = jan.get(league) ?? new Map<string, number>();
    const maySells = may.get(league) ?? new Map<string, number>();
    for (const [name, lost] of janSells) {
      const before = novSells.get(name);
      // A January sell is always a November sell: a smaller drop cannot newly clear the bar.
      check(`${league}: ${name} was on the November card`, before != null);
      if (before == null) continue;
      compared++;
      check(`${league}: ${name} drop smaller in January (${lost.toFixed(2)} vs ${before.toFixed(2)})`, lost < before);
      const m = maySells.get(name);
      if (m != null) check(`${league}: ${name} drop smaller in May than January`, m < lost);
    }
    // Same roster, same values: only the horizon moved, so the total drop shrinks.
    // A league with no veteran over the card's bar in November has nothing to compare.
    const novTotal = [...novSells.values()].reduce((a, b) => a + b, 0);
    const janTotal = [...janSells.values()].reduce((a, b) => a + b, 0);
    if (novTotal > 0) {
      check(`${league}: January total under November total`, janTotal < novTotal, `${janTotal.toFixed(1)} vs ${novTotal.toFixed(1)}`);
    }
  }
  check("compared at least one veteran on both dates", compared > 0, String(compared));

  // 4. One clock through the brief (stats steward on #921): at a fixed now, the keep-or-sell verdict's decay is
  //    the Age watch's own read for the same player. Before, the composer fell back to the real clock, so a brief
  //    built at a fixed now could print two dates' drops.
  console.log("\n4. Brief at a fixed now: the verdict's decay is the Age watch's");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { offseasonDrops } = await import("../src/lib/email/trade-desk/eliminated");
  const { MIN_CARD_VALUE_KEPT } = await import("../src/lib/email/trade-desk/model");
  let cards = 0;
  const lostAt = new Map<string, number>();
  for (const now of [NOV, JAN]) {
    console.log = () => {};
    const { leagues } = await buildBriefLeagues({ username: "izzydabomb", season: base.season, nflWeek: 11, seasonType: "regular", logTag: "eval:decay-horizon", now });
    console.log = quiet.log;
    for (const l of leagues) {
      for (const c of l.verdict?.candidates ?? []) {
        const p = c.player;
        const drops = offseasonDrops({ kind: l.kind, playerIds: [p.player_id], valueOf: () => p.value, playerOf: () => ({ name: p.name, position: p.position, age: p.age }), now });
        if (Math.round(c.decay.value_lost) < MIN_CARD_VALUE_KEPT) continue;
        cards++;
        check(`${l.leagueName.trim()} ${now.toISOString().slice(0, 10)}: ${p.name} verdict drop equals the Age watch's`, drops.length === 1 && near(drops[0].lost, c.decay.value_lost, 1e-9), `${c.decay.value_lost} vs ${drops[0]?.lost}`);
        const key = `${l.leagueId}:${p.player_id}`;
        if (now === NOV) lostAt.set(key, c.decay.value_lost);
        else if (lostAt.has(key)) check(`${l.leagueName.trim()}: ${p.name} verdict drop smaller on the January brief`, c.decay.value_lost < lostAt.get(key)!);
      }
    }
  }
  check("the brief carried at least one sell card to compare", cards > 0, String(cards));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
