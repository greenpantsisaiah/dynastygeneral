/**
 * Captures Sleeper's weekly stats and projections next to the real-league
 * snapshot, trimmed to the scored fields, so offline renders replay the same
 * numbers production reads (fetchWeekPoints, fetchWeekProjections). Before
 * this, snapshot replay served [] for api.sleeper.com, so no render could
 * show a projection-based start/sit call (design-qa on #468).
 *
 * Writes evals/fixtures/real-leagues/sleeper-weeks-<season>.json:
 *   { captured_at, season, stats: { [week]: Entry[] }, projections: { [week]: Entry[] } }
 * Entry = { player_id, stats: { pts_ppr?, pts_half_ppr?, pts_std?, gp?, ...CAPTURED_STAT_KEYS } }; stats entries with no points dropped,
 * projections kept down to 0 (a 0 projection is information).
 *
 * Runs on GitHub's runners (capture-snapshot.yml and capture-sleeper-weeks.yml); the cloud container cannot reach Sleeper.
 * Usage: npx tsx scripts/capture-sleeper-weeks.ts --season 2026 --stats 9-13 --projections 13-14
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CAPTURED_STAT_KEYS } from "../src/lib/players/league-scoring";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const range = (s: string) => {
  const [a, b] = s.split("-").map(Number);
  return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
};
// Points fields plus the offensive stat keys leagues score, so replay scores lines with each league's own
// scoring_settings (leagueStatPoints) the way production does.
const FIELDS = ["pts_ppr", "pts_half_ppr", "pts_std", "gp", ...CAPTURED_STAT_KEYS] as const;

async function week(kind: "stats" | "projections", season: string, w: number) {
  for (let a = 0; a < 4; a++) {
    const r = await fetch(`https://api.sleeper.com/${kind}/nfl/${season}/${w}?season_type=regular`, { headers: { accept: "application/json" } }).catch((e) => {
      console.error("[capture-sleeper-weeks]", kind, w, e instanceof Error ? e.message : e);
      return null;
    });
    if (r?.ok) {
      const raw = (await r.json()) as Array<{ player_id?: string; stats?: Record<string, unknown> }>;
      const out: Array<{ player_id: string; stats: Record<string, number> }> = [];
      for (const e of raw) {
        if (!e.player_id || !e.stats) continue;
        const st: Record<string, number> = {};
        for (const f of FIELDS) if (typeof e.stats[f] === "number") st[f] = e.stats[f] as number;
        // Stats: a week with no points is no information. Projections: a 0 is Sleeper saying he will not
        // score (production reads it as 0), so it is kept; only entries with no scored field drop.
        if (kind === "stats" ? !st.pts_ppr && !st.pts_half_ppr && !st.pts_std : st.pts_ppr == null && st.pts_half_ppr == null && st.pts_std == null) continue;
        out.push({ player_id: e.player_id, stats: st });
      }
      out.sort((x, y) => x.player_id.localeCompare(y.player_id));
      return out;
    }
    console.error("[capture-sleeper-weeks]", kind, w, r?.status);
    await new Promise((s) => setTimeout(s, 1000 * 2 ** a));
  }
  throw new Error(`[capture-sleeper-weeks] ${kind} week ${w} unavailable`);
}

async function main() {
  const season = arg("season", "2026");
  const out = { captured_at: new Date().toISOString(), season, stats: {} as Record<string, unknown>, projections: {} as Record<string, unknown> };
  for (const w of range(arg("stats", "9-13"))) out.stats[w] = await week("stats", season, w);
  for (const w of range(arg("projections", "13-14"))) out.projections[w] = await week("projections", season, w);
  const path = join(process.cwd(), "evals/fixtures/real-leagues", `sleeper-weeks-${season}.json`);
  writeFileSync(path, JSON.stringify(out) + "\n");
  for (const k of ["stats", "projections"] as const) for (const [w, v] of Object.entries(out[k])) console.log(k, w, (v as unknown[]).length);
}

main().catch((e) => {
  console.error("[capture-sleeper-weeks]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
