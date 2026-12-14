/**
 * Count nouns and long lists (issues #633, #572).
 *
 *   npx tsx --tsconfig tsconfig.json evals/copy-class.test.tsx
 *
 * #633 (Dec 13 seats): the keep-or-sell card's "How this is computed" printed
 * "1 regular-season weeks left" on every league in week 14.
 * #572 (Dec 9 to 14 seats): the plan card's footer joined 14 league names with
 * "and", and a league named "9 Amateurs and 1 Pro" made the groups unreadable.
 *
 * Runs the live builders on the committed real-league snapshot (week 14, 8
 * leagues) plus a 20-league fixture (the snapshot account is not a many-league
 * manager). The "no new hand-rolled plural" lint lives in anti-patterns.test.ts.
 */
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { loadRealLeagueSnapshot, listRealLeagueSnapshots } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { countNoun, joinList, pluralize } from "../src/lib/voice/count-noun";
import { otherPlansRead, OTHER_PLANS_INLINE_MAX } from "../src/lib/strategy/posture/plan-card";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

async function main() {
  // 1. The helpers.
  check("countNoun 1", countNoun(1, "regular-season week") === "1 regular-season week");
  check("countNoun 0 and 2", countNoun(0, "week") === "0 weeks" && countNoun(2, "week") === "2 weeks");
  check("countNoun irregular", countNoun(1, "person", "people") === "1 person" && countNoun(3, "person", "people") === "3 people");
  check("pluralize", pluralize(1, "1st") === "1st" && pluralize(2, "1st") === "1sts");
  check("joinList 0 to 3", joinList([]) === "" && joinList(["A"]) === "A" && joinList(["A", "B"]) === "A and B" && joinList(["A", "B", "C"]) === "A, B and C");
  check("joinList no conjunction keeps commas", joinList(["9 Amateurs and 1 Pro", "B"], { conjunction: null }) === "9 Amateurs and 1 Pro, B");
  check("joinList caps and counts the rest", joinList(["A", "B", "C", "D", "E"], { max: 3 }) === "A, B, C and 2 more" && joinList(["A", "B", "C", "D"], { max: 3, conjunction: null }) === "A, B, C, +1 more");

  // 2. #572 other-plans text.
  const names = ["Gary Oaks $100", "League of Champions", "Miguels Professional Power Rankings", "GOATs Last Dance $50 Auction", "9 Amateurs and 1 Pro", "Cinnebar Island $100", "Once and for Allar", "Texas Longhorns", "Finders Keepers", "Where Da Goats At?", "RUN THE BALL", "STEP BROTHERS", "NYC's FINEST", "Forever Dynasty League", "Now Heres A Guy Keeper Leauge", "OVERREACTION Nation", "GOAT'd Redo", "Imaginary Football", "Dynasty Disasters", "12 Man."];
  const plans = ["Patient build", "Contender", "Win-now push", "Tank"];
  const twenty = names.map((n, i) => ({ leagueName: n, planName: plans[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2] }));
  const big = otherPlansRead(twenty)!;
  check("20 leagues: counts by plan, no league name in the sentence", big.line === "Your other plans, 20 leagues: Patient build 7, Contender 7, Win-now push 6.", big.line);
  check("20 leagues: the line never joins names with and", !names.some((n) => big.line.includes(n)));
  check("20 leagues: every league listed once under its plan", big.groups.flatMap((g) => g.leagues).sort().join("|") === [...names].sort().join("|"));
  check("20 leagues: sentence is short enough for 5 phone lines", big.line.length < 120);
  check("20 leagues: count grammar puts the plan first", !/\b\d+ (Patient build|Contender|Win-now push)\b/.test(big.line), big.line);
  const four = otherPlansRead([["Europa", "Tank"], ["12 Man.", "Patient build"], ["The Final Countdown", "Contender"], ["Finders Keepers", "Win-now push"]].map(([leagueName, planName]) => ({ leagueName, planName })))!;
  check("4 single-plan leagues are named, not counted", four.line === "Your other plans: Europa (Tank), 12 Man. (Patient build), The Final Countdown (Contender), Finders Keepers (Win-now push).", four.line);
  const three = otherPlansRead(twenty.slice(0, OTHER_PLANS_INLINE_MAX))!;
  check("inline max: one sentence, commas, no list", three.groups.length === 0 && three.line.startsWith("Your other plans: "), three.line);
  check("2 leagues read as one sentence", otherPlansRead(twenty.slice(0, 2))!.line.endsWith(").") && otherPlansRead([])=== null);
  const tricky = otherPlansRead([{ leagueName: "9 Amateurs and 1 Pro", planName: "Contender" }, { leagueName: "Cinnebar Island $100", planName: "Contender" }])!;
  check("league names with and are comma-separated", tricky.line === "Your other plans: 9 Amateurs and 1 Pro (Contender), Cinnebar Island $100 (Contender).", tricky.line);
  // Two leagues on one plan (The Final Countdown and Finders Keepers pages, design-qa on #668): each league carries
  // its own bracket, so no league reads as having no plan.
  const shared = otherPlansRead([["Europa", "Tank"], ["12 Man.", "Patient build"], ["Dynasty Disasters", "Patient build"]].map(([leagueName, planName]) => ({ leagueName, planName })))!;
  check("shared plan: every league has its own plan in brackets", shared.line === "Your other plans: Europa (Tank), 12 Man. (Patient build), Dynasty Disasters (Patient build).", shared.line);
  check("shared plan: no league name sits outside a bracket pair", ["Europa", "12 Man.", "Dynasty Disasters"].every((n) => shared.line.includes(`${n} (`)), shared.line);

  // 3. The real-league snapshot at week 14 (#633 and #572 on live builders).
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs } = await import("../src/lib/decisions/week-decisions");
  const { keepOrSellView } = await import("../src/lib/decisions/keep-or-sell-view");
  const { otherPlansForLeague } = await import("../src/lib/email/trade-desk/plans");
  const { ContendOrSellCard } = await import("../src/components/league/contend-or-sell-card");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  let cards = 0;
  let planCards = 0;
  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
    if (nfl.season_type !== "regular") continue;
    const now = new Date(snap.captured_at);
    const restore = installSnapshotFetch(snap);
    try {
      const inputs = await loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "copy-class", withCharacter: true });
      for (const l of inputs.leagues) {
        const verdict = l.verdict;
        if (verdict) {
          const view = keepOrSellView({ verdict, call: null, seasonStartDate: nfl.season_start_date ?? null });
          for (const weeks of [verdict.provenance.weeks_remaining, 1, 0, 3]) {
            const v = { ...verdict, trade_window: { ...verdict.trade_window, open: true }, provenance: { ...verdict.provenance, weeks_remaining: weeks } };
            const text = textOf(renderToStaticMarkup(React.createElement(ContendOrSellCard, { verdict: v, view })));
            const want = weeks === 1 ? "1 regular-season week left" : `${weeks} regular-season weeks left`;
            cards++;
            check(`${l.leagueName}: "${want}" (${weeks})`, text.includes(want) && !/\b1 regular-season weeks\b/.test(text), text.slice(-400));
            check(`${l.leagueName}: no "1 <noun>s" in the card (${weeks})`, !/\b1 (weeks|games|claims|moves|teams|picks|points|players)\b/.test(text), text.match(/\b1 \w+s\b/)?.[0]);
          }
        }
        const others = otherPlansForLeague(inputs.leagues, l.leagueId);
        if (others) {
          check(`${l.leagueName}: other plans never name leagues with "and"`, !/ and /.test(others.line.replace(/^Your other plans/, "")) || others.groups.length === 0 || !others.line.includes(" and "), others.line);
          if (l.plan) {
            const card = planCardFor(l, l.plan, nfl.season_start_date ?? null, null, false, { now });
            if (card) {
              planCards++;
              const html = renderToStaticMarkup(
                React.createElement(PlanCardView, { card, plan: l.plan, leagueId: l.leagueId, leagueName: l.leagueName, kind: l.kind === "keeper" ? "keeper" : "dynasty", dot: null, coachHref: "/coach", otherPlans: others }),
              );
              check(`${l.leagueName}: plan card footer prints the other plans line`, textOf(html).includes(others.line), others.line);
              console.log("   other plans:", others.line);
              check(`${l.leagueName}: no link to /home#builds (OR31)`, !html.includes("/home#builds") && !textOf(html).includes("See all on"));
              const n = inputs.leagues.filter((x) => x.leagueId !== l.leagueId && x.plan).length;
              const otherNames = inputs.leagues.filter((x) => x.leagueId !== l.leagueId && x.plan).map((x) => x.leagueName);
              if (others.groups.length === 0 && n >= 1) check(`${l.leagueName}: a named line carries every other league's name`, otherNames.every((nm) => others.line.includes(nm)), others.line);
              if (others.groups.length > 0) check(`${l.leagueName}: a counted line is shorter than naming the leagues`, others.line.length < otherNames.join(", ").length + 40, others.line);
            }
          }
        }
      }
    } finally {
      restore();
    }
  }
  console.warn = origWarn;
  console.error = origError;
  check("rendered at least one keep-or-sell card", cards > 0);
  console.log(`\ncopy class: ${passed} passed, ${failed} failed (${cards} card renders, ${planCards} plan cards)`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
