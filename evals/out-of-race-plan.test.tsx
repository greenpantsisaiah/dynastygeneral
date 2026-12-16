/**
 * #258 (customer seats, Dec 16): a Middle team out of the race with top-half
 * future picks reads Patient build. Rendered on the real-league snapshot as
 * lincolnenglish's own plan card in 12 Man. (0-14, 5th in roster value, 2nd in
 * picks, holds the 1.01), so the card never reads as this season's plan and no
 * row of "All six plans" contradicts his printed ranks (design-qa on #776).
 */
import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const snap = JSON.parse(JSON.stringify(base)) as typeof base;
  const twelve = snap.leagues.find((l) => (l.league as { name?: string }).name === "12 Man.");
  if (!twelve) throw new Error("12 Man. is not in the snapshot");
  const lincoln = twelve.users.find((u) => u.display_name === "lincolnenglish") as { user_id: string; display_name: string } | undefined;
  if (!lincoln) throw new Error("lincolnenglish is not in 12 Man.");
  // His own view: the same captured league, read as his Sleeper user.
  snap.user = { user_id: lincoln.user_id, username: "lincolnenglish", display_name: "lincolnenglish" } as typeof snap.user;
  snap.leagues = [twelve];
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const quiet = [console.error, console.warn, console.log];
  console.error = () => {};
  console.warn = () => {};
  console.log = () => {};
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor, buildPlansSection } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  let leagues;
  try {
    ({ leagues } = await buildBriefLeagues({ username: "lincolnenglish", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] }));
  } finally {
    [console.error, console.warn, console.log] = quiet;
  }
  console.log("lincolnenglish in 12 Man. (out of the race, top-half picks)");
  const l = leagues.find((x) => x.leagueName.trim() === "12 Man.");
  const plan = l?.plan;
  check("the plan is Patient build, set by a decided season", plan?.category === "rebuilder" && plan.seasonDecided === true, `${plan?.category} ${plan?.seasonReason}`);
  if (!l || !plan) throw new Error("no plan");
  const card = planCardFor(l, plan, ns.season_start_date ?? null, null, true, { now });
  const html = renderToStaticMarkup(React.createElement(PlanCardView, { card, plan, leagueId: l.leagueId, leagueName: l.leagueName, kind: "dynasty", dot: null, coachHref: "/c", otherPlans: null }));
  const text = html.replace(/<[^>]+>/g, "");
  check("the card never says \"this season: out of\" or \"this season: this season\"", !/this season: (out of|this season)/.test(text) && !/this season: out of/.test(card.definitionLine) && !/this season: out of/.test(card.means), text.match(/[^.]*this season: [^.]*\./)?.[0]);
  check("the card leads with the decided season and his pick rank", /Patient build: this season is decided \(out of the title bracket\) and you are \d+(st|nd|rd|th) in future picks, so the plan is next season\./.test(text), text.slice(0, 400));
  check("the definition line says the same", /^Patient build: this season is decided \(out of the title bracket\) and you are \d+(st|nd|rd|th) in future picks, so the plan is next season; you are \d+(st|nd|rd|th) of 12 in roster value/.test(card.definitionLine), card.definitionLine);
  check("his row in All six plans says the season set it, never a bare (you)", text.includes("Patient build (you, season decided)") && !/Patient build \(you\):/.test(text), text.match(/Patient build \(you[^)]*\)/)?.[0]);
  check("the footer says the pick rank sets the plan", text.includes("This season is decided, so your future pick rank sets this plan; your roster value rank is shown for reference."), text.slice(-400));
  check("no Middle footnote on a Patient build card", !text.includes("Middle has no verdict"));
  const section = buildPlansSection ? (() => {
    try {
      return (buildPlansSection as unknown as (a: unknown) => { map: Array<{ leagues: Array<{ note: string | null }> }>; sub: string } | null)({ leagues, aheadWeek: ns.week, seasonStartDate: ns.season_start_date ?? null, now, cards: [], claims: [] });
    } catch (e) {
      check("the plans section builds", false, e instanceof Error ? e.message : e);
      return null;
    }
  })() : null;
  check("the plans section built", !!section);
  if (section) {
    const notes = section.map.flatMap((c) => c.leagues.map((x) => x.note)).filter(Boolean);
    check("the plans map note reads \"for next season\", never \"this season\"", notes.includes("Patient build for next season") && !notes.includes("Patient build this season"), notes.join(" | "));
    check("the map intro stays short and names the decided season", /a team whose season is decided is marked in brackets:$/.test(section.sub), section.sub);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
