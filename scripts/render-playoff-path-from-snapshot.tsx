/**
 * Renders the league page season strip and plan card for week 15 (first
 * fantasy playoff week) from the committed real-league snapshot (#644):
 * week 14 finalized, nfl week moved to 15, the snapshot's posted brackets.
 * Same inputs the page reads: buildBriefLeagues -> SeasonStrip / planCardFor.
 *
 * Usage: npx tsx scripts/render-playoff-path-from-snapshot.tsx <username> <out.html> [--css=path]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const css = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const snap = loadRealLeagueSnapshot(username) as any;
  for (const l of snap.leagues) {
    for (const row of l.matchups["14"] ?? []) if (!row.points) row.points = 100 + row.roster_id;
  }
  snap.nfl_state.week = 15;
  installSnapshotFetch(snap);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor, planDots } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const { SeasonStrip } = await import("../src/components/league/season-strip");
  const ns = snap.nfl_state;
  const now = new Date("2026-12-15T15:00:00Z");
  const { leagues } = await buildBriefLeagues({ username, season: ns.season, nflWeek: 15, seasonType: ns.season_type, logTag: "render-playoff-path", now });
  const dots = planDots(leagues);
  const cards = leagues.map((l) => (
    <div key={l.leagueId} style={{ marginBottom: 32 }}>
      <div className="font-mono text-xs text-muted-2">{l.leagueName.trim()} · {l.playoff?.status.kind ?? "no bracket"}</div>
      <SeasonStrip week={15} standing={null} totalTeams={12} verdict={null} playoff={l.playoff ?? null} />
      {l.plan && <PlanCardView card={planCardFor(l, l.plan, ns.season_start_date ?? null, null, false, { now })} plan={l.plan} leagueId={l.leagueId} leagueName={l.leagueName.trim()} kind={l.kind === "keeper" ? "keeper" : "dynasty"} dot={dots.get(l.leagueId) ?? null} coachHref="#" otherPlans={null} />}
    </div>
  ));
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css ? readFileSync(css, "utf8") : ""}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${renderToStaticMarkup(<>{cards}</>)}</main></body></html>`);
  console.log(`rendered ${cards.length} leagues to ${out}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
