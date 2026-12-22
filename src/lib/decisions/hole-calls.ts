/**
 * One answer per lineup hole (#1036).
 *
 * A starting spot that is empty, or held by a starter who can't play, is this
 * week's lineup question. Two builders used to answer it: the lineup builder
 * (`buildLeagueLineup`: bench fit, FLEX slide, free agent and his drop, or "no
 * pickup worth a cut") and the brief's claim card (`waiverClaims`: its own add
 * and its own value-ordered drop). On one page they disagreed: 777. read
 * "nobody outside this week's lineup can be cut for free agent Colby Parkinson"
 * beside "Add Colby Parkinson, drop Bucky Irving"; 12 Man. named two different
 * adds and drops for one empty RB spot.
 *
 * The lineup builder's answer is the one answer. A claim about a hole the lineup
 * builder answered shows only when it names the same add and the same drop; any
 * other claim for that hole is not shown (the lineup card carries the move or the
 * hold). Claims that are not about this week's lineup (value stashes, upgrades
 * that would not start) are untouched.
 *
 * Read by /home and the league page (`composeWeekDecisions`, through the lineup
 * desk's `holeCalls`) and by the Game Day email (`composeGameDayEmail`).
 */
import type { Position } from "@/lib/strategy/archetypes/schema";
import { SLOT_ELIGIBLE, type LeagueLineup } from "@/lib/email/game-day/lineup";

/** The lineup builder's answer for one hole. `add` null: a bench player, a slide, or nobody (a hold). */
export interface HoleCall {
  leagueId: string;
  slot: string;
  /** The position of the starter who can't play; null for an empty spot (any position the slot takes). */
  position: Position | null;
  positions: Position[];
  add: { id: string; name: string } | null;
  drop: { id: string; name: string } | null;
}

/** Every hole in one league and how the lineup builder filled it. */
export function holeCalls(l: LeagueLineup): HoleCall[] {
  const calls: HoleCall[] = [];
  for (const f of l.fixes) {
    if (f.kind !== "cant_play" && f.kind !== "empty") continue;
    const fa = f.replacement ? null : (f.freeAgent ?? null);
    calls.push({
      leagueId: l.leagueId,
      slot: f.slot,
      position: (f.starter?.pos as Position | null | undefined) ?? null,
      positions: SLOT_ELIGIBLE[f.slot] ?? [],
      add: fa ? { id: fa.id, name: fa.name } : null,
      drop: fa?.drop ? { id: fa.drop.id, name: fa.drop.name } : null,
    });
  }
  for (const h of l.fullHolds ?? []) {
    if (h.kind !== "cant_play" && h.kind !== "empty") continue;
    if (calls.some((c) => c.slot === h.slot && (c.position ?? null) === ((h.starter?.pos as Position | null | undefined) ?? null))) continue;
    calls.push({
      leagueId: l.leagueId,
      slot: h.slot,
      position: (h.starter?.pos as Position | null | undefined) ?? null,
      positions: SLOT_ELIGIBLE[h.slot] ?? [],
      add: null,
      drop: null,
    });
  }
  return calls;
}

type ClaimShape = {
  leagueId: string;
  position: Position;
  reasonKind?: "empty_slot" | "stash" | "thin";
  startsThisWeek?: boolean;
  add: { id: string; name: string };
  drop: { id: string; name: string } | null;
};

/** The hole this claim is about, when the lineup builder answered one: an empty-spot claim, or a claim that starts this week at a position with a hole. */
export function holeFor(c: ClaimShape, calls: HoleCall[]): HoleCall | null {
  if (c.reasonKind !== "empty_slot" && !c.startsThisWeek) return null;
  const here = calls.filter((h) => h.leagueId === c.leagueId);
  return here.find((h) => h.position === c.position) ?? here.find((h) => h.position == null && h.positions.includes(c.position)) ?? null;
}

/** True when the claim names exactly the lineup builder's add and drop for its hole. */
export function claimMatchesHole(c: ClaimShape, h: HoleCall): boolean {
  return h.add?.id === c.add.id && (h.drop?.id ?? null) === (c.drop?.id ?? null);
}

/**
 * The claims to show beside this week's lineup: a claim about a hole the lineup builder answered stays only when it
 * names the same add and drop. `superseded` lists the rest, with the lineup's answer, for tests and logs.
 */
export function claimsBesideLineup<T extends ClaimShape>(claims: T[], calls: HoleCall[]): { kept: T[]; superseded: Array<{ claim: T; hole: HoleCall }> } {
  const kept: T[] = [];
  const superseded: Array<{ claim: T; hole: HoleCall }> = [];
  for (const c of claims) {
    const h = holeFor(c, calls);
    if (h && !claimMatchesHole(c, h)) superseded.push({ claim: c, hole: h });
    else kept.push(c);
  }
  return { kept, superseded };
}
