/**
 * Start/sit backtest: does Sleeper's weekly projection, alone or blended
 * with the season rate, pick the higher scorer more often than the season
 * rate the lineup engine uses today (shrinkPpg in email/game-day/lineup.ts)?
 *
 * Why (Isaiah, 2026-12-06, 12 Man.): the engine held Barkley on the bench
 * on season rate while Sleeper projected him above both FLEX options. Before
 * the swap math reads projections, this measures it on past weeks.
 *
 * Method, per season and week w (weeks 4 through 17):
 *   - actual = Sleeper stats for week w (PPR, half and standard reported).
 *   - season rate = shrinkPpg over the weeks before w he played (gp >= 1),
 *     the same prior and MIN_GAMES as the engine.
 *   - projection = Sleeper's projection for week w (pulled now; Sleeper
 *     serves the final pre-game projection for past weeks, so this is the
 *     number a user would have seen at kickoff, give or take late news).
 *   - universe: RB, WR, TE with MIN_GAMES before w and a projection of at
 *     least MIN_PROJ (a real start/sit candidate), and QB separately.
 *   - every pair inside a position group (FLEX = RB/WR/TE) whose two
 *     projections sit within PAIR_BAND points is one start/sit decision. A
 *     predictor is right when it ranks the higher actual scorer first.
 * Reported: accuracy and points gained per decision for season rate,
 * projection and blends; the same on "close calls" (season-rate z under
 * SWAP_Z, the calls the engine holds today) and on pairs where season rate
 * and projection disagree. 95% intervals by resampling weeks.
 *
 * Runs on GitHub's runners (workflow start-sit-backtest.yml); the cloud
 * container cannot reach Sleeper. Usage:
 *   npx tsx --tsconfig tsconfig.json scripts/backtest-start-sit.ts --seasons 2024,2025,2026 --out start-sit.json
 */
import { writeFileSync } from "node:fs";
import { shrinkPpg, swapZ, normCdf, MIN_GAMES, SWAP_Z, type PpgRead } from "@/lib/email/game-day/lineup";

type Field = "pts_ppr" | "pts_half_ppr" | "pts_std";
const FIELDS: Field[] = ["pts_ppr", "pts_half_ppr", "pts_std"];
const MIN_PROJ = 4;
const PAIR_BAND = 6;
const FIRST_WEEK = 4;
const LAST_WEEK = 17;
const BLENDS = [0, 0.25, 0.5, 0.75, 1];
const BOOT = 2000;

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const seasons = arg("seasons", "2024,2025,2026").split(",");
const outPath = arg("out", "start-sit.json");
const lastWeekArg = Number(arg("last-week", "0"));

type Row = { id: string; pts: Partial<Record<Field, number>>; gp: number; touches: number | null; team: string | null; opp: string | null };

async function getJson(url: string): Promise<unknown> {
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" } });
      if (r.ok) return await r.json();
      console.error("[backtest:fetch]", url, r.status);
    } catch (e) {
      console.error("[backtest:fetch]", url, e instanceof Error ? e.message : e);
    }
    await new Promise((s) => setTimeout(s, 1000 * 2 ** a));
  }
  return null;
}

async function week(kind: "stats" | "projections", season: string, w: number): Promise<Map<string, Row>> {
  const raw = await getJson(`https://api.sleeper.com/${kind}/nfl/${season}/${w}?season_type=regular`);
  const out = new Map<string, Row>();
  if (!Array.isArray(raw)) return out;
  for (const e of raw as Array<Record<string, unknown>>) {
    const id = typeof e.player_id === "string" ? e.player_id : null;
    const st = (e.stats ?? {}) as Record<string, unknown>;
    if (!id) continue;
    const pts: Partial<Record<Field, number>> = {};
    for (const f of FIELDS) if (typeof st[f] === "number") pts[f] = st[f] as number;
    const gp = typeof st.gp === "number" ? st.gp : typeof st.gms_active === "number" ? st.gms_active : typeof st.off_snp === "number" && st.off_snp > 0 ? 1 : 0;
    const ra = typeof st.rush_att === "number" ? st.rush_att : null;
    const tg = typeof st.rec_tgt === "number" ? st.rec_tgt : null;
    const touches = ra == null && tg == null ? null : (ra ?? 0) + (tg ?? 0);
    const team = typeof e.team === "string" ? e.team : null;
    const opp = typeof e.opponent === "string" ? e.opponent : null;
    out.set(id, { id, pts, gp, touches, team, opp });
  }
  return out;
}

