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
}

export interface DropCandidate {
  id: string;
  name: string;
  position: Position;
  value: number;
  /** Out this week (injury status), so cutting him costs nothing this week. */
  out: boolean;
}

/**
 * The lineup-safe drop candidates, cheapest first by the canonical value
 * (the same scoring number trade pricing reads). Never a player this
 * week's lineup needs (the best healthy players up to the starter count
 * at each position), never IR / reserve, never taxi, never K / DST.
 *
 * Ordering is the Moneyballer's read (lose the least value). Other
 * analysts may argue for a different pick from this list (an aging
 * veteran, a player with no role); they argue from THIS list, they do
 * not build another.
 */
export function dropCandidates(args: {
  myPlayerIds: readonly string[];
  reserveIds: readonly string[];
  taxiIds: readonly string[];
  /** Realistic starters per position (canonical effectiveStarterReqs). */
  starterReqs: Partial<Record<Position, number>>;
  facts: (id: string) => DropFact | undefined;
  valueOf: (id: string) => number | undefined;
}): { needed: string[]; candidates: DropCandidate[] } {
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
    .sort((a, b) => a.v - b.v || a.id.localeCompare(b.id))
    .map((p) => ({ id: p.id, name: p.f?.name ?? p.id, position: p.f!.position as Position, value: p.v, out: isOut(p.f?.injury) }));
  return { needed: [...needed], candidates };
}
