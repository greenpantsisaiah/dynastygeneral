/**
 * Stats steward weekly diagnostics on the committed real-league snapshot.
 * Read-only, no network, no writes outside --out.
 *
 *   npx tsx scripts/stats-steward-weekly.ts [--user izzydabomb] [--out docs/team/ledger/predictions]
 *
 * 1. Walk-forward head-to-head check of the season simulator's weekly model
 *    (the engine under playoff_odds@v2 / title_odds@v2). For every finished
 *    week k >= 4, fit scoreModel on weeks < k only, predict P(A beats B) for
 *    each week-k game, score against the result. Baselines: coin flip and
 *    Log5 on smoothed win% to date. Diagnostic only; not a registered type.
 * 2. Players-map sensitivity: the same league simulated with a players map
 *    of current rosters only vs every player in the snapshot. Any gap means
 *    the odds depend on how a surface built its map (reproducibility fault).
 * 3. Paper ledger: playoff_odds@v2 and title_odds@v2 for every roster as of
 *    the snapshot, with each registered baseline, written as CSV so the rows
 *    are frozen by commit until the prediction_log migration (PR #92) lands.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { buildSimInputFromSleeper } from "@/lib/strategy/verdict/from-sleeper";
import { scoreModel, simulateSeason } from "@/lib/strategy/verdict/season-sim";

type Row = { roster_id: number; matchup_id: number | null; points?: number; players?: string[]; starters?: string[] };

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const user = opt("--user", "izzydabomb");
const outDir = opt("--out", "");

const snap = loadRealLeagueSnapshot(user, { allowStale: true });
const allPlayers = new Map(Object.entries(snap.players)) as unknown as Map<string, never>;

function phi(x: number): number {
  // Abramowitz-Stegun 7.1.26 via erf.
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-((x / Math.SQRT2) ** 2));
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
const clamp = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const brier = (p: number, o: number) => (p - o) ** 2;
const logloss = (p: number, o: number) => -(o * Math.log(clamp(p)) + (1 - o) * Math.log(1 - clamp(p)));

function pairs(rows: Row[]): Array<[Row, Row]> {
  const by = new Map<number, Row[]>();
  for (const r of rows) {
    if (r.matchup_id == null) continue;
    by.set(r.matchup_id, [...(by.get(r.matchup_id) ?? []), r]);
  }
  return [...by.values()].filter((g) => g.length === 2).map((g) => [g[0], g[1]]);
}

function finished(rows: Row[] | undefined): boolean {
  return !!rows && rows.length > 0 && rows.filter((r) => (r.points ?? 0) > 0).length >= rows.length - 1;
}

// Seeded bootstrap over games.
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
function bootCI(diffs: number[], q = [0.05, 0.95], B = 4000): [number, number] {
  const u = rng(7);
  const means: number[] = [];
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let i = 0; i < diffs.length; i++) s += diffs[Math.floor(u() * diffs.length)];
    means.push(s / diffs.length);
  }
  means.sort((x, y) => x - y);
  return [means[Math.floor(q[0] * B)], means[Math.floor(q[1] * B)]];
}

// ---------- 1. Walk-forward head-to-head ----------
type Pred = { league: string; week: number; p_model: number; p_log5: number; o: number; ch: Record<string, number> };
// Challenger grid: shrink pseudo-games S, and a predictive sd that adds each
// team mean's own sampling error (sd^2 / (games + S)) to the weekly sd.
const CHALLENGERS: Array<{ key: string; S: number; predictive: boolean }> = [];
for (const S of [3, 6, 10, 15, 25]) for (const predictive of [false, true]) CHALLENGERS.push({ key: `S${S}${predictive ? "+pred" : ""}`, S, predictive });
const preds: Pred[] = [];
const leagueMeta: Array<{ name: string; lastFinished: number; teams: number; median: boolean }> = [];

for (const L of snap.leagues) {
  const s = L.league.settings ?? {};
  const pws = Number(s.playoff_week_start ?? 15);
  const median = Number(s.league_average_match ?? 0) === 1;
  const mbw = L.matchups as unknown as Record<number, Row[]>;
  const rosterIds = L.rosters.map((r) => Number(r.roster_id));
  let lastFinished = 0;
  for (let w = 1; w < pws; w++) if (finished(mbw[w])) lastFinished = w;
  leagueMeta.push({ name: L.league.name.trim(), lastFinished, teams: rosterIds.length, median });
  for (let k = 4; k <= lastFinished; k++) {
    const input = buildSimInputFromSleeper({
      rosterIds,
      matchupsByWeek: mbw as never,
      firstUnplayedWeek: k,
      playoffWeekStart: pws,
      playoffTeams: Number(s.playoff_teams ?? 6),
      medianGame: median,
    });
    const m = scoreModel(input);
    const rec = new Map(input.teams.map((t) => [t.roster_id, t]));
    const wpct = (id: number) => {
      const t = rec.get(id)!;
      return (t.wins + 0.5 * t.ties + 1) / (t.wins + t.losses + t.ties + 2);
    };
    for (const [a, b] of pairs(mbw[k])) {
      const pa = a.points ?? 0;
      const pb = b.points ?? 0;
      if (pa === pb) continue;
      const p = phi((m.means[a.roster_id] - m.means[b.roster_id]) / (m.weekly_sd * Math.SQRT2));
      const wa = wpct(a.roster_id);
      const wb = wpct(b.roster_id);
      const log5 = (wa - wa * wb) / (wa + wb - 2 * wa * wb);
      const ch: Record<string, number> = {};
      const raw = (id: number) => {
        const pts = input.scored[id] ?? [];
        return { n: pts.length, mean: pts.length ? pts.reduce((x, y) => x + y, 0) / pts.length : m.league_mean };
      };
      const ra = raw(a.roster_id);
      const rb = raw(b.roster_id);
      for (const c of CHALLENGERS) {
        const ma = (ra.n * ra.mean + c.S * m.league_mean) / (ra.n + c.S);
        const mb = (rb.n * rb.mean + c.S * m.league_mean) / (rb.n + c.S);
        const v = 2 * m.weekly_sd ** 2 + (c.predictive ? m.weekly_sd ** 2 * (1 / (ra.n + c.S) + 1 / (rb.n + c.S)) : 0);
        ch[c.key] = phi((ma - mb) / Math.sqrt(v));
      }
      preds.push({ league: L.league.name.trim(), week: k, p_model: p, p_log5: log5, o: pa > pb ? 1 : 0, ch });
    }
  }
}

const n = preds.length;
const avg = (f: (p: Pred) => number) => preds.reduce((s, p) => s + f(p), 0) / n;
const bModel = avg((p) => brier(p.p_model, p.o));
const bCoin = 0.25;
const bLog5 = avg((p) => brier(p.p_log5, p.o));
const lModel = avg((p) => logloss(p.p_model, p.o));
const lLog5 = avg((p) => logloss(p.p_log5, p.o));
const ciCoin = bootCI(preds.map((p) => brier(p.p_model, p.o) - 0.25));
const ciLog5 = bootCI(preds.map((p) => brier(p.p_model, p.o) - brier(p.p_log5, p.o)));

// Calibration on the favorite's side (fold p<0.5 onto 1-p).
const bins = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0001];
const cal = bins.slice(0, -1).map((lo, i) => {
  const inBin = preds
    .map((p) => (p.p_model >= 0.5 ? { p: p.p_model, o: p.o } : { p: 1 - p.p_model, o: 1 - p.o }))
    .filter((x) => x.p >= lo && x.p < bins[i + 1]);
  const k = inBin.length;
  return {
    bin: `${Math.round(lo * 100)}-${Math.round(Math.min(1, bins[i + 1]) * 100)}%`,
    n: k,
    predicted: k ? inBin.reduce((s, x) => s + x.p, 0) / k : null,
    observed: k ? inBin.reduce((s, x) => s + x.o, 0) / k : null,
  };
});

console.log("== 1. Walk-forward head-to-head (weeks 4..last finished) ==");
console.log(JSON.stringify({ leagues: leagueMeta, games: n }, null, 1));
console.log(
  JSON.stringify(
    {
      brier: { model: +bModel.toFixed(4), coin: bCoin, log5: +bLog5.toFixed(4) },
      log_loss: { model: +lModel.toFixed(4), coin: +Math.log(2).toFixed(4), log5: +lLog5.toFixed(4) },
      brier_diff_vs_coin_90ci: ciCoin.map((x) => +x.toFixed(4)),
      brier_diff_vs_log5_90ci: ciLog5.map((x) => +x.toFixed(4)),
      calibration_favorite_side: cal.map((c) => ({ ...c, predicted: c.predicted && +c.predicted.toFixed(3), observed: c.observed && +c.observed.toFixed(3) })),
    },
    null,
    1,
  ),
);

// Challengers: pick on weeks 4-8 (train), report on weeks 9+ (holdout).
const train = preds.filter((p) => p.week <= 8);
const hold = preds.filter((p) => p.week >= 9);
const mb = (set: Pred[], f: (p: Pred) => number) => set.reduce((x, p) => x + brier(f(p), p.o), 0) / set.length;
const table = CHALLENGERS.map((c) => ({ key: c.key, train: +mb(train, (p) => p.ch[c.key]).toFixed(4), holdout: +mb(hold, (p) => p.ch[c.key]).toFixed(4) }));
const best = [...table].sort((x, y) => x.train - y.train)[0];
const holdDiff = bootCI(hold.map((p) => brier(p.ch[best.key], p.o) - brier(p.p_model, p.o)));
console.log("\n== 1b. Challengers (Brier; lower is better). Train weeks 4-8 n=" + train.length + ", holdout weeks 9+ n=" + hold.length + " ==");
console.log(JSON.stringify({ production_S3: { train: +mb(train, (p) => p.p_model).toFixed(4), holdout: +mb(hold, (p) => p.p_model).toFixed(4) }, coin: 0.25, table, picked_on_train: best.key, holdout_diff_vs_production_90ci: holdDiff.map((x) => +x.toFixed(4)) }, null, 1));

// 1c. Per-week Brier (is one week carrying the season number?) and a
// temperature challenger: p' = 0.5 + k (p - 0.5), k picked on weeks 4-8,
// reported on weeks 9+. k < 1 means the production model is overconfident.
const weeks = [...new Set(preds.map((p) => p.week))].sort((a, b) => a - b);
const perWeek = weeks.map((w) => {
  const set = preds.filter((p) => p.week === w);
  return { week: w, n: set.length, brier: +mb(set, (p) => p.p_model).toFixed(4) };
});
const temper = (p: number, k: number) => 0.5 + k * (p - 0.5);
const ks = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
const kTable = ks.map((k) => ({ k, train: +mb(train, (p) => temper(p.p_model, k)).toFixed(4), holdout: +mb(hold, (p) => temper(p.p_model, k)).toFixed(4) }));
const kBest = [...kTable].sort((x, y) => x.train - y.train)[0].k;
const kDiff = bootCI(hold.map((p) => brier(temper(p.p_model, kBest), p.o) - brier(p.p_model, p.o)));
console.log("\n== 1c. Per-week Brier and temperature challenger ==");
console.log(JSON.stringify({ per_week: perWeek, temperature: kTable, picked_on_train: kBest, holdout_diff_vs_production_90ci: kDiff.map((x) => +x.toFixed(4)) }, null, 1));

// ---------- 2 and 3. Players-map sensitivity + paper ledger ----------
console.log("\n== 2. Players-map sensitivity (as of snapshot) ==");
const ledger: string[] = [
  "logged_at,as_of_snapshot,prediction_type,league_id,league_name,roster_id,first_unplayed_week,prediction,baseline,baseline_rule,seed,sims",
];
const loggedAt = new Date().toISOString().slice(0, 10);
const asOf = snap.captured_at;
let maxGap = 0;
for (const L of snap.leagues) {
  const s = L.league.settings ?? {};
  const pws = Number(s.playoff_week_start ?? 15);
  const pt = Number(s.playoff_teams ?? 6);
  const median = Number(s.league_average_match ?? 0) === 1;
  const mbw = L.matchups as unknown as Record<number, Row[]>;
  const rosterIds = L.rosters.map((r) => Number(r.roster_id));
  const meta = leagueMeta.find((x) => x.name === L.league.name.trim())!;
  const fuw = meta.lastFinished + 1;
  const rosterOnly = new Map<string, never>();
  for (const r of L.rosters) for (const id of (r.players as string[] | null) ?? []) if (allPlayers.has(id)) rosterOnly.set(id, allPlayers.get(id)!);
  const base = { rosterIds, matchupsByWeek: mbw as never, firstUnplayedWeek: fuw, playoffWeekStart: pws, playoffTeams: pt, medianGame: median };
  const seed = 20261201;
  const full = simulateSeason(buildSimInputFromSleeper({ ...base, players: allPlayers }), { seed });
  const part = simulateSeason(buildSimInputFromSleeper({ ...base, players: rosterOnly }), { seed });
  if (!full.ok || !part.ok) {
    console.log(L.league.name, "sim declined");
    continue;
  }
  let gap = 0;
  let who = rosterIds[0];
  for (const id of rosterIds) {
    const d = Math.abs(full.odds[id].playoff_pct - part.odds[id].playoff_pct) + Math.abs(full.odds[id].title_pct - part.odds[id].title_pct);
    if (d > gap) {
      gap = d;
      who = id;
    }
  }
  maxGap = Math.max(maxGap, gap);
  console.log(
    `${L.league.name.trim()}: max |playoff|+|title| gap ${(gap * 100).toFixed(1)} pts (roster ${who}: playoff ${(part.odds[who].playoff_pct * 100).toFixed(1)} -> ${(full.odds[who].playoff_pct * 100).toFixed(1)}, title ${(part.odds[who].title_pct * 100).toFixed(1)} -> ${(full.odds[who].title_pct * 100).toFixed(1)})`,
  );

  // Baselines (registry): standings-proportional playoff seat; uniform title over current seats.
  const input = buildSimInputFromSleeper(base);
  const order = [...input.teams].sort((a, b) => b.wins + 0.5 * b.ties - (a.wins + 0.5 * a.ties) || b.points_for - a.points_for);
  const seated = new Set(order.slice(0, pt).map((t) => t.roster_id));
  for (const id of rosterIds) {
    const o = full.odds[id];
    const common = `${loggedAt},${asOf},`;
    const tail = `,${seed},${full.sims}`;
    ledger.push(`${common}playoff_odds@v2,${L.league.league_id},"${L.league.name.trim()}",${id},${fuw},${o.playoff_pct.toFixed(4)},${seated.has(id) ? 1 : 0},standings_seat${tail}`);
    ledger.push(`${common}title_odds@v2,${L.league.league_id},"${L.league.name.trim()}",${id},${fuw},${o.title_pct.toFixed(4)},${(seated.has(id) ? 1 / pt : 0).toFixed(4)},uniform_over_seats${tail}`);
  }
}
console.log(`max gap across leagues: ${(maxGap * 100).toFixed(1)} pts`);

if (outDir) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${loggedAt}-${user}.csv`);
  writeFileSync(file, ledger.join("\n") + "\n");
  console.log(`\n== 3. Paper ledger: ${ledger.length - 1} rows -> ${file}`);
}
