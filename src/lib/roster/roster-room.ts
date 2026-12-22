/**
 * Roster room: how many players must go for one add, and which players
 * can go without breaking this week's lineup. ONE canonical for every
 * surface that suggests an add/drop (the brief's "Worth claiming" card,
 * the Coach context), so the email and Coach start from the same facts.
 *
 * Bug class (Isaiah, 2026-12-01, 12 Man.): the brief said "add Dulcich,
 * drop McMillan" while he was already 1 over the roster limit, so the add
 * needed TWO drops. Coach, asked the same question, re-derived the drop
 * from scratch and named a different pair. One count, one candidate list.
 *
 * Pure. Callers pass resolved facts; nothing here fetches.
 */

import type { Position } from "@/lib/strategy/archetypes/schema";
import { valueAhead, type RosterHorizon } from "./roster-horizon";
import { lostRole, noReturn, type ProjectedWeeks, type RecentProduction } from "@/lib/players/recent-production";

/** Positions with a value scale. K / DST carry none, so they are never ranked as a drop. */
export const DROP_POSITIONS: Position[] = ["QB", "RB", "WR", "TE"];

/** Injury statuses that keep a player out this week (Sleeper injury_status). */
const OUT = new Set(["OUT", "IR", "PUP", "SUS", "SUSPENDED", "DOUBTFUL", "COV", "NA"]);
export const isOut = (status: string | null | undefined): boolean => !!status && OUT.has(status.toUpperCase());

/**
 * Active roster spots from `league.roster_positions` (starters + bench).
 * IR and taxi live in separate Sleeper settings, but some leagues list
 * them in roster_positions too, so those entries never count. Null when
 * the league does not say.
 */
export function activeRosterSpots(rosterPositions: readonly string[] | null | undefined): number | null {
  if (!Array.isArray(rosterPositions) || rosterPositions.length === 0) return null;
  return rosterPositions.filter((p) => !["IR", "TAXI", "RESERVE"].includes(String(p).toUpperCase())).length;
}

export interface RosterRoom {
  /** Players holding an active spot (not on IR / reserve, not on taxi). */
  active: number;
  /** Active spots the league allows; null when unknown. */
  spots: number | null;
  /** Players over the limit right now (0 when at or under). */
  over_by: number;
  /** Open spots right now (0 when full or over). */
  open: number;
  /** Players that must go for ONE add. Unknown spots assume a full roster (1). */
  drops_for_one_add: number;
}

export function rosterRoom(args: {
  myPlayerIds: readonly string[];
  reserveIds: readonly string[];
  taxiIds: readonly string[];
  spots: number | null | undefined;
}): RosterRoom {
  const parked = new Set([...args.reserveIds, ...args.taxiIds]);
  const active = args.myPlayerIds.filter((id) => !parked.has(id)).length;
  const spots = args.spots ?? null;
  if (spots == null) return { active, spots: null, over_by: 0, open: 0, drops_for_one_add: 1 };
  return {
    active,
    spots,
    over_by: Math.max(0, active - spots),
    open: Math.max(0, spots - active),
    drops_for_one_add: Math.max(0, active + 1 - spots),
  };
}

export interface DropFact {
  id: string;
  name: string;
  position: Position | null;
  injury: string | null;
  /** Sleeper years_exp (0 = rookie). Null when unknown. */
  yearsExp?: number | null;
  /** Orders the cuts when the move is for next season (valueAhead). */
  age?: number | null;
}

export interface DropCandidate {
  id: string;
  name: string;
  position: Position;
  value: number;
  /** Out this week (injury status), so cutting him costs nothing this week. */
  out: boolean;
  /** A healthy veteran with no points in his recent weeks (`lostRole`): the first drop. */
  lost_role: boolean;
  /** A hurt veteran Sleeper projects for none of the coming weeks (`noReturn`): the drop after a lost job. */
  no_return?: boolean;
  /** His recent weeks (recentProductionReader), for the line that explains the call. */
  recent: { known: number; scored: number; perGame?: number | null } | null;
  /** Sleeper's projections for the coming weeks (loadProjectedReader); null when unknown. */
  projected?: ProjectedWeeks | null;
  /** Set only when the move is for next season: his value carried ahead, which orders the cuts. */
  value_ahead?: number;
}

