/**
 * Analyst post 1 (Moneyballer): should you sell a 27-year-old running back?
 * Numbers come from `../facts/sell-27-year-old-running-back.ts`.
 */

import { facts, SITUATION_PANELS } from "../facts/sell-27-year-old-running-back";
import type { LibraryArticle } from "../types";

const f = facts();
const [hot, cold, cold26] = SITUATION_PANELS;

export const article: LibraryArticle = {
  slug: "sell-27-year-old-running-back",
  author: "moneyballer",
  title: `Should you sell a 27-year-old running back in dynasty? (${f.year})`,
  question: "Should I sell my 27-year-old running back in dynasty?",
  thesis: `If you are out of the title race, yes, before August. A running back valued at ${f.value} loses about ${f.rb27_lost} value points by the keeper deadline at 27, and about ${f.rb26_lost} at 26. If you are a real contender, keep him: those points are not worth a smaller shot at the title.`,
  hero_table: {
    head: [`Player valued ${f.value} today`, "Value kept by August", "Value points lost"],
    rows: [
      ["RB, age 26", `${f.rb26_kept}%`, `${f.rb26_lost}`],
      ["RB, age 27", `${f.rb27_kept}%`, `${f.rb27_lost}`],
      ["RB, age 28", `${f.rb28_kept}%`, `${f.rb28_lost}`],
      ["WR, age 27", `${f.wr27_kept}%`, `${f.wr27_lost}`],
      ["WR, age 30", `${f.wr30_kept}%`, `${f.wr30_lost}`],
    ],
    caption: "From the engine's age curve, the same one every keep-or-sell call reads. Value points are the engine's trade values on a 0 to 100 scale.",
  },
  beats: [
    {
      heading: "A 27-year-old back is a 30-year-old receiver",
      body: `Read the second and last rows together. On value, they are the same player. Most managers would sell the receiver without a second thought and hold the back because he is "only 27." The engine prices age with one curve per position. A running back holds full value from ${f.rb_peak}, then falls off a smooth shoulder. A receiver holds ${f.wr_peak}. The curve is checked against published work: running backs lose about a quarter of their fantasy points per game from 28 to 29 (Northwestern Sports Analytics Group), and the engine's curve drops ${f.rb_28_to_29_drop_pct}% across the same year.`,
    },
    {
      heading: "How the call gets made",
      body: `The curve alone does not make the call. Three analysts read the same numbers and argue. I price everything in value points. A title is worth ${f.title_worth} of them, about one elite player, and selling is right when the offseason drop you avoid beats the title chance you give up. The Gambler compares your title odds with an average team's share, ${f.average_share} in a ${f.teams}-team league. At or near it, he keeps playing. The Strategist reads the whole roster: how much value survives the offseason, and whether this season is a real window.`,
    },
    {
      heading: "One back, three situations",
      body: `Same roster, same back, ${f.teams}-team league, week ${f.week}. At ${hot.record}, selling him avoids about ${f.rb27_lost} value points of offseason drop and costs ${hot.title_cost_points} points of title chance, worth ${hot.title_cost_points} value points. A small edge for selling, so I lean sell. The Gambler sees ${hot.odds.split(" ")[0]} against ${f.average_share} and keeps him. Two of three keep him. At ${cold.record}, the same sale costs about ${cold.title_cost_points} point of title chance, and the ${f.rb27_lost} points are close to free: I say sell. Make him 26 and he loses only ${f.rb26_lost} points by August, the edge shrinks, and the panel splits. One birthday moves the call from "shop him" to "no rush."`,
      table: {
        head: ["Record", "Age", "Title odds", "Selling costs", "Moneyballer", "Gambler", "Strategist", "The call"],
        rows: [hot, cold, cold26].map((p) => [
          p.record,
          `${p.age}`,
          p.odds.split(" ")[0],
          `${p.title_cost_points} pts`,
          p.moneyball,
          p.gambler,
          p.strategist,
          p.call,
        ]),
        caption: "Title odds are example inputs for a made-up league. The stances are the engine's analysts applied to them. Printed odds round to the nearest 5.",
      },
    },
  ],
  unknowns: `The curve is an average. A back who catches passes tends to age slower than an early-down back, and the curve does not see role yet. The ${f.title_worth} points per title is a default, not a measured number; a manager who only cares about this season should price a title higher. And value points are a market price: they say what he would fetch, not what he will score.`,
  implications: "Type your Sleeper username on the offseason page and see which of your veterans the age curve hits hardest by August, and who in your league is selling.",
  published_at: "2026-12-21",
  last_updated_at: null,
  last_update_note: null,
  tags: ["aging", "RB", "dynasty", "keep or sell"],
  sources: [
    {
      label: "Northwestern Sports Analytics Group, The NFL Running Back Age Cliff (2020)",
      url: "https://sites.northwestern.edu/nusportsanalytics/2020/12/29/the-nfl-running-back-age-cliff/",
    },
  ],
};
