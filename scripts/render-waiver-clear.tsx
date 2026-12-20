/**
 * QA render for issue #849: the /home and league-page claim card when the
 * claimed player is still on waivers. The committed real-league snapshot has
 * no transactions, so this script injects a drop for each league's first
 * claim, one hour before the capture. It then builds the brief at the capture
 * clock and renders the claim cards. Leagues covered: a rolling-waivers league
 * (Finders Keepers, "claim him") and a FAAB league (12 Man., "bid on him"),
 * whichever has a claim.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/render-waiver-clear.tsx <outDir>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

void React;
const outDir = process.argv[2] ?? "render-out";
const H = 3600_000;

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const at = new Date(snap.captured_at);
  const log = console.log;
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const { composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { ClaimCard } = await import("../src/components/home/decision-feed");
  const build = async (s: typeof snap) => {
    const restore = installSnapshotFetch(s, { sleeperWeeks: true });
    console.log = () => {};
    console.error = () => {};
    console.info = () => {};
    console.warn = () => {};
    try {
      return await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render", now: at, lastCalls: [] });
    } finally {
      console.log = log;
      restore();
    }
  };
  const before = await build(snap);
  // One drop per league that has a claim and a clear period: its first claim's add, an hour before the capture.
  const edited = JSON.parse(JSON.stringify(snap)) as typeof snap;
  const touched: string[] = [];
  for (const l of before.leagues) {
    const c = (l.waivers ?? [])[0];
    const e = edited.leagues.find((x) => x.league.league_id === l.leagueId) as unknown as { league: { settings: Record<string, unknown> }; transactions?: Record<string, unknown[]> } | undefined;
    if (!c || !e || !(Number(e.league.settings.waiver_clear_days) > 0)) continue;
    e.transactions = { [String(ns.week)]: [{ transaction_id: `render-${c.add.id}`, type: "free_agent", status: "complete", roster_ids: [1], created: at.getTime() - H, drops: { [c.add.id]: 1 } }] };
    touched.push(l.leagueId);
  }
  const { leagues, resultsWeek } = await build(edited);
  const emailed = buildTradeDeskModel({ ownerName: "izzydabomb", tier: "pro", resultsWeek, leagues, now: at }).claims ?? [];
  const r = composeWeekDecisions({ inputs: { leagues, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now: at, emailedClaims: { sentAt: at.toISOString(), claims: emailed }, emailedTrades: [] });
  const items = r.items.filter((i) => i.kind === "claim" && touched.includes(i.league_id));
  const cssIn = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  const css = (await postcss([tailwind({ base: process.cwd() })]).process(cssIn, { from: join(process.cwd(), "src/app/globals.css") })).css;
  mkdirSync(outDir, { recursive: true });
  const body = items.map((item) => renderToStaticMarkup(<ClaimCard item={item as never} focused={false} coachHref="#" />)).join("") || `<p class="text-sm text-muted">No claim in a league with a clear period.</p>`;
  const label = `Drop injected 1 hour before the capture (${at.toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" })} CT)`;
  writeFileSync(join(outDir, "claims.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4"><p class="mb-2 font-mono text-xs text-muted">${label}</p>${body}</main></body></html>`);
  for (const i of items) if (i.kind === "claim") log(`${i.league_name}: ${i.runs_label} | ${i.action_label}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
