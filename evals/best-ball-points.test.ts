/**
 * Best-ball week scores (src/lib/sleeper/best-ball-points.ts).
 *
 * Until Sleeper settles a best-ball week, a matchup row's `points` is the set
 * lineup, not the best lineup the league scores on. On Dec 8, 2026 the
 * Tuesday brief's input read one roster at 6.0 points (best lineup 49.94).
 * These checks hold the ingest fix:
 *   1. on Sleeper's own settled weeks the solver reproduces Sleeper's points;
 *   2. on the unsettled week every row is lifted to its best lineup;
 *   3. fetchSeasonMatchups applies it, so every surface reads the same score.
 *
 *   npx tsx --tsconfig tsconfig.json evals/best-ball-points.test.ts
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bestBallWeekPoints } from "../src/lib/sleeper/best-ball-points";
import type { SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

interface Fixture {
  roster_positions: string[];
  week12: SleeperMatchup[];
  week13: SleeperMatchup[];
  players: Record<string, Pick<SleeperPlayer, "position" | "fantasy_positions">>;
}

async function main() {
  const fx = JSON.parse(readFileSync(join(__dirname, "fixtures/best-ball/week13-unsettled.json"), "utf8")) as Fixture;
  const players = new Map(Object.entries(fx.players)) as unknown as Map<string, SleeperPlayer>;

  console.log("settled week: the solver matches Sleeper");
  const w12 = bestBallWeekPoints({ rows: fx.week12, rosterPositions: fx.roster_positions, players });
  const moved12 = w12.filter((r, i) => Math.abs((r.points ?? 0) - (fx.week12[i].points ?? 0)) > 0.05);
  check("week 12 (settled) is unchanged on every row", moved12.length === 0, moved12.map((r) => `roster ${r.roster_id}`).join(", "));

  console.log("unsettled week: every row scores its best lineup");
  const w13 = bestBallWeekPoints({ rows: fx.week13, rosterPositions: fx.roster_positions, players });
  const r7 = w13.find((r) => r.roster_id === 7);
  check("roster 7 reads its best lineup, not the set 6.0", r7 != null && Math.abs((r7.points ?? 0) - 49.94) < 0.05, String(r7?.points));
  check("no row goes down", w13.every((r, i) => (r.points ?? 0) >= (fx.week13[i].points ?? 0) - 1e-9));
  check("input rows are not mutated", fx.week13.find((r) => r.roster_id === 7)?.points === 6);

  console.log("ingest: fetchSeasonMatchups applies it to best-ball leagues only");
  const { fetchSeasonMatchups } = await import("../src/lib/strategy/verdict/load");
  const original = globalThis.fetch;
  const rowsByWeek: Record<string, SleeperMatchup[]> = { "12": fx.week12, "13": fx.week13 };
  const playersBlob = Object.fromEntries(Object.entries(fx.players).map(([id, p]) => [id, { player_id: id, ...p }]));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    const m = url.match(/\/matchups\/(\d+)$/);
    if (m) return new Response(JSON.stringify(rowsByWeek[m[1]] ?? []), { status: 200 });
    if (url.includes("/players/nfl")) return new Response(JSON.stringify(playersBlob), { status: 200 });
    return new Response("[]", { status: 200 });
  }) as typeof fetch;
  try {
    const league = { league_id: "bb", name: "bb", roster_positions: fx.roster_positions, settings: { best_ball: 1, playoff_week_start: 15 } };
    const bb = await fetchSeasonMatchups(league as never, null);
    check("best-ball league: week 13 roster 7 at its best lineup", Math.abs((bb[13]?.find((r) => r.roster_id === 7)?.points ?? 0) - 49.94) < 0.05, String(bb[13]?.find((r) => r.roster_id === 7)?.points));
    const plain = await fetchSeasonMatchups({ ...league, settings: { playoff_week_start: 15 } } as never, null);
    check("set-lineup league: points left as Sleeper reports", plain[13]?.find((r) => r.roster_id === 7)?.points === 6);
  } finally {
    globalThis.fetch = original;
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