/**
 * Slice 2 of #861 (OR39): two candidate terms the blend does not read.
 *   recent2: points per game over his last 2 games played before week w.
 *   jump: a role change by usage, carries + targets over his last 2 games at
 *     least USAGE_JUMP times his average over the games before them (the
 *     Allgeier case: 21 and 29 carries after Love went on IR). Historical depth
 *     charts are not in the feed, so usage stands in for roleOpenings.
 *   dvp: the opponent defense's points allowed a game to his position over the
 *     weeks before w, over the league mean for the position (1 = average).
 */
type Cand = { id: string; group: "FLEX" | "QB"; pos: string; actual: number; proj: number; rate: PpgRead; recent2: number | null; jump: boolean; dvp: number | null };
type Decision = { week: string; a: Cand; b: Cand; close: boolean };

function predict(c: Cand, w: number): number {
  return w * c.proj + (1 - w) * c.rate.shrunk;
}

function score(ds: Decision[], w: number): { n: number; right: number; gain: number } {
  let right = 0, gain = 0;
  for (const d of ds) {
    const pa = predict(d.a, w), pb = predict(d.b, w);
    const pick = pa >= pb ? d.a : d.b, other = pick === d.a ? d.b : d.a;
    if (d.a.actual === d.b.actual) { right += 0.5; continue; }
    if (pick.actual > other.actual) right++;
    gain += pick.actual - other.actual;
  }
  return { n: ds.length, right, gain };
}

function summarize(ds: Decision[], weeks: string[]) {
  // Per-week totals per blend, then a paired bootstrap over weeks on those totals (fast and exact).
  const per = new Map<string, Map<number, { n: number; right: number; gain: number }>>();
  const byWeek = new Map<string, Decision[]>();
  for (const d of ds) (byWeek.get(d.week) ?? byWeek.set(d.week, []).get(d.week)!).push(d);
  for (const [wk, list] of byWeek) {
    const m = new Map<number, { n: number; right: number; gain: number }>();
    for (const w of BLENDS) m.set(w, score(list, w));
    per.set(wk, m);
  }
  const res: Record<string, unknown> = { decisions: ds.length };
  const total = (keys: string[], w: number) => {
    let n = 0, right = 0, gain = 0;
    for (const k of keys) { const t = per.get(k)?.get(w); if (t) { n += t.n; right += t.right; gain += t.gain; } }
    return { n, right, gain };
  };
  for (const w of BLENDS) {
    const s = total(weeks, w);
    const diffs: number[] = [], gains: number[] = [];
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let b = 0; b < BOOT; b++) {
      const keys: string[] = [];
      for (let k = 0; k < weeks.length; k++) keys.push(weeks[Math.floor(rnd() * weeks.length)]);
      const x = total(keys, w), y = total(keys, 0);
      if (!x.n) continue;
      diffs.push((x.right - y.right) / x.n);
      gains.push((x.gain - y.gain) / x.n);
    }
    diffs.sort((p, q) => p - q); gains.sort((p, q) => p - q);
    const q = (a: number[], p: number) => (a.length ? Math.round(a[Math.floor(p * (a.length - 1))] * 1000) / 1000 : null);
    res[`w${w}`] = {
      accuracy: s.n ? Math.round((s.right / s.n) * 1000) / 1000 : null,
      pts_per_decision: s.n ? Math.round((s.gain / s.n) * 100) / 100 : null,
      vs_season_rate_accuracy_ci95: [q(diffs, 0.025), q(diffs, 0.975)],
      vs_season_rate_pts_ci95: [q(gains, 0.025), q(gains, 0.975)],
    };
  }
  return res;
}

const USAGE_JUMP = 1.5;
const USAGE_JUMP_MIN = 5;
const BASE_BLEND = 0.75; // the shipped blend (PROJ_BLEND)

