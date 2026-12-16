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
 * Fix: the inflection build reads an unreadable signal table as no rows
 * (the cards run on Sleeper usage first), and Coach builds the cards in
 * their own try so they cannot take ev_bank with them. The priced pool's
 * own market fallback on the same failure is unchanged.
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

  const quiet = { warn: console.warn, error: console.error };
  console.log("1. Real Coach prompt, every league, no Supabase env");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  type Card = {
    player_name: string;
    resolutions: Array<{ window: string; signals: Array<{ name: string; direction: string }>; in_season_read?: { games_played: number } }>;
  };
  let rookieOrAging = 0;
  let agingCards = 0;
  let agingWithWorkload = 0;
  let rookieCards = 0;
  let rookiesWithGames = 0;
  let rookiesWithDraft = 0;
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
    for (const r of cards.flatMap((c) => c.resolutions)) {
      if (r.window.startsWith("aging_cliff_") && r.window !== "aging_cliff_qb") {
        agingCards++;
        if (r.signals.some((s) => /trend/i.test(s.name) && s.direction !== "data_missing")) agingWithWorkload++;
      }
      if (r.window === "rookie_debut") {
        rookieCards++;
        if ((r.in_season_read?.games_played ?? 0) > 0) rookiesWithGames++;
        if (r.signals.some((s) => s.name === "Draft capital" && s.direction !== "data_missing")) rookiesWithDraft++;
      }
    }
  }
  // The cards replay what production prints: season stats (seasons/season-stats.json) and draft
  // capital (signals/rubric-signals.json). Before the capture every card read "data missing" here.
  check("aging cards carry last season's workload", agingCards > 0 && agingWithWorkload * 10 >= agingCards * 9, `${agingWithWorkload} of ${agingCards}`);
  check("rookie cards carry this season's games", rookieCards > 0 && rookiesWithGames * 2 >= rookieCards, `${rookiesWithGames} of ${rookieCards}`);
  check("rookie cards carry draft capital", rookieCards > 0 && rookiesWithDraft * 2 >= rookieCards, `${rookiesWithDraft} of ${rookieCards}`);
  check("aging or rookie cards reach Coach in most leagues", rookieOrAging >= Math.ceil(snap.leagues.length / 2), `${rookieOrAging} of ${snap.leagues.length}`);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
