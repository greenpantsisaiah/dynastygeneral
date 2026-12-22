/**
 * THE lead-item ranking (#977): what leads /home's headline and the weekly
 * brief's subject when a manager has several leagues. One function, two
 * readers, so the inbox and the page never lead with different leagues.
 *
 * Order: what this week's game is worth first (title game, then a live
 * playoff game, then a consolation game with stakes, then none), and inside a
 * tier a move beats a hold, and a hold beats a contingency with no move
 * ("if X is ruled out ... nothing to add").
 *
 * Council run 5 (Dec 20, week 15): the brief subject read "add Jam Miller in
 * Dynasty Disasters" (0-14, consolation) and /home led with a no-move
 * contingency there, while Imaginary Football and 777. played round 1.
 *
 * Pure and client-safe.
 */
import type { PlayoffStatusKind } from "@/lib/sleeper/playoff-status";

/**
 * A league's stakes this week, from the bracket state the surface already loads.
 * `consolationStakes` is the seam for the per-league stakes object (#846): false
 * means a consolation game that changes no placement and no pick. Left out
 * (that object has not shipped), a consolation game counts as having stakes.
 */
export interface LeadStakes {
  kind: PlayoffStatusKind | null | undefined;
  final?: boolean;
  consolationStakes?: boolean;
}

/** Title game. */
export const TITLE_GAME_TIER = 3;
/** A winners-bracket game this week: the tier a "live playoff game" starts at. */
export const LIVE_PLAYOFF_TIER = 2;

/** 3 title game, 2 live playoff game, 1 consolation game with stakes, 0 anything else (regular season, bye, out, champion). */
export function stakesTier(s: LeadStakes | null | undefined): number {
  if (!s?.kind) return 0;
  if (s.kind === "alive") return s.final ? TITLE_GAME_TIER : LIVE_PLAYOFF_TIER;
  if (s.kind === "consolation") return s.consolationStakes === false ? 0 : 1;
  return 0;
}

/** A move (do this), a hold (do nothing, with a reason), or a contingency with no move in it. */
export type LeadForm = "move" | "hold" | "contingency";
const FORM_RANK: Record<LeadForm, number> = { move: 0, hold: 1, contingency: 2 };

export interface LeadKey {
  tier: number;
  form: LeadForm;
}

/**
 * Candidates in lead order: higher tier first, then move, hold, contingency.
 * Stable: inside a key, each surface's own order (lock time, claim rank) stands.
 */
export function rankLead<T>(items: readonly T[], key: (t: T) => LeadKey): T[] {
  return items
    .map((t, i) => ({ t, i, k: key(t) }))
    .sort((a, b) => b.k.tier - a.k.tier || FORM_RANK[a.k.form] - FORM_RANK[b.k.form] || a.i - b.i)
    .map((x) => x.t);
}

/**
 * True when a live playoff game should lead instead of `best`: some league plays
 * one this week (tier 2 or more) and the best candidate is from a lower tier, or
 * is only a contingency. With no candidate, any live playoff game leads.
 */
export function playoffGameLeads(best: LeadKey | null, liveTiers: readonly number[]): boolean {
  const live = Math.max(0, ...liveTiers);
  if (live < LIVE_PLAYOFF_TIER) return false;
  if (!best) return true;
  return best.tier < live || best.form === "contingency";
}
