/**
 * Renders the real league page "Your plan" card for the founder-story
 * homepage arm (msg-test-1 arm-d), offline, from the committed real-league
 * snapshot. Same builders the league page uses (buildBriefLeagues ->
 * planCardFor -> PlanCardView). Every manager, team and league name in the
 * snapshot is swapped for a made-up one before the HTML is written, so the
 * public page never shows a real league-mate (marketing rule: made-up names).
 *
 * Usage: npx tsx scripts/render-founder-story-shots.tsx <username> <outDir> --css=path [--league=12 Man.] [--html-class="..."]
 * Pass the served page's <html class> (the Geist font variables) and serve
 * the file from the app (or set --base=http://localhost:3000/) so the card
 * renders in the app's own font.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

const FAKE_TEAMS = [
  "Taco Tuesday", "Dad Bod Squad", "Gridiron Gurus", "Couch GMs", "Fourth and Long", "Waiver Hawks",
  "Bench Mob", "Sunday Scaries", "Pick Six Club", "Red Zone Regulars", "Hail Mary Heroes", "Flex Appeal",
  "Two Point Try", "Punt Return Crew", "Sleeper Cell", "Mile High Club",
];

async function main() {
  const [username, outDir = "render-out"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const leaguePick = process.argv.find((a) => a.startsWith("--league="))?.split("=")[1] ?? "12 Man.";
  const htmlClass = process.argv.find((a) => a.startsWith("--html-class="))?.slice("--html-class=".length) ?? "";
  const base = process.argv.find((a) => a.startsWith("--base="))?.slice("--base=".length) ?? "";
  const snap = loadRealLeagueSnapshot(username);
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render-founder", now });
  console.warn = quiet.warn;
  console.error = quiet.error;

  // Every real name a card could print: league names, owner names, team names, handles.
  const real = new Set<string>();
  const s = snap as unknown as { leagues: Array<{ league?: { name?: string }; users?: Array<{ display_name?: string; username?: string; metadata?: { team_name?: string } }> }> };
  for (const l of s.leagues ?? []) {
    if (l.league?.name) real.add(l.league.name);
    for (const u of l.users ?? []) {
      for (const n of [u.display_name, u.username, u.metadata?.team_name]) if (n && n.length > 2) real.add(n);
    }
  }
  for (const l of leagues) real.add(l.leagueName);
  const names = [...real].sort((a, b) => b.length - a.length);
  const swap = (html: string) => {
    let out = html;
    let i = 0;
    for (const n of names) {
      if (!out.includes(n)) continue;
      const fake = n === leaguePick || leagues.some((l) => l.leagueName === n) ? "Couch GMs Dynasty" : FAKE_TEAMS[i++ % FAKE_TEAMS.length];
      out = out.split(n).join(fake);
    }
    return out;
  };

  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  mkdirSync(outDir, { recursive: true });
  const l = leagues.find((x) => x.leagueName.startsWith(leaguePick) && x.plan);
  if (!l) throw new Error(`no plan league ${leaguePick}; have ${leagues.map((x) => x.leagueName).join(", ")}`);
  const card = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, false, { now });
  const body = renderToStaticMarkup(
    React.createElement(PlanCardView, { card, plan: l.plan!, leagueId: "sample", leagueName: l.leagueName, kind: l.kind, dot: "#C2410C", coachHref: "#start", otherPlans: null }),
  );
  const html = `<!doctype html><html class="${htmlClass} antialiased"><head>${base ? `<base href="${base}">` : ""}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main style="max-width:420px;padding:0 12px 12px">${swap(body)}</main></body></html>`;
  writeFileSync(join(outDir, "plan-card.html"), html);
  const leftover = names.filter((n) => html.includes(n) && n.length > 3);
  console.log(`plan card: ${l.leagueName} -> ${card.name}; ${leftover.length} real names left`, leftover.slice(0, 5));
  console.log("card text:", JSON.stringify({ chip: card.chip, ranks: card.ranks, verdict: card.verdictLine, move: card.move.text, root: card.rootLine, slots: card.pickSlots }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
