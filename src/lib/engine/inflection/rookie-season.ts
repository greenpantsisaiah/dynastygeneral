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
import { countNoun } from "@/lib/voice/count-noun";
import { describeRole } from "@/lib/players/opportunity-read";
import { normCdf, PPG_PRIOR } from "@/lib/email/game-day/lineup";
import { knownAbsenceGames } from "@/lib/strategy/verdict/from-sleeper";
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
  if (gp <= 0) return null;
  // Sleeper leaves zero stats out, so a player who played and scored
  // nothing has no points field (design-qa round 5 on #743: Dean Connors,
  // 7 games, read "no games played" and kept his preseason chance).
  return (ptsFor(stats, scoring) ?? 0) / gp;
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
  /** Regular-season games he has left (`gamesLeftThisSeason`). */
  gamesLeft?: number;
  /** Regular-season weeks he can still play (`weeksLeftThisSeason`). */
  weeksLeft?: number;
}): NonNullable<InflectionInputs["rookie_season"]> {
  const { playerId, position, stats, scoring, peerStats } = args;
  const games = stats?.games_played ?? 0;
  const ppg = ppgOf(stats, scoring);
  const role_line = stats ? describeRole(buildOpportunityProfile(stats)) : "";
  let rank_line: string | null = null;
  let rank: number | null = null;
  let of: number | null = null;
  // A rank off one or two games is noise (design-qa on #743: Cade Klubnik
  // "3rd of 6 rookie QBs" after 1 game); it prints from LINE_MIN_GAMES.
  if (ppg != null && games >= LINE_MIN_GAMES) {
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
    games_left: args.gamesLeft ?? 0,
    weeks_left: args.weeksLeft ?? null,
  };
}

/** The card's floor and ceiling for this read (5% / 95%). */
export const ODDS_FLOOR = 0.05;

/** Regular-season weeks in the NFL schedule (17 games, one bye). */
export const NFL_REGULAR_WEEKS = 18;

/**
 * Games he is expected to play in the rest of the regular season: the
 * weeks left on the clock (the current week counts as left, capped at 17
 * games), times the share of his team's games he has played so far. A
 * rookie who has played 1 of his team's 14 games is expected to play about
 * a third of a game more, not all of them (design-qa round 3 on #743:
 * Robert Henry Jr., 0% of snaps, read 18%). Zero once the regular season is
 * over. Byes are not counted (slightly generous).
 *
 * A player Sleeper lists as IR, PUP, Out or suspended loses the games the
 * known-absence rule says he misses (`knownAbsenceGames`, the season
 * simulator's rule), before the played share. Incident #772: Jadarian Price,
 * IR in week 15 at 6.8 points a game against a 6.9 line, read a 44% breakout
 * because his four weeks left still counted.
 */
/**
 * Regular-season weeks he can still play: the open weeks less a known
 * absence, before his play rate. "Decided" reads this, never the expected
 * games, which are a rate (design-qa on #933: Elijah Sarratt, 0.4 expected
 * games, still has 3 weeks to play the 1 more he needs).
 */
export function weeksLeftThisSeason(
  clock: SeasonClock | null | undefined,
  gamesPlayed: number,
  injuryStatus?: string | null,
): number {
  if (!clock || clock.seasonType !== "regular" || clock.week == null) return 0;
  const open = Math.max(0, Math.min(NFL_REGULAR_WEEKS - clock.week + 1, 17 - gamesPlayed));
  return Math.max(0, open - knownAbsenceGames(injuryStatus));
}

export function gamesLeftThisSeason(
  clock: SeasonClock | null | undefined,
  gamesPlayed: number,
  teamGames?: number | null,
  injuryStatus?: string | null,
): number {
  const weeks = weeksLeftThisSeason(clock, gamesPlayed, injuryStatus);
  const played = teamGames != null && teamGames > 0 ? Math.min(gamesPlayed / teamGames, 1) : 1;
  return weeks * played;
}

