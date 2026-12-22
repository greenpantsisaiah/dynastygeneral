/**
 * Stats steward, fantasy playoffs: score one played round of title-path games
 * and log the next round before it is played.
 *
 *   npx tsx scripts/stats-steward-playoff-games.ts --after <capture.json> \
 *     [--before <capture.json> --before-weeks <sleeper-weeks.json>] \
 *     [--out docs/team/ledger/predictions]
 *
 * Offline: every input is a real-league capture (cloud sessions cannot reach
 * Sleeper). `--before` was taken before the round, `--after` once it is final.
 *
 * 1. Diagnostic score: matchup_win_odds@v2 (bracket sim) and, when the weeks
 *    file has that week's projections, @v3 (lineups as set), both recomputed
 *    from the `--before` capture, against who advanced. The inputs predate the
 *    games, but the rows were not logged before kickoff, so they never count
 *    toward a success bar.
 * 2. Log: title_odds@v3 for every roster and matchup_win_odds@v2 for every
 *    title-path game of the first unplayed week. Frozen by commit.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadPlayoffOdds } from "@/lib/strategy/verdict/playoff-odds";
import { bracketSeeds } from "@/lib/strategy/verdict/bracket-sim";
import { fillBracketFromScores } from "@/lib/strategy/verdict/live-bracket";
import { lastCompletedWeek } from "@/lib/strategy/verdict/weeks";
import { playoffSettings } from "@/lib/strategy/verdict/load";
import { lineupGameRead } from "@/lib/strategy/verdict/lineup-game";
import { roundWeek, titlePathMatches } from "@/lib/sleeper/playoff-status";
import { fetchWeekProjections } from "@/lib/players/recent-production";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import type { RealLeagueEntry, RealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

const argv = process.argv.slice(2);
const opt = (k: string) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] ?? "" : "";
};
if (!opt("--after")) throw new Error("--after <capture.json> is required");

const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as RealLeagueSnapshot;
const weekOf = (s: RealLeagueSnapshot) => Number((s.nfl_state as { week: number }).week);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const clamp = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const brier = (p: number, o: number) => (p - o) ** 2;
const logloss = (p: number, o: number) => -(o * Math.log(clamp(p)) + (1 - o) * Math.log(1 - clamp(p)));
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function bootCI(diffs: number[], B = 4000): [number, number] {
  const u = rng(7);
  const means = Array.from({ length: B }, () => mean(diffs.map(() => diffs[Math.floor(u() * diffs.length)]))).sort((a, b) => a - b);
  return [r4(means[Math.floor(0.05 * B)]), r4(means[Math.floor(0.95 * B)])];
}

/** The league's bracket as of the capture, played rounds settled from the scores (#1029). */
function bracketAt(L: RealLeagueEntry, snap: RealLeagueSnapshot) {
  const league = L.league as unknown as SleeperLeague;
  const { playoffWeekStart } = playoffSettings(league);
  const roundType = Number(L.league.settings?.playoff_round_type ?? 0);
  const matchupsByWeek = L.matchups as unknown as Record<number, SleeperMatchup[]>;
  const resultsWeek = lastCompletedWeek({ nflWeek: weekOf(snap), matchupsByWeek, now: new Date(snap.captured_at) });
  const raw = (L.winners_bracket ?? []) as unknown as SleeperBracketEntry[];
  const { winners, open } = fillBracketFromScores({ winners: raw, matchupsByWeek, resultsWeek, playoffWeekStart, roundType, seeds: bracketSeeds(L.rosters as never) });
  return { league, winners, open, path: titlePathMatches(raw), week: resultsWeek + 1, playoffWeekStart, roundType, matchupsByWeek };
}

