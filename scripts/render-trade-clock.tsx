/**
 * Renders the league page's keep-or-sell card and "Your plan" card for one
 * league of the committed real-league snapshot at a pinned clock (#620 / #623
 * / #580 / #628 design-qa renders). Static HTML with the built app CSS.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-trade-clock.tsx <out.html> --league=<name part> --now=<ISO> [--css=path]
 */
import { writeFileSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const out = process.argv[2];
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const leagueName = arg("league")!;
  const now = new Date(arg("now")!);
  console.error = () => {};
  console.warn = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const W = await import("../src/lib/decisions/week-decisions");
  const { keepOrSellView } = await import("../src/lib/decisions/keep-or-sell-view");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { planCardFor, planDots } = await import("../src/lib/email/trade-desk/plans");
  const { ContendOrSellCard } = await import("../src/components/league/contend-or-sell-card");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const id = snap.leagues.find((e) => e.league.name.includes(leagueName))!.league.league_id;
  const inputs = await W.loadWeekInputs({ username: "izzydabomb", season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "render", onlyLeagueId: id });
  const c = W.composeWeekDecisions({ inputs, ownerName: "Render", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
  const m = W.leagueWeekMoves({ items: c.items, holds: c.holds, lineups: inputs.lineups, leagueId: id });
  const l = inputs.leagues.find((x) => x.leagueId === id)!;
  const call = m.call ? (m.call.kind === "trade" ? forLeaguePage(m.call) : m.call) : null;
  const parts: React.ReactNode[] = [];
  parts.push(<p key="h" className="font-mono text-xs text-muted-2 mb-3">{l.leagueName.trim()} · pinned clock {now.toISOString()} · trade window: {l.verdict ? (l.verdict.trade_window.open ? `open (deadline week ${l.verdict.trade_window.deadline_week})` : l.verdict.trade_window.label) : "no verdict"}</p>);
  if (l.verdict) {
    const view = keepOrSellView({ verdict: l.verdict, call, seasonStartDate: nfl.season_start_date ?? null, now });
    parts.push(<ContendOrSellCard key="k" verdict={l.verdict} view={view} />);
  }
  if (l.plan) {
    const dots = planDots(inputs.leagues);
    const card = planCardFor(l, l.plan, nfl.season_start_date ?? null, null, false, { now });
    parts.push(<div key="p" className="mt-6"><PlanCardView card={card} plan={l.plan} leagueId={l.leagueId} leagueName={l.leagueName.trim()} kind={l.kind === "keeper" ? "keeper" : "dynasty"} dot={dots.get(l.leagueId) ?? null} coachHref="#" otherPlans={null} /></div>);
  } else parts.push(<p key="np" className="mt-6 text-sm text-muted-2">No plan card for this league type (redraft or best ball).</p>);
  const cssFile = arg("css") ?? join(".next/static/chunks", readdirSync(".next/static/chunks").find((f) => f.endsWith(".css"))!);
  const css = readFileSync(cssFile, "utf8");
  writeFileSync(out, `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${renderToStaticMarkup(<>{parts}</>)}</main></body></html>`);
  console.log(`rendered ${leagueName} @ ${now.toISOString()} -> ${out}`);
}
main().catch((e) => { console.log(String(e?.stack ?? e)); process.exit(1); });
