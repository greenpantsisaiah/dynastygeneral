/**
 * Can the user still make the move the verdict is about? The contend-or-sell
 * verdict is advice to trade, so it is only actionable while trades are
 * open. Best ball leagues have no trades, waivers or lineups; after the
 * trade deadline nobody can buy or sell. Reads the canonical format rules
 * (buildFormatRulesFromSnapshot: best_ball, trade_deadline_week), never
 * re-parses league settings itself.
 *
 * Sleeper's trade_deadline is the last week trades are allowed, so trades
 * are closed once the NFL week is past it. Sleeper stores "no deadline" as
 * a large sentinel (99).
 *
 * Bug class avoided: 2026-11-25 first weekly brief told Isaiah to sell
 * players in a best ball league ("Smells like Jabroni Spirit") where he
 * cannot trade, add or drop anyone.
 */

import type { FormatRules } from "@/lib/engine/llm-contract";
import { nflWeekLastGameDay } from "@/lib/email/trade-desk/deadline";

export type TradeWindowClosedReason = "best_ball" | "deadline_passed";

export type TradeWindow =
  | { open: true; deadline_week: number | null }
  | { open: false; reason: TradeWindowClosedReason; deadline_week: number | null; label: string; league_type?: FormatRules["league_type"] };

/** Sleeper's "no trade deadline" sentinel is 99; anything past week 18 means none. */
export const LAST_REAL_WEEK = 18;

/**
 * The NFL week the trade clock reads from Sleeper's state. During the NFL
 * postseason (season type "post") the fantasy regular season is over, so the
 * week reads at least LAST_REAL_WEEK whatever number Sleeper prints for a
 * playoff week (if it restarts postseason weeks at 1, a raw read would reopen
 * every deadline). Any other season type reads Sleeper's week as is; after the
 * rollover ("off", week 0) the leagues are the new season's. One read for the
 * league scout (its offseason card) and the homepage gate (C-078, #808).
 */
export function tradeClockWeek(state: { season_type?: string | null; week?: number | null } | null | undefined): number | null {
  const week = typeof state?.week === "number" && Number.isFinite(state.week) ? state.week : null;
  if (state?.season_type === "post") return Math.max(week ?? 0, LAST_REAL_WEEK);
  return week;
}

export function tradeWindow(
  rules: Pick<FormatRules, "best_ball" | "trade_deadline_week"> & Partial<Pick<FormatRules, "league_type">>,
  nflWeek: number | null | undefined,
): TradeWindow {
  const deadline =
    typeof rules.trade_deadline_week === "number" && rules.trade_deadline_week > 0 && rules.trade_deadline_week <= LAST_REAL_WEEK
      ? rules.trade_deadline_week
      : null;
  if (rules.best_ball) {
    return {
      open: false,
      reason: "best_ball",
      deadline_week: deadline,
      label: "Best ball league: no trades, waivers or lineup moves, so there is nothing to buy or sell.",
    };
  }
  if (deadline != null && typeof nflWeek === "number" && nflWeek > deadline) {
    return {
      open: false,
      reason: "deadline_passed",
      deadline_week: deadline,
      league_type: rules.league_type,
      // Redraft rosters reset, so there is no offseason trading to promise (#580). Unknown type keeps the old line.
      label:
        rules.league_type === "redraft"
          ? `Trade deadline passed after week ${deadline}. Trades are done for this season.`
          : `Trade deadline passed after week ${deadline}, so there is nothing to buy or sell until the offseason.`,
    };
  }
  return { open: true, deadline_week: deadline };
}

/**
 * When a closed trade window reopens, as the league sees it: after the
 * league's last game. The last fantasy week is `playoff_week_start` plus the
 * rounds the bracket needs (`playoff_teams` teams, one round per halving; a
 * bye still takes the calendar week), plus the extra weeks Sleeper's
 * `playoff_round_type` adds when the championship (1) or every round (2) is a
 * two-week matchup. The game day is that NFL week's
 * Monday (Sunday in week 18).
 *
 * Open question (flagged in the PR): this reads "reopens after the league's
 * last game" as the approved design states it; Sleeper does not document the
 * reopen moment, so the date is the earliest honest one.
 */
export function tradeReopens(args: {
  playoffWeekStart: number;
  playoffTeams: number;
  /** Sleeper settings.playoff_round_type: 0 one week a round, 1 two-week final, 2 two weeks a round. */
  playoffRoundType?: number;
  seasonStartDate: string | null | undefined;
}): { week: number; label: string; day: Date } | null {
  const teams = Math.max(2, args.playoffTeams);
  const rounds = Math.ceil(Math.log2(teams));
  const roundType = args.playoffRoundType ?? 0;
  const weeks = roundType === 2 ? rounds * 2 : roundType === 1 ? rounds + 1 : rounds;
  const week = args.playoffWeekStart + weeks - 1;
  const last = nflWeekLastGameDay(week, args.seasonStartDate);
  return last ? { week, label: last.label, day: last.day } : null;
}
