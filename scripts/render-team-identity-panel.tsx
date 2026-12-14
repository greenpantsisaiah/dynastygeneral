/**
 * Renders the league page's Team identity card for every league of a committed
 * real-league snapshot (the canonical build line, no archetype names, no fit percent).
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-team-identity-panel.tsx <username> <out.html> [--css=path] [--only=League name]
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
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const { playerPosition } = await import("../src/lib/strategy/archetypes/schema");
  const { myBuildLine } = await import("../src/lib/strategy/build/classify");
  const { analyzeTeamIdentity } = await import("../src/lib/strategy/team-identity/analyze");
  const { TeamIdentityPanel } = await import("../src/components/league/team-identity-panel");
  const parts: string[] = [];
  for (const entry of snap.leagues) {
    const name = entry.league.name.trim();
    if (only && !only.includes(name)) continue;
    const leagueId = entry.league.league_id;
    const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
    const draftState = await resolveDraftState(leagueId, snap.user.user_id);
    const ctx = await buildLeagueContext({ league: league!, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
    const ids = [...new Set(ctx.snapshot.rosters.flatMap((r) => r.player_ids ?? []))];
    const players = await resolvePlayers(ids);
    const nameOf = (id: string) => { const p = players.get(id); return p ? p.full_name ?? ([p.first_name, p.last_name].filter(Boolean).join(" ") || id) : id; };
    const line = myBuildLine({
      snap: ctx.snapshot,
      valueOf: (id) => ctx.pricedPool.playerValuesById[id],
      playerOf: (id) => { const p = players.get(id); return p ? { name: nameOf(id), position: playerPosition(p), age: typeof p.age === "number" ? p.age : null } : null; },
    });
    const ident = analyzeTeamIdentity({
      snap: ctx.snapshot,
      rankedArchetypes: ctx.ranked,
      inflections: [],
      playerValueMap: new Map(Object.entries(ctx.pricedPool.playerValuesById).map(([id, value]) => [id, { value }])),
      playerNameLookup: (id) => ({ name: nameOf(id), position: players.get(id)?.position ?? null }),
      playerAges: new Map(ids.map((id) => [id, typeof players.get(id)?.age === "number" ? (players.get(id)!.age as number) : null])),
      buildLine: line,
    });
    if (!ident) continue;
    parts.push(`<h2 class="mt-8 font-semibold">${name}</h2>${renderToStaticMarkup(<TeamIdentityPanel data={ident} />)}`);
  }
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(out, `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${parts.join("")}</main></body></html>`);
  console.log(`${parts.length} panels`);
}
main().catch((e) => { console.error(e); process.exit(1); });
