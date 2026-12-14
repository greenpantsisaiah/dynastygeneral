/**
 * Rookie season read for the inflection cards (CANONICAL, issue #650).
 *
 * Once the NFL regular season is under way a rookie card leads with what
 * the rookie has done, from the canonical season stats: points a game in
 * the league's own reception scoring, the role line from
 * `buildOpportunityProfile` + `describeRole`, and where he ranks among the
 * rookies at his position on rosters in this league. The preseason
 * breakout odds stop printing as current odds.
 */

import {
  buildOpportunityProfile,
  type PlayerSeasonStats,
} from "@/lib/players/season-stats";
import { describeRole } from "@/lib/players/opportunity-read";
import type { InflectionInputs } from "./types";

export type SeasonClock = {
  /** Sleeper nfl_state.season_type: "pre" | "regular" | "post" | "off". */
  seasonType: string | null;
  /** NFL week, 1-based. */
  week: number | null;
};

/** True once the regular season (or playoffs) is under way past week 1. */
export function rookieReadsInSeason(
  clock: SeasonClock | null | undefined,
  gamesPlayed: number,
): boolean {
  if (!clock) return false;
  if (clock.seasonType !== "regular" && clock.seasonType !== "post") return false;
  return gamesPlayed > 0 || (clock.week ?? 0) >= 2;
}

type Scoring = NonNullable<InflectionInputs["rookie_season"]>["scoring_label"];

function ptsFor(stats: PlayerSeasonStats, scoring: Scoring): number | null {
  return scoring === "PPR"
    ? stats.pts_ppr
    : scoring === "half-PPR"
      ? stats.pts_half_ppr
      : stats.pts_std;
}

export function ppgOf(stats: PlayerSeasonStats | undefined, scoring: Scoring): number | null {
  if (!stats) return null;
  const gp = stats.games_played ?? 0;
  const pts = ptsFor(stats, scoring);
  return gp > 0 && pts != null ? pts / gp : null;
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
}

/** Minimum rookies at the position before a rank is worth printing. */
export const MIN_ROOKIES_FOR_RANK = 3;

export function buildRookieSeason(args: {
  playerId: string;
  position: string;
  stats: PlayerSeasonStats | undefined;
  scoring: Scoring;
  /** Every rookie at this position on a roster in this league, with stats. */
  peerStats: Array<{ player_id: string; stats: PlayerSeasonStats | undefined }>;
}): NonNullable<InflectionInputs["rookie_season"]> {
  const { playerId, position, stats, scoring, peerStats } = args;
  const games = stats?.games_played ?? 0;
  const ppg = ppgOf(stats, scoring);
  const role_line = stats ? describeRole(buildOpportunityProfile(stats)) : "";
  let rank_line: string | null = null;
  if (ppg != null) {
    const peers = peerStats
      .map((p) => ({ id: p.player_id, ppg: ppgOf(p.stats, scoring) }))
      .filter((p): p is { id: string; ppg: number } => p.ppg != null);
    if (peers.length >= MIN_ROOKIES_FOR_RANK && peers.some((p) => p.id === playerId)) {
      const rank = 1 + peers.filter((p) => p.ppg > ppg).length;
      rank_line = `${ordinal(rank)} of ${peers.length} rookie ${position}s on rosters in this league in ${scoring} points a game`;
    }
  }
  return { games_played: games, ppg, scoring_label: scoring, role_line, rank_line };
}
