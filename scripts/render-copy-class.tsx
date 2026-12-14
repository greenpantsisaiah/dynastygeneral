/**
 * Renders the keep-or-sell "How this is computed" line and the plan card footer
 * (issues #633, #572) from the committed real-league snapshot, to static HTML.
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-copy-class.tsx <out-dir> <css-file>
 * Writes keep-or-sell.html, plan-real.html and plan-20.html (a 20-league fixture).
 */
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [outDir, cssFile] = process.argv.slice(2);
  console.error = () => {};
  console.warn = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  installSnapshotFetch(snap);
  const W = await import("../src/lib/decisions/week-decisions");
  const { keepOrSellView } = await import("../src/lib/decisions/keep-or-sell-view");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { planCardFor, otherPlansForLeague } = await import("../src/lib/email/trade-desk/plans");
  const { otherPlansRead } = await import("../src/lib/strategy/posture/plan-card");
  const { ContendOrSellCard } = await import("../src/components/league/contend-or-sell-card");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = await import("react");
  const css = readFileSync(cssFile, "utf8");
  const page = (body: string) =>
    `<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`.replace(/<details/g, "<details open");

  const id = snap.leagues.find((e) => e.league.name.includes("Dynasty Disasters"))!.league.league_id;
  const inputs = await W.loadWeekInputs({ username: "izzydabomb", season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "render", withCharacter: true });
  const c = W.composeWeekDecisions({ inputs, ownerName: "Render", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
  const m = W.leagueWeekMoves({ items: c.items, holds: c.holds, lineups: inputs.lineups, leagueId: id });
  const l = inputs.leagues.find((x) => x.leagueId === id)!;
  const call = m.call ? (m.call.kind === "trade" ? forLeaguePage(m.call) : m.call) : null;
  const view = keepOrSellView({ verdict: l.verdict!, call, seasonStartDate: nfl.season_start_date ?? null });
  const verdict = { ...l.verdict!, trade_window: { ...l.verdict!.trade_window, open: true } };
  // Week 14 of a 15-week playoff start: one regular-season week left.
  const one = { ...verdict, provenance: { ...verdict.provenance, weeks_remaining: 1 } };
  writeFileSync(join(outDir, "keep-or-sell.html"), page(renderToStaticMarkup(React.createElement(ContendOrSellCard, { verdict: one, view }))));

  const planCard = planCardFor(l, l.plan!, nfl.season_start_date ?? null, null, false, { now });
  const view2 = (others: ReturnType<typeof otherPlansRead>) =>
    renderToStaticMarkup(React.createElement(PlanCardView, { card: planCard, plan: l.plan!, leagueId: l.leagueId, leagueName: l.leagueName, kind: "dynasty", dot: null, coachHref: "/coach", otherPlans: others }));
  writeFileSync(join(outDir, "plan-real.html"), page(view2(otherPlansForLeague(inputs.leagues, id))));
  const names = ["Gary Oaks $100", "League of Champions", "Miguels Professional Power Rankings", "GOATs Last Dance $50 Auction", "9 Amateurs and 1 Pro", "Cinnebar Island $100", "Once and for Allar", "Texas Longhorns", "Finders Keepers", "Where Da Goats At? $50 Auction start asap", "RUN THE BALL - $50 DYNASTY AUCTION 10PM EST", "STEP BROTHERS - $50 DYNASTY AUCTION TN 10PM EST", "NYC's FINEST", "Forever Dynasty League", "Now Heres A Guy Keeper Leauge", "OVERREACTION Nation", "GOAT'd Redo", "Imaginary Football", "12 Man.", "Europa"];
  const plans = ["Patient build", "Contender", "Win-now push"];
  writeFileSync(join(outDir, "plan-20.html"), page(view2(otherPlansRead(names.map((n, i) => ({ leagueName: n, planName: plans[i % 3] }))))));
}
main();
