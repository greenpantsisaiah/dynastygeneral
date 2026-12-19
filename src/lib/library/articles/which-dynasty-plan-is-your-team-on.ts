/**
 * Analyst post 2 (Strategist): the six dynasty plans and how a team moves
 * between them. Numbers and plan words come from
 * `../facts/which-dynasty-plan-is-your-team-on.ts`.
 */

import { facts, moveRows, planRows } from "../facts/which-dynasty-plan-is-your-team-on";
import type { LibraryArticle } from "../types";

const f = facts();
const [today, sell, buy, stand] = moveRows();

export const article: LibraryArticle = {
  slug: "which-dynasty-plan-is-your-team-on",
  author: "strategist",
  title: `Contender, Middle or Patient build: which dynasty plan is your team on? (${f.year})`,
  question: "Should I rebuild or contend in my dynasty league?",
  thesis: `Two ranks decide it: where your roster value ranks in your league, and where your future picks rank. Those two numbers put every dynasty team on one of ${f.plans} plans. The dangerous one is Middle, because a Middle team that does nothing for one offseason can drift into Tank without making a single bad trade.`,
  hero_table: {
    head: ["Plan", "Means", "The job"],
    rows: planRows().map((r) => [r.name, r.means, r.job]),
    caption: "The rule the engine uses for every dynasty and keeper team. Ranks are within your own league.",
  },
  beats: [
    {
      heading: "Why ranks and not a score",
      body: `A roster's value only means something against the other teams in the league. Fifth best in a ${f.teams}-team league is a different team from fifth best in an eight-team league, even with the same players. So the engine ranks your roster value and your future picks against your own league, and reads the plan from the two ranks. It does not guess how a manager plays. It reads what the roster and the pick list say.`,
    },
    {
      heading: "One team, three offseasons",
      body: `A made-up ${f.teams}-team team sits ${today.value} in roster value and ${today.picks} in future picks: ${today.plan}. The job is to choose a direction. Here is what each choice does to the plan.`,
      table: {
        head: ["Move", "Roster value", "Future picks", "Plan", "Nearest other plan"],
        rows: [today, sell, buy, stand].map((r) => [r.label, r.value, r.picks, r.plan, r.next]),
        caption: "Ranks are example inputs. The plan and the distance are the engine's rule applied to them.",
      },
    },
    {
      heading: "Middle is not a plan to stay on",
      body: `Selling two veterans for 1sts drops the roster to ${sell.value} but lifts the picks to ${sell.picks}: ${sell.plan}. Buying a starter with two 1sts lifts the roster to ${buy.value} and sinks the picks to ${buy.picks}: ${buy.plan}. Standing pat while the core ages slides the roster to ${stand.value}, and ${stand.value} in both reads ${stand.plan}, because in a ${f.teams}-team league the bottom third is ${f.third + 1}th and below. No trade caused it. The calendar did.`,
    },
  ],
  unknowns: `The plan reads ranks, not intent. A manager who means to rebuild but has not traded yet still reads Middle until the ranks move. During the season, a team in the title race never reads a build plan, whatever its ranks. And Teardown needs a title in the last ${f.seasons} seasons, which the engine reads from your league's own history.`,
  implications: "Your league, scouted. Type your Sleeper username and see how every team in your league is built: each room's rank, each dynasty team's plan, and which opponents are thin where you are strong.",
  published_at: "2026-12-23",
  last_updated_at: null,
  last_update_note: null,
  tags: ["plans", "dynasty", "rebuild", "contend"],
};
