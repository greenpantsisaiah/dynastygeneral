/**
 * Redraft and best ball leagues price on this season's market (incident #965).
 *
 * Imaginary Football (redraft, 10 teams, 1QB, the 1 seed) read "Lineup rank
 * 7/10" and "0 startable QBs of 2 rostered" while the same page said Bryce
 * Young beat every free agent at QB. Cause: every value read came from
 * FantasyCalc's dynasty market, which priced rookies above a starting QB.
 * The fix is one market per league (`valueSetFor` in src/lib/players/values.ts),
 * chosen once in the priced pool that every room rank, startable count,
 * lineup rank and trade price reads.
 *
 * On the committed real-league snapshot:
 *   1. the capture carries a this-season set for every redraft or best ball format
 *   2. every one-season league's priced pool reads that set, scored directly
 *      (market mode, no dynasty rubric); dynasty and keeper leagues keep the
 *      dynasty set and the rubric
 *   3. every one-season team identity ranks the lineup on that market, and
 *      Imaginary Football reads "0 startable QBs" only when that market says none is
 *
 *   npx tsx --tsconfig tsconfig.json evals/redraft-value-set.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Settings = { type?: number; best_ball?: number };
const oneSeason = (s: Settings) => s.best_ball === 1 || s.type === 0;

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const fc = snap.fantasycalc as Record<string, unknown[]>;

  console.log("1. The capture carries the this-season market for one-season leagues");
  const redraftKeys = Object.keys(fc).filter((k) => k.startsWith("redraft:"));
  check("at least one redraft value set is captured", redraftKeys.length > 0, redraftKeys.join(", ") || "none; run the capture-snapshot workflow");
  for (const k of redraftKeys) check(`${k} has players`, Array.isArray(fc[k]) && fc[k].length > 100, `${fc[k]?.length ?? 0} entries`);

  const { valueSetFor } = await import("../src/lib/players/values");
  check("a best ball league reads this season's market, the way isThisSeasonOnly treats best ball", valueSetFor({ league_type: "dynasty", league_settings: { best_ball: true } }) === "redraft");
  check("a keeper league keeps the dynasty market", valueSetFor({ league_type: "keeper", league_settings: { best_ball: false } }) === "dynasty");

  installSnapshotFetch(snap);
  // Record every FantasyCalc request so a one-season league that asks for the dynasty set fails.
  const replay = globalThis.fetch;
  const fcCalls: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (href.includes("api.fantasycalc.com")) fcCalls.push(href);
    return replay(input, init);
  }) as typeof fetch;

  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { analyzeTeamIdentity, weakRoomLine } = await import("../src/lib/strategy/team-identity/analyze");
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const { playerPosition } = await import("../src/lib/strategy/archetypes/schema");
  const { myBuild: readMyBuild } = await import("../src/lib/strategy/build/classify");
  const userId = snap.user.user_id;
  const quiet = { warn: console.warn, error: console.error };

  console.log("\n2. Each league prices on its own market");
  for (const entry of snap.leagues) {
    const league = entry.league as never as import("../src/lib/sleeper/schemas").SleeperLeague;
    const name = String(league.name).trim();
    const settings = (league.settings ?? {}) as Settings;
    const callsBefore = fcCalls.length;
    console.warn = () => {};
    console.error = () => {};
    const ctx = await (async () => {
      const draftState = await resolveDraftState(league.league_id, userId);
      return buildLeagueContext({ league, rosters: entry.rosters as never[], users: entry.users as never[], draftState, mySleeperUserId: userId });
    })().finally(() => Object.assign(console, quiet));
    const pool = ctx.pricedPool;
    const calls = fcCalls.slice(callsBefore);
    const ids = [...pool.valueMap.keys()];
    if (oneSeason(settings)) {
      check(`${name}: priced on the this-season market`, pool.valueSet === "redraft" && pool.valueMode === "market", `${pool.valueSet}/${pool.valueMode}`);
      check(`${name}: never asks FantasyCalc for dynasty values`, calls.every((u) => u.includes("isDynasty=false")), calls.join(" ") || "cached");
      const same = ids.filter((id) => pool.playerValuesById[id] === pool.valueMap.get(id)!.value).length;
      check(`${name}: scoring value is the this-season market value`, ids.length > 0 && same === ids.length, `${same} of ${ids.length}`);
    } else {
      check(`${name}: dynasty or keeper keeps the dynasty market`, pool.valueSet === "dynasty", pool.valueSet);
      check(`${name}: never asks for this-season values`, calls.every((u) => u.includes("isDynasty=true")), calls.join(" ") || "cached");
    }

    if (!oneSeason(settings)) continue;

    // The panel's room and lineup lines, built the way the league page builds them.
    const allIds = ctx.snapshot.rosters.flatMap((r) => r.player_ids ?? []);
    const players = await resolvePlayers(allIds);
    const playerNameLookup = (id: string) => {
      const p = players.get(id);
      return p ? { name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "), position: playerPosition(p) } : null;
    };
    const build = readMyBuild({
          snap: ctx.snapshot,
          valueOf: (id: string) => pool.playerValuesById[id],
          playerOf: (id: string) => {
            const p = players.get(id);
            return p ? { name: p.full_name ?? "", position: playerPosition(p), age: typeof p.age === "number" ? p.age : null } : null;
          },
        });
    const valueMap = new Map(Object.entries(pool.playerValuesById).map(([id, value]) => [id, { value }]));
    const identity = analyzeTeamIdentity({ build, snap: ctx.snapshot, rankedArchetypes: ctx.ranked, inflections: [], playerValueMap: valueMap, playerNameLookup });
    const weak = identity?.position_room.weakest ?? null;
    const line = weak ? `${weak.position} ${weak.rank}/${weak.total}: ${weakRoomLine(weak)}` : "no room to address";
    console.log(`    ${name}: ${identity?.headline ?? "no identity"} Room to address: ${line}`);
    check(`${name}: the team identity has a lineup rank priced on this season's market`, (identity?.forward.lineup_talent_rank ?? 0) > 0, `${identity?.forward.lineup_talent_rank}/${identity?.forward.total_teams}`);
    if (name === "Imaginary Football") {
      // Incident #965's exact case: on dynasty values this read "QB 8/10: 0 startable QBs of 2 rostered" and
      // "Lineup rank 7/10" for the 1 seed whose QB beats every free agent.
      // Counted here from the raw this-season market in the capture: his QBs among the league's top 10 rostered
      // QBs (10 teams, 1 QB each). On Dec 19 that was at least one. Once both sit outside it, 0 is the true count.
      const market = fc["redraft:1:0.5"] as Array<{ player: { sleeperId?: string | null; position: string }; value: number }>;
      const qbValue = new Map(market.filter((x) => x.player.position === "QB").map((x) => [String(x.player.sleeperId), x.value]));
      const held = (entry.rosters as Array<{ owner_id: string; players?: string[] }>).flatMap((r) => (r.players ?? []).filter((id) => qbValue.has(id)).map((id) => ({ mine: r.owner_id === userId, v: qbValue.get(id)! })));
      const mine = held.sort((a, b) => b.v - a.v).slice(0, entry.rosters.length).filter((x) => x.mine).length;
      check(`Imaginary Football: startable QBs match this season's market (${mine} of the top ${entry.rosters.length})`, ctx.snapshot.rosters.find((r) => r.is_me)?.startable_counts?.QB === mine, line);
      check('Imaginary Football: "0 startable QBs" prints only when that market says so', mine === 0 || !/\b0 startable QBs\b/.test(line), line);
      check("Imaginary Football: QB is the room to address only when no QB of his is startable", mine === 0 || weak?.position !== "QB", line);
    }
  }
  globalThis.fetch = replay;
  finish();
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
