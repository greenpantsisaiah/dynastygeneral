/**
 * Opportunity READ (CANONICAL).
 *
 * Turns the canonical OpportunityProfile (snap share, targets/game, aDOT,
 * red-zone targets, drop rate) for the most-recent two seasons into a
 * display-ready, trend-aware role read. ONE place owns the role-description
 * string AND the rising/falling threshold, so the inflection scorecard
 * signal (buildOpportunitySignal) and the candidate-card detail render
 * cite identical numbers and identical trend calls. No re-derivation.
 *
 * Direction is TREND-based (this season vs last), not an absolute level: a
 * high snap share is normal for a featured starter and says little, but a
 * FALLING role is the leading edge of decline. snap share is primary; when
 * it is absent both seasons, per-game targets is the fallback. With only
 * one season of role data there is no trend, so the level is reported and
 * the trend is "flat" with an honest no-prior-year detail.
 *
 * Type-only dependency on season-stats, so this is safe to import on the
 * server hub render without pulling the fetch/zod machinery into a bundle.
 * Registered in CANONICAL_SOURCES.md.
 *
 * Per the dynasty-canon-keeper grounding (2026-05-25): opportunity is the
 * research-defensible usage signal. This read informs a PROJECTION display,
 * never a value-scale multiplier.
 */

import type { OpportunityProfile, PlayerSeasonStats } from "./season-stats";

/**
 * Role-quality snap share: the share of snaps in the games the player
 * actually played. Use this to JUDGE a role (is he established, did his
 * role grow or shrink), because missed games are availability, not role.
 * The season share (`snap_share`) stays the number Coach cites as "share
 * of the team's season". Falls back to `snap_share` when the profile has
 * no in-games view (older shape, or the season denominator was missing,
 * in which case `snap_share` already is the in-games share).
 */
export function roleSnapShare(p: OpportunityProfile | null | undefined): number | null {
  if (!p) return null;
  return p.snap_share_in_games_played ?? p.snap_share ?? null;
}

// A snap-share swing of >= 7 percentage points (e.g. 65% -> 58%) is a
// material role change; below that is season-to-season noise. The
// per-game-target fallback (used when snap share is absent in either
// season) trips at >= 1.0 target/game.
const SNAP_SHARE_MATERIAL_DELTA = 0.07;
const TARGETS_PG_MATERIAL_DELTA = 1.0;

// A lead role: the player was on the field for at least half of his
// team's snaps in the games he played. This is the structural definition
// of a featured back or a primary receiver (the other half goes to the
// rest of the room), not a value cutoff. A window that frames a player's
// upside as "continued lead role" must see this first (issue #718:
// Justice Hill, 47 and 18 carries, was offered a "continued lead role").
export const LEAD_ROLE_SNAP_SHARE = 0.5;

/**
 * True when either of the last two seasons shows a lead role, false when
 * the role data shows none, null when neither season has role data (the
 * caller then claims no lead role, it does not assume one).
 */
export function hadLeadRole(
  profiles: Array<OpportunityProfile | null | undefined>,
): boolean | null {
  const shares = profiles.map(roleSnapShare).filter((v): v is number => v != null);
  if (shares.length === 0) return null;
  return shares.some((v) => v >= LEAD_ROLE_SNAP_SHARE);
}

/**
 * A receiver's rank in his team's WR room by targets for one season, from
 * the Sleeper /stats rows (season-end team, full-season targets). The
 * stats rows carry no position, so every teammate with targets counts
 * against him unless `positionOf` knows the teammate is not a WR (a TE or
 * back who led the team in targets does not take WR1 from him). Returns
 * null when the season row, its team or its targets are missing.
 *
 * Index the season once with `wrTargetRanker(stats, positionOf)` and call
 * it per player; the index is built on first use.
 */
export function wrTargetRanker(
  stats: Map<string, PlayerSeasonStats> | undefined,
  positionOf: (id: string) => string | null | undefined,
): (playerId: string) => number | null {
  let byTeam: Map<string, Array<{ id: string; targets: number }>> | null = null;
  const index = () => {
    if (byTeam) return byTeam;
    byTeam = new Map();
    for (const row of stats?.values() ?? []) {
      if (!row.team || row.targets == null || row.targets <= 0) continue;
      const pos = (positionOf(row.player_id) ?? "").toUpperCase();
      if (pos && pos !== "WR") continue;
      const list = byTeam.get(row.team) ?? [];
      list.push({ id: row.player_id, targets: row.targets });
      byTeam.set(row.team, list);
    }
    return byTeam;
  };
  return (playerId) => {
    const row = stats?.get(playerId);
    if (!row?.team || row.targets == null) return null;
    const mates = index().get(row.team) ?? [];
    return 1 + mates.filter((m) => m.id !== playerId && m.targets > row.targets!).length;
  };
}

/**
 * True when either of the last two seasons shows the receiver led his
 * team's WR room in targets, false when the rank data shows he did not,
 * null when neither season has a rank (the caller then claims no WR1
 * role; issue #722: Jakobi Meyers was offered "Continued WR1 production").
 */
