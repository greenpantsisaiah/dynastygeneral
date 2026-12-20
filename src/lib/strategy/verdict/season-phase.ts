/**
 * Where a league is in its year, read one way by every surface that changes
 * what it says after the regular season (issue #264, slice 3).
 *
 *   in_season       the NFL regular season, trades open: the in-season
 *                   keep-or-sell call owns the move.
 *   after_deadline  the regular season, past the league's trade deadline:
 *                   offseason planning starts, trades reopen after the
 *                   league's last game (tradeReopens).
 *   offseason       Sleeper's season type is "post" (after week 18 until the
 *                   rollover). Every league's games are over, so a dynasty or
 *                   keeper league's trades are open again; a redraft league's
 *                   stay done (its rosters reset). The week Sleeper prints
 *                   does not matter.
 *   new_season      Sleeper's season type is "off" (after the rollover). The
 *                   leagues read are the new season's: no games yet, trades
 *                   on their own clock, and the last season's facts (standings,
 *                   the rookie draft order) are gone, so no offseason card.
 *
 * The scout's "Your offseason" card shows in a dynasty or keeper league after
 * the deadline and in "post" (`offseasonReadShows`), the same days the
 * homepage gate shows it (C-078, `offseasonCardShows`). "pre" reads as the
 * season. `isOffseasonType` (post or off) is the Tuesday brief's test: the
 * offseason brief sends in both.
 *
 * Bug class avoided: 2026-12-20. In "post" the scout read the trade window
 * from the week (closed, "when trades reopen (about Mon Jan 4)", a date
 * already past) while the offseason brief, reading the season type, printed
 * trades open; a redraft league read open in the brief's offseason facts.
 * Locked by evals/season-phase.test.tsx (real-league snapshot).
 */

import { tradeWindow, type TradeWindow } from "@/lib/strategy/verdict/trade-window";
import type { FormatRules } from "@/lib/engine/llm-contract";

export type SeasonPhase = "in_season" | "after_deadline" | "offseason" | "new_season";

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
  if (args.seasonType === "post") {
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
  // After Sleeper's rollover the leagues read are the new season's: no games yet, trades by their own clock.
  if (args.seasonType === "off") return { phase: "new_season", window };
  return { phase: !window.open && window.reason === "deadline_passed" ? "after_deadline" : "in_season", window };
}

/** The scout's offseason card applies: a dynasty or keeper league past the deadline or in the NFL postseason. */
export function offseasonReadShows(phase: SeasonPhase, kind: string | null | undefined): boolean {
  return (kind === "dynasty" || kind === "keeper") && (phase === "after_deadline" || phase === "offseason");
}
