/**
 * Renders /home for one moment of the week from the committed real-league
 * snapshot, offline, through the SAME path the page and
 * evals/home-move-count.test.tsx use: loadWeekInputs + composeWeekDecisions
 * + DecisionHome (src/app/home/page.tsx). One builder, so a screenshot and
 * the test can never disagree on the count (design-qa on #501: the older
 * render-app path read the schedule from a games CSV at a different clock
 * and printed 3 lineup moves where the tested path printed 2).
 *
 * Default clock: Sunday 9 AM CT of the capture's week (the test's clock).
 * Prints the headline, the lineup move count and the claim cards rendered.
 *
 * Usage: npx tsx scripts/render-home-week-from-snapshot.tsx <username> <out.html> [--css=path] [--now=ISO] [--sleeper-weeks] [--regular] [--week=N] [--undrafted=alone|beside]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "../evals/fixtures/real-leagues/load";
import { withUndrafted } from "../evals/fixtures/real-leagues/undrafted";
import { installSnapshotFetch } from "./lib/snapshot-replay";

/** Sunday 9 AM CT (15:00 UTC) of the snapshot's capture week, as the test computes it. */
export function captureSunday(capturedAt: string): Date {
  const cap = new Date(capturedAt);
  const sunday = new Date(cap.getTime() + ((7 - cap.getUTCDay()) % 7) * 86_400_000);
  sunday.setUTCHours(15, 0, 0, 0);
  return sunday;
}

async function main() {
  const [username, out = "home.html"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const nowArg = process.argv.find((a) => a.startsWith("--now="))?.split("=")[1];
  // --regular renders the pinned regular-season capture (week 14) instead of the latest.
  const real = process.argv.includes("--regular") ? loadRegularSeasonSnapshot() : loadRealLeagueSnapshot(username, { allowStale: true });
  // --undrafted adds the league of #1059, alone or beside the real ones.
  const undrafted = process.argv.find((a) => a.startsWith("--undrafted="))?.split("=")[1];
  const snap = undrafted ? withUndrafted(real, 1, 0, undrafted === "alone") : real;
  // --sleeper-weeks serves the captured weekly stats and projections (start/sit blend, close calls).
  installSnapshotFetch(snap, { sleeperWeeks: process.argv.includes("--sleeper-weeks") });
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { DecisionHome } = await import("../src/components/home/decision-feed");
  const { gameClockFor } = await import("../src/lib/decisions/game-clock");
  const { homeTeamTiles } = await import("../src/lib/decisions/character");
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const now = nowArg ? new Date(nowArg) : captureSunday(snap.captured_at);
  // --week=N renders an earlier week of the same capture (trades open before the deadline), as the brief script does.
  const weekArg = process.argv.find((a) => a.startsWith("--week="))?.split("=")[1];
  const week = weekArg ? Number(weekArg) : nfl.week;
  const inputs = await loadWeekInputs({ username, season: nfl.season, week, seasonType: nfl.season_type, now, logTag: "render-home", withCharacter: true });
  // --dump-claims=<file> writes this week's claims as the brief would save them; --emailed-claims=<file> pins
  // saved claims the way production does (loadEmailedClaims), e.g. ones a brief on older code saved.
  const dumpClaims = process.argv.find((a) => a.startsWith("--dump-claims="))?.split("=")[1];
  if (dumpClaims) writeFileSync(dumpClaims, JSON.stringify(inputs.leagues.flatMap((l) => l.waivers ?? [])));
  const emailedFile = process.argv.find((a) => a.startsWith("--emailed-claims="))?.split("=")[1];
  const emailedClaims = emailedFile ? { sentAt: snap.captured_at, claims: JSON.parse(readFileSync(emailedFile, "utf8")) } : null;
  const d = composeWeekDecisions({ inputs, ownerName: username, tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims, emailedTrades: [], lineups: inputs.lineups });
  const teams = homeTeamTiles(inputs.leagues, { items: d.items, firstMoves: inputs.lineups?.firstMoves, playoffChanges: d.playoffChanges, clockOf: (id) => gameClockFor(inputs, id, now) });
  const hrefs = {
    offer: (t: { league_id: string | null }) => `/leagues/${t.league_id}/trade`,
    coach: (t: { league_id: string | null }) => `/leagues/${t.league_id}/coach`,
    lineup: (id: string) => `/lineup/${id}`,
    league: (id: string) => `/leagues/${id}`,
    item: (i: { id: string }) => `/home?item=${encodeURIComponent(i.id)}`,
    allLeagues: "/leagues",
  };
  const body = renderToStaticMarkup(<DecisionHome digest={d.digest} items={d.items} focusId={null} hrefs={hrefs as never} lineups={inputs.lineups} teams={teams} />);
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>home</title><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`);
  const h1 = (body.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1] ?? "").replace(/<[^>]+>/g, "");
  const claimCards = d.items.filter((i) => i.kind === "claim" && body.includes(`id="${i.id}"`)).length;
  console.log(`now ${now.toISOString()}`);
  console.log(`headline: ${h1}`);
  console.log(`lineup moves ${inputs.lineups?.first ? inputs.lineups.count : 0} (${inputs.lineups?.countWhen ?? "n/a"}), claim cards rendered ${claimCards}`);
  for (const [lid, m] of Object.entries(inputs.lineups?.firstMoves ?? {})) console.log(`  move ${lid}: ${m}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
