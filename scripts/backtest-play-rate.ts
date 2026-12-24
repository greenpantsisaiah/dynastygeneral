/**
 * How often a tagged player plays, split by his last practice of the week (#1130).
 * Source for PLAY_RATE_MISSED_PRACTICE in src/lib/email/game-day/lineup.ts.
 *
 * Every QB, RB, WR and TE on the NFL injury report in a regular-season week his team played
 * (nflverse injuries), joined to that week's snap counts. "Played" = at least one offensive or
 * special-teams snap. The report carries one row per player per week with his last practice, and
 * only rows with a final game status are counted, so the live read must wait for that status too.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/backtest-play-rate.ts [firstSeason] [lastSeason]
 */
import { fetchCsv, SKILL } from "@/lib/signals/nflverse";

const BASE = "https://github.com/nflverse/nflverse-data/releases/download";

async function main() {
  const first = Number(process.argv[2] ?? 2017), last = Number(process.argv[3] ?? 2026);
  const pfr = new Map((await fetchCsv(`${BASE}/players/players.csv`)).filter((r) => r.pfr_id).map((r) => [r.gsis_id, r.pfr_id]));
  const cells = new Map<string, { played: number; n: number }>();
  const add = (key: string, played: boolean) => {
    const c = cells.get(key) ?? { played: 0, n: 0 };
    c.n++;
    if (played) c.played++;
    cells.set(key, c);
  };
  for (let season = first; season <= last; season++) {
    const snaps = new Map<string, number>();
    const teamWeeks = new Set<string>();
    for (const r of await fetchCsv(`${BASE}/snap_counts/snap_counts_${season}.csv`)) {
      if (r.game_type !== "REG") continue;
      snaps.set(`${r.pfr_player_id}:${r.week}`, Number(r.offense_snaps || 0) + Number(r.st_snaps || 0));
      teamWeeks.add(`${r.team}:${r.week}`);
    }
    for (const r of await fetchCsv(`${BASE}/injuries/injuries_${season}.csv`)) {
      if (r.game_type !== "REG" || !SKILL.has(r.position) || !teamWeeks.has(`${r.team}:${r.week}`)) continue;
      if (r.report_status !== "Questionable" && r.report_status !== "Doubtful") continue;
      const id = pfr.get(r.gsis_id);
      if (!id) continue;
      const practice = (r.practice_status ?? "").trim().split(" ")[0] || "none";
      const played = (snaps.get(`${id}:${r.week}`) ?? 0) > 0;
      add(`${r.report_status} | ${practice}`, played);
      if (r.report_status === "Questionable" && practice === "Did") add(`Questionable | Did | ${season}`, played);
    }
  }
  for (const [key, c] of [...cells].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`${key.padEnd(32)} ${c.played}/${c.n} ${((100 * c.played) / c.n).toFixed(1)}%`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
