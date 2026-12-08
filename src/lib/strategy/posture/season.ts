/**
 * This season's standing for the posture label (tank / rebuilder / win-now):
 * the ONE input every caller passes to classifyRosterPosture, so /home, the
 * welcome email, the league page banner and Coach label a team the same way.
 *
 * - Regular season: the contend-or-sell verdict's simulated title odds.
 * - Fantasy playoffs: the simulator declines mid-bracket, so the bracket is
 *   the fact. A team still alive in the winners bracket, on a bye, or the
 *   champion is in the title race; that is what the label must say.
 *
 * Design-qa on #412 (2026-12-05): Coach only read the odds behind a dark
 * flag, and every surface fell back to "Tank" for a 9-3 team once the
 * bracket started.
 */
import type { SleeperLeague } from "@/lib/sleeper/schemas";
import type { ContendOrSellVerdict } from "@/lib/strategy/verdict/compose";
import { getLosersBracket, getWinnersBracket } from "@/lib/sleeper/client";
import { playoffStatus, type PlayoffStatus, type PlayoffStatusKind } from "@/lib/sleeper/playoff-status";
import { playoffSettings } from "@/lib/strategy/verdict/load";

export type PostureSeason =
  /** playoff_pct: the verdict's simulated playoff odds, so a team out of the race is never read as mid-pack or better now (#258). */
  | { title_pct: number; teams: number; playoff_pct?: number }
  | { bracket: PlayoffStatusKind };

/** Bracket states that are still in the title race. */
export const TITLE_RACE_BRACKET: readonly PlayoffStatusKind[] = ["alive", "bye", "champion"];

/** The odds when the verdict loaded, else the bracket state when known. */
export function postureSeason(args: {
  verdict: ContendOrSellVerdict | null;
  teams: number;
  bracket?: PlayoffStatus | null;
}): PostureSeason | null {
  if (args.verdict) return { title_pct: args.verdict.odds.title_pct, teams: args.teams, playoff_pct: args.verdict.odds.playoff_pct };
  if (args.bracket && args.bracket.kind !== "unknown") return { bracket: args.bracket.kind };
  return null;
}

/**
 * Same as postureSeason, fetching the bracket itself when the verdict did
 * not load and the week is a fantasy playoff week. Never throws.
 */
export async function loadPostureSeason(args: {
  league: SleeperLeague;
  rosterId: number;
  teams: number;
  nflWeek: number | null;
  seasonType: string | null;
  verdict: ContendOrSellVerdict | null;
  logTag: string;
}): Promise<PostureSeason | null> {
  if (args.verdict) return postureSeason({ verdict: args.verdict, teams: args.teams });
  const { playoffWeekStart } = playoffSettings(args.league);
  if (args.seasonType !== "regular" || args.nflWeek == null || args.nflWeek < playoffWeekStart) return null;
  try {
    const [winners, losers] = await Promise.all([getWinnersBracket(args.league.league_id), getLosersBracket(args.league.league_id)]);
    const bracket = playoffStatus({
      week: args.nflWeek,
      playoffWeekStart,
      roundType: Number((args.league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0),
      rosterId: args.rosterId,
      winners,
      losers,
    });
    return postureSeason({ verdict: null, teams: args.teams, bracket });
  } catch (err) {
    console.error(`[${args.logTag}:posture-bracket]`, args.league.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}
