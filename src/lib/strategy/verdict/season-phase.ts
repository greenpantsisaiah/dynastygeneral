/**
 * Where a league is in its year, read one way by every surface that changes
 * what it says after the regular season (issue #264, slice 3).
 *
 *   in_season       the NFL regular season, trades open: the in-season
 *                   keep-or-sell call owns the move.
 *   after_deadline  the regular season, past the league's trade deadline:
 *                   offseason planning starts, trades reopen after the
 *                   league's last game (tradeReopens).
 *   offseason       Sleeper's season type is "post" or "off" (after week 18
 *                   until the preseason). Every league's games are over, so
 *                   a dynasty or keeper league's trades are open again; a
 *                   redraft league's stay done (its rosters reset).
 *
 * The offseason read (the scout's "Your offseason" card, the Tuesday
 * offseason brief) shows in a dynasty or keeper league in either of the last
 * two phases (`offseasonReadShows`). "pre" is the preseason and reads as the
 * season (no league is set for the new year yet).
 *
 * Bug class avoided: 2026-12-20. The scout gated its offseason card on the
 * trade deadline alone. In the "off" phase Sleeper's week is 0, so the
 * deadline read as not passed, trades read as open, and the card vanished
 * for every dynasty and keeper league from February to August, the months
 * the /offseason ad points at it. In "post" it still printed trades closed
 * while the brief, reading the season type, printed them open.
 * Locked by evals/season-phase.test.ts (real-league snapshot).
 */

import { tradeWindow, type TradeWindow } from "@/lib/strategy/verdict/trade-window";
import type { FormatRules } from "@/lib/engine/llm-contract";

export type SeasonPhase = "in_season" | "after_deadline" | "offseason";

/** True for Sleeper season types after the regular season ("post", "off"). "pre" stays the season. */
export function isOffseasonType(seasonType: string | null | undefined): boolean {
  return seasonType === "post" || seasonType === "off";
}

export interface SeasonPhaseRead {
  phase: SeasonPhase;
  /** The trade window for this phase: in the offseason, open unless best ball. */
  window: TradeWindow;
}

export function seasonPhase(args: {
  seasonType: string | null | undefined;
  nflWeek: number | null | undefined;
  rules: Pick<FormatRules, "best_ball" | "trade_deadline_week"> & Partial<Pick<FormatRules, "league_type">>;
}): SeasonPhaseRead {
  if (isOffseasonType(args.seasonType)) {
    const window = tradeWindow(args.rules, null);
    // A redraft league's rosters reset: the year's trades stay done (#580).
    if (window.open && args.rules.league_type === "redraft") {
      return {
        phase: "offseason",
        window: { open: false, reason: "deadline_passed", deadline_week: window.deadline_week, league_type: "redraft", label: "The season is over. Redraft rosters reset, so there is nothing to trade until next season." },
      };
    }
    return { phase: "offseason", window };
  }
  const window = tradeWindow(args.rules, args.nflWeek);
  return { phase: !window.open && window.reason === "deadline_passed" ? "after_deadline" : "in_season", window };
}

/** The offseason read applies: a dynasty or keeper league once the season's trades are done. */
export function offseasonReadShows(phase: SeasonPhase, kind: string | null | undefined): boolean {
  return (kind === "dynasty" || kind === "keeper") && phase !== "in_season";
}
