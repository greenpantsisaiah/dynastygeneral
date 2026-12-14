/**
 * One team, one build name (baseline push, replaces #430's label fix).
 *
 * The league page's Team Identity panel printed its own archetype names
 * ("QB Volume Replacement + RB Committee") while the brief and /home printed
 * the canonical build line from classifyLeagueBuilds ("Prime, WR-led, stars,
 * light at RB"). The panel and its headline now print the canonical line, and
 * its shape comparator prints no fit percent (OR4).
 *
 * On the committed real-league snapshot, for every league:
 *   1. the panel's build line is the brief's line for the reader's roster;
 *   2. the panel and headline carry that line and no archetype name;
 *   3. the comparator block (when there is one) prints no percent;
 *   4. a roster with no build line prints no Build block at all.
 *
 *   npx tsx --tsconfig tsconfig.json evals/team-identity-build-name.test.ts
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const { playerPosition } = await import("../src/lib/strategy/archetypes/schema");
  const { myBuildLine } = await import("../src/lib/strategy/build/classify");
  const { analyzeTeamIdentity } = await import("../src/lib/strategy/team-identity/analyze");
  const { TeamIdentityPanel } = await import("../src/components/league/team-identity-panel");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");

  console.log = () => {};
  const { leagues: brief } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: new Date(snap.captured_at) });
  console.log = log;
  const briefLine = new Map(brief.map((l) => [l.leagueId, l.builds?.find((b) => b.isMe)?.nameLine ?? null]));

  let compared = 0;
  let comparators = 0;
  for (const entry of snap.leagues) {
    const leagueId = entry.league.league_id;
    const name = entry.league.name.trim();
    console.log = () => {};
    const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
    const draftState = await resolveDraftState(leagueId, snap.user.user_id);
    const ctx = await buildLeagueContext({ league: league!, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
    const ids = ctx.snapshot.rosters.flatMap((r) => r.player_ids ?? []);
    const players = await resolvePlayers([...new Set(ids)]);
    console.log = log;
    const nameOf = (id: string) => {
      const p = players.get(id);
      return p ? p.full_name ?? ([p.first_name, p.last_name].filter(Boolean).join(" ") || id) : id;
    };
    const line = myBuildLine({
      snap: ctx.snapshot,
      valueOf: (id) => ctx.pricedPool.playerValuesById[id],
      playerOf: (id) => {
        const p = players.get(id);
        return p ? { name: nameOf(id), position: playerPosition(p), age: typeof p.age === "number" ? p.age : null } : null;
      },
    });
    check(`${name}: the panel's line is the brief's line`, line === (briefLine.get(leagueId) ?? null), { panel: line, brief: briefLine.get(leagueId) });
    compared++;
    const valueMap = new Map<string, { value: number }>(Object.entries(ctx.pricedPool.playerValuesById).map(([id, value]) => [id, { value }]));
    const playerAges = new Map<string, number | null>(ids.map((id) => [id, typeof players.get(id)?.age === "number" ? (players.get(id)!.age as number) : null]));
    const ident = analyzeTeamIdentity({
      snap: ctx.snapshot,
      rankedArchetypes: ctx.ranked,
      inflections: [],
      playerValueMap: valueMap,
      playerNameLookup: (id) => ({ name: nameOf(id), position: players.get(id)?.position ?? null }),
      playerAges,
      buildLine: line,
    });
    if (!ident || ident.build.primary_name === "Forming") continue;
    const html = renderToStaticMarkup(React.createElement(TeamIdentityPanel, { data: ident }));
    const archetypes = [ident.build.primary_name, ident.build.secondary_name].filter((x): x is string => !!x && x !== "Well-Rounded");
    if (line) {
      check(`${name}: the panel prints the canonical line`, html.includes(line), line);
      check(`${name}: the headline leads with the canonical line`, ident.headline.startsWith(line), ident.headline);
    } else {
      check(`${name}: no build line, no Build block`, !html.includes(">Build<"), html.slice(0, 120));
    }
    check(`${name}: no archetype name prints as the build`, archetypes.every((a) => !html.includes(a) && !ident.headline.includes(a)), archetypes);
    if (ident.comparator) {
      comparators++;
      const block = html.slice(html.indexOf("Shape comparator"));
      check(`${name}: the shape comparator prints no percent`, !/\d\s*%/.test(block.slice(0, block.indexOf("Forward projection") > 0 ? block.indexOf("Forward projection") : block.length)), block.slice(0, 200));
    }
  }
  check("every league was compared", compared === snap.leagues.length, compared);
  log(`    (${comparators} leagues with a shape comparator)`);
  const src = readFileSync("src/components/league/team-identity-panel.tsx", "utf8");
  check("the panel source never reads the archetype names", !/primary_name\s*[}?]|secondary_name\s*[}?]/.test(src.replace(/primary_name === "Forming"/, "")), "primary_name or secondary_name printed");
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error = console.log;
  console.log(e);
  process.exit(1);
});