type Allowed = { byWeek: Array<Map<string, Map<string, Partial<Record<Field, number>>>>>; coverage: { rows: number; with_opponent: number } };
/** Points each defense allowed to each position, per week (keyed by the defense's team). */
function buildAllowed(stats: Map<string, Row>[], posOf: (id: string) => string | null): Allowed {
  const byWeek: Allowed["byWeek"] = [];
  let rows = 0, withOpp = 0;
  for (let k = 1; k < stats.length; k++) {
    const m = new Map<string, Map<string, Partial<Record<Field, number>>>>();
    for (const r of stats[k]?.values() ?? []) {
      if (r.gp < 1) continue;
      const pos = posOf(r.id);
      if (!pos || !["QB", "RB", "WR", "TE"].includes(pos)) continue;
      rows++;
      if (!r.opp) continue;
      withOpp++;
      const d = m.get(r.opp) ?? m.set(r.opp, new Map()).get(r.opp)!;
      const t = d.get(pos) ?? d.set(pos, {}).get(pos)!;
      for (const f of FIELDS) if (r.pts[f] != null) t[f] = (t[f] ?? 0) + r.pts[f]!;
    }
    byWeek[k] = m;
  }
  return { byWeek, coverage: { rows, with_opponent: withOpp } };
}
/** Opponent's points allowed a game to `pos` over weeks before w, over the league mean (needs 3 games). */
function dvpRatio(a: Allowed, w: number, opp: string, pos: string, field: Field): number | null {
  let mine = 0, mineGames = 0, all = 0, allGames = 0;
  for (let k = 1; k < w; k++) {
    const m = a.byWeek[k];
    if (!m) continue;
    for (const [def, d] of m) {
      const v = d.get(pos)?.[field];
      if (v == null) continue;
      all += v; allGames++;
      if (def === opp) { mine += v; mineGames++; }
    }
  }
  if (mineGames < 3 || !allGames || !all) return null;
  return (mine / mineGames) / (all / allGames);
}

type Term = { name: string; predict: (c: Cand) => number; touches: (d: Decision) => boolean };
const base = (c: Cand) => predict(c, BASE_BLEND);
const TERMS: Term[] = [
  { name: "base (0.75 blend, shipped)", predict: base, touches: () => true },
  ...[0.1, 0.2, 0.3].map((b) => ({ name: `recency b=${b}`, predict: (c: Cand) => base(c) + (c.recent2 == null ? 0 : b * (c.recent2 - c.rate.shrunk)), touches: (d: Decision) => d.a.recent2 != null || d.b.recent2 != null })),
  ...[0.25, 0.5, 0.75].map((b) => ({ name: `usage jump b=${b}`, predict: (c: Cand) => base(c) + (c.jump && c.recent2 != null ? b * (c.recent2 - c.rate.shrunk) : 0), touches: (d: Decision) => d.a.jump || d.b.jump })),
  ...[0.25, 0.5, 1].map((b) => ({ name: `defense vs position b=${b}`, predict: (c: Cand) => base(c) * (c.dvp == null ? 1 : 1 + b * (c.dvp - 1)), touches: (d: Decision) => d.a.dvp != null || d.b.dvp != null })),
];

function scoreWith(ds: Decision[], f: (c: Cand) => number) {
  let right = 0, gain = 0;
  for (const d of ds) {
    if (d.a.actual === d.b.actual) { right += 0.5; continue; }
    const pa = f(d.a), pb = f(d.b);
    const pick = pa >= pb ? d.a : d.b, other = pick === d.a ? d.b : d.a;
    if (pick.actual > other.actual) right++;
    gain += pick.actual - other.actual;
  }
  return { n: ds.length, right, gain };
}

/**
 * Each candidate term against the shipped blend, paired by week (the same
 * resampling as summarize). A term earns a number in expectedPts only if its
 * accuracy lift over the base has a 95% interval excluding zero (#861).
 * Reported on all FLEX pairs and on the pairs the term actually moves.
 */
