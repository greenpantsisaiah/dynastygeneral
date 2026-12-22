/**
 * The weekly brief's look-back (Isaiah, 2026-12-01: "I sure would prefer
 * some reflection on the last week"). Two grounded reads of the week that
 * just finished, nothing projected:
 *
 *  1. Lineups in hindsight: the best lineup the roster could have started
 *     (every player's actual points that week, the league's real slots),
 *     how many points the started lineup left on the bench, the swap that
 *     cost the most, and whether the best lineup would have changed the
 *     result. Best ball leagues set themselves and are skipped.
 *  2. Last week's calls, checked: each trade the previous brief emailed
 *     (emailed_decision_items), whether the player is still on the roster
 *     and what he scored for you. A sell call that rests on offseason value
 *     is not graded mid-season; the brief says when it will be.
 *
 * Pure: build-brief passes the matchup rows, the players map and the saved
 * items in. Every number here is read from Sleeper's final scores.
 */

import { endSentence } from "@/lib/voice/end-sentence";
import type { SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import { isOut } from "./waivers";
import { GAME_FINAL_HOURS } from "@/lib/decisions/game-clock";
import type { TradeItem } from "@/lib/decisions/items";
import { isStudKeep, shrinkPpg, type PpgRead } from "@/lib/email/game-day/lineup";
import type { WeekSchedule } from "@/lib/email/game-day/schedule";

/** Which player positions a lineup slot accepts (Sleeper roster_positions). */
const SLOT_ELIGIBLE: Record<string, string[]> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  K: ["K"],
  DEF: ["DEF"],
  FLEX: ["RB", "WR", "TE"],
  WRRB_FLEX: ["RB", "WR"],
  REC_FLEX: ["WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
  DL: ["DL", "DE", "DT"],
  LB: ["LB"],
  DB: ["DB", "CB", "S"],
  IDP_FLEX: ["DL", "DE", "DT", "LB", "DB", "CB", "S"],
};
export const NON_LINEUP = new Set(["BN", "IR", "TAXI"]);

export interface LineupSwap {
  /** The bench player the best lineup started. */
  sat: { id: string; name: string; pts: number };
  /** The starter he would have replaced (null when the slot was left empty). */
  started: { id: string; name: string; pts: number } | null;
  /**
   * Points per game in the user's earlier weeks this season (games he was on
   * the roster and scored), the read available before kickoff. Null when he
   * has no earlier game for the user.
   */
  satAvg?: number | null;
  startedAvg?: number | null;
  /** The bench player averaged more than the starter going in: a swap you could have seen. */
  visible?: boolean;
  /**
   * The starter scored 0 and Sleeper lists him with an out-type tag (Out, IR,
   * Doubtful, ...): the miss was a tag, not an average (2026-12-01, Loveland's
   * 0 in Europa read "not visible"). It is today's tag, so the copy says
   * "listed Out" and the game-day grade does not use it.
   */
  startedTag?: string | null;
}

export interface LineupLookBack {
  /** Points the started lineup scored (sum of the starters' player points). */
  actual: number;
  /** Points the best possible lineup from this roster would have scored. */
  best: number;
  /** best minus actual, never negative. */
  left: number;
  /** Opponent's points, when this was a head-to-head week. */
  opp: number | null;
  won: boolean | null;
  /** A loss the best lineup would have won. */
  flipped: boolean;
  /** Swaps that make up the gap, biggest first. */
  swaps: LineupSwap[];
}

type Row = SleeperMatchup & { players_points?: Record<string, number> | null };

export function eligibleFor(p: SleeperPlayer | undefined): string[] {
  if (!p) return [];
  const raw = [...(p.fantasy_positions ?? []), p.position ?? ""].map((x) => String(x).toUpperCase()).filter(Boolean);
  return [...new Set(raw.map((x) => (x === "DST" ? "DEF" : x)))];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Max-weight assignment of players to slots (Hungarian algorithm, min-cost
 * form on negated points). Slots are rows, players plus one empty filler per
 * slot are columns, so a slot with no eligible player stays empty at 0.
 */
export function bestLineup(slots: string[], players: Array<{ id: string; pts: number; pos: string[] }>): { total: number; ids: string[] } {
  const n = slots.length;
  if (n === 0) return { total: 0, ids: [] };
  const cols = players.length + n;
  const BIG = 1e9;
  const EMPTY = 1e6;
  const cost = (i: number, j: number): number => {
    // An empty slot only when no eligible player is left: a real lineup starts
    // a -1 defense over nobody, so the filler costs more than any eligible player.
    if (j >= players.length) return EMPTY;
    const ok = (SLOT_ELIGIBLE[slots[i]] ?? [slots[i]]).some((s) => players[j].pos.includes(s));
    return ok ? -players[j].pts : BIG;
  };
  // e-maxx Hungarian, 1-indexed, rows n <= cols m.
  const m = cols;
  const u = new Array(n + 1).fill(0);
  const v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0);
  const way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(m + 1).fill(Infinity);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost(i0 - 1, j - 1) - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const ids: string[] = [];
  let total = 0;
  for (let j = 1; j <= m; j++) {
    if (p[j] === 0 || j - 1 >= players.length) continue;
    if (cost(p[j] - 1, j - 1) >= BIG) continue;
    ids.push(players[j - 1].id);
    total += players[j - 1].pts;
  }
  return { total, ids };
}

/** The user's lineup in hindsight for one league's results week, or null when it cannot be read. */
export function lineupLookBack(args: {
  rosterPositions: string[] | null | undefined;
  rows: SleeperMatchup[];
  myRosterId: number;
  players: Map<string, SleeperPlayer>;
  bestBall: boolean;
  nameOf: (id: string) => string;
  /** The user's own matchup rows from earlier weeks, for each player's average going in. */
  history?: SleeperMatchup[];
}): LineupLookBack | null {
  if (args.bestBall) return null;
  const mine = args.rows.find((r) => r.roster_id === args.myRosterId) as Row | undefined;
  const pts = mine?.players_points;
  if (!mine || !pts || !mine.players?.length) return null;
  const slots = (args.rosterPositions ?? []).filter((s) => !NON_LINEUP.has(s));
  if (slots.length === 0) return null;
  const starters = (mine.starters ?? []).filter((id) => id && id !== "0");
  const ptsOf = (id: string) => Number(pts[id] ?? 0);
  const pool = mine.players.map((id) => ({ id, pts: ptsOf(id), pos: eligibleFor(args.players.get(id)) }));
  const best = bestLineup(slots, pool);
  const actual = starters.reduce((s, id) => s + ptsOf(id), 0);
  const left = Math.max(0, round1(best.total - actual));
  const opp = mine.matchup_id != null ? (args.rows.find((r) => r.matchup_id === mine.matchup_id && r.roster_id !== mine.roster_id)?.points ?? null) : null;
  const myPts = mine.points ?? actual;
  const won = opp == null ? null : myPts > opp ? true : myPts < opp ? false : null;
  const flipped = won === false && opp != null && myPts + left > opp;
  // Pair the best lineup's extra starters with the starters they replace.
  const bestSet = new Set(best.ids);
  const startSet = new Set(starters);
  const sat = best.ids.filter((id) => !startSet.has(id)).sort((a, b) => ptsOf(b) - ptsOf(a));
  const out = starters.filter((id) => !bestSet.has(id)).sort((a, b) => ptsOf(a) - ptsOf(b));
  // Pair each benched scorer with a starter at his own position when there is
  // one (Germie Bernard over a WR, not over the defense), else the lowest left.
  const posOf = (id: string) => eligibleFor(args.players.get(id));
  const avgOf = (id: string): number | null => {
    const pts = (args.history ?? []).flatMap((r) => {
      const pp = (r as Row).players_points;
      // A 0 is a bye or an inactive week far more often than a real zero; skip it.
      return pp && id in pp && (r.players ?? []).includes(id) && Number(pp[id]) !== 0 ? [Number(pp[id])] : [];
    });
    return pts.length ? round1(pts.reduce((a, b) => a + b, 0) / pts.length) : null;
  };
  const swaps: LineupSwap[] = sat
    .map((id) => {
      const k = out.findIndex((o) => posOf(o).some((x) => posOf(id).includes(x)));
      const o = k >= 0 ? out.splice(k, 1)[0] : out.shift();
      const satAvg = avgOf(id);
      const startedAvg = o ? avgOf(o) : null;
      return {
        sat: { id, name: args.nameOf(id), pts: round1(ptsOf(id)) },
        started: o ? { id: o, name: args.nameOf(o), pts: round1(ptsOf(o)) } : null,
        satAvg,
        startedAvg,
        visible: satAvg != null && (o == null || (startedAvg != null && satAvg > startedAvg)),
        startedTag: o && ptsOf(o) === 0 && isOut(args.players.get(o)?.injury_status) ? (args.players.get(o)?.injury_status ?? null) : null,
      };
    })
    .filter((s) => s.sat.pts - (s.started?.pts ?? 0) >= 0.05);
  return { actual: round1(actual), best: round1(best.total), left, opp: opp == null ? null : round1(opp), won, flipped, swaps };
}

export type CallOutcome = "kept" | "gone";

export interface CallReceipt {
  leagueId: string;
  leagueName: string;
  playerId: string;
  player: string;
  /** The manager the brief named. */
  buyer: string;
  /** The week the brief was about (the week ahead at send time). */
  week: number;
  outcome: CallOutcome;
  /** What he scored for you in the results week (kept only). */
  points: number | null;
  /** Whether he was in your starting lineup that week. */
  started: boolean | null;
}

/** The player id on a trade item id: `trade:{season}w{week}:{leagueId}:{playerId}`. */
export function tradeItemPlayerId(id: string): string | null {
  const parts = id.split(":");
  return parts[0] === "trade" && parts.length >= 4 ? parts[parts.length - 1] || null : null;
}

/** One receipt for a trade the previous brief emailed, checked against this week's roster and scores. */
export function callReceipt(args: {
  item: TradeItem;
  leagueName: string;
  myPlayerIds: readonly string[];
  myRow: SleeperMatchup | undefined;
  nameOf: (id: string) => string;
}): CallReceipt | null {
  const pid = tradeItemPlayerId(args.item.id);
  if (!pid || !args.item.league_id) return null;
  const kept = args.myPlayerIds.includes(pid);
  const pts = (args.myRow as Row | undefined)?.players_points ?? null;
  const points = kept && pts && pid in pts ? round1(Number(pts[pid])) : null;
  return {
    leagueId: args.item.league_id,
    leagueName: args.leagueName,
    playerId: pid,
    player: args.nameOf(pid),
    buyer: args.item.manager,
    week: args.item.week,
    outcome: kept ? "kept" : "gone",
    points,
    started: kept ? (args.myRow?.starters ?? []).includes(pid) : null,
  };
}

// ---------- calls checked (Isaiah's grading rules, #316) ----------

/**
 * A saved game-day row (emailed-calls.ts gameDayRows), as read back from
 * emailed_decision_items. Only the fields the grader reads.
 */
export interface GameDayCallRow {
  item_id: string;
  kind: "lineup_swap" | "lineup_fallback" | "lineup_verdict" | string;
  item: Record<string, unknown>;
}

export type CallGrade = "right" | "wrong" | "stale" | "jan" | "gone";

/** One call from last week, checked against final scores. */
export interface CheckedCall {
  leagueId: string;
  leagueName: string;
  /** "Game-day email" or "Weekly brief". */
  source: string;
  /** What the email told you, as a short quote. */
  quote: string;
  /** What you did. */
  did: string;
  grade: CallGrade;
  /** Under the pill: "+4.1 pts", "no credit", "graded Jan". */
  sub: string;
  /** The why, from final scores. Empty for a stale call: `did` already says it in one sentence. */
  why: string;
}

type PB = { id: string; name: string } | null;
const pb = (x: unknown): PB => (x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" ? { id: (x as { id: string }).id, name: String((x as { name?: unknown }).name ?? (x as { id: string }).id) } : null);
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(round1(n))} pts`;

/**
 * Grade last week's game-day calls for one league. Rules (Isaiah, 2026-12-01; OR18, #316):
 *  - a "start X over Y" where X was already in your lineup when we said it is
 *    Wrong with no credit (the read was stale: the Zvada K call), and so is a
 *    "fill the empty slot" when the starters saved at send had that slot filled;
 *  - a keep-your-stud call (the starter clearly outscores his fallback,
 *    isStudKeep) proves nothing: it is neither graded nor listed;
 *  - fixes and "start Z if X sits" fallbacks are not graded (you'd have done
 *    them anyway), they are listed by name;
 *  - an "already optimal" verdict is Wrong only when a swap that was visible
 *    before kickoff (bench player's season average higher) lost points;
 *  - everything is read from the final scores of the results week.
 */
export function gradeGameDayCalls(args: {
  rows: GameDayCallRow[];
  week: number;
  leagueId: string;
  leagueName: string;
  myRow: SleeperMatchup | undefined;
  lineup: LineupLookBack | null;
  /**
   * Each player's scoring rate going into the graded week (shrunk, game-day's
   * basis), for rows saved before `stud_keep` was (#316). Rows that carry
   * `stud_keep` use it as sent.
   */
  ppgOf?: (id: string, pos: string | null) => PpgRead | null;
}): { checked: CheckedCall[]; notGraded: string[] } {
  const rows = args.rows.filter((r) => String(r.item.league_id ?? "") === args.leagueId && Number(r.item.week) === args.week);
  const checked: CheckedCall[] = [];
  const notGraded: string[] = [];
  if (!rows.length) return { checked, notGraded };
  const pts = (args.myRow as Row | undefined)?.players_points ?? {};
  const final = new Set((args.myRow?.starters ?? []).filter((id) => id && id !== "0"));
  const ptsOf = (id: string) => round1(Number(pts[id] ?? 0));
  const verdict = rows.find((r) => r.kind === "lineup_verdict");
  const sentStarters = (verdict?.item.starters as Array<{ slot?: string; id: string | null }> | undefined) ?? [];
  const atSend = new Set(sentStarters.map((s) => s.id).filter((x): x is string => !!x));
  const source = "Game-day email";
  for (const r of rows) {
    if (r.kind === "lineup_fallback") {
      const rep = pb(r.item.replacement);
      const st = pb(r.item.starter);
      const slot = typeof r.item.slot === "string" ? r.item.slot : null;
      // "Fill the empty K" when the lineup at send already had a K (or had the fill-in starting): a hole
      // that was not there. Graded Wrong, no credit (OR18: "I had Zvada in the K spot").
      if (r.item.fix === "empty" && rep && sentStarters.length && (atSend.has(rep.id) || (slot != null && !sentStarters.some((x) => x.slot === slot && !x.id)))) {
        checked.push({ leagueId: args.leagueId, leagueName: args.leagueName, source, quote: `Fill the empty ${slot ?? "slot"} with ${endSentence(rep.name)}`, did: `Your ${slot ?? "slot"} was already filled when the email went out.`, grade: "stale", sub: "no credit", why: "" });
        continue;
      }
      if (r.item.fix === "game_time" && !r.item.start_fallback && st && rep && studKeep(r, st, rep)) continue;
      notGraded.push(rep ? `"start ${rep.name}${st && (r.item.start_fallback || r.item.fix === "game_time") ? ` if ${st.name} sits` : ""}"` : st ? `"fix ${st.name}'s slot"` : `"fix an empty slot"`);
      continue;
    }
    if (r.kind !== "lineup_swap") continue;
    const bench = pb(r.item.bench);
    const starter = pb(r.item.starter);
    if (!bench || !starter) continue;
    const quote = `Start ${bench.name} over ${endSentence(starter.name)}`;
    if (atSend.has(bench.id)) {
      checked.push({ leagueId: args.leagueId, leagueName: args.leagueName, source, quote, did: `You already had ${bench.name} in when the email went out.`, grade: "stale", sub: "no credit", why: "" });
      continue;
    }
    const b = ptsOf(bench.id);
    const s = ptsOf(starter.id);
    const followed = final.has(bench.id) && !final.has(starter.id);
    const d = b - s;
    checked.push({
      leagueId: args.leagueId,
      leagueName: args.leagueName,
      source,
      quote,
      did: followed ? `You started ${endSentence(bench.name)}` : `You kept ${starter.name} in.`,
      grade: d >= 0 ? "right" : "wrong",
      // A tie prints "same score": "0 pts" trips the zero-value content check and blocks the brief (#340-#342).
      // Points are always from the manager's side: what following the call
      // did, or what ignoring it did. "4.1 pts saved" on a Wrong call read as
      // the call saving points (Isaiah, Dec 15): it now says ignoring gained them.
      sub: round1(d) === 0 ? "same score" : followed ? signed(d) : `${signed(-d)} by ignoring it`,
      why: `${bench.name} scored ${b}, ${starter.name} scored ${s}.`,
    });
  }
  function studKeep(r: GameDayCallRow, st: { id: string }, rep: { id: string }): boolean {
    if (typeof r.item.stud_keep === "boolean") return r.item.stud_keep;
    if (!args.ppgOf) return false;
    const posOf = (x: unknown) => (x && typeof x === "object" && typeof (x as { pos?: unknown }).pos === "string" ? (x as { pos: string }).pos : null);
    return isStudKeep(args.ppgOf(st.id, posOf(r.item.starter)), args.ppgOf(rep.id, posOf(r.item.replacement)));
  }
  if (verdict && verdict.item.status === "optimal" && args.lineup) {
    const miss = args.lineup.swaps.find((s) => s.visible && s.started);
    if (miss && miss.started) {
      const d = round1(miss.sat.pts - miss.started.pts);
      checked.push({
        leagueId: args.leagueId,
        leagueName: args.leagueName,
        source,
        // A no-clear-swap call (a bench player averaging more, held under the bar) quotes what was emailed (#293).
        quote: typeof verdict.item.verdict === "string" && verdict.item.verdict.startsWith("No clear swap") ? verdict.item.verdict : "Already optimal: no bench player clearly beats a starter.",
        did: "You left it as it was.",
        grade: "wrong",
        sub: `-${d} pts`,
        why: `${miss.sat.name} averaged ${miss.satAvg} to ${miss.started.name}'s ${miss.startedAvg ?? 0} going in, and outscored him ${miss.sat.pts} to ${miss.started.pts}.${args.lineup.flipped ? " The swap would have flipped the game." : " It did not change the result."}`,
      });
    }
  }
  return { checked, notGraded };
}

