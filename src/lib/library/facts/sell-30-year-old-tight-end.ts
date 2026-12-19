/**
 * Facts for "Should you sell a 30-year-old tight end in dynasty?". Every
 * number comes from the engine's age curve (`ageRetention`) and the
 * offseason drop the keep-or-sell call prices (`offseasonValueDecay`),
 * for a made-up player valued 60.
 */

import { agePeakBand, ageRetention } from "@/lib/players/age-curve";
import { offseasonValueDecay } from "@/lib/strategy/verdict/decay";
import { DEFAULT_TITLE_WORTH } from "@/lib/strategy/verdict/voices";

const VALUE = 60;
const lost = (position: string, age: number) => Math.round(offseasonValueDecay({ value: VALUE, position, age }).value_lost * 10) / 10;
const keepPct = (position: string, age: number) => Math.round(ageRetention(position, age) * 100);

export const TE_AGES = [29, 30, 31, 32, 33, 34];

export function teRows() {
  return TE_AGES.map((a) => ({ age: a, te: lost("TE", a), wr: lost("WR", a), rb: lost("RB", a) }));
}

/** The first age at which each position loses at least as much by August as a 27-year-old running back. */
export function matchAge(position: string): number {
  const bar = lost("RB", 27);
  for (let a = 25; a <= 40; a++) if (lost(position, a) >= bar) return a;
  return 40;
}

export function facts() {
  const [teLow, teHigh] = agePeakBand("TE");
  return {
    value: VALUE,
    te_peak: `${teLow} through ${teHigh}`,
    rows: teRows().flatMap((r) => [r.age, r.te, r.wr, r.rb]),
    rb27_lost: lost("RB", 27),
    te_max_lost: Math.max(...teRows().map((r) => r.te)),
    te_max_age: teRows().reduce((b, r) => (r.te > b.te ? r : b)).age,
    wr_match: matchAge("WR"),
    te_keep_at_33: keepPct("TE", 33),
    wr_keep_at_33: keepPct("WR", 33),
    rb_keep_at_33: keepPct("RB", 33),
    ages: [27, 33],
    year: "2027",
    title_worth: DEFAULT_TITLE_WORTH,
  };
}
