/**
 * Renders each league page's week region from the committed real-league
 * snapshot, offline: before (the old one-league call, which only ever showed
 * a trade or "Nothing to trade") and after (the moves /home names for that
 * league, then the call). Static HTML with the built app CSS, for PR
 * screenshots at phone and desktop widths.
 *
 * Usage: npx tsx scripts/render-league-week-from-snapshot.tsx <username> <outDir> [--css=path]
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
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: process.argv.includes("--sleeper-weeks") });
  const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves, hasWeekMove } = await import("../src/lib/decisions/week-decisions");
  const { leagueDecision, forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { lineupPagePath } = await import("../src/lib/email/game-day/links");
  const { TradeCard, LeagueCallCard, ClaimCard, LineupRowCard, HoldCard } = await import("../src/components/home/decision-feed");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  const h2 = (t: string) => <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">{t}</h2>;
  const page = (title: string, body: string) =>
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`;
  mkdirSync(outDir, { recursive: true });

  const inputs = await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "render-league-week", now });
  const composed = composeWeekDecisions({
    inputs,
    ownerName: "",
    tier: "pro",
    season: ns.season,
    seasonStartDate: ns.season_start_date ?? null,
    now,
    emailedClaims: null,
    emailedTrades: [],
    lineups: inputs.lineups,
  });
  const index: string[] = [];
  for (const entry of snap.leagues) {
    const leagueId = entry.league.league_id;
    const name = entry.league.name.trim();
    const desk = inputs.leagues.find((l) => l.leagueId === leagueId);
    const m = leagueWeekMoves({ items: composed.items, holds: composed.holds, lineups: inputs.lineups, leagueId });
    const moved = hasWeekMove(m);
    const call = m.call ? (m.call.kind === "trade" ? forLeaguePage(m.call) : m.call) : null;
    const after = (
      <div className="flex flex-col gap-6">
        <p className="text-sm text-muted-2">{`${name} · league page, after`}</p>
        {(moved || m.holds.length > 0 || !!m.lineupSet) && (
          <section className="flex flex-col gap-4">
            {h2("This week")}
            {(m.lineup ?? m.lineupSet) && m.lineupWeek != null && <LineupRowCard row={(m.lineup ?? m.lineupSet)!} week={m.lineupWeek} href={lineupPagePath(leagueId, username)} />}
            {m.claims.map((c) => (
              <ClaimCard key={c.id} item={c} focused={false} coachHref="#" />
            ))}
            {m.holds.map((h, i) => (
              <HoldCard key={i} leagueName={h.leagueName} line={h.line} changedFrom={h.changedFrom ?? null} coachHref="#" />
            ))}
            {call?.kind === "trade" && <TradeCard item={call} open={false} focused={false} offerHref="#" coachHref="#" />}
          </section>
        )}
        {call && (call.kind === "trade" ? !moved : true) && (
          <section className="flex flex-col gap-2">
            {h2(moved ? "Keep or sell" : "This week's call")}
            {call.kind === "trade" ? <TradeCard item={call} open={false} focused={false} offerHref="#" coachHref="#" /> : <LeagueCallCard item={call} focused={false} leagueHref={null} />}
          </section>
        )}
      </div>
    );
    const before =
      desk?.verdict
        ? leagueDecision({ league: entry.league, verdict: desk.verdict, season: ns.season, resultsWeek: inputs.resultsWeek, tier: "pro", seasonStartDate: ns.season_start_date ?? null, now })
        : null;
    const beforeEl = (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-2">{`${name} · league page, before`}</p>
        {h2("This week's call")}
        {before ? before.kind === "trade" ? <TradeCard item={before} open={false} focused={false} offerHref="#" coachHref="#" /> : <LeagueCallCard item={before} focused={false} leagueHref={null} /> : <p className="text-sm text-muted">No call.</p>}
      </div>
    );
    const slug = name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || leagueId;
    writeFileSync(join(outDir, `${slug}_after.html`), page(`${name} after`, renderToStaticMarkup(after)));
    writeFileSync(join(outDir, `${slug}_before.html`), page(`${name} before`, renderToStaticMarkup(beforeEl)));
    index.push(`${slug}\t${moved ? "move" : "no move"}\tlineup=${m.lineup ? m.lineup.verb : "-"}\tclaims=${m.claims.length}\tcall=${m.call?.kind ?? "-"}:${m.call?.title ?? ""}`);
  }
  writeFileSync(join(outDir, "index.tsv"), index.join("\n") + "\n");
  console.log(index.join("\n"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
