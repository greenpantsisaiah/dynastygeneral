/**
 * THE free agent for a hole (#485, #476, #491). One picker names the player for
 * an empty or lost starting spot everywhere: the weekly brief's empty-slot
 * claim ("Worth claiming"), the Game Day lineup fix, /home, the /lineup page
 * and Coach's lineup call. Two pickers named Marcus Mariota in the Game Day
 * lineup fix and Mason Rudolph in the waiver claim for the same 12 Man. QB hole
 * (Dec 7 snapshot): the claim ranked the pool by dynasty value, the fix by role.
 *
 * Who qualifies (a player with a job this week, never dynasty value alone:
 * design-qa on #332, Kendre Miller): the ruled-out starter's own backup, a
 * depth-chart starter, a player who scored in SCORED_WEEKS_FOR_ROLE of his
 * last RECENT_WEEKS, or one Sleeper projects above 0 this week. On an NFL
 * team, healthy, Active, at a position the slot takes, and (when a clock is
 * given) his game kicks off after it.
 *
 * Order: the starter's backup first (he inherits the job; Sleeper's
 * projection still credits the Out starter and has no row for the backup:
 * Daniels Out, projected, Mariota no row), then this week's projection
 * when the read is known (a missing row is 0), then recent points per week.
 *
 * UNMEASURED RULE (design-qa on #494, routed to stats-steward): a backup is
 * RANKED on the Out starter's projection (startsFor). Nothing measured says a
 * backup scores what the starter was projected to. The number is never printed
 * as the backup's: `pointsFrom` names the starter and copy says Sleeper still
 * projects him and has no projection for the backup.
 *
 * A preferred id (the brief's pinned claim) that qualifies is taken first, so
 * /home and Game Day name the add the email named.
 */

import type { Position } from "@/lib/strategy/archetypes/schema";
import { hasRecentRole, type RecentProduction } from "@/lib/players/recent-production";

export interface HoleCandidate {
  id: string;
  name: string;
  position: Position | null;
  team: string | null;
  injury: string | null;
  status?: string | null;
  /** Sleeper depth chart slot (1 = starter). */
  depthOrder?: number | null;
  /**
   * He is his team's next man at his position and the starter is ruled out
   * (waiver-pool.ts). Sleeper keeps projecting the Out starter and has no row
   * for the backup, so the backup is ranked and compared on the starter's
   * projection (Finders Keepers, Dec 7: Mariota, Daniels Out, had no row and
   * lost a superflex spot to a WR projected 8.5).
   */
  startsFor?: { id: string; name: string; injury: string } | null;
}

export interface HoleStarter {
  name: string;
  team: string | null;
  pos: Position | null;
  depthOrder: number | null;
}

export interface HolePick<C extends HoleCandidate = HoleCandidate> {
  c: C;
  /** His game, when a schedule was given. */
  kickoff: Date | null;
  /** Why him, in a few words: "Jayden Daniels's backup", "projected 11.6 points this week", "21.8 last week". */
  reason: string;
  basis: "preferred" | "backup" | "projection" | "role" | "depth";
  /** The projection he was ranked on (his own, or the Out starter's he steps in for); null when none is known. */
  points: number | null;
  /** `points` is the ruled-out starter's projection (Sleeper has none for him): name that starter, never print it as his. */
  pointsFrom: string | null;
}

const fmtPts = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/**
 * Rank the free agents who can fill one hole, best first. Pure. `used` holds
 * ids already named for another hole this week (one pickup per player).
 */