export function wasTeamWr1(ranks: Array<number | null | undefined>): boolean | null {
  const known = ranks.filter((r): r is number => r != null);
  if (known.length === 0) return null;
  return known.some((r) => r === 1);
}

export type OpportunityTrend = "rising" | "falling" | "flat" | "single_season";

export type OpportunityRead = {
  /** Role readout, e.g. "49% snaps, 4.6 tgt/g, 5 aDOT, 0.4 RZ tgt/g". */
  line: string;
  /** Direction of the year-over-year role change (flat when no prior year). */
  trend: OpportunityTrend;
  /** Plain-English trend detail, e.g. "snap share up 14 pts from 35%". */
  detail: string;
};

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

// Snap-share deltas are reported in percentage POINTS, not percent: a
// 35% -> 49% rise is +14 pts, not +14%. Units matter (BRAND_VOICE rule 3).
function ppt(delta: number): string {
  return `${Math.round(delta * 100)} pts`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Human-readable role readout from a single season's profile. */
export function describeRole(prof: OpportunityProfile): string {
  const parts: string[] = [];
  if (prof.snap_share != null) {
    if (prof.snap_share_basis === "games_played") {
      // Season total unavailable: say which denominator this is.
      parts.push(`${pct(prof.snap_share)} snaps in games played`);
    } else {
      const inGames = prof.snap_share_in_games_played;
      const gp = prof.games_played;
      const gap = inGames != null ? inGames - prof.snap_share : 0;
      parts.push(
        gap >= 0.1 && gp != null
          ? `${pct(prof.snap_share)} snaps (${pct(inGames!)} in ${gp} games played)`
          : `${pct(prof.snap_share)} snaps`,
      );
    }
  }
  if (prof.targets_per_game != null)
    parts.push(`${round1(prof.targets_per_game)} tgt/g`);
  if (prof.adot != null) parts.push(`${round1(prof.adot)} aDOT`);
  if (prof.rz_targets_per_game != null)
    parts.push(`${round1(prof.rz_targets_per_game)} RZ tgt/g`);
  if (prof.drop_rate != null) parts.push(`${pct(prof.drop_rate)} drop rate`);
  return parts.join(", ");
}

/**
 * The shared role read. Returns null when the prior season carries no
 * role data at all (a rookie, an injury year, a pre-rotation season) so
 * callers degrade to data_missing / hide the line gracefully.
 */
export function readOpportunity(args: {
  prev: OpportunityProfile | null;
  prevPrev: OpportunityProfile | null;
}): OpportunityRead | null {
  const { prev, prevPrev } = args;
  const prevHasRole =
    prev != null && (prev.snap_share != null || prev.targets_per_game != null);
  if (!prevHasRole || prev == null) return null;

  const line = describeRole(prev);

  // Trend on role snap share (in games played, so an injury year does not
  // read as a shrinking role) or per-game targets (fallback).
  const prevRole = roleSnapShare(prev);
  const prevPrevRole = roleSnapShare(prevPrev);
  if (prevRole != null && prevPrevRole != null) {
    const delta = prevRole - prevPrevRole;
    // Name the basis when the role share differs from the season share the
    // line leads with, so "36% snaps" next to "stable vs 58%" is not a puzzle.
    const label =
      prev.snap_share != null && Math.abs(prevRole - prev.snap_share) >= 0.005
        ? "snap share in games played"
        : "snap share";
    if (delta >= SNAP_SHARE_MATERIAL_DELTA) {
      return {
        line,
        trend: "rising",
        detail: `${label} up ${ppt(delta)} from ${pct(prevPrevRole)}`,
      };
    }
    if (delta <= -SNAP_SHARE_MATERIAL_DELTA) {
      return {
        line,
        trend: "falling",
        detail: `${label} down ${ppt(Math.abs(delta))} from ${pct(prevPrevRole)}`,
      };
    }
    return {
      line,
      trend: "flat",
      detail: `${label} stable vs ${pct(prevPrevRole)}`,
    };
  }

  if (prev.targets_per_game != null && prevPrev?.targets_per_game != null) {
    const delta = prev.targets_per_game - prevPrev.targets_per_game;
    if (delta >= TARGETS_PG_MATERIAL_DELTA) {
      return {
        line,
        trend: "rising",
        detail: `targets up ${round1(delta)}/g from ${round1(prevPrev.targets_per_game)}`,
      };
    }
    if (delta <= -TARGETS_PG_MATERIAL_DELTA) {
      return {
        line,
        trend: "falling",
        detail: `targets down ${round1(Math.abs(delta))}/g from ${round1(prevPrev.targets_per_game)}`,
      };
    }
    return {
      line,
      trend: "flat",
      detail: `targets stable vs ${round1(prevPrev.targets_per_game)}/g`,
    };
  }

  // Only one season of role data: report the level, claim no direction.
  return {
    line,
    trend: "single_season",
    detail: "one season of role data; no prior-year trend",
  };
}
