/**
 * Renders the league page "Your plan" card for every dynasty / keeper league
 * in a real-league snapshot, offline, at the snapshot's clock (or a moved one
 * via --snapshot=<file> with nfl_state.week changed). Same inputs the league
 * page reads: buildBriefLeagues -> planCardFor(named: false) -> PlanCardView.
 *
 * Usage: npx tsx scripts/render-plan-card-from-snapshot.tsx <username> <out.html> [--css=path] [--snapshot=file] [--leagues=A,B] [--week=15 --now=2026-12-15T13:00:00Z]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const snapFile = arg("snapshot");
  const snap = snapFile ? (JSON.parse(readFileSync(snapFile, "utf8")) as ReturnType<typeof loadRealLeagueSnapshot>) : loadRealLeagueSnapshot(username);
  installSnapshotFetch(snap);
  const only = arg("leagues")?.split(",");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor, planDots } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(arg("now") ?? snap.captured_at);
  const week = arg("week") ? Number(arg("week")) : ns.week;
  const { leagues } = await buildBriefLeagues({ username, season: ns.season, nflWeek: week, seasonType: ns.season_type, logTag: "render-plan-card", now });
  const dots = planDots(leagues);
  const cards = leagues
    .filter((l) => l.plan && (!only || only.some((n) => l.leagueName.includes(n))))
    .map((l) => {
      const card = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, false, { now });
      return (
        <div key={l.leagueId} style={{ marginBottom: 32 }}>
          <div className="font-mono text-xs text-muted-2">{l.leagueName.trim()} · week {week}</div>
          <PlanCardView card={card} plan={l.plan!} leagueId={l.leagueId} leagueName={l.leagueName.trim()} kind={l.kind === "keeper" ? "keeper" : "dynasty"} dot={dots.get(l.leagueId) ?? null} coachHref="#" otherPlans={null} />
        </div>
      );
    });
  const css = arg("css") ? readFileSync(arg("css")!, "utf8") : "";
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${renderToStaticMarkup(<>{cards}</>)}</main></body></html>`);
  console.log(`rendered ${cards.length} plan cards to ${out}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
