/**
 * Stats steward, fantasy playoffs: score the regular-season paper ledger and
 * log the bracket title odds before the bracket is played.
 *
 *   npx tsx scripts/stats-steward-bracket.ts --snapshot <file.json> \
 *     [--ledger docs/team/ledger/predictions/2026-12-01-izzydabomb.csv] \
 *     [--out docs/team/ledger/predictions] [--user izzydabomb]
 *
 * Read-only, no network (cloud sessions cannot reach Sleeper), no writes
 * outside --out. The snapshot is a real-league capture (schema of
 * evals/fixtures/real-leagues) taken after the regular season ends and
 * before the first playoff game, so its winners_bracket is posted.
 *
 * 1. Resolve playoff_odds@v2 rows from the paper ledger: outcome 1 if the
 *    roster is seeded into the winners bracket. Brier and log loss vs the
 *    ledger's own baseline (standings seat) and the base rate, paired
 *    bootstrap 90% CI, reliability bins. Diagnostic until the registry's
 *    provisional bar (200 team-seasons, 20 leagues) can be met.
 * 2. Log title_odds@v3 for every roster from loadPlayoffOdds (the one
 *    loader every surface reads), with the registered baseline (uniform over
 *    teams alive in the bracket). Rows are frozen by commit until the
 *    prediction_log table exists.
 */

import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadPlayoffOdds } from "@/lib/strategy/verdict/playoff-odds";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import type { RealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const snapFile = opt("--snapshot", "");
const ledgerFile = opt("--ledger", "");
const outDir = opt("--out", "");
const user = opt("--user", "izzydabomb");
if (!snapFile) throw new Error("--snapshot <file> is required");

const snap = JSON.parse(readFileSync(snapFile, "utf8")) as RealLeagueSnapshot;
const players = new Map(Object.entries(snap.players)) as unknown as Map<string, SleeperPlayer>;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
function bootCI(diffs: number[], B = 4000): [number, number] {
  const r = rng(7);
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let t = 0;
    for (let i = 0; i < diffs.length; i++) t += diffs[Math.floor(r() * diffs.length)];
    means.push(t / diffs.length);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(0.05 * B)], means[Math.floor(0.95 * B)]];
}
const clamp = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const brier = (p: number, o: number) => (p - o) ** 2;
const logloss = (p: number, o: number) => -(o * Math.log(clamp(p)) + (1 - o) * Math.log(1 - clamp(p)));
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

function bracketRosters(wb: Array<Record<string, unknown>> | undefined): Set<number> {
  const s = new Set<number>();
  for (const g of wb ?? []) for (const k of ["t1", "t2"]) if (typeof g[k] === "number") s.add(g[k] as number);
  return s;
}

