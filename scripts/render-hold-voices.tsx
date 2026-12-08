/**
 * Renders every real-league league call (the /home "No trade move this week"
 * list, analysts open) from the committed snapshot at two moments: the
 * capture, and six days later (inside Dynasty Disasters' week-14 deadline
 * week, after the brief's trade-by time). Issue #226 / PR #499 evidence.
 *
 * Usage: npx tsx scripts/render-hold-voices.tsx <username> <outDir> --css=<path>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, outDir = "render-out"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { QuietCalls } = await import("../src/components/home/decision-feed");
  type LeagueCallItem = import("../src/lib/decisions/items").LeagueCallItem;
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  mkdirSync(outDir, { recursive: true });
  const captured = new Date(snap.captured_at);
  for (const [name, at] of [["capture", captured], ["deadline-week", new Date(captured.getTime() + 6 * 86_400_000)], ["past-deadline", new Date(captured.getTime() + 8 * 86_400_000)]] as const) {
    const inputs = await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, now: at, logTag: "render-hold" });
    const d = composeWeekDecisions({ inputs, ownerName: "x", tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now: at, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
    const calls = d.items.filter((i): i is LeagueCallItem => i.kind === "league_call").sort((a, b) => b.priority - a.priority);
    const focus = calls.find((c) => c.stance === "sell" || c.stance === "lean_sell")?.id ?? null;
    const body = renderToStaticMarkup(<QuietCalls calls={calls} focusId={focus} leagueHref={(id) => `/leagues/${id}`} heading={`No trade move this week (${at.toISOString().slice(0, 10)})`} />);
    writeFileSync(
      join(outDir, `${name}.html`),
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`,
    );
    for (const c of calls) console.log(`${name} ${c.league_name.trim()}: ${c.stance_label} | ${c.title} | ${c.voices.map((v) => `${v.voice} ${v.stance_label}: ${v.line}`).join(" / ")}`);
  }
}

main().catch((e) => {
  console.error("[render-hold-voices]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
