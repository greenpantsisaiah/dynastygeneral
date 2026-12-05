/**
 * Renders the league page's Team Identity panel (the build label) for every
 * league in the committed real-league snapshot, offline. Same inputs the
 * league page reads: buildLeagueContext's ranked archetypes + priced pool.
 * Inflection windows are not resolved offline, so the variance row is
 * hidden (the panel hides it when risk is unknown).
 *
 * Usage: npx tsx scripts/render-identity-from-snapshot.tsx <username> <out.html> [--css=path]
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
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { analyzeTeamIdentity } = await import("../src/lib/strategy/team-identity/analyze");
  const { TeamIdentityPanel } = await import("../src/components/league/team-identity-panel");
  const players = snap.players as Record<string, { full_name?: string; position?: string; age?: number }>;
  const parts: string[] = [];
  for (const entry of snap.leagues) {
    const id = entry.league.league_id;
    const [league, rosters, users] = await Promise.all([getLeague(id), getRosters(id), getLeagueUsers(id)]);
    const draftState = await resolveDraftState(id, snap.user.user_id);
    const ctx = await buildLeagueContext({ league, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
    const valueMap = new Map(Object.entries(ctx.pricedPool.playerValuesById).map(([pid, v]) => [pid, { value: v }]));
    const ages = new Map(ctx.snapshot.rosters.flatMap((r) => r.player_ids).map((pid) => [pid, players[pid]?.age ?? null]));
    const identity = analyzeTeamIdentity({
      snap: ctx.snapshot,
      rankedArchetypes: ctx.ranked,
      inflections: null,
      playerValueMap: valueMap,
      playerNameLookup: (pid) => (players[pid] ? { name: players[pid].full_name ?? pid, position: players[pid].position ?? null } : null),
      playerAges: ages,
    });
    parts.push(
      `<section class="mb-6"><p class="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2 mb-2">${entry.league.name.trim()}</p>${renderToStaticMarkup(
        <TeamIdentityPanel data={identity} inSeason movesClosed={false} />,
      )}</section>`,
    );
  }
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(
    out,
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Team identity</title><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${parts.join("")}</main></body></html>`,
  );
  console.log(`wrote ${out} (${parts.length} leagues)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
