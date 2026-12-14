/**
 * Rookie / inflection cards on the committed real-league snapshot
 * (issue #650: WR comparators on every position and preseason odds in week
 * 14; issue #253: "Day 3" on picks 53 to 100).
 *
 * Runs the production builder (`buildInflectionsFromSnapshot`) and the real
 * `InflectionPanel` over every league's rosters in the snapshot, at a
 * week-14 clock with season stats aggregated from the captured Sleeper
 * weeks, and at a preseason clock. The NFL overall pick is not in the
 * snapshot (it lives in player_signals), so rookies are given deterministic
 * picks across 33 to 100, the range that was mislabelled.
 *
 *   npx tsx --tsconfig tsconfig.json evals/inflection-real-league.test.tsx
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  listRealLeagueSnapshots,
  loadRealLeagueSnapshot,
} from "./fixtures/real-leagues/load";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import { ROOKIE_SOURCED } from "../src/lib/engine/inflection/comparators";
import { InflectionPanel } from "../src/components/league/inflection-panel";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";
import type { PlayerSeasonStats } from "../src/lib/players/season-stats";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type WeekRow = { player_id: string; stats: Record<string, number | undefined> };
const weeks = JSON.parse(
  readFileSync(join(__dirname, "fixtures/real-leagues/sleeper-weeks-2026.json"), "utf8"),
) as { stats: Record<string, WeekRow[]> };

/** Season to date from the captured weeks (points and games only). */
function seasonStats(): Map<string, PlayerSeasonStats> {
  const out = new Map<string, PlayerSeasonStats>();
  for (const rows of Object.values(weeks.stats)) {
    for (const r of rows) {
      const cur = out.get(r.player_id) ?? {
        player_id: r.player_id,
        pts_ppr: 0, pts_half_ppr: 0, pts_std: 0, games_played: 0,
        carries: null, targets: null, receptions: null, rec_yards: null, rec_tds: null,
        air_yards: null, drops: null, rz_targets: null, off_snaps: null, team_off_snaps: null,
      } as PlayerSeasonStats;
      cur.pts_ppr = (cur.pts_ppr ?? 0) + (r.stats.pts_ppr ?? 0);
      cur.pts_half_ppr = (cur.pts_half_ppr ?? 0) + (r.stats.pts_half_ppr ?? 0);
      cur.pts_std = (cur.pts_std ?? 0) + (r.stats.pts_std ?? 0);
      cur.games_played = (cur.games_played ?? 0) + (r.stats.gp ?? 0);
      out.set(r.player_id, cur);
    }
  }
  return out;
}

const OTHER_POSITION_COMPS = (pos: string) =>
  new Set(
    Object.entries(ROOKIE_SOURCED)
      .filter(([p]) => p !== pos)
      .flatMap(([, rows]) => (rows ?? []).map((c) => c.player)),
  );

async function run() {
  const names = listRealLeagueSnapshots();
  check("a real-league snapshot is committed", names.length > 0);
  const stats = seasonStats();
  let rookieCards = 0;
  let positionsSeen = new Set<string>();
  let day2Cards = 0;

  for (const name of names) {
    const snap = loadRealLeagueSnapshot(name);
    const playersMap = new Map<string, SleeperPlayer>(
      Object.entries(snap.players).map(([id, p]) => [id, p as unknown as SleeperPlayer]),
    );
    const week14 = { seasonType: "regular", week: 14 };
    for (const entry of snap.leagues) {
      const label = String(entry.league.name).trim();
      const me = entry.rosters.find((r) => r.owner_id === snap.user.user_id);
      if (!me) continue;
      const rec = Number((entry.league as { scoring_settings?: { rec?: number } }).scoring_settings?.rec ?? 0);
      const lsnap = {
        season: "2026",
        scoring: [rec >= 1 ? "PPR" : rec >= 0.4 ? "half-PPR" : "standard"],
        rosters: entry.rosters.map((r) => ({
          is_me: r.owner_id === snap.user.user_id,
          player_ids: (r.players as string[]) ?? [],
        })),
      } as unknown as LeagueSnapshot;

      const picks = new Map<string, number>();
      let i = 0;
      for (const id of (me.players as string[]) ?? []) {
        if (playersMap.get(id)?.years_exp === 0) picks.set(id, 33 + ((i++ * 7) % 68));
      }
      const common = {
        snap: lsnap,
        playersMap,
        playerSignalsMap: new Map(),
        teamSignalsMap: new Map(),
        playerHealthMap: new Map(),
        draftPickByPlayerId: picks,
      };
      const inSeason = await buildInflectionsFromSnapshot({
        ...common,
        currentSeasonStats: stats,
        seasonClock: week14,
      });
      const rookies = inSeason.filter((c) => c.resolutions.some((r) => r.window === "rookie_debut"));
      const html = renderToStaticMarkup(<InflectionPanel items={rookies} />);

      for (const ctx of rookies) {
        const res = ctx.resolutions.find((r) => r.window === "rookie_debut")!;
        rookieCards++;
        positionsSeen.add(ctx.position);
        const own = new Set((ROOKIE_SOURCED[ctx.position] ?? []).map((c) => c.player));
        const foreign = OTHER_POSITION_COMPS(ctx.position);
        check(
          `${label}: ${ctx.player_name} (${ctx.position}) comparators are all ${ctx.position}`,
          res.comparators.every((c) => own.has(c.player) && !foreign.has(c.player)),
          res.comparators.map((c) => c.player).join(", "),
        );
        check(
          `${label}: ${ctx.player_name} leads with the earned line in week 14`,
          res.in_season_read != null && res.in_season_read.line.length > 0,
          res.in_season_read?.line,
        );
        const dc = res.signals.find((s) => s.name === "Draft capital");
        const pick = picks.get(ctx.player_id)!;
        if (pick > 50 && pick <= 100) day2Cards++;
        check(
          `${label}: ${ctx.player_name} pick ${pick} label matches its day`,
          dc != null && !(pick <= 100 && /Day 3/.test(dc.observation ?? "")),
          dc?.observation ?? "none",
        );
      }
      check(`${label}: week-14 rookie cards print no preseason odds bar`, !/Model leans|% Year-1 breakout<|% Slow start/.test(html.replace(/<details.*?<\/details>/gs, "")));
      check(`${label}: no "no data yet" or "queued for" on a rookie card`, !/no data yet|queued for|V1 PROTOTYPE|[a-z]+_[a-z_]+rate/i.test(html.replace(/<details.*?<\/details>/gs, "")));
      check(`${label}: no Justin Jefferson comparator on a non-WR card`, rookies.every((c) => c.position === "WR" || !/Justin Jefferson/.test(JSON.stringify(c.resolutions))));

      // Preseason: the odds are the read, as before.
      const pre = await buildInflectionsFromSnapshot({
        ...common,
        currentSeasonStats: new Map(),
        seasonClock: { seasonType: "pre", week: 1 },
      });
      check(
        `${label}: preseason rookie cards keep the odds`,
        pre.every((c) => c.resolutions.every((r) => r.window !== "rookie_debut" || r.in_season_read == null)),
      );
    }
  }

  check("the snapshot has rookie cards", rookieCards > 0, String(rookieCards));
  check("QB, RB, WR and TE rookies are all covered", ["QB", "RB", "WR", "TE"].every((p) => positionsSeen.has(p)), [...positionsSeen].join(","));
  check("Day 2 picks were exercised", day2Cards > 0, String(day2Cards));
  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
