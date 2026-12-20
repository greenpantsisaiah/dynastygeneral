/**
 * QA render for issue #796 (replaces #800): the /home and league-page claim
 * card through the week, from the committed real-league snapshot. Dynasty
 * Disasters' live claim is replayed with 12 Man.'s Wednesday FAAB settings
 * (the reported 12 Man. card came after the capture), the brief is built at
 * the Tuesday send, and the same emailed claim is composed on Tuesday,
 * Thursday, Sunday before the add's kickoff, and Sunday after it (the league's
 * hold line, OR35).
 *
 *   npx tsx --tsconfig tsconfig.json scripts/render-claim-clock.tsx <outDir>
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

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const man = snap.leagues.find((l) => l.league.name.startsWith("12 Man"))!;
  const dd = snap.leagues.find((l) => l.league.name.startsWith("Dynasty Disasters"))!;
  const ms = man.league.settings as Record<string, unknown>;
  Object.assign(dd.league.settings as Record<string, unknown>, { daily_waivers: ms.daily_waivers, waiver_day_of_week: ms.waiver_day_of_week, waiver_type: ms.waiver_type });
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const log = console.log;
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
    const { composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
    const { ClaimCard, HoldCard } = await import("../src/components/home/decision-feed");
    const TUE = new Date("2026-12-15T13:00:00Z");
    console.log = () => {};
    console.error = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render", now: TUE, lastCalls: [] });
    console.log = log;
    const emailed = buildTradeDeskModel({ ownerName: "izzydabomb", tier: "pro", resultsWeek, leagues, now: TUE }).claims ?? [];
    const kick = emailed.find((c) => c.leagueId === dd.league.league_id)?.addKickoff;
    const kickAt = kick ? Date.parse(kick.at) : Date.parse("2026-12-20T21:05:00Z");
    const clocks: Array<[string, Date]> = [
      ["tue", TUE],
      ["thu", new Date("2026-12-17T15:00:00Z")],
      ["sun-before", new Date(kickAt - 2 * 3600_000)],
      ["sun-after", new Date(kickAt + 15 * 60_000)],
    ];
    const cssIn = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    const css = (await postcss([tailwind({ base: process.cwd() })]).process(cssIn, { from: join(process.cwd(), "src/app/globals.css") })).css;
    mkdirSync(outDir, { recursive: true });
    for (const [name, now] of clocks) {
      const r = composeWeekDecisions({ inputs: { leagues, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now, emailedClaims: { sentAt: TUE.toISOString(), claims: emailed }, emailedTrades: [] });
      const items = r.items.filter((i) => i.kind === "claim" && i.league_id === dd.league.league_id);
      // The league's holds render too: once the add locks, the Checked waivers line says so (OR35).
      const holds = r.holds.filter((h) => h.leagueId === dd.league.league_id);
      const cards = [
        ...items.map((item) => renderToStaticMarkup(<ClaimCard item={item as never} focused={false} coachHref="#" />)),
        ...holds.map((h) => renderToStaticMarkup(<HoldCard leagueName={h.leagueName} line={h.line} changedFrom={h.changedFrom ?? null} coachHref="#" />)),
      ];
      const body = cards.length ? cards.join("") : `<p class="text-sm text-muted">Nothing for this league.</p>`;
      const label = `${name}: ${now.toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" })} CT`;
      writeFileSync(
        join(outDir, `claim-${name}.html`),
        `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4"><p class="mb-2 font-mono text-xs text-muted">${label}</p>${body}</main></body></html>`,
      );
      log(label, [...items.map((i) => (i.kind === "claim" ? `${i.runs_label} | ${i.action_label}` : "")), ...holds.map((h) => `hold: ${h.line}`)].join("; ") || "(none)");
    }
  } finally {
    restore?.();
    console.log = log;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
