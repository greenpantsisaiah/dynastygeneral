/**
 * Live-bracket title simulator (issue #324): P(title) for every roster still
 * alive in a league's fantasy playoffs, simulated forward from Sleeper's
 * posted `winners_bracket`. Canonical for title_odds@v3
 * (src/lib/predictions/registry.ts). Pure, seeded, no IO.
 *
 * Before this the season simulator stopped at playoff_week_start, so from
 * the first playoff week every surface went dark on title odds for exactly
 * the teams still playing (F4: a data source silently stops at a calendar
 * boundary).
 *
 * Model (the same as simulateSeason, so the two read as one number line):
 * - Each roster's weekly score is Normal(mean_i, sd) from this season's
 *   regular-season weeks (`scoreModel`: shrunk team mean, pooled sd), plus
 *   the known-absence shift for the week (`weeklyShift`, index 0 = the
 *   first unplayed week, built by buildSimInputFromSleeper).
 * - The bracket is walked in round order. A match Sleeper has decided
 *   (`w` set) keeps its result. An undecided match takes its teams from
 *   `t1` / `t2`, or from the winner / loser of an earlier match through
 *   `t1_from` / `t2_from` (the pre-mortem: next round's slots are null until
 *   played, so they are resolved inside each simulated bracket, never read
 *   as filled).
 * - Two-week rounds (`playoff_round_type` 2, or 1 for a two-week final) sum
 *   two weekly draws.
 * - The champion is the winner of the title game (`p === 1`). Every
 *   simulated bracket has one, so alive teams' odds sum to 1.
 *
 * Known gaps, same as v2: no future injury luck, a constant sd, no lineup
 * mistakes. Played playoff weeks are not folded into the team means.
 */

import type { SleeperBracketEntry } from "@/lib/sleeper/schemas";
import { DEFAULT_SIMS, scoreModel, type SimInput } from "./season-sim";
import { roundWeek } from "@/lib/sleeper/playoff-status";

const MIN_RESIDUAL_DOF = 8;

export interface BracketSimInput {
  /** Regular-season teams, scores and known-absence shifts (buildSimInputFromSleeper). */
  season: SimInput;
  winners: SleeperBracketEntry[];
  /** Weeks before this are final; weeklyShift index 0 is this week. */
  firstUnplayedWeek: number;
  playoffWeekStart: number;
  /** league.settings.playoff_round_type: 0 one week a round, 1 two-week final, 2 two weeks a round. */
  roundType?: number;
  /**
   * Playoff seed by roster_id (1 = top seed), from bracketSeeds. Needed only
   * for a reseeding league (playoff_seed_type 1), where Sleeper leaves the
   * next round's open slots with no `from` link: the best remaining seed
   * plays the worst remaining seed.
   */
  seeds?: Record<number, number>;
}

/**
 * Playoff seeds from regular-season standings: wins (a tie is half), then
 * points for. Sleeper seeds the bracket this way; the real-league snapshot's
 * posted brackets match it (evals/playoff-odds.test.ts).
 */
export function bracketSeeds(
  rosters: Array<{ roster_id: number; settings?: { wins?: number; losses?: number; ties?: number; fpts?: number; fpts_decimal?: number } | null }>,
): Record<number, number> {
  const key = (r: (typeof rosters)[number]) => {
    const st = r.settings ?? {};
    return { w: (st.wins ?? 0) + (st.ties ?? 0) / 2, pf: (st.fpts ?? 0) + (st.fpts_decimal ?? 0) / 100 };
  };
  const sorted = [...rosters].sort((a, b) => key(b).w - key(a).w || key(b).pf - key(a).pf || a.roster_id - b.roster_id);
  return Object.fromEntries(sorted.map((r, i) => [r.roster_id, i + 1]));
}

export interface BracketSimOptions {
  sims?: number;
  seed?: number;
  /** Points added to a roster's weekly mean, by roster_id (a what-if). */
  meanShift?: Record<number, number>;
  /** Record this roster's next undecided title-path game. */
  track?: number;
}

