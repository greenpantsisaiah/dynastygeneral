/**
 * A plan's printed definition is true of the ranks printed beside it (#816, QA sweep Dec 17, Europa):
 *   "Tank means bottom 3 in roster value with future picks in the bottom half, or the bottom third in both
 *    roster value and future picks. You are 7th of 10 in roster value and 9th in picks."
 * The rule cuts at rank > 2n/3 (7th of 10 qualifies), but "the bottom third" of 10 reads as 8th to 10th.
 * Product call: keep the rule, print the cut in ranks from the same function (`bottomThirdCount`).
 *
 *   1. Grid, n = 6 to 16: the printed "bottom K of N" is exactly the rule's cut, both ways.
 *   2. Real-league snapshot (izzydabomb, every league with a plan): the card's definition line, its
 *      "means" line, the league-page card and planMeansFor (banner, Coach) print a definition the
 *      team's own ranks meet, and never "the bottom third".
 */
import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
(globalThis as { React?: unknown }).React = React;
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { bottomThirdCount, postureFromRanks } from "../src/lib/strategy/posture/rules";
import { planDefinition, planMeans, planMeansFor } from "../src/lib/strategy/posture/plan";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
}

/** The printed Tank cut: "bottom K of N". */
function printedCut(t: string): { k: number; n: number } | null {
  const m = /bottom (\d+) of (\d+) in both roster value and future picks/.exec(t);
  return m ? { k: Number(m[1]), n: Number(m[2]) } : null;
}
/** Does (value rank, pick rank) meet the printed Tank definition? */
const meetsTank = (v: number, f: number, n: number, k: number) => (v > n - 3 && f > Math.ceil(n / 2)) || (v > n - k && f > n - k);

async function main() {
  console.log("1. The printed cut is the rule's cut (n = 6 to 16)");
  for (let n = 6; n <= 16; n++) {
    const cut = printedCut(planDefinition("tank", { totalTeams: n }));
    check(`n=${n}: the definition prints "bottom ${bottomThirdCount(n)} of ${n}"`, !!cut && cut.n === n && cut.k === bottomThirdCount(n), planDefinition("tank", { totalTeams: n }));
    if (!cut) continue;
    let both = true;
    for (let v = 1; v <= n; v++) for (let f = 1; f <= n; f++) {
      const tank = postureFromRanks({ valueRank: v, futureRank: f, totalTeams: n }).category === "tank";
      if (tank !== meetsTank(v, f, n, cut.k)) both = false;
    }
    check(`n=${n}: a team is Tank exactly when its ranks meet the printed definition`, both);
  }
  check("Europa's ranks (7th of 10, 9th in picks) meet the printed 10-team definition", meetsTank(7, 9, 10, printedCut(planDefinition("tank", { totalTeams: 10 }))!.k));
  check("Europa's ranks read Tank under the rule", postureFromRanks({ valueRank: 7, futureRank: 9, totalTeams: 10 }).category === "tank");
  check("planMeansFor reads the league size from the posture (banner, Coach plan_means)", planMeansFor({ category: "tank", future_capital: { rank_total: 10 } }) === planMeans("tank", { totalTeams: 10 }) && /bottom 4 of 10/.test(planMeans("tank", { totalTeams: 10 })));
  const sig = postureFromRanks({ valueRank: 7, futureRank: 9, totalTeams: 10 }).signal;
  check("the Tank signal names the cut in ranks", /bottom 4 of 10/.test(sig) && !/bottom third/.test(sig), sig);
  const sig3 = postureFromRanks({ valueRank: 10, futureRank: 6, totalTeams: 10 }).signal;
  check("a Tank by the bottom-3 clause says that clause, not 'both in the bottom'", /^Bottom 3 in roster value with future picks in the bottom half/.test(sig3), sig3);

  console.log("2. Real-league snapshot: every plan card's definition is true of its ranks");
  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { buildPlanCard } = await import("../src/lib/strategy/posture/plan-card");
    const { PlanCardView } = await import("../src/components/league/plan-card");
    const now = new Date(snap.captured_at);
    const { leagues } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    let tanks = 0;
    const sizes = new Set<number>();
    for (const l of leagues) {
      const p = l.plan;
      if (!p) continue;
      sizes.add(p.totalTeams);
      const card = buildPlanCard(p, { tradesClosed: true, deadlineWeek: 12, reopenLabel: null, playoffWeekStart: 15, playoffPct: 0.5, sale: null });
      const html = renderToStaticMarkup(React.createElement(PlanCardView, { plan: p, card, leagueName: l.leagueName, leagueId: l.leagueId, kind: "dynasty", dot: null, coachHref: "/c", otherPlans: null })).replace(/<[^>]+>/g, "");
      const texts = [p.definition, card.definitionLine, card.means, html];
      check(`${l.leagueName}: no plan text says "the bottom third"`, texts.every((t) => !/the bottom third/.test(t)));
      if (p.category !== "tank" || p.seasonReason) continue;
      tanks++;
      for (const [label, t] of [["definition", p.definition], ["definition line", card.definitionLine], ["means", card.means], ["league-page card", html]] as const) {
        const cut = printedCut(t);
        check(`${l.leagueName} (${p.valueRank} and ${p.futureRank} of ${p.totalTeams}): the ${label} prints a cut its ranks meet`, !!cut && cut.n === p.totalTeams && meetsTank(p.valueRank!, p.futureRank!, p.totalTeams, cut.k), t.slice(0, 300));
      }
    }
    check("the snapshot has a Tank plan read from its ranks to guard (Europa)", tanks > 0, tanks);
    console.log(`  (league sizes with a plan: ${[...sizes].sort((a, b) => a - b).join(", ")}; ${tanks} Tank read from ranks)`);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