export function rankHoleFreeAgents<C extends HoleCandidate>(
  candidates: readonly C[],
  ctx: {
    positions: readonly string[];
    /** The starter who left the hole (his backup goes first); null for an empty slot. */
    starter?: HoleStarter | null;
    /** His game must kick off after this (the slot's clock). Needs kickoffOf. */
    after?: Date | null;
    kickoffOf?: (team: string) => Date | null | undefined;
    recentOf?: (id: string) => RecentProduction | null;
    /** This week's projection, scored for the league. Undefined: the read failed, rank on role. */
    projectionOf?: ((id: string) => number) | null;
    /** The week being set: "21.8 last week" only when his last score was the week before. */
    week?: number;
    used?: ReadonlySet<string>;
    /** Ids to take first when they qualify (the brief's pinned claim adds). */
    prefer?: readonly string[];
  },
): HolePick<C>[] {
  const projKnown = !!ctx.projectionOf;
  const out: Array<HolePick<C> & { backup: boolean; pts: number; avg: number }> = [];
  for (const c of candidates) {
    if (ctx.used?.has(c.id) || !c.position || !c.team || c.injury || (c.status != null && c.status !== "Active")) continue;
    if (!ctx.positions.includes(c.position)) continue;
    let kickoff: Date | null = null;
    if (ctx.kickoffOf) {
      kickoff = ctx.kickoffOf(c.team) ?? null;
      if (!kickoff) continue; // no game this week
      if (ctx.after && kickoff.getTime() <= ctx.after.getTime()) continue;
    }
    const s = ctx.starter;
    // His backup: the next man below the ruled-out starter. A free agent listed AHEAD of the starter is not
    // his backup (#332 review: Sam Roush is CHI's TE1, over Colston Loveland).
    const backup = !!s && s.team === c.team && s.pos === c.position && c.depthOrder != null && s.depthOrder != null && c.depthOrder === s.depthOrder + 1;
    const r = ctx.recentOf?.(c.id) ?? null;
    const role = hasRecentRole(r);
    const own = ctx.projectionOf?.(c.id) ?? 0;
    // A backup stepping in for a ruled-out starter is ranked on that starter's projection (startsFor).
    const inherited = own <= 0 && c.startsFor ? ctx.projectionOf?.(c.startsFor.id) ?? 0 : 0;
    const pts = own > 0 ? own : inherited;
    const stepsIn = !backup && !!c.startsFor && own <= 0;
    const projected = projKnown && pts > 0;
    const depth = c.depthOrder === 1;
    if (!backup && !role && !projected && !depth) continue;
    const basis: HolePick["basis"] = backup ? "backup" : projected ? "projection" : role ? "role" : "depth";
    const reason = backup
      ? `${s!.name}'s backup`
      : stepsIn && projected
        ? `${c.startsFor!.name}'s backup`
        : projected
        ? `projected ${fmtPts(pts)} points this week`
        : role
          ? ctx.week != null && r!.lastWeek === ctx.week - 1 ? `${fmtPts(r!.last)} last week` : `${fmtPts(r!.avg)} a game over his last ${r!.known}`
          : `${c.team}'s starting ${c.position}`;
    out.push({ c, kickoff, reason, basis, backup, pts, avg: r?.avg ?? -1, points: projKnown && pts > 0 ? pts : null, pointsFrom: projKnown && own <= 0 && inherited > 0 ? c.startsFor!.name : null });
  }
  out.sort((a, b) => Number(b.backup) - Number(a.backup) || b.pts - a.pts || b.avg - a.avg);
  const prefer = ctx.prefer ?? [];
  const firstPref = prefer.map((id) => out.find((o) => o.c.id === id)).find((o) => !!o);
  const ranked = firstPref ? [firstPref, ...out.filter((o) => o !== firstPref)] : out;
  return ranked.map(({ c, kickoff, reason, basis, points, pointsFrom }, i) => ({ c, kickoff, reason, basis: i === 0 && firstPref ? "preferred" : basis, points, pointsFrom }));
}

/** The one free agent for a hole, or null when nobody qualifies. */
export function pickHoleFreeAgent<C extends HoleCandidate>(candidates: readonly C[], ctx: Parameters<typeof rankHoleFreeAgents<C>>[1]): HolePick<C> | null {
  return rankHoleFreeAgents(candidates, ctx)[0] ?? null;
}

/**
 * Why a preferred add (the brief's claim) is not this hole's pick, in words:
 * "is listed Out", "has no game this week". Null when he would qualify or does
 * not play a position the hole takes. `c` undefined: he is not in the free
 * agent read any more (rostered or released).
 */
export function whyNotHolePick(
  c: HoleCandidate | undefined,
  position: Position | null,
  ctx: Pick<Parameters<typeof rankHoleFreeAgents>[1], "positions" | "after" | "kickoffOf" | "recentOf" | "projectionOf" | "starter" | "used">,
): string | null {
  if (!position || !ctx.positions.includes(position)) return null;
  if (!c) return "is no longer a free agent";
  if (ctx.used?.has(c.id)) return "is the pickup for another hole";
  if (c.injury) return `is listed ${c.injury}`;
  if (!c.team || (c.status != null && c.status !== "Active")) return "is not on an active NFL roster";
  if (ctx.kickoffOf) {
    const k = ctx.kickoffOf(c.team);
    if (!k) return "has no game this week";
    if (ctx.after && k.getTime() <= ctx.after.getTime()) return "plays before this spot locks";
  }
  return rankHoleFreeAgents([c], ctx).length ? null : "has no role this week";
}
