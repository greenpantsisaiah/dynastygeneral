/**
 * Coach's two points-a-game numbers say which rate they are.
 *
 * The case (2026-12-15, Max-plan Coach card pass, 12 Man.): Malachi Fields
 * read 7.4 points a game on his inflection card and 4.4 in the lineup call;
 * Emmett Johnson 11.2 and 6.7. Neither is wrong: the card averages every NFL
 * game he played this season (Sleeper season stats), the lineup call
 * averages the weeks he scored for this roster in league scoring
 * (`seasonPpg`, the rate the start/sit reads). Unlabelled, they read as a
 * contradiction.
 *
 * Fix: the card line says "this season"; every lineup_call bench entry
 * carries `ppg_games` (and `starter_ppg_games`) plus `ppg_basis`, and the
 * Coach prompt tells it to say "for your team" for that rate.
 *
 * Real data: the Coach prompt for every izzydabomb league on the committed
 * real-league snapshot (season stats and Sleeper weeks replayed).
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-ppg-labels.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { PPG_BASIS } from "../src/lib/coach/lineup-call";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Bench = { name: string; ppg: number | null; ppg_games?: number; vs: { starter: string; starter_ppg: number | null; starter_ppg_games?: number } | null };
type Call = { bench: Bench[]; ppg_basis?: string };
type Card = { player_name: string; resolutions: Array<{ window: string; in_season_read?: { line: string } }> };

async function main() {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const quiet = { warn: console.warn, error: console.error };
  let calls = 0;
  let pairs = 0;
  let differing = 0;
  const seen = new Map<string, { card: number; cardGames: number; lineup: number | null; lineupGames: number | null }>();

  for (const { league } of snap.leagues) {
    console.error = () => {};
    console.warn = () => {};
    const built = await buildCoachPrompt({
      leagueId: league.league_id,
      username: "izzydabomb",
      message: "Should I start Malachi Fields?",
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
    }).finally(() => Object.assign(console, quiet));
    if (!built.ok) continue;
    const name = league.name.trim();
    if (calls === 0) check("the prompt tells Coach which rate the lineup numbers are", /ppg_basis/.test(built.system) && /for your team/.test(built.system));
    const payload = built.contextPayload as { me?: { lineup_call?: Call | null }; inflections?: Card[] };
    const call = payload.me?.lineup_call;
    if (!call) continue;
    calls++;
    check(`${name}: lineup_call says what its points a game count`, call.ppg_basis === PPG_BASIS, call.ppg_basis);
    for (const b of call.bench) {
      if (b.ppg != null) check(`${name}: ${b.name} carries the games behind ${b.ppg}`, typeof b.ppg_games === "number" && b.ppg_games > 0, String(b.ppg_games));
      if (b.vs?.starter_ppg != null) check(`${name}: ${b.vs.starter}'s ${b.vs.starter_ppg} carries its games`, typeof b.vs.starter_ppg_games === "number" && b.vs.starter_ppg_games > 0, String(b.vs.starter_ppg_games));
    }
    for (const card of payload.inflections ?? []) {
      const line = card.resolutions.find((r) => r.in_season_read)?.in_season_read?.line;
      const m = line?.match(/Averaging ([\d.]+) \S+ points a game over (\d+) games? this season/);
      if (line && /Averaging/.test(line)) check(`${name}: ${card.player_name}'s card says its average is this season's`, !!m, line);
      const b = call.bench.find((x) => x.name === card.player_name);
      if (!m || !b || b.ppg == null) continue;
      pairs++;
      const cardPpg = Number(m[1]);
      const cardGames = Number(m[2]);
      seen.set(`${name}|${card.player_name}`, { card: cardPpg, cardGames, lineup: b.ppg, lineupGames: b.ppg_games ?? null });
      if (Math.abs(cardPpg - b.ppg) >= 0.5) {
        differing++;
        // Two windows: his games for this roster are a subset of his season.
        check(`${name}: ${card.player_name} ${cardPpg} (card, ${cardGames} games) vs ${b.ppg} (lineup, ${b.ppg_games} games) are two windows, the lineup's no longer`, (b.ppg_games ?? 99) <= cardGames, `${b.ppg_games} vs ${cardGames}`);
      }
    }
  }
  check("lineup calls are on the snapshot", calls > 0, String(calls));
  check("rookies with both numbers are on the snapshot (the check has teeth)", pairs > 0 && differing > 0, `${pairs} pairs, ${differing} differ`);
  const fields = seen.get("12 Man.|Malachi Fields");
  check("Malachi Fields (12 Man., the reported case) carries both numbers with their games", !!fields && fields.lineupGames != null && fields.lineupGames > 0, JSON.stringify(fields));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
