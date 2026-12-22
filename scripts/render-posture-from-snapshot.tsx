/**
 * Renders the league page posture banner for every dynasty / keeper league
 * in the committed real-league snapshot, offline. Same posture inputs the
 * league page and /home read (classifyRosterPosture + rosterValueRank over
 * the buildLeagueContext priced pool, plus the season input from
 * loadContendOrSellVerdict + loadPostureSeason: title odds in the regular
 * season, the winners bracket in the playoffs). Champion history is not in the
 * snapshot, so the teardown branch is not exercised here.
 *
 * Usage: npx tsx scripts/render-posture-from-snapshot.tsx <username> <out.html> [--css=path]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const snap = loadRealLeagueSnapshot(username);
  installSnapshotFetch(snap);
  const { getUserByUsername, getLeaguesForUser, getRosters, getLeagueUsers } = await import("../src/lib/sleeper");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { classifyRosterPosture, rosterValueRank } = await import("../src/lib/strategy/posture/detect");
  const { leagueKind } = await import("../src/lib/email/build-brief");
  const { loadContendOrSellVerdict } = await import("../src/lib/strategy/verdict/load");
  const { loadPostureSeason } = await import("../src/lib/strategy/posture/season");
  const { tradeWindow } = await import("../src/lib/strategy/verdict/trade-window");
  const { buildFormatRulesFromSnapshot } = await import("../src/lib/engine/llm-contract");
  const { PostureBanner } = await import("../src/components/league/posture-banner");
  const ns = snap.nfl_state as { season: string; week?: number | string | null; season_type?: string | null };
  const nflWeek = ns.week != null ? Number(ns.week) : null;
  const seasonType = ns.season_type ?? null;
  const su = await getUserByUsername(username);
  if (!su) throw new Error("no user");
  const parts: string[] = [];
  for (const lg of await getLeaguesForUser(su.user_id, ns.season)) {
    const kind = leagueKind(lg);
    if (kind !== "dynasty" && kind !== "keeper") continue;
    const [rosters, users, draftState] = await Promise.all([getRosters(lg.league_id), getLeagueUsers(lg.league_id), resolveDraftState(lg.league_id, su.user_id)]);
    const ctx = await buildLeagueContext({ league: lg, rosters, users, draftState, mySleeperUserId: su.user_id });
    const mine = ctx.snapshot.rosters.find((r) => r.is_me);
    if (!mine) continue;
    const vals = ctx.pricedPool.playerValuesById;
    const res = await loadContendOrSellVerdict({ league: lg, snapshot: ctx.snapshot, nflWeek, seasonType, playerValuesById: vals, now: new Date(snap.captured_at) }).catch(() => null);
    const season = await loadPostureSeason({
      league: lg,
      rosterId: mine.roster_id,
      teams: ctx.snapshot.total_teams,
      nflWeek,
      seasonType,
      verdict: res && res.ok ? res.verdict : null,
      logTag: "render-posture",
    });
    const posture = classifyRosterPosture({
      snap: ctx.snapshot,
      myRosterId: mine.roster_id,
      myCurrentValueRank: rosterValueRank({ snap: ctx.snapshot, rosterId: mine.roster_id, valueOf: (id) => vals[id] }),
      totalTeams: ctx.snapshot.total_teams,
      championHistory: null,
      season,
    });
    parts.push(`<h2 class="mt-6 font-semibold">${lg.name}</h2>${renderToStaticMarkup(<PostureBanner posture={posture} longTerm tradesOpen={tradeWindow(buildFormatRulesFromSnapshot(ctx.snapshot), nflWeek).open} />)}`);
    console.log(`${lg.name}: ${posture.headline}`);
  }
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${parts.join("")}</main></body></html>`);
}
main().catch((e) => { console.error(e); process.exit(1); });