export interface BracketTeamOdds {
  roster_id: number;
  /** 0 for a roster that cannot win the title any more (or never made the bracket). */
  title_pct: number;
  /** Still able to win the title: in an undecided title-path match now or later. */
  alive: boolean;
  weekly_mean: number;
}

/** The tracked roster's next title-path game, from the same simulated brackets. */
export interface BracketGame {
  roster_id: number;
  /** Null when the opponent is not set yet in every simulated bracket (a bye). */
  opponent_id: number | null;
  round: number;
  /** First NFL week of that round. */
  week: number;
  /** Share of simulated brackets in which the roster won that game, given it was played. */
  win_pct: number;
  final: boolean;
}

export type BracketSimResult =
  | {
      ok: true;
      odds: Record<number, BracketTeamOdds>;
      sims: number;
      seed: number;
      /** The earliest round with an undecided match. */
      current_round: number;
      model: { league_mean: number; weekly_sd: number; rounds: number; round_type: number };
      game?: BracketGame;
    }
  | { ok: false; reason: string };

// Same generator as season-sim (mulberry32 + Box-Muller), so a seed means one thing.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function normalSampler(u: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare != null) {
      const s = spare;
      spare = null;
      return s;
    }
    let a = 0;
    while (a === 0) a = u();
    const b = u();
    const r = Math.sqrt(-2 * Math.log(a));
    spare = r * Math.sin(2 * Math.PI * b);
    return r * Math.cos(2 * Math.PI * b);
  };
}

import { fromOf, titlePathMatches } from "@/lib/sleeper/playoff-status";

export { titlePathMatches };

