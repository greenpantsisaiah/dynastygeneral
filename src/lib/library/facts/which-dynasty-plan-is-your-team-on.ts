/**
 * Facts for "Contender, Middle or Patient build: which dynasty plan is your
 * team on?". Plans come from the classifier's own rule (`postureFromRanks`),
 * names and definitions from `plan.ts`, distances from `distanceToNextPlan`.
 * The team's ranks are example inputs for a made-up 12-team league.
 */

import { postureFromRanks } from "@/lib/strategy/posture/rules";
import { distanceLine, distanceToNextPlan, planDefinition, planJob, planName } from "@/lib/strategy/posture/plan";
import type { PostureCategory } from "@/lib/strategy/posture/types";

const TEAMS = 12;
export const PLAN_ORDER: PostureCategory[] = ["contender", "win_now", "balanced", "rebuilder", "teardown", "tank"];

type Move = { label: string; value: number; picks: number };

/** One team in August, then three offseasons it could choose. */
export const MOVES: Move[] = [
  { label: "Today", value: 6, picks: 9 },
  { label: "Sell two veterans for 1sts", value: 8, picks: 4 },
  { label: "Buy a starter with two 1sts", value: 3, picks: 11 },
  { label: "Stand pat while the core ages", value: 9, picks: 9 },
];

const ord = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
};

export function moveRows() {
  return MOVES.map((m) => {
    const cat = postureFromRanks({ valueRank: m.value, futureRank: m.picks, totalTeams: TEAMS }).category;
    const d = distanceToNextPlan({ valueRank: m.value, futureRank: m.picks, totalTeams: TEAMS });
    const next = d.value ?? d.picks;
    return {
      label: m.label,
      value: ord(m.value),
      picks: ord(m.picks),
      plan: planName(cat),
      job: planJob(cat),
      next: next ? distanceLine(next) : "No one-axis climb changes it",
    };
  });
}

export function planRows() {
  return PLAN_ORDER.map((c) => ({ name: planName(c), means: planDefinition(c), job: planJob(c) }));
}

export function facts() {
  const rows = moveRows();
  return {
    teams: TEAMS,
    plans: 6,
    third: Math.round((2 * TEAMS) / 3),
    bottom_third_start: Math.round((2 * TEAMS) / 3) + 1,
    top: 3,
    bottom: 3,
    seasons: 2,
    ranks: rows.flatMap((r) => [r.value, r.picks, r.next]),
    definitions: planRows().map((r) => r.means),
    year: "2027",
    one: 1,
  };
}
