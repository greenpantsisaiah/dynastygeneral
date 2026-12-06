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

type Row = { id: string; pts: Partial<Record<Field, number>>; gp: number };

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
    out.set(id, { id, pts, gp });
  }
  return out;
}

type Cand = { id: string; group: "FLEX" | "QB"; pos: string; actual: number; proj: number; rate: PpgRead };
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
          cands.push({ id, pos, group: pos === "QB" ? "QB" : "FLEX", actual: now.pts[field] ?? 0, proj: p, rate });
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
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `## Start/sit backtest (PPR, weeks ${FIRST_WEEK}+, seasons ${seasons.join(", ")})\n\n${lines.join("\n")}\n`, { flag: "a" });
}

main().catch((e) => {
  console.error("[backtest:start-sit]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