// ---- 1. Resolve playoff_odds@v2 ----
if (ledgerFile) {
  const lines = readFileSync(ledgerFile, "utf8").trim().split("\n");
  const head = lines[0].split(",");
  const col = (n: string) => head.indexOf(n);
  const byLeague = new Map(snap.leagues.map((L) => [L.league.league_id, L]));
  type Res = { p: number; seat: number; base: number; o: number; league: string };
  const res: Res[] = [];
  for (const line of lines.slice(1)) {
    const f = line.match(/("[^"]*"|[^,]+)/g) ?? [];
    if (f[col("prediction_type")] !== "playoff_odds@v2") continue;
    const L = byLeague.get(f[col("league_id")]);
    if (!L || !L.winners_bracket?.length) continue;
    const s = L.league.settings ?? {};
    const pt = Number(s.playoff_teams ?? 6);
    res.push({
      p: Number(f[col("prediction")]),
      seat: Number(f[col("baseline")]),
      base: pt / L.rosters.length,
      o: bracketRosters(L.winners_bracket).has(Number(f[col("roster_id")])) ? 1 : 0,
      league: L.league.name.trim(),
    });
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  console.log("== 1. playoff_odds@v2 resolved from the paper ledger ==");
  console.log(
    JSON.stringify(
      {
        rows: res.length,
        leagues: new Set(res.map((r) => r.league)).size,
        brier: { model: r4(mean(res.map((r) => brier(r.p, r.o)))), standings_seat: r4(mean(res.map((r) => brier(r.seat, r.o)))), base_rate: r4(mean(res.map((r) => brier(r.base, r.o)))) },
        log_loss: { model: r4(mean(res.map((r) => logloss(r.p, r.o)))), base_rate: r4(mean(res.map((r) => logloss(r.base, r.o)))) },
        brier_diff_vs_seat_90ci: bootCI(res.map((r) => brier(r.p, r.o) - brier(r.seat, r.o))).map(r4),
        brier_diff_vs_base_90ci: bootCI(res.map((r) => brier(r.p, r.o) - brier(r.base, r.o))).map(r4),
        reliability: [
          [0, 0.1],
          [0.1, 0.4],
          [0.4, 0.6],
          [0.6, 0.9],
          [0.9, 1.01],
        ].map(([lo, hi]) => {
          const b = res.filter((r) => r.p >= lo && r.p < hi);
          return { bin: `${lo}-${hi}`, n: b.length, predicted: b.length ? r4(mean(b.map((r) => r.p))) : null, observed: b.length ? r4(mean(b.map((r) => r.o))) : null };
        }),
        biggest_misses: [...res].sort((a, b) => Math.abs(b.p - b.o) - Math.abs(a.p - a.o)).slice(0, 5),
      },
      null,
      1,
    ),
  );
}

// ---- 2. Log title_odds@v3 ----
async function main() {
  const loggedAt = new Date().toISOString().slice(0, 10);
  const rows = ["logged_at,as_of_snapshot,prediction_type,league_id,league_name,roster_id,first_unplayed_week,prediction,baseline,baseline_rule,alive,sims"];
  console.log("\n== 2. title_odds@v3 from the posted bracket ==");
  for (const L of snap.leagues) {
    const s = L.league.settings ?? {};
    const pws = Number(s.playoff_week_start ?? 15);
    const name = L.league.name.trim();
    if (!L.winners_bracket?.length) {
      console.log(`${name}: no bracket posted, skipped`);
      continue;
    }
    const mbw = L.matchups as unknown as Record<number, SleeperMatchup[]>;
    const po = await loadPlayoffOdds({
      league: L.league as unknown as SleeperLeague,
      rosters: L.rosters as never,
      firstUnplayedWeek: pws,
      matchupsByWeek: mbw,
      playersMap: players,
      winners: L.winners_bracket as unknown as SleeperBracketEntry[],
    });
    if (!po.ok) {
      console.log(`${name}: declined (${po.reason})`);
      continue;
    }
    const alive = Object.values(po.odds).filter((o) => o.alive);
    let sum = 0;
    for (const o of Object.values(po.odds)) {
      sum += o.title_pct;
      const base = o.alive ? 1 / alive.length : 0;
      rows.push(`${loggedAt},${snap.captured_at},title_odds@v3,${L.league.league_id},"${name}",${o.roster_id},${pws},${o.title_pct.toFixed(4)},${base.toFixed(4)},uniform_over_alive,${o.alive ? 1 : 0},${po.sims}`);
    }
    const top = [...alive].sort((a, b) => b.title_pct - a.title_pct)[0];
    console.log(`${name}: ${alive.length} alive, sum ${sum.toFixed(3)}, favorite roster ${top.roster_id} at ${(top.title_pct * 100).toFixed(1)}%`);
  }
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    const file = join(outDir, `${loggedAt}-${user}-bracket.csv`);
    writeFileSync(file, rows.join("\n") + "\n");
    console.log(`\n${rows.length - 1} rows -> ${file}`);
  }
}
main().catch((e) => {
  console.error("[stats-steward-bracket]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
