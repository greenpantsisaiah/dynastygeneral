/**
 * Coach reads the live-bracket odds the brief prints (issue #324, Coach
 * slice). From playoff_week_start the contend-or-sell verdict stands down,
 * so before this Coach had no title or game chance in semifinal week while
 * the brief, Game Day and /home printed one. This replays the committed
 * real-league snapshot (Dec 15 capture, week 15, brackets posted) through
 * the brief's builder and Coach's prompt builder for every league, and
 * checks they print the same sentence, rank and rivals.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-playoff-odds.test.ts
 */
import { loadPlayoffWeekSnapshot, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { coachPlayoffOddsFrom } = await import("../src/lib/coach/playoff-odds");

  console.log("1. The projection (pure)");
  const rosters = [
    { roster_id: 1, owner_name: "Me", team_name: "Mine" },
    { roster_id: 2, owner_name: "a", team_name: "Alpha" },
    { roster_id: 3, owner_name: "b", team_name: "Beta" },
    { roster_id: 4, owner_name: "c", team_name: "Gone" },
  ];
  const po = {
    ok: true as const,
    prediction_type: "title_odds@v3" as const,
    week: 16,
    odds: {
      1: { title_pct: 0.31, alive: true, weekly_mean: 100 },
      2: { title_pct: 0.42, alive: true, weekly_mean: 100 },
      3: { title_pct: 0.27, alive: true, weekly_mean: 100 },
      4: { title_pct: 0, alive: false, weekly_mean: 100 },
    },
    game: { roster_id: 1, week: 16, opponent_id: 3, win_pct: 0.58, final: false },
  } as unknown as Parameters<typeof coachPlayoffOddsFrom>[0];
  const out = coachPlayoffOddsFrom(po, { myRosterId: 1, rosters });
  check("prints the brief's sentence", out?.me.sentence === "60% to win this game by season strength, 30% to win the title.", out?.me.sentence ?? "null");
  check("rank among teams still alive, on printed odds", out?.me.title_rank === "2nd-best chance" && out?.me.teams_in_race === 3, `${out?.me.title_rank} of ${out?.me.teams_in_race}`);
  check("rivals still alive, best first, eliminated team left out", JSON.stringify(out?.alive_teams.map((t) => t.title_odds)) === '["40%","25%"]' && out!.alive_teams.length === 2);
  const bye = coachPlayoffOddsFrom({ ...po, game: null } as unknown as typeof po, { myRosterId: 1, rosters });
  check("a bye has no game chance", bye?.me.game_odds === null && bye?.me.sentence === "30% to win the title.", bye?.me.sentence ?? "null");
  const out4 = coachPlayoffOddsFrom(po, { myRosterId: 4, rosters });
  check("an eliminated team prints no title chance", out4?.me.alive === false && out4.me.title_odds === null && out4.me.sentence === null);
  check("a declined sim is null", coachPlayoffOddsFrom({ ok: false, reason: "x" }, { myRosterId: 1, rosters }) === null);

  // `--live` (its own run in scripts/run-evals.mjs) reads this week's capture; the default is the pinned round-1 week.
  const live = process.argv.includes("--live");
  const snap = live ? loadRealLeagueSnapshot("izzydabomb", { allowStale: true }) : loadPlayoffWeekSnapshot();
  console.log(`\n2. Coach equals the brief on the real-league snapshot (${live ? "live" : "pinned"}, week ${(snap.nfl_state as { week: number }).week})`);
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string };
  const restore = installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  // The capture's own Tuesday afternoon (Chicago): the brief's send day.
  const now = new Date(snap.captured_at);
  now.setUTCHours(18, 0, 0, 0);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const { playoffOddsSentence } = await import("../src/lib/strategy/verdict/format-odds");
  const { titleRankWords } = await import("../src/lib/strategy/verdict/title-race");
  console.warn = () => {};
  console.error = () => {};
  const brief = await buildBriefLeagues({ username: "izzydabomb", season: nfl.season, nflWeek: nfl.week, seasonType: nfl.season_type, logTag: "coach-playoff-odds", now }).finally(() => Object.assign(console, { warn: quiet.warn, error: quiet.error }));

  let compared = 0;
  let withGame = 0;
  let byes = 0;
  for (const l of brief.leagues) {
    const odds = l.playoff?.odds ?? null;
    console.warn = () => {};
    console.error = () => {};
    const built = await buildCoachPrompt({
      leagueId: l.leagueId,
      username: "izzydabomb",
      message: "What are my title odds this week?",
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
      now,
    }).finally(() => Object.assign(console, { warn: quiet.warn, error: quiet.error }));
    if (!built.ok) {
      check(`${l.leagueName}: Coach prompt built`, false);
      continue;
    }
    const p = (built.contextPayload as { playoff_odds?: { me: { sentence: string | null; title_rank: string | null; game_odds: string | null; alive: boolean } } | null }).playoff_odds;
    const briefSentence = playoffOddsSentence(odds);
    if (briefSentence == null) {
      check(`${l.leagueName}: no title chance in Coach when the brief prints none`, !p || p.me.sentence == null, p?.me.sentence ?? "");
      continue;
    }
    compared++;
    if (odds?.game_win_pct != null) withGame++;
    else byes++;
    check(`${l.leagueName}: Coach carries playoff_odds while the brief prints "${briefSentence}"`, !!p, "playoff_odds missing");
    if (!p) continue;
    check(`${l.leagueName}: same sentence as the brief`, p.me.sentence === briefSentence, `coach "${p.me.sentence}" vs brief "${briefSentence}"`);
    const rank = l.titleField ? titleRankWords(l.titleField.standing) : null;
    check(`${l.leagueName}: same title rank as the brief`, p.me.title_rank === rank, `coach ${p.me.title_rank} vs brief ${rank}`);
  }
  restore();
  // Coverage is owed on the pinned week, which has both. A later week may have no bye, or nobody left in the race.
  if (!live) check(`compared at least 3 leagues still in the title race (got ${compared})`, compared >= 3);
  if (!live) check(`covered a team with a game this week and a team on a bye (game ${withGame}, bye ${byes})`, withGame >= 1 && byes >= 1);

  console.log("\n3. The prompt names the field");
  const { COACH_CONTRACT } = await import("../src/lib/coach/build-prompt");
  check("COACH_CONTRACT cites playoff_odds and forbids its own estimate", COACH_CONTRACT.includes("`playoff_odds`") && COACH_CONTRACT.includes("never compute, round or estimate a playoff chance"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