/**
 * THE drop order, shared by every add/drop surface (the brief's "Worth
 * claiming", /home, Coach). A veteran who has lost his job goes first,
 * because he returns nothing this season and his value is the market's
 * lag; then the least value. A hurt player with a job to return to is
 * never ahead of a healthy one without a job.
 *
 * Out of the title race in a dynasty or keeper league (`rosterHorizon`), who
 * scores this month decides nothing: callers set `value_ahead` and the least
 * value for the coming seasons goes first (OR38, Isaiah 2026-12-22).
 */
export function compareDrops(
  a: { value: number; lost_role: boolean; no_return?: boolean; id: string; value_ahead?: number },
  b: { value: number; lost_role: boolean; no_return?: boolean; id: string; value_ahead?: number },
): number {
  if (a.value_ahead != null && b.value_ahead != null) return a.value_ahead - b.value_ahead || a.value - b.value || a.id.localeCompare(b.id);
  const tier = (x: { lost_role: boolean; no_return?: boolean }) => (x.lost_role ? 2 : x.no_return ? 1 : 0);
  return tier(b) - tier(a) || a.value - b.value || a.id.localeCompare(b.id);
}

/** One drop fact: lost role from his recent weeks. Shared by dropCandidates and waiverClaims. */
export function dropRoleOf(args: {
  injury: string | null | undefined;
  yearsExp: number | null | undefined;
  projected?: ProjectedWeeks | null;
  recent: RecentProduction | null | undefined;
}): { out: boolean; lost_role: boolean; no_return: boolean; recent: { known: number; scored: number; perGame: number | null } | null; projected: ProjectedWeeks | null } {
  const out = isOut(args.injury);
  const r = args.recent ?? null;
  return { out, lost_role: lostRole({ recent: r, out, yearsExp: args.yearsExp, projected: args.projected }), no_return: noReturn({ out, yearsExp: args.yearsExp, projected: args.projected }), recent: r ? { known: r.known, scored: r.scored, perGame: r.perGame } : null, projected: args.projected ?? null };
}

/**
 * The lineup-safe drop candidates, cheapest first by the canonical value
 * (the same scoring number trade pricing reads). Never a player this
 * week's lineup needs (the best healthy players up to the starter count
 * at each position), never IR / reserve, never taxi, never K / DST.
 *
 * Ordered by `compareDrops`: a veteran who has lost his job first, then
 * the least value. The analysts argue from THIS list; they never build
 * another.
 */
export function dropCandidates(args: {
  myPlayerIds: readonly string[];
  reserveIds: readonly string[];
  taxiIds: readonly string[];
  /** Realistic starters per position (canonical effectiveStarterReqs). */
  starterReqs: Partial<Record<Position, number>>;
  facts: (id: string) => DropFact | undefined;
  valueOf: (id: string) => number | undefined;
  /** Recent weeks per player (recentProductionReader). Absent: nobody reads as out of a job. */
  recentOf?: (id: string) => RecentProduction | null;
  /** Sleeper projections for the coming weeks (loadProjectedReader). They decide "will he score" when present. */
  projectedOf?: (id: string) => ProjectedWeeks | null;
  /**
   * The add's value: a player who will not score is lifted to the front only
   * when the add outvalues him (the same gate the brief uses). Coach passes
   * the best free agent's value. Absent: no gate.
   */
  addValue?: number | null;
  /** Which season the move is for (`rosterHorizon`). "next_season": no this-week tier, least value ahead first. */
  horizon?: RosterHorizon;
}): { needed: string[]; candidates: DropCandidate[] } {
  const below = (v: number) => args.addValue == null || v < args.addValue;
  const parked = new Set([...args.reserveIds, ...args.taxiIds]);
  const all = args.myPlayerIds.map((id) => ({ id, f: args.facts(id), v: args.valueOf(id) ?? 0 }));
  const healthy = (p: (typeof all)[number]) => !isOut(p.f?.injury) && !parked.has(p.id);
  const needed = new Set<string>();
  for (const pos of DROP_POSITIONS) {
    const n = args.starterReqs[pos] ?? 0;
    all
      .filter((p) => p.f?.position === pos && healthy(p))
      .sort((a, b) => b.v - a.v)
      .slice(0, n)
      .forEach((p) => needed.add(p.id));
  }
  const candidates = all
    .filter((p) => !needed.has(p.id) && !parked.has(p.id) && p.f?.position != null && DROP_POSITIONS.includes(p.f.position))
    .map((p) => ({
      id: p.id,
      name: p.f?.name ?? p.id,
      position: p.f!.position as Position,
      value: p.v,
      ...dropRoleOf({ injury: p.f?.injury, yearsExp: p.f?.yearsExp, projected: args.projectedOf?.(p.id), recent: args.recentOf?.(p.id) }),
    }))
    .map((c) =>
      args.horizon === "next_season"
        ? { ...c, lost_role: false, no_return: false, value_ahead: valueAhead({ position: c.position, value: c.value, age: args.facts(c.id)?.age }) }
        : { ...c, lost_role: c.lost_role && below(c.value), no_return: c.no_return && below(c.value) },
    )
    .sort(compareDrops);
  return { needed: [...needed], candidates };
}

