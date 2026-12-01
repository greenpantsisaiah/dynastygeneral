/**
 * Free-agent pickup read: per league, which unrostered players are worth
 * claiming for THIS roster, and who to drop for them (issue #307; Isaiah,
 * 2026-12-01: "include available players first", he could not tell which of
 * his players to drop for rookie TEs Jack Endries and Sam Roush).
 *
 * Pure: it composes what the league build already computed, and fetches
 * nothing.
 *   - pool: `pricedPool.available` (getAvailablePlayers outside a live draft
 *     excludes every rostered player, so it IS the unrostered pool; K and DST
 *     only where the league rosters them)
 *   - values: `pricedPool.playerValuesById`, the one value seam (0 to 100 value
 *     points, TE premium already in it). No second value source.
 *   - format: `buildFormatRulesFromSnapshot` (K / DST gate, QB guard)
 *   - roster: snapshot `player_ids` / `taxi_player_ids` / `reserve_player_ids`
 *     plus the raw roster's `starters`
 *
 * A claim is made only when its value beats the named drop by at least
 * PICKUP_MIN_GAIN, or needs no drop (open taxi slot for a rookie, open bench
 * spot). A league with no claim says what was checked (owner rule OR11).
 *
 * Scope: values are dynasty trade values, so the read covers dynasty and
 * keeper leagues. Redraft and best ball say why they are not read.
 */

import { buildFormatRulesFromSnapshot } from "@/lib/engine/llm-contract";
import type { AvailablePlayer } from "@/lib/players/available";
import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";

/**
 * Claim value must beat the drop by this many value points (0 to 100).
 * FIXME: hardcoded, no canonical yet. A product floor, same size as the trade
 * card's MIN_CARD_VALUE_KEPT (a 1 to 2 point gap is inside the value noise);
 * register it with the stats steward when claim outcomes are graded.
 */
export const PICKUP_MIN_GAIN = 3;
/** Never more than this many claims per league / per email (scannability, like MAX_CARDS). */
export const MAX_PICKUPS_PER_LEAGUE = 2;
export const MAX_PICKUPS = 4;
/** Unrostered players compared per league (best by value). */
const POOL_CHECKED = 25;

export type PickupMove = "taxi" | "open_spot" | "drop";

export interface PickupPlayer {
  id: string;
  name: string;
  position: string;
  team: string | null;
  /** Value points on the engine's 0 to 100 scale (the value seam). */
  value: number;
}

export interface PickupClaim {
  leagueId: string;
  leagueName: string;
  claim: PickupPlayer;
  move: PickupMove;
  /** The named drop; null for taxi and open-spot moves. */
  drop: PickupPlayer | null;
  /** Claim value minus drop value (the claim value when nothing is dropped). */
  gain: number;
  /** The sentence the email and the app print. */
  line: string;
}

export type PickupStatus = "claims" | "none" | "not_read";

export interface LeaguePickups {
  leagueId: string;
  leagueName: string;
  status: PickupStatus;
  claims: PickupClaim[];
  /** One plain line: what was checked (no claims) or why the league is not read. */
  checked: string;
}

/** Raw-roster facts the snapshot does not carry. */
export interface PickupRoster {
  /** roster.starters (Sleeper writes "0" for an empty slot). */
  starterIds: string[];
}

export const valuePts = (v: number): string => {
  const n = Math.round(v);
  return n < 1 ? "no trade value" : `${n} value point${n === 1 ? "" : "s"}`;
};
const tag = (p: PickupPlayer): string => [p.position, p.team].filter(Boolean).join(", ");

export function pickupLine(c: Pick<PickupClaim, "claim" | "move" | "drop">): string {
  const who = `${c.claim.name} (${tag(c.claim)}, ${valuePts(c.claim.value)})`;
  if (c.move === "taxi") return `Claim ${who} and put him on taxi. No drop needed.`;
  if (c.move === "open_spot") return `Claim ${who}. You have an open bench spot, so no drop is needed.`;
  const d = c.drop!;
  return `Claim ${who} and drop ${d.name} (${tag(d)}, ${valuePts(d.value)}).`;
}

export interface BuildPickupsArgs {
  leagueId: string;
  leagueName: string;
  kind: "dynasty" | "keeper" | "redraft" | "best_ball";
  snapshot: LeagueSnapshot;
  available: AvailablePlayer[];
  valuesById: Record<string, number>;
  roster: PickupRoster;
  /** Name, team and fantasy position (playerPosition canonical) for a rostered player id. */
  playerOf: (id: string) => { name: string; position: string | null; team: string | null; age?: number | null } | null;
  /** league.roster_positions (bench capacity). */
  rosterPositions: string[];
}

const notRead = (a: BuildPickupsArgs, why: string): LeaguePickups => ({
  leagueId: a.leagueId,
  leagueName: a.leagueName,
  status: "not_read",
  claims: [],
  checked: `${a.leagueName}: ${why}`,
});

