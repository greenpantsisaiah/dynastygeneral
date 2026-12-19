/**
 * Facts for "Should you sell a 27-year-old running back in dynasty?".
 * Every number the post prints comes from here, computed by the engine's
 * own canonicals: `ageRetention` / `offseasonValueDecay` (the age curve the
 * keep-or-sell call reads) and `convene` (the three analysts). The title
 * odds in the worked season are example inputs for a made-up 12-team
 * league; everything else is the engine's output for those inputs.
 */

import { ageRetention } from "@/lib/players/age-curve";
import { OFFSEASON_YEARS, offseasonValueDecay } from "@/lib/strategy/verdict/decay";
import { convene, DEFAULT_TITLE_WORTH, type Stance, type VoiceFacts } from "@/lib/strategy/verdict/voices";
import { formatOdds, formatShare } from "@/lib/strategy/verdict/format-odds";

const VALUE = 60;
const TEAMS = 12;

const lost = (position: string, age: number) =>
  Math.round(offseasonValueDecay({ value: VALUE, position, age, years: OFFSEASON_YEARS }).value_lost * 10) / 10;
const kept = (position: string, age: number) =>
  Math.round(offseasonValueDecay({ value: VALUE, position, age, years: OFFSEASON_YEARS }).retained_share * 100);

/** One worked situation: a record, title odds holding and selling. */
type Situation = { record: string; hold: number; sold: number; age: number; playoff: number };

const SITUATIONS: Situation[] = [
  { record: "7-3", hold: 0.2, sold: 0.15, age: 27, playoff: 0.8 },
  { record: "4-6", hold: 0.05, sold: 0.04, age: 27, playoff: 0.2 },
  { record: "4-6", hold: 0.05, sold: 0.04, age: 26, playoff: 0.2 },
];

/** The roster keeps this share of its value through the offseason (the one aging back is most of the drop). */
const ROSTER_KEPT = 0.95;

export const STANCE_WORDS: Record<Stance, string> = {
  sell: "Sell",
  lean_sell: "Lean sell",
  split: "Split",
  lean_push: "Lean keep",
  push: "Keep",
};

export function panelFor(s: Situation) {
  const f: VoiceFacts = {
    teams: TEAMS,
    title_pct: s.hold,
    playoff_pct: s.playoff,
    title_delta: s.sold - s.hold,
    value_kept_by_selling: offseasonValueDecay({ value: VALUE, position: "RB", age: s.age }).value_lost,
    roster_retained_share: ROSTER_KEPT,
  };
  const p = convene(f);
  const by = Object.fromEntries(p.voices.map((v) => [v.voice, STANCE_WORDS[v.stance]]));
  return {
    record: s.record,
    age: s.age,
    odds: `${formatOdds(s.hold)} (${formatOdds(s.sold)})`,
    moneyball: by.moneyball,
    gambler: by.gambler,
    strategist: by.strategist,
    call: STANCE_WORDS[p.headline],
    title_cost_points: Math.round((s.hold - s.sold) * 100),
  };
}

export const SITUATION_PANELS = SITUATIONS.map(panelFor);

export function facts() {
  const rb2829 = Math.round((1 - ageRetention("RB", 29) / ageRetention("RB", 28)) * 100);
  return {
    value: VALUE,
    teams: TEAMS,
    average_share: formatShare(1 / TEAMS),
    title_worth: DEFAULT_TITLE_WORTH,
    rb_peak: "23 through 26",
    wr_peak: "through 29",
    ages: [26, 27, 28, 29, 30],
    rb26_lost: lost("RB", 26),
    rb27_lost: lost("RB", 27),
    rb28_lost: lost("RB", 28),
    wr27_lost: lost("WR", 27),
    wr30_lost: lost("WR", 30),
    rb26_kept: kept("RB", 26),
    rb27_kept: kept("RB", 27),
    rb28_kept: kept("RB", 28),
    wr27_kept: kept("WR", 27),
    wr30_kept: kept("WR", 30),
    rb_28_to_29_drop_pct: rb2829,
    northwestern_drop: "about a quarter, 2020",
    week: 10,
    situations: SITUATION_PANELS.flatMap((p) => [p.record, p.odds, p.title_cost_points]),
    sell_cost_points: SITUATION_PANELS.map((p) => p.title_cost_points),
    year: "2027",
    scale: "0 to 100",
  };
}