function termTable(ds: Decision[]) {
  const weeks = [...new Set(ds.map((d) => d.week))];
  const byWeek = new Map<string, Decision[]>();
  for (const d of ds) (byWeek.get(d.week) ?? byWeek.set(d.week, []).get(d.week)!).push(d);
  const out: Array<Record<string, unknown>> = [];
  for (const t of TERMS.slice(1)) {
    for (const subset of ["all", "moved"] as const) {
      const per = new Map<string, { b: ReturnType<typeof scoreWith>; t: ReturnType<typeof scoreWith> }>();
      for (const [wk, list0] of byWeek) {
        const list = subset === "all" ? list0 : list0.filter(t.touches);
        per.set(wk, { b: scoreWith(list, base), t: scoreWith(list, t.predict) });
      }
      const tot = (keys: string[]) => { let n = 0, rb = 0, rt = 0, gb = 0, gt = 0; for (const k of keys) { const x = per.get(k); if (!x) continue; n += x.b.n; rb += x.b.right; rt += x.t.right; gb += x.b.gain; gt += x.t.gain; } return { n, rb, rt, gb, gt }; };
      const s = tot(weeks);
      const diffs: number[] = [], gains: number[] = [];
      let seed = 777;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let b = 0; b < BOOT; b++) {
        const keys: string[] = [];
        for (let k = 0; k < weeks.length; k++) keys.push(weeks[Math.floor(rnd() * weeks.length)]);
        const x = tot(keys);
        if (!x.n) continue;
        diffs.push((x.rt - x.rb) / x.n); gains.push((x.gt - x.gb) / x.n);
      }
      diffs.sort((p, q) => p - q); gains.sort((p, q) => p - q);
      const q = (a: number[], p: number) => (a.length ? Math.round(a[Math.floor(p * (a.length - 1))] * 1000) / 1000 : null);
      const lo = q(diffs, 0.025), hi = q(diffs, 0.975);
      out.push({
        term: t.name,
        subset,
        n: s.n,
        base_accuracy: s.n ? Math.round((s.rb / s.n) * 1000) / 1000 : null,
        term_accuracy: s.n ? Math.round((s.rt / s.n) * 1000) / 1000 : null,
        lift: s.n ? Math.round(((s.rt - s.rb) / s.n) * 1000) / 1000 : null,
        lift_ci95: [lo, hi],
        pts_per_decision_lift: s.n ? Math.round(((s.gt - s.gb) / s.n) * 100) / 100 : null,
        pts_ci95: [q(gains, 0.025), q(gains, 0.975)],
        earns_a_number: lo != null && lo > 0,
      });
    }
  }
  return out;
}
const oppCoverage: Array<Record<string, unknown>> = [];

/**
 * Calibration of the chosen blend: how often the higher blended prediction
 * wins, by the size of the predicted gap, and the probit scale s that best
 * fits P(higher) = normCdf(gap / s). The engine needs both: a gap below which
 * a call is a coin flip (show it as a close call, do not swap) and an honest
 * "X% to score more" for a swap.
 */
const CAL_BLEND = 0.75;
const GAP_EDGES = [0, 1, 2, 3, 4, 6, 99];
function calibrate(ds: Decision[]) {
  const buckets = GAP_EDGES.slice(0, -1).map((lo, i) => ({ lo, hi: GAP_EDGES[i + 1], n: 0, right: 0 }));
  const gaps: Array<{ g: number; win: boolean }> = [];
  for (const d of ds) {
    if (d.a.actual === d.b.actual) continue;
    const pa = predict(d.a, CAL_BLEND), pb = predict(d.b, CAL_BLEND);
    const g = Math.abs(pa - pb);
    const win = (pa >= pb ? d.a : d.b).actual > (pa >= pb ? d.b : d.a).actual;
    gaps.push({ g, win });
    const b = buckets.find((x) => g >= x.lo && g < x.hi);
    if (b) { b.n++; if (win) b.right++; }
  }
  let best = { s: 0, ll: -Infinity };
  for (let sc = 3; sc <= 30; sc += 0.25) {
    let ll = 0;
    for (const { g, win } of gaps) { const p = Math.min(1 - 1e-9, Math.max(1e-9, normCdf(g / sc))); ll += Math.log(win ? p : 1 - p); }
    if (ll > best.ll) best = { s: sc, ll };
  }
  return {
    blend: CAL_BLEND,
    probit_scale: best.s,
    by_gap: buckets.map((b) => ({ gap: `${b.lo} to ${b.hi === 99 ? "up" : b.hi}`, n: b.n, accuracy: b.n ? Math.round((b.right / b.n) * 1000) / 1000 : null, fitted: Math.round(normCdf((b.lo + Math.min(b.hi, b.lo + 2)) / 2 / best.s) * 1000) / 1000 })),
  };
}

