/**
 * Coach always ships the user's aging and rookie cards.
 *
 * The case (2026-12-15, coach-quality): every exported Coach request
 * carried `inflections: []` and `ev_bank: null`. The eval container has no
 * Supabase env, so `getPlayerSignalsMap` threw from `getAdminClient()`
 * inside the one try block that builds league_read, inflections and
 * ev_bank, and the catch dropped all of it. Any signal-table hiccup in
 * production would have done the same.
 *
 * Fix: the optional signal readers (player_signals, team_signals,
 * player_health, draft capital) read "no rows" when the admin client is
 * missing, like their query-error path (`adminClientOrNull`), and the
 * inflection build has its own try so it cannot take ev_bank with it.
 *
 * This check builds the real Coach prompt for every izzydabomb league on
 * the real-league snapshot with no Supabase env and fails on an empty
 * inflections block.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-inflections.test.ts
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

async function main() {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  console.log("1. Signal readers read no rows without an admin client");
  const { getPlayerSignalsMap, getTeamSignalsMap } = await import("../src/lib/players/player-signals");
  const { getPlayerHealthMap } = await import("../src/lib/players/player-health");
  const { getDraftPickMap } = await import("../src/lib/players/draft-capital");
  const quiet = { warn: console.warn, error: console.error };
  console.error = () => {};
  const reads = await Promise.allSettled([getPlayerSignalsMap(), getTeamSignalsMap(), getPlayerHealthMap(), getDraftPickMap()]);
  Object.assign(console, quiet);
  for (const [i, name] of ["player_signals", "team_signals", "player_health", "draft capital"].entries()) {
    const r = reads[i];
    check(`${name} resolves to an empty map`, r.status === "fulfilled" && r.value.size === 0, r.status === "rejected" ? String(r.reason) : undefined);
  }

  console.log("\n2. Real Coach prompt, every league, no Supabase env");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  type Card = { player_name: string; resolutions: Array<{ window: string }> };
  let rookieOrAging = 0;
  for (const { league } of snap.leagues) {
    console.error = () => {};
    console.warn = () => {};
    const built = await buildCoachPrompt({
      leagueId: league.league_id,
      username: "izzydabomb",
      message: "Which of my players are at a turning point?",
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
    }).finally(() => Object.assign(console, quiet));
    if (!built.ok) {
      check(`${league.name}: prompt built`, false);
      continue;
    }
    const cards = (built.contextPayload as { inflections?: Card[] }).inflections ?? [];
    check(`${league.name}: inflections block is not empty`, cards.length > 0, `${cards.length} cards`);
    const windows = cards.flatMap((c) => c.resolutions.map((r) => r.window));
    if (windows.some((w) => w === "rookie_debut" || w.startsWith("aging_cliff_"))) rookieOrAging++;
  }
  check("aging or rookie cards reach Coach in most leagues", rookieOrAging >= Math.ceil(snap.leagues.length / 2), `${rookieOrAging} of ${snap.leagues.length}`);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
