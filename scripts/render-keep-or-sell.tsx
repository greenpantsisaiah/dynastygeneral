/**
 * Renders the league page's keep-or-sell card and plan card for every
 * real-league verdict (issue #564), from the committed snapshot, to static
 * HTML with the built CSS. Usage: npx tsx --tsconfig tsconfig.json scripts/render-keep-or-sell.tsx <out.html> [old card module, for a before shot]
 */
import { writeFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const out = process.argv[2];
  const oldMod = process.argv[3];
  console.error = () => {};
  console.warn = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  installSnapshotFetch(snap);
  const W = await import("../src/lib/decisions/week-decisions");
  const { keepOrSellView } = await import("../src/lib/decisions/keep-or-sell-view");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { ContendOrSellCard } = oldMod ? await import(oldMod) : await import("../src/components/league/contend-or-sell-card");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = await import("react");
  const id = snap.leagues.find((e) => e.league.name.includes("Dynasty Disasters"))!.league.league_id;
  const inputs = await W.loadWeekInputs({ username: "izzydabomb", season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "render", onlyLeagueId: id });
  const c = W.composeWeekDecisions({ inputs, ownerName: "Render", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
  const m = W.leagueWeekMoves({ items: c.items, holds: c.holds, lineups: inputs.lineups, leagueId: id });
  const l = inputs.leagues.find((x) => x.leagueId === id)!;
  const call = m.call ? (m.call.kind === "trade" ? forLeaguePage(m.call) : m.call) : null;
  const view = keepOrSellView({ verdict: l.verdict!, call, seasonStartDate: nfl.season_start_date ?? null });
  const card = renderToStaticMarkup(React.createElement(ContendOrSellCard, oldMod ? { verdict: l.verdict! } : { verdict: l.verdict!, view }));
  const plan = planCardFor(l, l.plan!, nfl.season_start_date ?? null, null, false, { now });
  const cssFile = readdirSync(".next/static/chunks").find((f) => f.endsWith(".css"))!;
  const css = readFileSync(join(".next/static/chunks", cssFile), "utf8");
  const html = `<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${card}<section class="mt-6 rounded-lg border border-border-strong bg-surface p-4"><p class="font-mono text-[11px] uppercase tracking-wider text-muted-2">Your plan · ${plan.name}</p><p class="mt-2 text-sm">${plan.move.text}</p></section></main></body></html>`;
  writeFileSync(out, html);
}
main();
