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
import { normCdf, shrinkPpg } from "@/lib/email/game-day/lineup";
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

export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
}

/** Minimum rookies at the position before a rank is worth printing. */
export const MIN_ROOKIES_FOR_RANK = 3;

/**
 * Games before a season rate counts toward the startable line. Mirrors
 * `MIN_GAMES` in email/game-day/lineup.ts (the start/sit rate floor).
 */
export const LINE_MIN_GAMES = 3;

/** Points a game of the last startable player at a position in this league. */
export type StartableLine = {
  position: string;
  /** His points a game in the league's scoring. */
  ppg: number;
  /** Which rostered player sets the line: teams x realistic starters. */
  slots: number;
};

/**
 * The startable line at each position (CANONICAL, 2026-12-15 design-qa on
 * #743). Rank-based, like the startable tier in `buildPositionDepth`: the
 * league starts `teams x realistic starters` players at a position, so the
 * line is the points a game of that player among everyone rostered in the
 * league with at least LINE_MIN_GAMES games. A rookie who scores at or above
 * it is producing a starter's output; one far below it has not broken out,
 * however he ranks among rookies. Null for a position with too few rated
 * players to fill its starts.
 */
export function startableLines(args: {
  rosteredIds: Iterable<string>;
  positionOf: (id: string) => string | null;
  statsById: Map<string, PlayerSeasonStats> | undefined;
  scoring: Scoring;
  /** Starts per week leaguewide at each position (teams x realistic starters). */
  slotsByPosition: Partial<Record<string, number>>;
}): Map<string, StartableLine> {
  const byPos = new Map<string, number[]>();
  const seen = new Set<string>();
  for (const id of args.rosteredIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const pos = args.positionOf(id);
    if (!pos || !args.slotsByPosition[pos]) continue;
    const stats = args.statsById?.get(id);
    if (!stats || (stats.games_played ?? 0) < LINE_MIN_GAMES) continue;
    const ppg = ppgOf(stats, args.scoring);
    if (ppg == null) continue;
    const list = byPos.get(pos) ?? [];
    list.push(ppg);
    byPos.set(pos, list);
  }
  const out = new Map<string, StartableLine>();
  for (const [pos, list] of byPos) {
    const slots = args.slotsByPosition[pos] ?? 0;
    if (slots < 1 || list.length < slots) continue;
    list.sort((a, b) => b - a);
    out.set(pos, { position: pos, ppg: list[slots - 1], slots });
  }
  return out;
}

export function buildRookieSeason(args: {
  playerId: string;
  position: string;
  stats: PlayerSeasonStats | undefined;
  scoring: Scoring;
  /** Every rookie at this position on a roster in this league, with stats. */
  peerStats: Array<{ player_id: string; stats: PlayerSeasonStats | undefined }>;
  /** The startable line at his position in this league (`startableLines`). */
  line?: StartableLine | null;
}): NonNullable<InflectionInputs["rookie_season"]> {
  const { playerId, position, stats, scoring, peerStats } = args;
  const games = stats?.games_played ?? 0;
  const ppg = ppgOf(stats, scoring);
  const role_line = stats ? describeRole(buildOpportunityProfile(stats)) : "";
  let rank_line: string | null = null;
  let rank: number | null = null;
  let of: number | null = null;
  if (ppg != null) {
    const peers = peerStats
      .map((p) => ({ id: p.player_id, ppg: ppgOf(p.stats, scoring) }))
      .filter((p): p is { id: string; ppg: number } => p.ppg != null);
    if (peers.length >= MIN_ROOKIES_FOR_RANK && peers.some((p) => p.id === playerId)) {
      rank = 1 + peers.filter((p) => p.ppg > ppg).length;
      of = peers.length;
      rank_line = `${ordinal(rank)} of ${peers.length} rookie ${position}s on rosters in this league in ${scoring} points a game`;
    }
  }
  const opp = stats ? buildOpportunityProfile(stats) : null;
  return {
    games_played: games,
    ppg,
    scoring_label: scoring,
    role_line,
    rank_line,
    rank,
    of,
    snap_share_in_games: opp?.snap_share_in_games_played ?? opp?.snap_share ?? null,
    line_ppg: args.line?.ppg ?? null,
    line_slots: args.line?.slots ?? null,
  };
}

/**
 * Games after which this season's production carries its full weight in the
 * rookie split. FIXME: hardcoded, no canonical yet (stats-steward to fit it
 * against rookie Year-2 outcomes); 10 games is most of a fantasy regular
 * season.
 */
export const PRODUCTION_FULL_GAMES = 10;
/** The most weight this season's production takes; the preseason read keeps the rest. */
export const PRODUCTION_MAX_WEIGHT = 0.8;

/**
 * The rookie's breakout chance once his season counts (2026-12-15: Carnell
 * Tate, 1st of 23 rookie WRs at 15.2 points a game, still read 39%
 * breakout in week 15). A Year-1 breakout is a starter's output
 * (`rookie_breakout_odds@v1`): his points a game at or above the startable
 * line at his position in this league. The production read is the chance
 * his true rate clears that line, from the start/sit model's own shrinkage
 * (`shrinkPpg` toward the position mean, `normCdf`), so a few good games do
 * not read as a breakout and a rookie far under the line never does,
 * however he ranks among rookies (design-qa on #743: Matt Hibner, 3rd of 9
 * rookie TEs at 2.4 points a game, read 56%). That read moves the preseason
 * split by up to 80%, reached at 10 games. Null with no line or no games.
 */
export function productionSplit(
  season: {
    games_played: number;
    ppg?: number | null;
    line_ppg?: number | null;
  },
  position: string,
  preseasonA: number,
): { pA: number; pProd: number; weight: number } | null {
  if (season.games_played <= 0 || season.ppg == null || season.line_ppg == null) return null;
  const read = shrinkPpg(position, season.games_played, season.ppg);
  if (!read) return null;
  const pProd = normCdf((read.shrunk - season.line_ppg) / Math.sqrt(read.var));
  const weight = Math.min(season.games_played / PRODUCTION_FULL_GAMES, 1) * PRODUCTION_MAX_WEIGHT;
  return { pA: preseasonA * (1 - weight) + pProd * weight, pProd, weight };
}

/**
 * Snap share in his games at or above which a rookie holds a real role, the
 * taxi read's `ESTABLISHED_SNAP_SHARE` (coach/taxi-advisable.ts). Under
 * SMALL_ROLE_SNAP_SHARE the room is holding him back. FIXME: hardcoded, no
 * canonical yet for the small-role bar (stats-steward).
 */
export const ROLE_SNAP_SHARE = 0.5;
export const SMALL_ROLE_SNAP_SHARE = 0.25;
