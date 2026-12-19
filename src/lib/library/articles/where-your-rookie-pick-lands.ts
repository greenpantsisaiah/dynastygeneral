/**
 * Analyst post 5 (Strategist): where a held 1st lands, and why the
 * engine reads it "by current standings". Numbers come from
 * `../facts/where-your-rookie-pick-lands.ts`.
 */

import { facts, slotRows } from "../facts/where-your-rookie-pick-lands";
import type { LibraryArticle } from "../types";
import { joinList } from "@/lib/voice/count-noun";

const f = facts();
const rows = slotRows();
const worst = rows[0];
const tied = rows.filter((r) => r.slot === rows[1].slot);
const westgate = rows.find((r) => r.team === "Westgate")!;
const granite = rows.find((r) => r.team === "Granite")!;
const pair = rows.filter((r) => r.slot === rows.find((x) => x.team === "Harbor")!.slot);

export const article: LibraryArticle = {
  slug: "where-your-rookie-pick-lands",
  author: "strategist",
  title: `Where does your ${f.year} rookie 1st land? Read it by current standings`,
  question: `How do I know where my ${f.year} rookie pick will land?`,
  thesis: `Sort the league by record, worst first, and that is where each 1st projects. Teams level on record share a range instead of a guessed slot: three teams at ${tied[0].record} all read ${tied[0].slot}. It is a projection by current standings, not your league's draft order.`,
  hero_table: {
    head: ["Team", "Record", "Projected slot"],
    rows: rows.map((r) => [r.team, r.record, r.slot]),
    caption: `A made-up ${f.teams}-team dynasty league after the regular season. Slots are the engine's projection by current standings, worst record first.`,
  },
  beats: [
    {
      heading: "Why a range and not a slot",
      body: `${joinList(tied.map((r) => r.team))} all finished ${tied[0].record}. A league may break that tie on points, and the engine does not guess which way it goes, so all three read ${tied[0].slot}. If you hold one of those picks, plan for the worst of the three and treat anything better as found money. The same rule puts ${pair.map((r) => r.team).join(" and ")} at ${pair[0].slot}.`,
    },
    {
      heading: "A tie counts half a win",
      body: `${westgate.team} went ${westgate.record}. That tie counts as ${f.half_win} of a win, which puts ${westgate.team} a half game ahead of ${granite.team} at ${granite.record}. So ${granite.team} reads ${granite.slot} and ${westgate.team} reads ${westgate.slot}, no range.`,
    },
    {
      heading: "Why it matters before the draft",
      body: `A 1st is priced off where it lands. ${worst.team}'s pick at ${worst.slot} and ${rows[rows.length - 1].team}'s at ${rows[rows.length - 1].slot} are both "a ${f.year} 1st" on a trade screen, and they are not the same asset. If you hold another team's 1st, its slot is that team's record, not yours. Read the slot before you sell the pick.`,
    },
  ],
  unknowns: `Your league sets the real order. Sleeper leagues can draft by playoff finish, run a lottery for the non-playoff teams, or order by max points. The engine reads standings only, so a lottery league can move ${worst.team} off ${worst.slot}. Check your league's settings before you price a pick to the slot.`,
  implications: "Who owns the top of your rookie draft? Type your Sleeper username and see where the top 1sts in your next rookie draft project by current standings, and which team holds each one.",
  published_at: "2026-12-30",
  last_updated_at: null,
  last_update_note: null,
  tags: ["rookie draft", "dynasty", "picks", "offseason"],
};