/**
 * How often he scored lately: "scored in 1 of his last 4 weeks". One known
 * week is said as one week, never "1 of his last 1 weeks". The one phrase
 * for wontScoreLine and Coach's `recent_games`.
 */
export function recentScoredPhrase(r: { known: number; scored: number }): string {
  if (r.known === 1) return `${r.scored > 0 ? "scored" : "did not score"} in his 1 recent week on record`;
  return `scored in ${r.scored} of his last ${r.known} weeks`;
}

/**
 * Why a lost_role player will not score, in plain words: the one phrase the
 * brief, the analysts and Coach print. Projections first ("not projected to
 * play the next 2 weeks, on IR"), else his recent weeks ("healthy, scored in 1
 * of his last 4 weeks").
 */
const injuryTail = (s: string | null | undefined) => {
  const u = (s ?? "").toUpperCase();
  if (!u) return "";
  return u === "IR" || u === "PUP" ? `, on ${u}` : `, ${s!.charAt(0).toUpperCase()}${s!.slice(1).toLowerCase()}`;
};

export function wontScoreLine(c: { injury?: string | null; recent?: { known: number; scored: number } | null; projected?: ProjectedWeeks | null }): string {
  const pj = c.projected;
  if (pj && pj.of > 0 && pj.weeks === 0) return `not projected to play the next ${pj.of === 1 ? "week" : `${pj.of} weeks`}${injuryTail(c.injury)}`;
  return c.recent ? `healthy, ${recentScoredPhrase(c.recent)}` : "healthy, no recent points";
}

/**
 * "projected for 7.2 points a week over the next 2 weeks": a player's projected weekly points, as every
 * drop and keep line prints them. The window is always named: Game Day prints this week's projection
 * alone, so an unlabelled two-week mean read as a second number for the same thing (#868: Rico Dowdle
 * "9.3 points a week" in the brief, "projected 8.4" in Game Day).
 */
export function projectedPtsLine(pj: ProjectedWeeks | null | undefined): string | null {
  if (!pj || pj.of <= 0 || pj.weeks <= 0) return null;
  const pts = (Math.round(pj.perWeek * 10) / 10).toFixed(1);
  return pj.of === 1 ? `projected for ${pts} points in the coming week` : `projected for ${pts} points a week over the next ${pj.of} weeks`;
}

/**
 * Why a player Sleeper projects to score is still the drop: only an empty
 * starting spot justifies it (the stash rule keeps him otherwise). One
 * sentence, printed after the value reason, so the card that cuts him and
 * the card that keeps him in another league read as one rule (Isaiah,
 * 2026-12-07: "drop McMillan" in 12 Man. beside "Keep McMillan" in Europa).
 */
export function emptySpotCostLine(p: { projected?: ProjectedWeeks | null }, position: string): string | null {
  const pts = projectedPtsLine(p.projected);
  return pts ? `He is ${pts}, but a ${position} spot in your lineup is empty, and an empty spot scores 0.` : null;
}
