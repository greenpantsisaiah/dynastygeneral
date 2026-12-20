/**
 * Start/sit compares a projection and a season rate on ONE scale: Sleeper's
 * lines are scored with the league's own scoring_settings (leagueStatPoints),
 * not a default points field (Isaiah, 777., 2026-12-20: Cam Ward vs Anthony
 * Richardson. Ward's season rate is 777.'s matchup points, which pay 0.2 a
 * carry, first downs and long-play bonuses; Richardson, just added, was
 * compared on Sleeper's default-scored 17.66 alone).
 *
 * Real-league snapshot (izzydabomb, 777.). The captured projections carry
 * points fields only, so the week-15 QB lines below are injected stat lines
 * that score exactly Sleeper's captured default numbers (17.66 and 18.27).
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-scored-projections.test.ts
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { leagueStatPoints, pointsField } from "../src/lib/players/league-scoring";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DEFAULT = { pass_yd: 0.04, pass_td: 4, pass_int: -1, rush_yd: 0.1, rush_td: 6, rec: 1, rec_yd: 0.1, rec_td: 6, fum_lost: -2 };
const RICHARDSON = "9229", WARD = "12522";
const lines: Record<string, Record<string, number>> = {
  [RICHARDSON]: { pass_att: 31, pass_cmp: 18, pass_yd: 205, pass_td: 1.3, pass_int: 0.9, rush_att: 8, rush_yd: 42, rush_td: 0.16, rush_fd: 2.4 },
  [WARD]: { pass_att: 33, pass_cmp: 22, pass_yd: 245, pass_td: 1.7, pass_int: 0.5, rush_att: 3.5, rush_yd: 14, rush_td: 0.128, rush_fd: 0.8 },
};
const round = (x: number) => Math.round(x * 100) / 100;

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const league = (snap.leagues as unknown as Array<{ league: { name: string; league_id: string; scoring_settings: Record<string, number> } }>).find((l) => l.league.name === "777.")!;
  const scoring = league.league.scoring_settings;
  const weeks = JSON.parse(readFileSync(join(__dirname, "fixtures/real-leagues/sleeper-weeks-2026.json"), "utf8"));
  const projOf = (id: string) => (weeks.projections["15"] as Array<{ player_id: string; stats: Record<string, number> }>).find((e) => e.player_id === id)!.stats;

  console.log("777.'s scoring is not Sleeper's default");
  check("777. pays per carry and per rushing first down", scoring.rush_att === 0.2 && scoring.rush_fd === 0.1, JSON.stringify({ rush_att: scoring.rush_att, rush_fd: scoring.rush_fd }));
  // The two scales on real data: Ward's 777. matchup points vs Sleeper's default points, same weeks.
  const matchups = (snap.leagues as unknown as Array<{ league: { name: string }; matchups: Record<string, Array<{ players_points?: Record<string, number> }>> }>).find((l) => l.league.name === "777.")!.matchups;
  const gaps: number[] = [];
  for (const w of [11, 12, 13, 14]) {
    const league777 = matchups[String(w)].map((r) => r.players_points?.[WARD]).find((p) => p != null);
    const def = (weeks.stats[String(w)] as Array<{ player_id: string; stats: Record<string, number> }>).find((e) => e.player_id === WARD)?.stats.pts_ppr;
    if (league777 != null && def != null) gaps.push(league777 - def);
  }
  const meanGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  check("Ward scores more in 777. than in Sleeper's default (weeks 11-14)", gaps.length === 4 && meanGap > 2, `mean +${meanGap.toFixed(1)} a game`);

  console.log("leagueStatPoints");
  for (const [id, st] of Object.entries(lines)) {
    check(`the injected line for ${id} scores Sleeper's captured default projection`, Math.abs((leagueStatPoints(st, DEFAULT) ?? 0) - projOf(id)[pointsField(1)]) < 0.02, `${leagueStatPoints(st, DEFAULT)} vs ${projOf(id)[pointsField(1)]}`);
  }
  const ar777 = leagueStatPoints(lines[RICHARDSON], scoring)!;
  check("777. scoring pays Richardson's carries, net of its -2 interceptions (above his default 17.66)", ar777 > 17.66 + 0.5, String(ar777));
  check("a line with points only falls back to the reception field (the captured fixture replays unchanged)", leagueStatPoints({ pts_ppr: 18.27, pts_std: 17 }, scoring) === 18.27);
  check("a bare reception number is the old read", leagueStatPoints({ pts_half_ppr: 9, rec: 4, rec_yd: 50 }, 0.5) === 9);
  check("a kicker line is scored from Sleeper's points field", leagueStatPoints({ fga: 2, fgm: 2, pts_ppr: 8, rec: 0 }, scoring) === 8);
  check("a position-only bonus is not applied without the position", leagueStatPoints({ rec: 5, rec_yd: 50 }, { rec: 1, rec_yd: 0.1, bonus_rec_te: 0.5 }) === 10);

  console.log("end to end: 777. week 15 lineup, the engine's QB comparison");
  const dir = mkdtempSync(join(tmpdir(), "league-scored-"));
  for (const id of [RICHARDSON, WARD]) {
    const e = (weeks.projections["15"] as Array<{ player_id: string; stats: Record<string, number> }>).find((x) => x.player_id === id)!;
    e.stats = { ...e.stats, ...lines[id] };
  }
  const weeksFile = join(dir, "sleeper-weeks-2026.json");
  writeFileSync(weeksFile, JSON.stringify(weeks));
  installSnapshotFetch({ ...snap, sleeper_weeks_file: weeksFile }, { sleeperWeeks: true });
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { expectedPts, shrinkPpg } = await import("../src/lib/email/game-day/lineup");
  const schedule = parseNflSchedule(readFileSync(join(__dirname, "fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 15);
  const res = await loadLineupPanel({ username: "izzydabomb", season: "2026", week: 15, now: new Date("2026-12-20T14:40:00Z"), schedule, logTag: "league-scored-projections" });
  if ("error" in res) throw new Error(res.error);
  const l = res.panel.leagues.find((x) => x.leagueName === "777.")!;
  const ar = l.benchAtSend?.find((b) => b.id === RICHARDSON);
  check("Richardson's expected points are his 777.-scored projection", ar?.exp != null && Math.abs(ar.exp - ar777) < 0.01, `${ar?.exp} vs ${ar777}`);
  const ward777 = leagueStatPoints(lines[WARD], scoring)!;
  const wardRate = shrinkPpg("QB", ar!.vs!.starterGames!, ar!.vs!.starterPpg!)!;
  const wardExp = expectedPts({ ppg: wardRate, proj: ward777 })!;
  check("Ward's side blends his 777.-scored projection with his 777. season rate", ar?.vs?.starterExp != null && Math.abs(ar.vs.starterExp - wardExp) < 0.1, `${ar?.vs?.starterExp} vs ${round(wardExp)}`);
  const before = 0.75 * 18.27 + 0.25 * wardRate.shrunk - 17.66;
  const after = (ar?.vs?.starterExp ?? 0) - (ar?.exp ?? 0);
  check("the scale gap no longer inflates Ward's edge", after < before - 0.5, `gap ${before.toFixed(2)} before, ${after.toFixed(2)} after`);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
