/**
 * Analyst post 4 (Moneyballer): should you sell a 30-year-old tight end?
 * Numbers come from `../facts/sell-30-year-old-tight-end.ts`.
 */

import { facts, teRows } from "../facts/sell-30-year-old-tight-end";
import type { LibraryArticle } from "../types";

const f = facts();
const at30 = teRows().find((r) => r.age === 30)!;

export const article: LibraryArticle = {
  slug: "sell-30-year-old-tight-end",
  author: "moneyballer",
  title: `Should you sell a 30-year-old tight end in dynasty? (${f.year})`,
  question: "Should I sell my 30-year-old tight end in dynasty?",
  thesis: `Usually not for age alone. A tight end valued ${f.value} loses about ${at30.te} value points by August at 30. A receiver loses ${at30.wr} at the same age. The worst single offseason on the tight end curve costs ${f.te_max_lost} points, at ${f.te_max_age}, which is less than a running back loses at 27.`,
  hero_table: {
    head: ["Age", "Tight end", "Receiver", "Running back"],
    rows: teRows().map((r) => [`${r.age}`, `${r.te}`, `${r.wr}`, `${r.rb}`]),
    caption: `Value points lost by August for a player valued ${f.value} at that age, from the engine's age curve. A running back is rarely still valued ${f.value} past 30; his row shows how little is left to lose.`,
  },
  beats: [
    {
      heading: "Tight ends age on their own clock",
      body: `The engine holds a tight end at full value from ${f.te_peak}, the same window as a receiver. After that the two split. The receiver's shoulder is steep: by ${f.ages[1]} he holds ${f.wr_keep_at_33}% of his peak value. The tight end's is long and gentle: ${f.te_keep_at_33}% at the same age. Tight ends also arrive late, so the young side of the curve is steep too. The position rewards patience at both ends.`,
    },
    {
      heading: "What that means for a sale",
      body: `I sell when the offseason drop you avoid beats the title chance you give up. With a tight end at 30 the drop is about ${at30.te} points, and a title is worth ${f.title_worth}. So the sale wins only if it costs you less than ${at30.te} points of title chance. Compare a running back at ${f.ages[0]}: about ${f.rb27_lost} points, which can pay for it.`,
    },
    {
      heading: "When age does become the reason",
      body: `The tight end losses peak at ${f.te_max_age}, about ${f.te_max_lost} points by August. In a lost season, that is worth cashing in. In a title season it rarely is.`,
    },
  ],
  unknowns: "The curve is an average across tight ends. It does not know about a role change, a new quarterback, or a team drafting his replacement, and those move a tight end's value more than one birthday does. Value points are a market price, not a points projection.",
  implications: "Type your Sleeper username on the offseason page and see which of your veterans the age curve hits hardest by August, and who in your league is selling.",
  published_at: "2026-12-28",
  last_updated_at: null,
  last_update_note: null,
  tags: ["aging", "TE", "dynasty", "keep or sell"],
};