export function buildLeaguePickups(a: BuildPickupsArgs): LeaguePickups {
  if (a.kind === "best_ball") return notRead(a, "best ball sets your lineup for you, so a pickup here is not read.");
  if (a.kind === "redraft") return notRead(a, "redraft pickups need weekly points, and the values here are dynasty values, so they are not read.");
  const snap = a.snapshot;
  if (snap.draft.status === "drafting" || snap.draft.status === "paused") return notRead(a, "the draft is still running, so there is no free-agent pool yet.");
  const me = snap.rosters.find((r) => r.is_me);
  if (!me) return notRead(a, "no roster was found for you.");

  const fmt = buildFormatRulesFromSnapshot(snap);
  const valueOf = (id: string) => a.valuesById[id] ?? 0;
  const rostered = new Set(snap.rosters.flatMap((r) => r.player_ids));
  const taxi = new Set(me.taxi_player_ids ?? []);
  const reserve = new Set(me.reserve_player_ids ?? []);
  const starters = new Set(a.roster.starterIds.filter((id) => id && id !== "0"));

  // Droppable: active bench, not a starter, not IR / taxi, not a K or DST.
  const drops: PickupPlayer[] = [];
  const ageOf = new Map<string, number>();
  for (const id of me.player_ids) {
    if (taxi.has(id) || reserve.has(id) || starters.has(id)) continue;
    const p = a.playerOf(id);
    if (!p) continue;
    const pos = p.position;
    if (!pos || pos === "K" || pos === "DST") continue;
    drops.push({ id, name: p.name, position: pos, team: p.team, value: valueOf(id) });
    if (typeof p.age === "number") ageOf.set(id, p.age);
  }
  // Equal value: drop the older player (a young asset keeps more upside).
  drops.sort((x, y) => x.value - y.value || (ageOf.get(y.id) ?? 0) - (ageOf.get(x.id) ?? 0) || x.id.localeCompare(y.id));
  const weakest = drops[0] ?? null;

  const activeCount = me.player_ids.filter((id) => !taxi.has(id) && !reserve.has(id)).length;
  const capacity = a.rosterPositions.filter((p) => p !== "IR" && p !== "TAXI").length;
  let benchOpen = Math.max(0, capacity - activeCount);
  const taxiSlots = fmt.has_taxi ? fmt.taxi_slots : 0;
  let taxiOpen = Math.max(0, taxiSlots - taxi.size);

  const qbCount = me.position_counts?.QB ?? 0;
  const pool = a.available
    .filter((p) => !rostered.has(p.id))
    .filter((p) => {
      const pos = (p.position ?? "").toUpperCase();
      if (pos === "K") return fmt.has_k;
      if (pos === "DST" || pos === "DEF") return fmt.has_dst;
      if (pos === "QB" && !fmt.is_superflex && qbCount > fmt.qb_starters_max) return false;
      return true;
    })
    .map((p) => ({ p, v: valueOf(p.id) }))
    .sort((x, y) => y.v - x.v || x.p.id.localeCompare(y.p.id))
    .slice(0, POOL_CHECKED);

  const claims: PickupClaim[] = [];
  const remaining = [...drops];
  for (const { p, v } of pool) {
    if (claims.length >= MAX_PICKUPS_PER_LEAGUE) break;
    // Taxi accepts a rookie (years_exp 0). taxi_years 0 means no year limit in
    // Sleeper, and a rookie fits any limit, so years_exp 0 is the whole test.
    const claim: PickupPlayer = { id: p.id, name: p.name, position: p.position ?? "", team: p.team, value: v };
    let move: PickupMove;
    let drop: PickupPlayer | null = null;
    if (v < PICKUP_MIN_GAIN) break;
    if (p.is_rookie && taxiOpen > 0) {
      move = "taxi";
      taxiOpen--;
    } else if (benchOpen > 0) {
      move = "open_spot";
      benchOpen--;
    } else if (remaining.length > 0 && v - remaining[0].value >= PICKUP_MIN_GAIN) {
      move = "drop";
      drop = remaining.shift()!;
    } else break;
    const partial = { claim, move, drop };
    claims.push({
      leagueId: a.leagueId,
      leagueName: a.leagueName,
      ...partial,
      gain: v - (drop?.value ?? 0),
      line: pickupLine(partial),
    });
  }

  if (claims.length > 0) return { leagueId: a.leagueId, leagueName: a.leagueName, status: "claims", claims, checked: "" };

  const best = pool[0];
  const n = pool.length;
  let checked: string;
  if (n === 0) checked = `${a.leagueName}: no unrostered player to compare.`;
  else if (best.v < PICKUP_MIN_GAIN) {
    checked = `${a.leagueName}: checked the ${n} best unrostered players. The best, ${best.p.name} (${tag({ position: best.p.position ?? "", team: best.p.team } as PickupPlayer)}), has ${valuePts(best.v)}, too little to claim.`;
  } else if (!weakest && benchOpen === 0 && taxiOpen === 0) {
    checked = `${a.leagueName}: checked the ${n} best unrostered players, led by ${best.p.name} (${valuePts(best.v)}). Your bench has nobody to drop for him.`;
  } else if (weakest) {
    checked = `${a.leagueName}: checked the ${n} best unrostered players, led by ${best.p.name} (${valuePts(best.v)}). None beats your weakest bench player, ${weakest.name} (${valuePts(weakest.value)}), by ${PICKUP_MIN_GAIN} value points.`;
  } else {
    checked = `${a.leagueName}: checked the ${n} best unrostered players, led by ${best.p.name} (${valuePts(best.v)}). Nothing clears the ${PICKUP_MIN_GAIN} value point gain needed to claim.`;
  }
  return { leagueId: a.leagueId, leagueName: a.leagueName, status: "none", claims: [], checked };
}

/** The claims the email carries: best gain first, capped overall. */
export function topPickups(leagues: Array<{ pickups?: LeaguePickups | null }>): PickupClaim[] {
  return leagues
    .flatMap((l) => l.pickups?.claims ?? [])
    .sort((x, y) => y.gain - x.gain || x.claim.id.localeCompare(y.claim.id))
    .slice(0, MAX_PICKUPS);
}
