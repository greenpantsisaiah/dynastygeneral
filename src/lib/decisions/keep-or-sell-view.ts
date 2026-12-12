/**
 * The keep-or-sell card's words, read from the week's one call (issue #564).
 *
 * The league page shows two cards about the same roster: the keep-or-sell
 * card (the analysts' verdict) and the plan card (Move or Hold). The plan
 * card moves only when the week's call is a sell trade card; otherwise it
 * holds. The keep-or-sell card used to print the raw verdict, so Dynasty
 * Disasters read "Lean sell ... cash the chips" over "Hold. No sale clears
 * the bar" (AI2: one league never says act and don't act).
 *
 * Rule: the verdict's lean is shown as a move only when the week's call is
 * a sell trade card, the same test the plan card uses (`planSale`). In every
 * other case the card is a hold: the label is the league call's own chip
 * ("Hold"), the voices are the league call's (sell leans as dissents, through
 * `holdVoice`), and the card names what would flip it plus the trade clock.
 */

import type { ContendOrSellVerdict } from "@/lib/strategy/verdict/compose";
import type { Stance, VoiceName } from "@/lib/strategy/verdict/voices";
import { tradeByAt } from "@/lib/email/trade-desk/deadline";
import { holdVoice, HOLD_LABEL, type LeagueCallItem, type TradeItem } from "./items";

/** The card's own stance words (the scale on the page). */
export const KEEP_OR_SELL_LABEL: Record<Stance, string> = {
  sell: "Sell",
  lean_sell: "Lean sell",
  split: "Split",
  lean_push: "Lean keep",
  push: "Keep going",
};

export interface KeepOrSellVoice {
  voice: VoiceName;
  stance: Stance;
  stance_label: string;
  line: string;
}

export interface KeepOrSellView {
  /** True unless the week's call is a sell trade card. */
  held: boolean;
  /** The headline chip: "Hold", "Lean keep", or the verdict's sell stance when a sale is this week's move. */
  label: string;
  voices: KeepOrSellVoice[];
  /** Why it is a hold and what would flip it, with the trade clock. Null when the card is the move. */
  condition: string | null;
  /** The scale's two ends. Under a hold they name the analysts' sides, never an order. */
  axis: [string, string];
}

const isSellSide = (s: Stance) => s === "sell" || s === "lean_sell";

export function keepOrSellView(args: {
  verdict: ContendOrSellVerdict;
  /** The week's call for this league (the same item the plan card's sale test reads). */
  call: TradeItem | LeagueCallItem | null;
  /** Sleeper's season_start_date: the trade-by clock comes from the same `tradeBy` the plan card reads. */
  seasonStartDate?: string | null;
  /** The render time, so a trade-by already behind it prints in the past tense (tradeByAt). */
  now?: Date | null;
}): KeepOrSellView {
  const v = args.verdict;
  const raw = v.panel.voices.map((x) => ({ voice: x.voice, stance: x.stance, stance_label: KEEP_OR_SELL_LABEL[x.stance], line: x.line }));
  const call = args.call;
  if (call?.kind === "trade" && call.direction === "sell") {
    return { held: false, label: KEEP_OR_SELL_LABEL[v.panel.headline], voices: raw, condition: null, axis: ["Sell to contenders", "Keep going for the title"] };
  }
  const by = v.trade_window.open ? tradeByAt(v.trade_window.deadline_week, args.seasonStartDate, args.now ?? null) : null;
  // #623: past the safe time, never "Trades close Thu Dec 10" on Sat Dec 12.
  const clock = by ? (by.passed ? `The safe time to trade, ${by.label}, has passed.` : `Trades close ${by.label}.`) : null;
  if (call?.kind === "league_call") {
    const label = call.stance_label;
    const voices = call.voices.length ? call.voices.map((x) => ({ voice: x.voice, stance: x.stance, stance_label: x.stance_label, line: x.line })) : raw.map(holdVoice);
    const reason = clock && by && !call.reason.includes(by.label) ? `${call.reason} ${clock}` : call.reason;
    return { held: true, label, voices, condition: reason, axis: ["Would sell", "Would keep going"] };
  }
  // No league call this week (a buy card, or no call loaded): still a hold, said as one.
  return {
    held: true,
    label: isSellSide(v.panel.headline) ? HOLD_LABEL : KEEP_OR_SELL_LABEL[v.panel.headline],
    voices: raw.map(holdVoice),
    condition: clock,
    axis: ["Would sell", "Would keep going"],
  };
}
