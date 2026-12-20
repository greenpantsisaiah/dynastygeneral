/**
 * Trades closed: league state Coach must respect on every turn, not only
 * when the (flagged) contend-or-sell verdict happens to be on.
 *
 * Bug (Isaiah, 2026-12-01, Europa): Coach told him to "offer Waller to
 * jonfromchicago for Germie Bernard" with Europa's trade deadline (week
 * 12) already passed. The trade window existed only inside
 * `contend_or_sell.trade_window`, which is null whenever that flag is off,
 * so the prompt rule had nothing to bind on. Three layers now:
 * (1) `<current_state>.league_state.trade_window` on every turn, from the
 *     `tradeWindow` canonical; (2) a hard system-prompt rule naming it;
 * (3) a pre-model [GUARD] when trades are closed, plus a post-model check
 *     that logs `[coach:trade-closed]` (opens an incident) and appends a
 *     correction if the reply still proposes a trade.
 *
 * Also carries the season clock so Coach stops talking about "training
 * camp" on December 1 (same chat).
 */

import type { TradeWindow } from "@/lib/strategy/verdict/trade-window";

export interface LeagueState {
  season: string | null;
  /** NFL week from Sleeper's nfl_state. */
  week: number | null;
  /** "pre" | "regular" | "post" | "off" (Sleeper nfl_state.season_type). */
  season_type: string | null;
  trade_window: TradeWindow;
}

export function buildLeagueState(args: {
  season: string | null | undefined;
  week: number | null | undefined;
  seasonType: string | null | undefined;
  tradeWindow: TradeWindow;
}): LeagueState {
  return {
    season: args.season ?? null,
    week: typeof args.week === "number" ? args.week : null,
    season_type: args.seasonType ?? null,
    trade_window: args.tradeWindow,
  };
}

/** True while games are being played (regular season or playoffs). */
export const inSeason = (s: LeagueState) => s.season_type === "regular" || s.season_type === "post";

/** Pre-model guard text, or "" when trades are open. Fires on every turn
 * while closed: a question like "who should I get instead?" is a trade
 * question without saying so. */
export function tradeClosedGuard(s: LeagueState): string {
  const w = s.trade_window;
  if (w.open) return "";
  const alt =
    w.reason === "best_ball" && !w.waivers_open
      ? "There are no waiver or lineup moves either; say so."
      : w.reason === "best_ball"
        ? "Lineups set themselves; waiver adds are open, so offer an add or a hold."
      : w.reason === "trades_off"
        // A settings switch does not reopen in the offseason (#410 design QA, OR17).
        ? `Trades are switched off in this league's settings and do not reopen with the calendar; never suggest a trade for later. Offer only ${w.waivers_open ? "hold, cut, waiver adds or lineup calls" : "hold or lineup calls (waiver adds are off too; say so)"}.`
      : "Offer only what the user can do now: hold, cut, waiver adds, lineup calls, or a trade target to revisit when trades reopen in the offseason (say it is for then).";
  return `\n\n[GUARD] Trades are closed in this league (league_state.trade_window.open === false): ${w.label} Do not recommend any trade, trade partner, offer, ask, or "shop him" move for now. ${alt}\n`;
}

/** Pre-model guard for the season clock: never send the user to an
 * offseason milestone as if it were next while games are being played. */
export function seasonClockGuard(s: LeagueState): string {
  if (!inSeason(s) || s.week == null) return "";
  return `\n\n[GUARD] It is week ${s.week} of the ${s.season ?? "current"} NFL ${s.season_type === "post" ? "playoffs" : "regular season"}. Do not tell the user to wait for training camp, the preseason, or the draft as the next checkpoint; the next checkpoints are this week, the fantasy playoffs and the offseason. Usage data in context is from the last completed season; call it that, and do not present it as this season.\n`;
}

const TRADE_REC_RE =
  /\b(offer|trade|shop|sell|send|flip|package)\b[^.\n]{0,80}\b(to|for|him|them|it)\b|\b(dream ask|realistic landing|walk-away floor|trade partner|buyer)\b/i;
const CLOSED_ACK_RE = /\b(trade deadline|trades? (are|is) closed|offseason|when trades reopen|can't trade|cannot trade)\b/i;

/** Post-model check: does the reply still propose a trade while closed?
 * A reply that names the deadline / offseason is treated as framed. */
export function replyRecommendsClosedTrade(reply: string, s: LeagueState): boolean {
  if (s.trade_window.open) return false;
  if (!TRADE_REC_RE.test(reply)) return false;
  return !CLOSED_ACK_RE.test(reply);
}

export function tradeClosedCorrection(s: LeagueState): string {
  return s.trade_window.open ? "" : `\n\nCorrection from your league settings: ${s.trade_window.label} Treat any trade above as an offseason idea, not a move to make now.`;
}