/** Inverse standard normal CDF (Acklam's rational approximation, error under 1.2e-9). */
export function probit(p: number): number {
  const q0 = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (q0 < lo) {
    const q = Math.sqrt(-2 * Math.log(q0));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (q0 > 1 - lo) return -probit(1 - q0);
  const q = q0 - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * The rookie's breakout chance once his season counts, as registered
 * (`rookie_breakout_odds@v1`): the chance his points a game for the whole
 * regular season end at or above the startable line at his position in this
 * league. Before he plays, the preseason split is that chance; it sets the
 * prior on his true rate (centered so P(rate >= line) is the preseason
 * number, spread `PPG_PRIOR` sd / sqrt(k), the start/sit model's
 * prior). His games update it (normal-normal), and the season's games left
 * are drawn from it; the games he has banked are fixed. So the preseason
 * read fades to nothing as the season ends, a rookie already over the line
 * with little left reads near certain, and one far under it near zero.
 * (2026-12-15: Carnell Tate, 1st of 23 rookie WRs at 15.2 points a game,
 * read 39% in week 15; design-qa on #743: Matt Hibner read 56% at 2.4
 * points a game, and a shrink toward the starter mean lifted rookies under
 * the line.) Null with no line.
 */
export function productionSplit(
  season: {
    games_played: number;
    ppg?: number | null;
    line_ppg?: number | null;
    games_left?: number | null;
    weeks_left?: number | null;
  },
  position: string,
  preseasonA: number,
): { pA: number; pProd: number; decided: boolean; short: boolean } | null {
  const g = Math.max(0, season.games_played);
  const line = season.line_ppg;
  if (line == null) return null;
  const prior = PPG_PRIOR[position as keyof typeof PPG_PRIOR];
  if (!prior) return null;
  const left = Math.max(0, season.games_left ?? 0);
  // Decided reads weeks he can still play, not the expected games (a rate).
  const weeks = season.weeks_left != null ? Math.max(0, season.weeks_left) : left;
  const decided = g + weeks < LINE_MIN_GAMES || weeks === 0;
  // Fewer than 3 games possible for the season resolves 0 as registered,
  // played or not (design-qa round 4: Ty Simpson, Out with no games, kept
  // his 39% preseason chance).
  // Short (not decided): at his pace he is unlikely to reach 3, but the weeks
  // are there; the card states what he needs, with no odds (design-qa on #933).
  if (g + left < LINE_MIN_GAMES) return { pA: ODDS_FLOOR, pProd: ODDS_FLOOR, decided, short: !decided };
  const x = g > 0 ? season.ppg : 0;
  if (x == null) return null;
  const m0 = line + (prior.sd / Math.sqrt(prior.k)) * probit(preseasonA);
  const mu = (g * x + prior.k * m0) / (g + prior.k);
  const varTrue = (prior.sd * prior.sd) / (g + prior.k);
  let p: number;
  if (left === 0) {
    p = x >= line ? 1 : 0;
  } else {
    // Rate he needs over the games left for the season to end on the line.
    const need = (line * (g + left) - g * x) / left;
    const sd = Math.sqrt(varTrue + (prior.sd * prior.sd) / left);
    p = 1 - normCdf((need - mu) / sd);
  }
  // Held inside 5..95: the card prints whole percents through splitPcts,
  // and games left ignore byes and injuries Sleeper has not listed yet, so
  // no read is a lock.
  const held = Math.min(Math.max(p, ODDS_FLOOR), 1 - ODDS_FLOOR);
  // No games left (IR, or the regular season is over): the outcome is a fact,
  // not a chance. The card says it in words (seasonDecidedRead), never as
  // 5% / 95% odds that flip on a 0.1-point gap to one league's line (#797).
  return { pA: held, pProd: held, decided: left === 0 || decided, short: false };
}

/**
 * The words for a rookie whose season is decided (`productionSplit` decided):
 * where his season ends against this league's startable line, with the gap,
 * and why nothing is left to play. Issue #797: Jadarian Price, IR at 6.8 a
 * game, read "95% Year-1 breakout" in 777. (line 6.7) and "5%" in Finders
 * Keepers (line 6.9) on the same frozen season.
 */
export function seasonDecidedRead(args: {
  gamesPlayed: number;
  ppg: number | null | undefined;
  line: number | null | undefined;
  lineSlots: number | null | undefined;
  position: string;
  /** "On IR", "Out": why he is not playing; null when he is healthy. */
  why: string | null;
  /** Regular-season weeks he can still play (0 when none). */
  gamesLeft?: number | null;
}): string {
  // Mid-sentence, so "On IR" reads "on IR" (design-qa on #801).
  const why = args.why ? args.why.charAt(0).toLowerCase() + args.why.slice(1) : null;
  const left = Math.max(0, args.gamesLeft ?? 0);
  const g = Math.max(0, args.gamesPlayed);
  if (g < LINE_MIN_GAMES || args.ppg == null || args.line == null) {
    // Decided because the weeks left cannot reach the games a read needs.
    const lead = why ? `His season is decided (${why})` : "His season is decided";
    const played = g === 0 ? "no games played" : `${countNoun(g, "game")} played`;
    return `${lead}: ${played}, and too few weeks left to reach the ${LINE_MIN_GAMES} games a read on his season needs.`;
  }
  // Three or more games and none left: hurt, or the regular season is over.
  const lead = why ? `His season is decided (${why}${left === 0 ? ", no games left" : ""})` : "His regular season is over";
  const gap = Math.round((args.ppg - args.line) * 10) / 10;
  const where = args.lineSlots != null ? ` (the ${ordinal(args.lineSlots)} best rostered ${args.position})` : "";
  const rel = gap === 0 ? "on" : `${Math.abs(gap).toFixed(1)} ${gap > 0 ? "over" : "under"}`;
  // The verdict in the sentence (design-qa on #801): at or over the line is a
  // startable season, the same test `rookie_breakout_odds@v1` registers.
  const verdict = gap >= 0 ? "a startable rookie season here" : "not a startable rookie season here";
  return `${lead}: ${args.ppg.toFixed(1)} points a game, ${rel} this league's startable line of ${args.line.toFixed(1)}${where}, so ${verdict}.`;
}

/**
 * Snap share in his games at or above which a rookie holds a real role, the
 * taxi read's `ESTABLISHED_SNAP_SHARE` (coach/taxi-advisable.ts). Under
 * SMALL_ROLE_SNAP_SHARE the room is holding him back. FIXME: hardcoded, no
 * canonical yet for the small-role bar (stats-steward).
 */
export const ROLE_SNAP_SHARE = 0.5;
export const SMALL_ROLE_SNAP_SHARE = 0.25;

/**
 * A rookie who can still reach the games a read needs but is unlikely to at
 * his pace: the fact, with no odds (design-qa on #933, Elijah Sarratt: 2
 * games played, 3 weeks left). "2 games played; he needs 1 more in the 3
 * weeks left for a read on his season."
 */
export function seasonShortRead(args: { gamesPlayed: number; weeksLeft: number }): string {
  const g = Math.max(0, args.gamesPlayed);
  const need = Math.max(0, LINE_MIN_GAMES - g);
  const weeks = countNoun(args.weeksLeft, "week");
  // The stat line already says "No games played", so a 0-game read does not repeat it.
  if (g === 0) return `He needs ${countNoun(need, "game")} in the ${weeks} left for a read on his season.`;
  return `${countNoun(g, "game")} played; he needs ${need} more in the ${weeks} left for a read on his season.`;
}