/** A trade call from the last brief, checked under the "You passed" rule. */
export function checkedTradeCall(c: CallReceipt): CheckedCall {
  const base = { leagueId: c.leagueId, leagueName: c.leagueName, source: "Weekly brief", quote: `Sell ${c.player} to ${c.buyer}.` };
  if (c.outcome === "gone") {
    return { ...base, did: `${c.player} is off your roster now.`, grade: "gone", sub: "graded Jan", why: "The sell case is about offseason value, so January says whether the price was right." };
  }
  const scored = c.points == null ? "" : ` (he scored ${c.points} for you${c.started === false ? " on your bench" : ""})`;
  return { ...base, did: `You passed on it.`, grade: "jan", sub: "graded Jan", why: `Points don't settle it${scored}: the sell was about his offseason value. In January the brief prices ${c.player} again and shows whether selling would have paid.` };
}

// ---------- final scores only (OR18, #316) ----------

/** How long after its kickoff an NFL game is treated as finished (a game runs about 3 hours 15 minutes). */
export { GAME_FINAL_HOURS };

export type FinalRead = { final: true } | { final: false; reason: string };

/**
 * Whether one league's results week can be graded. Monday night, Sleeper
 * still showed Dynasty Disasters week 12 at 14.4 with most starters at 0;
 * the final was 103.74 to 134.78 ("Dynasty Disasters should've been final").
 * Not final when:
 *  - a game that week has not run GAME_FINAL_HOURS past kickoff (schedule known);
 *  - a starter whose team played has no score at all;
 *  - most starters whose team played read exactly 0 (3 or more of them).
 * The brief withholds the league's look-back and logs `[lookback:not-final]`; it never prints "not final".
 */