export function simulateBracket(input: BracketSimInput, opts: BracketSimOptions = {}): BracketSimResult {
  const sims = opts.sims ?? DEFAULT_SIMS;
  const seed = opts.seed ?? 20261209;
  const roundType = input.roundType ?? 0;
  const entries = (input.winners ?? []).filter((e) => e.m != null && e.r != null);
  if (entries.length === 0) return { ok: false, reason: "Sleeper has not posted this playoff bracket yet" };
  if (!entries.some((e) => e.p === 1)) return { ok: false, reason: "the bracket has no title game" };

  const model = scoreModel(input.season);
  if (model.dof < MIN_RESIDUAL_DOF) {
    return { ok: false, reason: "not enough scored weeks this season to estimate weekly variance" };
  }
  const ids = input.season.teams.map((t) => t.roster_id);
  const known = new Set(ids);
  const strangers = new Set<number>();
  for (const e of entries) for (const t of [e.t1, e.t2, e.w, e.l]) if (t != null && !known.has(t)) strangers.add(t);
  if (strangers.size > 0) {
    return { ok: false, reason: `the bracket names roster(s) the league does not have: ${[...strangers].sort((a, b) => a - b).join(", ")}` };
  }
  const byM = new Map(entries.map((e) => [e.m as number, e]));
  for (const e of entries) {
    for (const side of ["t1_from", "t2_from"] as const) {
      const f = fromOf(e, side);
      const ref = f?.w ?? f?.l;
      if (ref != null && !byM.has(ref)) return { ok: false, reason: `match ${e.m} reads match ${ref}, which the bracket does not have` };
    }
  }

  const order = [...entries].sort((a, b) => (a.r as number) - (b.r as number) || (a.m as number) - (b.m as number));
  const rounds = Math.max(...entries.map((e) => e.r as number));
  const path = titlePathMatches(entries);
  const finalM = entries.find((e) => e.p === 1)!.m as number;
  const undecided = order.filter((e) => e.w == null);

  // Reseeding leagues: a title-path slot with no team and no `from` link is
  // filled each simulated bracket from the previous round's winners that no
  // link routes (best fixed seed meets the worst incoming seed).
  const linked = new Set<number>();
  for (const e of entries) for (const side of ["t1_from", "t2_from"] as const) {
    const f = fromOf(e, side);
    if (f?.w != null) linked.add(f.w);
  }
  const openSlot = (e: SleeperBracketEntry, t: "t1" | "t2") => e[t] == null && fromOf(e, t === "t1" ? "t1_from" : "t2_from") == null;
  const reseedByRound = new Map<number, { matches: SleeperBracketEntry[]; feeders: number[] }>();
  for (const e of undecided) {
    const r = e.r as number;
    if (!path.has(e.m as number) || r <= 1 || !(openSlot(e, "t1") || openSlot(e, "t2"))) continue;
    if (!reseedByRound.has(r)) {
      const feeders = entries
        .filter((f) => (f.r as number) === r - 1 && f.p == null && !linked.has(f.m as number))
        .map((f) => f.m as number);
      reseedByRound.set(r, { matches: [], feeders });
    }
    reseedByRound.get(r)!.matches.push(e);
  }
  if (reseedByRound.size > 0) {
    const seeds = input.seeds;
    const inBracket = new Set<number>();
    for (const e of entries) for (const t of [e.t1, e.t2]) if (t != null) inBracket.add(t);
    if (!seeds || [...inBracket].some((id) => seeds[id] == null)) {
      return { ok: false, reason: "this league reseeds its bracket and no seeds were given" };
    }
  }
  const seedOf = (id: number) => input.seeds?.[id] ?? Number.MAX_SAFE_INTEGER;
  const reseeded = new Map<number, { t1: number | null; t2: number | null }>();
  const currentRound = undecided.length ? (undecided[0].r as number) : rounds;

  const mean = new Map(ids.map((id) => [id, model.means[id] + (opts.meanShift?.[id] ?? 0)]));
  const shift = input.season.weeklyShift ?? {};
  const sd = model.weekly_sd;
  const z = normalSampler(rng(seed));
  const weeksIn = (r: number) => (roundType === 2 || (roundType === 1 && r === rounds) ? 2 : 1);
  const startOffset = (r: number) => roundWeek(r, input.playoffWeekStart, roundType) - input.firstUnplayedWeek;
  const score = (id: number, r: number) => {
    let s = 0;
    const w0 = startOffset(r);
    for (let k = 0; k < weeksIn(r); k++) s += mean.get(id)! + (w0 + k >= 0 ? shift[id]?.[w0 + k] ?? 0 : 0) + sd * z();
    return s;
  };

  const titles = new Map<number, number>(ids.map((id) => [id, 0]));
  const winner = new Map<number, number>();
  const loser = new Map<number, number>();
  const pick = (e: SleeperBracketEntry, t: "t1" | "t2"): number | null => {
    const re = reseeded.get(e.m as number);
    if (re && re[t] != null) return re[t];
    const direct = e[t];
    if (direct != null) return direct;
    const f = fromOf(e, t === "t1" ? "t1_from" : "t2_from");
    if (f?.w != null) return winner.get(f.w) ?? null;
    if (f?.l != null) return loser.get(f.l) ?? null;
    return null;
  };

  // The tracked roster's next undecided title-path match.
  const track = opts.track;
  let gameM: number | null = null;
  if (track != null) {
    // Earliest undecided title-path match the roster can appear in, by round.
    for (const e of undecided) {
      if (!path.has(e.m as number)) continue;
      if (e.t1 === track || e.t2 === track) { gameM = e.m as number; break; }
    }
  }
  let gamePlayed = 0, gameWon = 0;
  const opponents = new Map<number, number>();
  // Without a direct slot (a bye whose next opponent is still being decided),
  // find the first undecided title-path match the roster reaches in simulation.
  const findLater = track != null && gameM == null;
  let laterRound: number | null = null;

  for (let s = 0; s < sims; s++) {
    winner.clear();
    loser.clear();
    reseeded.clear();
    let seenTrack = false;
    let atRound = 0;
    for (const e of order) {
      const m = e.m as number;
      if ((e.r as number) !== atRound) {
        atRound = e.r as number;
        const rs = reseedByRound.get(atRound);
        if (rs) {
          const incoming = rs.feeders.map((f) => winner.get(f)).filter((x): x is number => x != null).sort((a, b) => seedOf(b) - seedOf(a));
          const fixedSeed = (x: SleeperBracketEntry) => Math.min(x.t1 != null ? seedOf(x.t1) : Infinity, x.t2 != null ? seedOf(x.t2) : Infinity);
          for (const x of [...rs.matches].sort((a, b) => fixedSeed(a) - fixedSeed(b))) {
            const slot = { t1: x.t1 ?? null, t2: x.t2 ?? null };
            const open = (["t1", "t2"] as const).filter((t) => openSlot(x, t));
            if (open.length === 2) {
              slot.t1 = incoming.pop() ?? null; // best remaining
              slot.t2 = incoming.shift() ?? null; // worst remaining
            } else {
              slot[open[0]] = incoming.shift() ?? null; // worst remaining meets the fixed seed
            }
            reseeded.set(x.m as number, slot);
          }
        }
      }
      if (e.w != null) {
        winner.set(m, e.w);
        if (e.l != null) loser.set(m, e.l);
        else {
          const a = pick(e, "t1"), b = pick(e, "t2");
          const other = a === e.w ? b : a;
          if (other != null) loser.set(m, other);
        }
        continue;
      }
      const a = pick(e, "t1");
      const b = pick(e, "t2");
      if (a == null && b == null) continue;
      if (a == null || b == null) {
        // A one-team slot advances that team (a bye written as a match).
        winner.set(m, (a ?? b) as number);
        continue;
      }
      const r = e.r as number;
      const sa = score(a, r);
      const sb = score(b, r);
      const aWins = sa >= sb;
      winner.set(m, aWins ? a : b);
      loser.set(m, aWins ? b : a);
      if (track != null && !seenTrack && path.has(m) && (a === track || b === track)) {
        const isTarget = gameM != null ? m === gameM : findLater && (laterRound == null || r === laterRound);
        if (isTarget) {
          if (gameM == null && laterRound == null) laterRound = r;
          seenTrack = true;
          gamePlayed++;
          if ((aWins ? a : b) === track) gameWon++;
          const opp = a === track ? b : a;
          opponents.set(opp, (opponents.get(opp) ?? 0) + 1);
        }
      }
    }
    const champ = winner.get(finalM);
    if (champ != null) titles.set(champ, (titles.get(champ) ?? 0) + 1);
  }

  // Alive: can still win the title. A roster that lost a decided title-path
  // match is out; one that never appears on the path is out.
  const lostOnPath = new Set(entries.filter((e) => path.has(e.m as number) && e.w != null).map((e) => (e.l ?? (e.t1 === e.w ? e.t2 : e.t1)) as number));
  const odds: Record<number, BracketTeamOdds> = {};
  for (const id of ids) {
    const t = (titles.get(id) ?? 0) / sims;
    odds[id] = { roster_id: id, title_pct: t, alive: t > 0 && !lostOnPath.has(id), weekly_mean: mean.get(id)! };
  }
  // Decided final: the champion is alive at 100%, by the bracket, not the draws.
  const final = byM.get(finalM)!;
  if (final.w != null) for (const id of ids) odds[id] = { ...odds[id], title_pct: id === final.w ? 1 : 0, alive: id === final.w };

  let game: BracketGame | undefined;
  if (track != null && gamePlayed > 0) {
    const r = gameM != null ? (byM.get(gameM)!.r as number) : (laterRound as number);
    const top = [...opponents.entries()].sort((x, y) => y[1] - x[1])[0];
    // Name the opponent only when it is the same team in every simulated bracket.
    const fixed = top && top[1] === gamePlayed ? top[0] : null;
    const m = gameM != null ? byM.get(gameM)! : undefined;
    game = {
      roster_id: track,
      opponent_id: fixed,
      round: r,
      week: roundWeek(r, input.playoffWeekStart, roundType),
      win_pct: gameWon / gamePlayed,
      final: m ? m.p === 1 : r === rounds,
    };
  }

  return {
    ok: true,
    odds,
    sims,
    seed,
    current_round: currentRound,
    model: { league_mean: model.league_mean, weekly_sd: sd, rounds, round_type: roundType },
    ...(game ? { game } : {}),
  };
}
