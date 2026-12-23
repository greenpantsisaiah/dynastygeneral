/**
 * Writes the nflverse facts behind every inflection-card comparator to
 * evals/fixtures/inflection/comparator-facts.json, so CI can check each
 * number in `src/lib/engine/inflection/comparators.ts` offline (#1114).
 *
 *   npx tsx --tsconfig tsconfig.json scripts/build-comparator-facts.ts
 *
 * Run it after adding or editing a comparator row. Source: nflverse-data
 * releases (CC-BY-4.0). Season totals are regular season. `games` counts the
 * games he took a snap in (snap_counts, 2012 on); player_stats' own `games`
 * column counts only games with a stat, which is how "3 games" shipped for a
 * receiver who played 8.
 */
import { writeFileSync } from "node:fs";
import { ALL_SOURCED_COMPARATORS } from "../src/lib/engine/inflection/comparators";
import { fetchCsv } from "../src/lib/signals/nflverse";
import { comparatorSeasons, playerKey, type ComparatorFacts } from "../evals/lib/comparator-facts";

const RELEASES = "https://github.com/nflverse/nflverse-data/releases/download";
const OUT = "evals/fixtures/inflection/comparator-facts.json";

async function main() {
  const wanted = new Map<string, { player: string; season: number }>();
  for (const c of ALL_SOURCED_COMPARATORS) {
    for (const season of comparatorSeasons(c)) wanted.set(playerKey(c.player, season), { player: c.player, season });
  }
  const snapYears = [...new Set([...wanted.values()].map((w) => w.season))].filter((y) => y >= 2012);
  const [stats, picks, ...snapFiles] = await Promise.all([
    fetchCsv(`${RELEASES}/player_stats/player_stats_season.csv`),
    fetchCsv(`${RELEASES}/draft_picks/draft_picks.csv`),
    ...snapYears.map((y) => fetchCsv(`${RELEASES}/snap_counts/snap_counts_${y}.csv`)),
  ]);

  const regular = stats.filter((r) => r.season_type === "REG");
  const rushingLeader = new Map<string, number>();
  const statRows = new Map<string, Record<string, string>[]>();
  for (const r of regular) {
    rushingLeader.set(r.season, Math.max(rushingLeader.get(r.season) ?? 0, Number(r.rushing_yards) || 0));
    const key = playerKey(r.player_display_name, Number(r.season));
    if (wanted.has(key)) statRows.set(key, [...(statRows.get(key) ?? []), r]);
  }
  const games = new Map<string, number>();
  snapFiles.forEach((rows, i) => {
    for (const r of rows) {
      if (r.game_type !== "REG") continue;
      const key = playerKey(r.player, snapYears[i]);
      if (wanted.has(key)) games.set(key, (games.get(key) ?? 0) + 1);
    }
  });
  const pickOf = new Map(picks.map((r) => [playerKey(r.pfr_player_name, Number(r.season)), Number(r.pick)]));

  const facts: ComparatorFacts = {};
  for (const [key, w] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    const rows = statRows.get(key) ?? [];
    if (rows.length > 1) throw new Error(`${w.player} ${w.season}: ${rows.length} players share this name in nflverse`);
    const n = (col: string) => Number(rows[0]?.[col]) || 0;
    facts[key] = {
      position: rows[0]?.position ?? null,
      pick: pickOf.get(key) ?? null,
      games: games.get(key) ?? (w.season >= 2012 ? 0 : null),
      completions: n("completions"),
      attempts: n("attempts"),
      passing_yards: n("passing_yards"),
      passing_tds: n("passing_tds"),
      interceptions: n("interceptions"),
      carries: n("carries"),
      rushing_yards: n("rushing_yards"),
      rushing_tds: n("rushing_tds"),
      receptions: n("receptions"),
      receiving_yards: n("receiving_yards"),
      receiving_tds: n("receiving_tds"),
      led_rushing: n("rushing_yards") > 0 && n("rushing_yards") === rushingLeader.get(String(w.season)),
    };
  }
  writeFileSync(OUT, `${JSON.stringify(facts, null, 1)}\n`);
  console.log(`${Object.keys(facts).length} player seasons written to ${OUT}`);
}

main().catch((err) => {
  console.error("[comparator-facts]", err);
  process.exit(1);
});
