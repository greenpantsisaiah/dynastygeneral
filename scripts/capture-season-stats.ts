/**
 * Captures Sleeper's season stats next to the real-league snapshot, trimmed to
 * the fields `getSeasonStats` reads, so offline Coach prompts and renders build
 * the same aging and rookie cards production does: this season's rookie line,
 * last two seasons' workload, targets and snap share, the WR finish, and six
 * seasons of career mileage (getCareerUsage). Before this, snapshot replay
 * served [] for /stats/nfl/<season>, so every eval card read "data missing"
 * where production prints numbers (2026-12-15 Coach card check, #738 class).
 *
 * Writes evals/fixtures/real-leagues/seasons/season-stats.json:
 *   { captured_at, seasons: { [season]: Entry[] } }
 * Entry = { player_id, team, stats: { <getSeasonStats fields> } }; rows with no
 * points, games or snaps are dropped.
 *
 * Runs on GitHub's runners (capture-snapshot.yml); the cloud container cannot reach Sleeper.
 * Usage: npx tsx scripts/capture-season-stats.ts --season 2026 [--back 6]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};

/** The stats keys `statsEntrySchema` in src/lib/players/season-stats.ts reads. */
export const SEASON_FIELDS = [
  "pts_ppr", "pts_half_ppr", "pts_std", "gp", "gms_active", "rush_att", "rec_tgt", "rec", "rec_yd",
  "rec_td", "rec_air_yd", "rec_drop", "rec_rz_tgt", "off_snp", "tm_off_snp",
] as const;

async function season(s: string) {
  for (let a = 0; a < 4; a++) {
    const r = await fetch(`https://api.sleeper.com/stats/nfl/${s}?season_type=regular`, { headers: { accept: "application/json" } }).catch((e) => {
      console.error("[capture-season-stats]", s, e instanceof Error ? e.message : e);
      return null;
    });
    if (r?.ok) {
      const raw = (await r.json()) as Array<{ player_id?: string; team?: string | null; stats?: Record<string, unknown> }>;
      const out: Array<{ player_id: string; team: string | null; stats: Record<string, number> }> = [];
      for (const e of raw) {
        if (!e.player_id || !e.stats) continue;
        const st: Record<string, number> = {};
        for (const f of SEASON_FIELDS) if (typeof e.stats[f] === "number") st[f] = e.stats[f] as number;
        if (!st.pts_ppr && !st.pts_half_ppr && !st.gp && !st.off_snp) continue;
        out.push({ player_id: e.player_id, team: e.team ?? null, stats: st });
      }
      out.sort((x, y) => x.player_id.localeCompare(y.player_id));
      if (out.length === 0) throw new Error(`[capture-season-stats] ${s}: no rows`);
      return out;
    }
    console.error("[capture-season-stats]", s, r?.status);
    await new Promise((res) => setTimeout(res, 1000 * 2 ** a));
  }
  throw new Error(`[capture-season-stats] ${s} unavailable`);
}

async function main() {
  const through = Number(arg("season", "2026"));
  const back = Number(arg("back", "6"));
  const seasons: Record<string, unknown> = {};
  for (let s = through; s >= through - back; s--) {
    const rows = await season(String(s));
    seasons[String(s)] = rows;
    console.log(`[capture-season-stats] ${s}: ${rows.length} rows`);
  }
  const path = join(__dirname, "../evals/fixtures/real-leagues/seasons/season-stats.json");
  mkdirSync(dirname(path), { recursive: true });
  const body = Object.entries(seasons)
    .map(([s, rows]) => `    ${JSON.stringify(s)}: [\n${(rows as unknown[]).map((r) => `      ${JSON.stringify(r)}`).join(",\n")}\n    ]`)
    .join(",\n");
  writeFileSync(path, `{\n  "captured_at": ${JSON.stringify(new Date().toISOString())},\n  "seasons": {\n${body}\n  }\n}\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