async function main() {
  const playersRaw = (await getJson("https://api.sleeper.app/v1/players/nfl")) as Record<string, { position?: string }> | null;
  if (!playersRaw) throw new Error("players blob unavailable");
  const posOf = (id: string) => playersRaw[id]?.position?.toUpperCase() ?? null;
  const report: Record<string, unknown> = { method: "see scripts/backtest-start-sit.ts header", MIN_PROJ, PAIR_BAND, SWAP_Z, MIN_GAMES, seasons: {} };
  const all: Record<Field, Decision[]> = { pts_ppr: [], pts_half_ppr: [], pts_std: [] };
  const allWeeks: string[] = [];
  for (const season of seasons) {
    const last = lastWeekArg || LAST_WEEK;
    const stats: Map<string, Row>[] = [];
    for (let w = 1; w <= last; w++) stats[w] = await week("stats", season, w);
    const allowed = buildAllowed(stats, posOf);
    oppCoverage.push({ season, ...allowed.coverage });
    const perField: Record<Field, Decision[]> = { pts_ppr: [], pts_half_ppr: [], pts_std: [] };
    const weeksUsed: string[] = [];
    for (let w = FIRST_WEEK; w <= last; w++) {
      if (!stats[w] || stats[w].size < 200) continue; // week not played yet
      const proj = await week("projections", season, w);
      if (proj.size < 200) { console.error("[backtest:no-proj]", season, w, proj.size); continue; }
      const key = `${season}-${w}`;
      weeksUsed.push(key);
      for (const field of FIELDS) {
        const cands: Cand[] = [];
        for (const [id, pr] of proj) {
          const pos = posOf(id);
          if (!pos || !["QB", "RB", "WR", "TE"].includes(pos)) continue;
          const p = pr.pts[field];
          if (p == null || p < MIN_PROJ) continue;
          const now = stats[w].get(id);
          if (!now || now.gp < 1) continue; // inactive: the injury-status path handles these, not the rate
          let games = 0, sum = 0;
          for (let k = 1; k < w; k++) {
            const r = stats[k]?.get(id);
            if (r && r.gp >= 1 && r.pts[field] != null) { games++; sum += r.pts[field]!; }
          }
          if (games < MIN_GAMES) continue;
          const rate = shrinkPpg(pos, games, sum / games);
          if (!rate) continue;
          const played: Row[] = [];
          for (let k = 1; k < w; k++) { const r = stats[k]?.get(id); if (r && r.gp >= 1) played.push(r); }
          const last2 = played.slice(-2), before = played.slice(0, -2);
          const recent2 = last2.length === 2 && last2.every((r) => r.pts[field] != null) ? (last2[0].pts[field]! + last2[1].pts[field]!) / 2 : null;
          const tAvg = (rs: Row[]) => { const t = rs.filter((r) => r.touches != null); return t.length ? t.reduce((a, r) => a + r.touches!, 0) / t.length : null; };
          const tRecent = last2.length === 2 ? tAvg(last2) : null, tBefore = before.length >= 2 ? tAvg(before) : null;
          const jump = pos !== "QB" && tRecent != null && tBefore != null && tBefore > 0 && tRecent >= USAGE_JUMP * tBefore && tRecent - tBefore >= USAGE_JUMP_MIN;
          const opp = now.opp ?? proj.get(id)?.opp ?? null;
          const dvp = opp ? dvpRatio(allowed, w, opp, pos, field) : null;
          cands.push({ id, pos, group: pos === "QB" ? "QB" : "FLEX", actual: now.pts[field] ?? 0, proj: p, rate, recent2, jump, dvp });
        }
        cands.sort((a, b) => a.proj - b.proj);
        for (let i = 0; i < cands.length; i++) {
          for (let j = i + 1; j < cands.length && cands[j].proj - cands[i].proj <= PAIR_BAND; j++) {
            const a = cands[i], b = cands[j];
            if (a.group !== b.group) continue;
            const z = swapZ(a.rate, b.rate);
            perField[field].push({ week: key, a, b, close: z != null && Math.abs(z) < SWAP_Z });
          }
        }
      }
    }
    allWeeks.push(...weeksUsed);
    const seasonOut: Record<string, unknown> = { weeks: weeksUsed.length };
    for (const field of FIELDS) {
      const ds = perField[field];
      for (const d of ds) all[field].push(d);
      if (field === "pts_ppr") {
        seasonOut.flex = summarize(ds.filter((d) => d.a.group === "FLEX"), weeksUsed);
        seasonOut.flex_close = summarize(ds.filter((d) => d.a.group === "FLEX" && d.close), weeksUsed);
      }
    }
    (report.seasons as Record<string, unknown>)[season] = seasonOut;
    console.log("[backtest] season", season, "weeks", weeksUsed.length, "ppr decisions", perField.pts_ppr.length);
  }
  const pooled: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const ds = all[field];
    const disagree = ds.filter((d) => (d.a.proj - d.b.proj) * (d.a.rate.shrunk - d.b.rate.shrunk) < 0);
    pooled[field] = {
      flex: summarize(ds.filter((d) => d.a.group === "FLEX"), allWeeks),
      flex_close: summarize(ds.filter((d) => d.a.group === "FLEX" && d.close), allWeeks),
      flex_disagree: summarize(disagree.filter((d) => d.a.group === "FLEX"), allWeeks),
      qb: summarize(ds.filter((d) => d.a.group === "QB"), allWeeks),
      calibration_flex: calibrate(ds.filter((d) => d.a.group === "FLEX")),
      calibration_qb: calibrate(ds.filter((d) => d.a.group === "QB")),
    };
  }
  report.pooled = pooled;
  const flexPpr = all.pts_ppr.filter((d) => d.a.group === "FLEX");
  const terms = termTable(flexPpr);
  report.terms_flex_ppr = terms;
  report.opponent_coverage = oppCoverage;
  report.usage_jumpers = { decisions_with_a_jumper: flexPpr.filter((d) => d.a.jump || d.b.jump).length, USAGE_JUMP, USAGE_JUMP_MIN };
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  const p = (pooled.pts_ppr as Record<string, Record<string, Record<string, unknown>>>);
  const lines = ["| set | blend (projection share) | accuracy | pts per decision | vs season rate, accuracy 95% | pts 95% |", "|---|---|---|---|---|---|"];
  for (const set of ["flex", "flex_close", "flex_disagree", "qb"]) {
    for (const w of BLENDS) {
      const r = p[set][`w${w}`] as { accuracy: number; pts_per_decision: number; vs_season_rate_accuracy_ci95: number[]; vs_season_rate_pts_ci95: number[] };
      lines.push(`| ${set} (n=${p[set].decisions}) | ${w} | ${r.accuracy} | ${r.pts_per_decision} | ${r.vs_season_rate_accuracy_ci95.join(" to ")} | ${r.vs_season_rate_pts_ci95.join(" to ")} |`);
    }
  }
  for (const [season, so] of Object.entries(report.seasons as Record<string, Record<string, Record<string, { accuracy: number; vs_season_rate_accuracy_ci95: number[] }>>>)) {
    for (const set of ["flex", "flex_close"]) {
      const r0 = so[set]?.w0, r = so[set]?.[`w${CAL_BLEND}`];
      if (r0 && r) lines.push(`| ${season} ${set} | 0 vs ${CAL_BLEND} | ${r0.accuracy} vs ${r.accuracy} | | ${r.vs_season_rate_accuracy_ci95.join(" to ")} | |`);
    }
  }
  for (const k of ["calibration_flex", "calibration_qb"]) {
    const c = p[k] as unknown as ReturnType<typeof calibrate>;
    lines.push("", `${k}: blend ${c.blend}, probit scale ${c.probit_scale}`, "| predicted gap | n | accuracy | fitted |", "|---|---|---|---|");
    for (const b of c.by_gap) lines.push(`| ${b.gap} | ${b.n} | ${b.accuracy} | ${b.fitted} |`);
  }
  lines.push("", "Candidate terms vs the shipped 0.75 blend (FLEX, PPR). A term earns a number only if the lift CI excludes zero (#861).", "| term | pairs | n | base acc | term acc | lift | lift 95% | pts lift | pts 95% | earns a number |", "|---|---|---|---|---|---|---|---|---|---|");
  for (const t of terms) lines.push(`| ${t.term} | ${t.subset} | ${t.n} | ${t.base_accuracy} | ${t.term_accuracy} | ${t.lift} | ${(t.lift_ci95 as unknown[]).join(" to ")} | ${t.pts_per_decision_lift} | ${(t.pts_ci95 as unknown[]).join(" to ")} | ${t.earns_a_number ? "yes" : "no"} |`);
  lines.push("", `Opponent field coverage (defense vs position needs it): ${oppCoverage.map((c) => `${c.season} ${c.with_opponent}/${c.rows}`).join(", ")}. Usage-jump pairs: ${(report.usage_jumpers as { decisions_with_a_jumper: number }).decisions_with_a_jumper}.`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `## Start/sit backtest (PPR, weeks ${FIRST_WEEK}+, seasons ${seasons.join(", ")})\n\n${lines.join("\n")}\n`, { flag: "a" });
}

main().catch((e) => {
  console.error("[backtest:start-sit]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
