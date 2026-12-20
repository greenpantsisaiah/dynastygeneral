/**
 * Facts for "When should a losing dynasty team stop pushing?". Stances come
 * from the Gambler's own policy (`gambler` in voices.ts), odds print through
 * `formatOdds`, an average team's share through `formatShare`. Title odds are
 * example inputs; the stance for each is the engine's.
 */

import { gambler, type Stance, type VoiceFacts } from "@/lib/strategy/verdict/voices";
import { formatOdds, formatShare } from "@/lib/strategy/verdict/format-odds";

export const LEAGUE_SIZES = [10, 12, 14];
/** One input per printed band the Gambler can see. */
export const ODDS = [0.015, 0.022, 0.05, 0.1, 0.15];

export const GAMBLER_WORDS: Record<Stance, string> = {
  push: "Keep pushing",
  lean_push: "Keep playing",
  split: "Sell only for a clear return",
  lean_sell: "Start shopping",
  sell: "Cash the chips",
};

const base = (teams: number, title_pct: number): VoiceFacts => ({
  teams,
  title_pct,
  playoff_pct: 0.3,
  title_delta: 0,
  value_kept_by_selling: 0,
  roster_retained_share: 0.95,
});

export function gridRows() {
  return ODDS.map((t) => [formatOdds(t), ...LEAGUE_SIZES.map((n) => GAMBLER_WORDS[gambler(base(n, t)).stance])]);
}

/** A made-up 12-team season, week by week. */
export const SEASON = [
  { week: 6, record: "2-4", title: 0.1 },
  { week: 9, record: "3-6", title: 0.05 },
  { week: 11, record: "4-7", title: 0.022 },
  { week: 12, record: "4-8", title: 0.015 },
];

export function seasonRows() {
  return SEASON.map((s) => ({ ...s, odds: formatOdds(s.title), call: GAMBLER_WORDS[gambler(base(12, s.title)).stance] }));
}

/** The same 4-6 team at 10% in redraft: the Gambler never sells there. */
export function redraftLine() {
  return gambler({ ...base(12, 0.1), horizon: "this_season", record: "4-6" }).line;
}

export function facts() {
  return {
    sizes: LEAGUE_SIZES,
    shares: LEAGUE_SIZES.map((n) => formatShare(1 / n)),
    grid: gridRows().flat(),
    season: seasonRows().flatMap((r) => [r.week, r.record, r.odds]),
    redraft: redraftLine(),
    sixty: "60%",
    year: "2027",
    nearest: 5,
    cutoff: "2%",
  };
}
