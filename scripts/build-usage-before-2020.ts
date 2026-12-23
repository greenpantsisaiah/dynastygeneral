/**
 * Writes src/lib/players/usage-before-2020.json: each player's carries and
 * targets in the regular seasons before 2020, by Sleeper player_id. Those
 * seasons are finished, so the file does not go stale. `getCareerUsage` adds
 * it to Sleeper's 2020-on season stats, so "career carries" is a career.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/build-usage-before-2020.ts
 *
 * Source: nflverse-data releases (CC-BY-4.0). Covers everyone on an NFL
 * roster in 2020 or later.
 */
import { writeFileSync } from "node:fs";
import { fetchCsv } from "../src/lib/signals/nflverse";

const RELEASES = "https://github.com/nflverse/nflverse-data/releases/download";
const OUT = "src/lib/players/usage-before-2020.json";
const FIRST_SLEEPER_SEASON = 2020;
const LAST_ROSTER = Number(process.argv[2] ?? 2026);

async function main() {
  const years = Array.from({ length: LAST_ROSTER - FIRST_SLEEPER_SEASON + 1 }, (_, i) => FIRST_SLEEPER_SEASON + i);
  const [stats, ...rosters] = await Promise.all([
    fetchCsv(`${RELEASES}/player_stats/player_stats_season.csv`),
    ...years.map((y) => fetchCsv(`${RELEASES}/rosters/roster_${y}.csv`)),
  ]);
  const sleeperId = new Map<string, string>();
  for (const r of rosters.flat()) if (r.gsis_id && r.sleeper_id) sleeperId.set(r.gsis_id, r.sleeper_id);

  const usage = new Map<string, [number, number]>();
  for (const r of stats) {
    if (r.season_type !== "REG" || Number(r.season) >= FIRST_SLEEPER_SEASON) continue;
    const id = sleeperId.get(r.player_id);
    if (!id) continue;
    const [carries, targets] = usage.get(id) ?? [0, 0];
    usage.set(id, [carries + (Number(r.carries) || 0), targets + (Number(r.targets) || 0)]);
  }
  const rows = [...usage].filter(([, [c, t]]) => c + t > 0).sort(([a], [b]) => Number(a) - Number(b));
  writeFileSync(OUT, `{\n${rows.map(([id, u]) => `  "${id}": [${u.join(", ")}]`).join(",\n")}\n}\n`);
  console.log(`${rows.length} players written to ${OUT}`);
}

main().catch((err) => {
  console.error("[usage-before-2020]", err);
  process.exit(1);
});