/** Every title-path game of the first unplayed week, with both teams set, read from one capture. */
async function gamesAt(snap: RealLeagueSnapshot, withLineups: boolean) {
  const players = new Map(Object.entries(snap.players)) as unknown as Map<string, SleeperPlayer>;
  const out = [];
  for (const L of snap.leagues) {
    const b = bracketAt(L, snap);
    if (b.open.length) console.log(`${L.league.name.trim()}: matches with no result from the scores: ${b.open.join(", ")}`);
    for (const e of b.winners) {
      if (e.w != null || e.t1 == null || e.t2 == null || !b.path.has(e.m as number)) continue;
      if (roundWeek(e.r as number, b.playoffWeekStart, b.roundType) !== b.week) continue;
      const po = await loadPlayoffOdds({ league: b.league, rosters: L.rosters as never, firstUnplayedWeek: b.week, track: e.t1, matchupsByWeek: b.matchupsByWeek, playersMap: players, winners: b.winners });
      if (!po.ok || !po.game) {
        console.log(`${L.league.name.trim()} match ${e.m}: declined (${po.ok ? "no game" : po.reason})`);
        continue;
      }
      let v3: number | null = null;
      // Best ball sets no lineup, so there is no lineup read to score.
      if (withLineups && L.league.settings?.best_ball !== 1) {
        const proj = await fetchWeekProjections(String((snap.nfl_state as { season: string }).season), b.week, L.league.scoring_settings as never);
        const side = (id: number) => {
          const starters = (b.matchupsByWeek[b.week]?.find((r) => r.roster_id === id)?.starters ?? []) as string[];
          const r = L.rosters.find((x) => x.roster_id === id) as { players?: string[]; reserve?: string[] | null; taxi?: string[] | null };
          const off = new Set([...starters, ...(r.reserve ?? []), ...(r.taxi ?? [])]);
          return { starters, bench: (r.players ?? []).filter((p) => !off.has(p)) };
        };
        const [mine, theirs] = [side(e.t1), side(e.t2)];
        if (proj.size && mine.starters.length && theirs.starters.length)
          v3 = lineupGameRead({
            mine,
            theirs,
            projectionOf: (id) => proj.get(id) ?? null,
            positionOf: (id) => (players.get(id) ? playerPosition(players.get(id)!) : /^[A-Z]{2,3}$/.test(id) ? "DST" : null),
            nameOf: (id) => id,
            weeklySd: po.model.weekly_sd,
          }).win_pct;
      }
      out.push({ league_id: L.league.league_id, league: L.league.name.trim(), week: b.week, match: e.m as number, t1: e.t1, t2: e.t2, v2: po.game.win_pct, v3 });
    }
  }
  return out;
}

async function score(before: RealLeagueSnapshot, after: RealLeagueSnapshot) {
  const games = await gamesAt(before, !!before.sleeper_weeks_file);
  const rows = games.flatMap((g) => {
    const L = after.leagues.find((x) => x.league.league_id === g.league_id);
    const w = L && bracketAt(L, after).winners.find((e) => e.m === g.match)?.w;
    return w == null ? [] : [{ ...g, o: w === g.t1 ? 1 : 0 }];
  });
  console.log(`== Week ${games[0]?.week} title-path games, read from the ${before.captured_at} capture: ${rows.length} of ${games.length} resolved ==`);
  for (const r of rows) console.log(`  ${r.league} m${r.match}: v2 ${r4(r.v2)}${r.v3 != null ? `, v3 ${r4(r.v3)}` : ""}, outcome ${r.o}`);
  const report = (name: string, set: typeof rows, p: (r: (typeof rows)[number]) => number) => {
    if (!set.length) return;
    const fav = set.map((r) => (p(r) >= 0.5 ? { p: p(r), o: r.o } : { p: 1 - p(r), o: 1 - r.o }));
    console.log(JSON.stringify({ type: name, n: set.length, brier: r4(mean(set.map((r) => brier(p(r), r.o)))), coin: 0.25, log_loss: r4(mean(set.map((r) => logloss(p(r), r.o)))), minus_coin_90ci: bootCI(set.map((r) => brier(p(r), r.o) - 0.25)), favorites_won: `${fav.filter((f) => f.o === 1).length} of ${fav.length}`, favorite_mean_p: r4(mean(fav.map((f) => f.p))) }));
  };
  report("matchup_win_odds@v2", rows, (r) => r.v2);
  const both = rows.filter((r) => r.v3 != null);
  report("matchup_win_odds@v2 on the @v3 games", both, (r) => r.v2);
  report("matchup_win_odds@v3", both, (r) => r.v3!);
  if (both.length) {
    console.log(JSON.stringify({ v3_minus_v2_brier: r4(mean(both.map((r) => brier(r.v3!, r.o) - brier(r.v2, r.o)))), ci90: bootCI(both.map((r) => brier(r.v3!, r.o) - brier(r.v2, r.o))), differ_by_10_points: both.filter((r) => Math.abs(r.v3! - r.v2) >= 0.1).length }));
  }
}

