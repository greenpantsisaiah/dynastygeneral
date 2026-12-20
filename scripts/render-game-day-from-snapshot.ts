/**
 * Renders the Sunday Game Day email (lineup panel slice) for a captured
 * real-league snapshot, offline. Kickoffs come from a local copy of the
 * nflverse games.csv because snapshot replay blocks the network.
 * Usage: npx tsx scripts/render-game-day-from-snapshot.ts <username> <outDir> <games.csv> [--now=ISO] [--pin | --week14 | --or39]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadOr39Snapshot, loadPlayoffWeekSnapshot, loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, outDir = "render-out", csvPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!username || !csvPath) throw new Error("usage: render-game-day-from-snapshot.ts <username> <outDir> <games.csv> [--now=ISO]");
  // --pin: the committed week-15 playoff capture (izzydabomb), the cases design-qa scores against.
  const snap = process.argv.includes("--pin") ? loadPlayoffWeekSnapshot() : process.argv.includes("--or39") ? loadOr39Snapshot() : process.argv.includes("--week14") ? loadRegularSeasonSnapshot() : loadRealLeagueSnapshot(username);
  installSnapshotFetch(snap, { sleeperWeeks: process.argv.includes("--rate-only") ? "stats-only" : true });
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { briefOwnerName } = await import("../src/lib/email/build-brief");
  const ns = snap.nfl_state as { season: string; week: number };
  // Default clock: the Sunday 10 AM CT send for the captured week.
  const now = new Date(process.argv.find((a) => a.startsWith("--now="))?.split("=")[1] ?? "2026-11-29T16:00:00Z");
  const schedule = parseNflSchedule(readFileSync(csvPath, "utf8"), ns.season, ns.week);
  const res = await loadLineupPanel({ username, season: ns.season, week: ns.week, now, schedule, logTag: "render" });
  if ("error" in res) throw new Error(res.error);
  // Waivers and trades read what the brief emailed: render that brief from the same snapshot, then keep what is still open.
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { openClaims, openTrades } = await import("../src/lib/email/game-day/moves");
  const nsb = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const briefNow = new Date(snap.captured_at);
  const { leagues: bl, resultsWeek } = await buildBriefLeagues({ username, season: nsb.season, nflWeek: nsb.week, seasonType: nsb.season_type, logTag: "render", now: briefNow, lastCalls: [] });
  const brief = composeWeeklyBrief({
    ownerName: "", sleeperUsername: username, tier: "pro", leagues: bl, resultsWeek, nflWeek: nsb.week, seasonStartDate: nsb.season_start_date, season: nsb.season,
    appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://x", mailingAddress: "x", sendDate: briefNow, preview: true,
  } as Parameters<typeof composeWeeklyBrief>[0]);
  const trades = brief.items.filter((i): i is import("../src/lib/decisions/items").TradeItem => i.kind === "trade" && (!i.deadline || new Date(i.deadline) > now));
  const claims = openClaims(brief.claims, new Map(res.rosterStates.map((r) => [r.leagueId, r])));
  const email = composeGameDayEmail({
    claims,
    trades: openTrades(trades, res.tradeStates),
    tradeStates: res.tradeStates,
    ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
    panel: res.panel,
    appUrl: "https://www.dynastygeneral.app",
    username,
    userNames: res.userNames,
    unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?preview=1",
    mailingAddress: "1 Sample Street, Chicago, IL (sample render)",
    sendDate: now,
    preview: true,
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "game_day.html"), email.html);
  writeFileSync(join(outDir, "game_day.txt"), `Subject: ${email.subject}\n\n${email.text}`);
  writeFileSync(join(outDir, "panel.json"), JSON.stringify(res.panel, null, 2));
  console.log(`lint: ${email.lint.length ? email.lint.join(" | ") : "clean"}`);
  console.log(`read ${res.panel.leagues.length} lineups, skipped ${res.panel.skipped.length}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