export function scoresFinal(args: {
  myRow: SleeperMatchup | undefined;
  schedule: WeekSchedule | null;
  teamOf: (id: string) => string | null;
  now: Date;
}): FinalRead {
  const row = args.myRow as Row | undefined;
  if (!row) return { final: false, reason: "no matchup row" };
  const pts = row.players_points;
  if (!pts) return { final: false, reason: "no player scores" };
  if (args.schedule) {
    const last = Math.max(...[...args.schedule.byTeam.values()].map((k) => k.at.getTime()));
    if (Number.isFinite(last) && last + GAME_FINAL_HOURS * 3_600_000 > args.now.getTime()) return { final: false, reason: `week ${args.schedule.week} games still in progress` };
  }
  const played = (row.starters ?? []).filter((id) => {
    if (!id || id === "0") return false;
    const team = args.teamOf(id);
    if (!team) return false;
    return args.schedule ? args.schedule.byTeam.has(team) : true;
  });
  const unscored = played.filter((id) => !(id in pts) || !Number.isFinite(Number(pts[id])));
  if (unscored.length) return { final: false, reason: `${unscored.length} started player(s) with no score: ${unscored.join(",")}` };
  const zeros = played.filter((id) => Number(pts[id]) === 0).length;
  if (played.length >= 3 && zeros * 2 > played.length) return { final: false, reason: `${zeros} of ${played.length} started players at 0` };
  return { final: true };
}
