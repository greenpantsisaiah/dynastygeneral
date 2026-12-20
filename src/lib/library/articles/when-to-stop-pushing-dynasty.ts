/**
 * Analyst post 3 (Gambler): when a losing dynasty team should stop
 * pushing. Numbers come from `../facts/when-to-stop-pushing-dynasty.ts`.
 */

import { facts, gridRows, LEAGUE_SIZES, redraftLine, seasonRows } from "../facts/when-to-stop-pushing-dynasty";
import type { LibraryArticle } from "../types";

const f = facts();
const [, w9, w11] = seasonRows();
const [s10, s12, s14] = f.shares;

export const article: LibraryArticle = {
  slug: "when-to-stop-pushing-dynasty",
  author: "gambler",
  title: `When should a losing dynasty team stop pushing? (${f.year})`,
  question: "When should I give up on my dynasty season and sell?",
  thesis: `Not when you start losing. When your title odds fall well under an average team's share. In a ${LEAGUE_SIZES[1]}-team league that share is ${s12}, and a team at ${w9.odds} is still close enough to keep playing. A record says what happened. The odds say what is left.`,
  hero_table: {
    head: ["Your title odds", `${LEAGUE_SIZES[0]} teams (average ${s10})`, `${LEAGUE_SIZES[1]} teams (average ${s12})`, `${LEAGUE_SIZES[2]} teams (average ${s14})`],
    rows: gridRows(),
    caption: "The Gambler's call at each printed title chance. Odds print to the nearest 5, so a team the simulator gives 3% reads 5%.",
  },
  beats: [
    {
      heading: "Why the share and not the record",
      body: `Every team starts the season with an average team's chance: one title split ${LEAGUE_SIZES[1]} ways is ${s12}. I keep pushing while you are above it, and I keep playing while you hold at least ${f.sixty} of it. Below that I start shopping your veterans, and once the odds print under ${f.cutoff} I cash the chips. A ${w9.record} team in a weak league can hold ${w9.odds}. A ${w9.record} team behind three loaded rosters may already be under ${f.cutoff}. Same record, different call.`,
    },
    {
      heading: "One season, four Tuesdays",
      body: `A made-up ${LEAGUE_SIZES[1]}-team season. The losses pile up, but the call moves only when the odds cross a line.`,
      table: {
        head: ["Week", "Record", "Title odds", "The Gambler"],
        rows: seasonRows().map((r) => [`${r.week}`, r.record, r.odds, r.call]),
        caption: "Title odds are example inputs. In the product they come from simulating the rest of your league's season.",
      },
    },
    {
      heading: "Bigger leagues forgive more",
      body: `Read the ${w9.odds} row across. In a ${LEAGUE_SIZES[0]}-team league, ${w9.odds} is half an average team's ${s10}, and I sell only for a clear return. In a ${LEAGUE_SIZES[2]}-team league the same ${w9.odds} sits against ${s14}, and I keep playing. The more teams, the smaller everyone's share, so a long shot is longer before it counts as dead.`,
    },
    {
      heading: "Redraft is different",
      body: `In redraft a sale banks nothing, because rosters reset. So I never sell there. The engine's own line for a losing redraft team at 10%: "${redraftLine()}"`,
    },
  ],
  unknowns: `The odds come from simulating the rest of the season from your league's scores so far; they do not know about a trade you have not made yet. Week ${w11.week} at ${w11.odds} is not a verdict on the roster, only on this season. And I am one of three analysts: the Moneyballer may still say hold a young player through a lost season, because his value does not drop by August.`,
  implications: "Three analysts (the Moneyballer, the Strategist, the Gambler) weigh in on every keep-or-sell call in the brief, each on the same numbers.",
  published_at: "2026-12-25",
  last_updated_at: null,
  last_update_note: null,
  tags: ["title odds", "dynasty", "keep or sell", "in-season"],
};
