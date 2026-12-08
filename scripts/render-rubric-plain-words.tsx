/**
 * Renders the league-page copy changed for issue #194 from the committed
 * real-league snapshot, offline: the rookie "Projected dynasty value"
 * block for rostered rookies (with and without a sample team-signals row,
 * since Supabase signals are not reachable offline), the future pick
 * cabinet, the Build fit benchmark line, and the draft progress panel
 * header.
 *
 * Usage: npx tsx scripts/render-rubric-plain-words.tsx <username> <out.html> [--css=path]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

const SAMPLE_TEAM_SIGNALS = {
  team: "TST", ol_continuity_score: 0.9, ol_grade_run: 0.7, ol_grade_pass: 0.7,
  rookie_ol_starters_count: 1, rookie_ol_position_breakdown: {}, hc_id: null,
  hc_first_time_flag: true, hc_tenure_yrs: 0, hc_background_tag: null, oc_id: null,
  oc_tenure_yrs: 0, oc_first_year_with_team_flag: true, scheme_tag: "air_raid",
  staff_novelty_composite: 0.8, scheme_pace: null, pass_rate_neutral: 0.62,
  personnel_12_rate: 0.32, last_updated: "2026-12-07", updated_by: null,
} as never;

async function main() {
  const [username, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { evaluateForPlayer } = await import("../src/lib/engine/evaluation/wiring");
  const { RubricProjection } = await import("../src/components/league/inflection-panel");
  const { FuturePickCabinet } = await import("../src/components/league/future-pick-cabinet");
  const { LaneCohortDistribution } = await import("../src/components/league/lane-cohort-distribution");
  const { DraftProgressPanel } = await import("../src/components/league/draft-progress-panel");
  const { classifyRosterPosture, rosterValueRank } = await import("../src/lib/strategy/posture/detect");
  const { aggregateRosterIdentity } = await import("../src/lib/strategy/lane-identity/score");
  const { analyzeDraftProgress } = await import("../src/lib/strategy/draft-progress/analyze");
  const players = snap.players as Record<string, { full_name?: string; first_name?: string; last_name?: string; position?: string; team?: string | null; age?: number; years_exp?: number; search_rank?: number }>;
  const nameOf = (id: string) => players[id]?.full_name ?? [players[id]?.first_name, players[id]?.last_name].filter(Boolean).join(" ") ?? id;
  const parts: string[] = [];
  let rookies = 0;
  let cabinet = false;
  let cohort = false;
  let draft = false;
  for (const entry of snap.leagues) {
    const leagueId = entry.league.league_id;
    const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
    const draftState = await resolveDraftState(leagueId, snap.user.user_id);
    const ctx = await buildLeagueContext({ league, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
    const me = ctx.snapshot.rosters.find((r) => r.is_me);
    if (!me) continue;
    const name = entry.league.name.trim();
    const blocks: string[] = [];
    for (const id of me.player_ids) {
      if (rookies >= 4) break;
      const p = players[id] ?? {};
      const v = ctx.pricedPool.valueMap.get(id);
      if (!v || p.years_exp !== 0) continue;
      for (const [label, team_signals] of [["market and age only", null], ["sample team-signals row", SAMPLE_TEAM_SIGNALS]] as const) {
        const ev = evaluateForPlayer({ player_signals: null, team_signals, ktc_value: v.value, adp: null, search_rank: typeof p.search_rank === "number" ? p.search_rank : null, position: v.position, age: typeof p.age === "number" ? p.age : null, years_exp: 0 });
        if (!ev) continue;
        blocks.push(`<div class="mt-4"><div class="text-sm font-semibold">${nameOf(id)} (${v.position}), ${name} <span class="text-xs text-muted-2">${label}</span></div>${renderToStaticMarkup(<RubricProjection out={ev} />)}</div>`);
      }
      rookies++;
    }
    if (!cabinet || !cohort) {
      const vals = ctx.pricedPool.playerValuesById;
      try {
        const posture = classifyRosterPosture({ snap: ctx.snapshot, myRosterId: me.roster_id, myCurrentValueRank: rosterValueRank({ snap: ctx.snapshot, rosterId: me.roster_id, valueOf: (pid) => vals[pid] }), totalTeams: ctx.snapshot.total_teams, championHistory: null, season: null });
        const html = renderToStaticMarkup(<FuturePickCabinet capital={posture.future_capital} />);
        if (!cabinet && html) { blocks.push(`<div class="mt-6">${html}</div>`); cabinet = true; }
      } catch (e) { console.error("[render] cabinet", (e as Error).message); }
      const memberships = aggregateRosterIdentity({
        playerIds: me.player_ids,
        playerLookup: (pid) => (players[pid] ? { name: nameOf(pid), position: players[pid].position ?? null, team: players[pid].team ?? null, age: typeof players[pid].age === "number" ? players[pid].age! : null, years_exp: typeof players[pid].years_exp === "number" ? players[pid].years_exp! : null } as never : null),
        playerValueMap: ctx.pricedPool.valueMap as never,
        snap: ctx.snapshot,
      });
      const html = renderToStaticMarkup(<LaneCohortDistribution memberships={memberships} />);
      if (!cohort && html) { blocks.push(`<div class="mt-6">${html}</div>`); cohort = true; }
    }
    if (!draft) {
      const dp = analyzeDraftProgress({ snap: ctx.snapshot, playerValueMap: ctx.pricedPool.valueMap as never, playerNameLookup: (pid) => ({ name: nameOf(pid), position: players[pid]?.position ?? null }), getAdp: () => null, availablePool: [] });
      const html = dp ? renderToStaticMarkup(<DraftProgressPanel data={dp} leagueName={name} />) : "";
      if (html) { blocks.push(`<div class="mt-6">${html}</div>`); draft = true; }
    }
    if (blocks.length) parts.push(`<h2 class="mt-8 font-semibold">${name}</h2>${blocks.join("")}`);
  }
  console.log(`rookies ${rookies}, cabinet ${cabinet}, cohort ${cohort}, draft panel ${draft}`);
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${parts.join("")}</main></body></html>`);
}
main().catch((e) => { console.error(e); process.exit(1); });
