/**
 * "Worth claiming": the weekly brief's waiver pickups (Isaiah, 2026-12-01:
 * "the section about trades includes waiver wire / players to pick up
 * analysis"; spec email-redesign/BUILD_SPEC.md "waiver claims").
 *
 * A claim fires only from facts the engine already has:
 *  - a need at a position: one of the user's top starters there (by value)
 *    is Out / IR / PUP / suspended, or the user has fewer startable players
 *    (startable_counts, the canonical depth) than the league starts there;
 *  - and an unrostered player at that position, on an NFL team and not
 *    injured, whose value beats the user's lowest-value droppable player
 *    there. That player is the named drop.
 *
 * No points projection and no FAAB amount: the bid is "your call" until
 * bids are graded. Pure: build-brief passes everything in.
 */

import type { Position } from "@/lib/strategy/archetypes/schema";

export const WAIVER_POSITIONS: Position[] = ["QB", "RB", "WR", "TE"];
/** Injury statuses that keep a player out this week (Sleeper injury_status). */
const OUT = new Set(["OUT", "IR", "PUP", "SUS", "SUSPENDED", "DOUBTFUL", "COV", "NA"]);
export const isOut = (status: string | null | undefined): boolean => !!status && OUT.has(status.toUpperCase());

export interface WaiverPlayerFact {
  id: string;
  name: string;
  position: Position | null;
  team: string | null;
  injury: string | null;
  /** Sleeper player `status` ("Active", "Inactive", ...). */
  status?: string | null;
}

export interface WaiverClaim {
  leagueId: string;
  leagueName: string;
  position: Position;
  add: { id: string; name: string; team: string | null; value: number };
  drop: { id: string; name: string; value: number } | null;
  /** Why the claim fires, as a plain fact. */
  reason: string;
  reasonKind: "starter_out" | "thin";
  /** Value the add has over the drop (0-100 scale). */
  gain: number;
  /** "Waivers run Wed" style label, or null when the league does not say. */
  runsLabel: string | null;
  faab: boolean;
}

// Sleeper counts waiver_day_of_week from Monday: its default 2 clears Wednesday.
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Sleeper waiver settings to a label. waiver_type 2 = FAAB; waiver_day_of_week 0..6 (Mon..Sun). */
export function waiverRuns(settings: Record<string, unknown> | null | undefined): { label: string | null; faab: boolean } {
  const s = settings ?? {};
  const faab = Number(s.waiver_type) === 2;
  const d = Number(s.waiver_day_of_week);
  const daily = Number(s.daily_waivers) === 1;
  if (daily) return { label: "Waivers run daily", faab };
  return { label: Number.isInteger(d) && d >= 0 && d <= 6 ? `Waivers run ${DAY[d]}` : null, faab };
}

export function waiverClaims(args: {
  leagueId: string;
  leagueName: string;
  settings: Record<string, unknown> | null | undefined;
  /** The user's rostered ids (taxi and reserve included). */
  myPlayerIds: readonly string[];
  /** Ids on the user's IR / reserve (they hold no bench spot, so they are never the drop). */
  reserveIds: readonly string[];
  taxiIds: readonly string[];
  /** Realistic starters per position (canonical effectiveStarterReqs). */
  starterReqs: Partial<Record<Position, number>>;
  /** Canonical startable depth (annotateStartableDepth). */
  startable: Partial<Record<Position, number>> | undefined;
  /** Unrostered players, best first, with facts resolved. */
  available: WaiverPlayerFact[];
  facts: (id: string) => WaiverPlayerFact | undefined;
  valueOf: (id: string) => number | undefined;
}): WaiverClaim[] {
  const runs = waiverRuns(args.settings);
  const reserve = new Set(args.reserveIds);
  const taxi = new Set(args.taxiIds);
  const out: WaiverClaim[] = [];
  const usedAdds = new Set<string>();
  for (const pos of WAIVER_POSITIONS) {
    const need = args.starterReqs[pos] ?? 0;
    if (need <= 0) continue;
    const mine = args.myPlayerIds
      .map((id) => ({ id, f: args.facts(id), v: args.valueOf(id) ?? 0 }))
      .filter((p) => p.f?.position === pos)
      .sort((a, b) => b.v - a.v);
    const starters = mine.slice(0, need);
    const hurt = starters.find((p) => isOut(p.f?.injury) || reserve.has(p.id));
    const startable = args.startable?.[pos];
    const thin = startable != null && startable < need;
    if (!hurt && !thin) continue;
    const starterIds = new Set(starters.map((p) => p.id));
    const droppable = mine.filter((p) => !starterIds.has(p.id) && !reserve.has(p.id) && !taxi.has(p.id));
    const drop = droppable.length ? droppable[droppable.length - 1] : null;
    const floor = drop?.v ?? 0;
    const add = args.available.find(
      (p) => p.position === pos && !!p.team && !isOut(p.injury) && (p.status == null || p.status === "Active") && !usedAdds.has(p.id) && (args.valueOf(p.id) ?? 0) > floor,
    );
    if (!add) continue;
    const addV = args.valueOf(add.id) ?? 0;
    if (addV < 1) continue;
    usedAdds.add(add.id);
    const status = reserve.has(hurt?.id ?? "") && !isOut(hurt?.f?.injury) ? "IR" : (hurt?.f?.injury ?? "Out");
    const role = need === 1 ? `your starting ${pos}` : `one of your ${need} starting ${pos}s`;
    const best = starters[0]?.f?.name;
    const reason = hurt
      ? `${hurt.f?.name ?? "A starter"} (${status}) is ${role}.`
      : `${startable === 0 ? "None" : `Only ${startable}`} of your ${pos}s rank${startable === 1 ? "s" : ""} among the league's starting ${pos}s by value${best ? ` (your best is ${best})` : ""}.`;
    out.push({
      leagueId: args.leagueId,
      leagueName: args.leagueName,
      position: pos,
      add: { id: add.id, name: add.name, team: add.team, value: Math.round(addV) },
      drop: drop ? { id: drop.id, name: drop.f?.name ?? drop.id, value: Math.round(drop.v) } : null,
      reason,
      reasonKind: hurt ? "starter_out" : "thin",
      gain: Math.round(addV - floor),
      runsLabel: runs.label,
      faab: runs.faab,
    });
  }
  return out.sort((a, b) => b.gain - a.gain).slice(0, 1);
}

/** Email cap (BUILD_SPEC: max 2 claims per email; the full list lives in the app). */
export const MAX_EMAIL_CLAIMS = 2;
export function topClaims(all: WaiverClaim[]): WaiverClaim[] {
  return [...all].sort((a, b) => Number(b.reasonKind === "starter_out") - Number(a.reasonKind === "starter_out") || b.gain - a.gain).slice(0, MAX_EMAIL_CLAIMS);
}