async function log(snap: RealLeagueSnapshot, outDir: string) {
  const loggedAt = new Date().toISOString().slice(0, 10);
  const players = new Map(Object.entries(snap.players)) as unknown as Map<string, SleeperPlayer>;
  const rows = ["logged_at,as_of_snapshot,prediction_type,league_id,league_name,roster_id,opponent_id,first_unplayed_week,prediction,baseline,baseline_rule,alive,sims"];
  console.log(`\n== Log from the ${snap.captured_at} capture ==`);
  for (const L of snap.leagues) {
    const b = bracketAt(L, snap);
    const name = L.league.name.trim();
    const po = await loadPlayoffOdds({ league: b.league, rosters: L.rosters as never, firstUnplayedWeek: b.week, matchupsByWeek: b.matchupsByWeek, playersMap: players, winners: b.winners });
    if (!po.ok) {
      console.log(`${name}: declined (${po.reason})`);
      continue;
    }
    const odds = Object.values(po.odds);
    const alive = odds.filter((o) => o.alive).length;
    for (const o of odds) rows.push(`${loggedAt},${snap.captured_at},title_odds@v3,${L.league.league_id},"${name}",${o.roster_id},,${b.week},${o.title_pct.toFixed(4)},${(o.alive ? 1 / alive : 0).toFixed(4)},uniform_over_alive,${o.alive ? 1 : 0},${po.sims}`);
    const top = [...odds].sort((x, y) => y.title_pct - x.title_pct)[0];
    console.log(`${name}: week ${b.week}, ${alive} alive, sum ${odds.reduce((s, o) => s + o.title_pct, 0).toFixed(3)}, favorite roster ${top.roster_id} at ${(top.title_pct * 100).toFixed(1)}%`);
  }
  for (const g of await gamesAt(snap, false)) rows.push(`${loggedAt},${snap.captured_at},matchup_win_odds@v2,${g.league_id},"${g.league}",${g.t1},${g.t2},${g.week},${g.v2.toFixed(4)},0.5000,coin_flip,1,5000`);
  const games = rows.filter((r) => r.includes("matchup_win_odds@v2")).length;
  console.log(`${rows.length - 1} rows (${rows.length - 1 - games} title_odds@v3, ${games} matchup_win_odds@v2)`);
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    const file = join(outDir, `${loggedAt}-${snap.user.username}-playoffs.csv`);
    writeFileSync(file, rows.join("\n") + "\n");
    console.log(`-> ${file}`);
  }
}

async function main() {
  const after = read(opt("--after"));
  if (opt("--before")) {
    const before = { ...read(opt("--before")), ...(opt("--before-weeks") ? { sleeper_weeks_file: opt("--before-weeks") } : {}) };
    const restore = installSnapshotFetch(before, { sleeperWeeks: true });
    try {
      await score(before, after);
    } finally {
      restore();
    }
  }
  await log(after, opt("--out"));
}
main().catch((e) => {
  console.error("[stats-steward-playoff-games]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
