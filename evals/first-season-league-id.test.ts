/**
 * Sleeper writes "no previous season" two ways: null, and the string "0".
 * Read as an id, "0" sends every season walk to /league/0 (incident #1127:
 * "[draft-order-rule]:fetch prior season missing 0").
 *
 *   npx tsx --tsconfig tsconfig.json evals/first-season-league-id.test.ts
 *
 * Runs the real Sleeper client over a real first-season league from the
 * committed snapshot, with only the network replaced, so the check covers the
 * boundary (sleeperLeagueSchema) and each reader that walks the chain.
 */

import { getLeague, getLeaguesForUser } from "../src/lib/sleeper/client";
import { walkLeagueHistory } from "../src/lib/sleeper/history";
import { draftOrderRuleFor, loadDraftOrderRule } from "../src/lib/players/draft-order-rule";
import { readChampionHistory } from "../src/lib/strategy/posture/champion-history";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
const first = snap.leagues.find((l) => l.league.previous_league_id == null && l.league.settings?.type === 2);
const renewed = snap.leagues.find((l) => !!l.league.previous_league_id);

async function main() {
  check("the snapshot has a first-season dynasty league and a renewed league", !!first && !!renewed);
  if (!first || !renewed) return;
  const id = first.league.league_id;
  const owner = first.rosters.find((r) => r.owner_id)?.owner_id ?? "";

  let noPrevious: unknown = "0";
  let requested: string[] = [];
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const errors: string[] = [];
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname.replace(/^\/v1/, "");
    requested.push(path);
    const body = path === `/league/${id}` ? { ...first.league, previous_league_id: noPrevious }
      : path === `/league/${id}/rosters` ? first.rosters
      : path === `/league/${id}/drafts` ? first.drafts
      : path === `/league/${renewed.league.league_id}` ? renewed.league
      : path.startsWith("/user/") ? [{ ...first.league, previous_league_id: noPrevious }]
      : null;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;

  try {
    for (const value of ["0", "", null]) {
      noPrevious = value;
      const label = `previous_league_id ${JSON.stringify(value)}`;
      requested = [];
      errors.length = 0;
      check(`${label}: getLeague reads no previous season`, (await getLeague(id))?.previous_league_id === null);
      const listed = (await getLeaguesForUser("me", "2026"))[0];
      check(`${label}: getLeaguesForUser reads no previous season`, listed?.previous_league_id === null);
      const rule = await loadDraftOrderRule({ leagueId: id });
      check(`${label}: draft-order rule is no_history`, rule.basis === "no_history" && rule.note === undefined, JSON.stringify(rule));
      if (listed) await draftOrderRuleFor(listed);
      const history = await walkLeagueHistory({ currentLeagueId: id, mySleeperUserId: owner });
      const champions = await readChampionHistory({ leagueId: id, userOwnerId: owner });
      check(`${label}: no prior seasons and no champions`, history.length === 0 && champions.seasons.length === 0);
      const stray = requested.filter((p) => p.startsWith("/league/") && p !== `/league/${id}`);
      check(`${label}: no reader asks Sleeper for a season that does not exist`, stray.length === 0, stray.join(", "));
      check(`${label}: nothing is logged as an error`, errors.length === 0, errors.join(" | "));
    }

    const kept = await getLeague(renewed.league.league_id);
    check("a renewed league keeps its real previous season", kept?.previous_league_id === renewed.league.previous_league_id);

    // The alarm still fires when a real previous season does not load.
    errors.length = 0;
    await loadDraftOrderRule({ leagueId: renewed.league.league_id });
    check("a real previous season that does not load is still logged", errors.some((e) => e.includes("prior season missing")), errors.join(" | "));
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }
}

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exit(1);
});
