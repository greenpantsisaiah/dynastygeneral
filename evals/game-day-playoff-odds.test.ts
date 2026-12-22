/**
 * Game Day prints the live-bracket odds in playoff weeks (issue #324, item 1).
 *
 * Before this the Game Day game line said only "Playoff round 1: win and you
 * advance, lose and you are out." while the Tuesday brief printed "60% to win
 * this game, 25% to win the title." for the same team, and a bye team's skip
 * line carried no title chance at all.
 *
 * On the live real-league snapshot (Dec 15 capture, week 15 brackets posted),
 * at Saturday's send (Dec 19 16:00 UTC), every izzydabomb league:
 *   - a team with a title-path game prints its game chance and title chance,
 *     and the numbers are the brief's loader (loadPlayoffOdds +
 *     teamPlayoffOdds, read here through its own Sleeper fetch) through
 *     formatOdds;
 *   - a team on a bye prints its title chance in the skip line and no game
 *     chance;
 *   - a consolation or eliminated team prints no title chance;
 *   - the sentence is the brief's (playoffOddsSentence), so Game Day and the
 *     brief cannot word or round it differently.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-playoff-odds.test.ts
 */
import { readFileSync } from "node:fs";
import { loadOr39Snapshot, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperLeague } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type Roster = { roster_id: number; owner_id?: string | null; co_owners?: string[] | null; players?: string[] | null };

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  // `--live` (its own run in scripts/run-evals.mjs) reads this week's capture; the default is the pinned round-1 week.
  const live = process.argv.includes("--live");
  const snap = live ? loadRealLeagueSnapshot("izzydabomb", { allowStale: true }) : loadOr39Snapshot();
  // Saturday 10 AM CT of the capture's week: the game-day send.
  const send = new Date(snap.captured_at);
  while (send.getUTCDay() !== 6) send.setUTCDate(send.getUTCDate() + 1);
  send.setUTCHours(16, 0, 0, 0);
  const ns = snap.nfl_state as { season: string; week: number };
  const me = (snap.user as { user_id: string }).user_id;
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { stakesLine } = await import("../src/lib/email/game-day/games");
    const { loadPlayoffOdds, teamPlayoffOdds } = await import("../src/lib/strategy/verdict/playoff-odds");
    const { formatOdds, playoffOddsSentence } = await import("../src/lib/strategy/verdict/format-odds");
    const { isRosterOwnedBy } = await import("../src/lib/sleeper/roster-identity");
    const { playoffSettings } = await import("../src/lib/strategy/verdict/load");

    console.log("\n0. The one sentence (playoffOddsSentence)");
    check("game and title", playoffOddsSentence({ title_pct: 0.24, alive: true, game_win_pct: 0.61 }) === "60% to win this game by season strength, 25% to win the title.", playoffOddsSentence({ title_pct: 0.24, alive: true, game_win_pct: 0.61 }));
    check("title game reads once", playoffOddsSentence({ title_pct: 0.552, alive: true, game_win_pct: 0.548 }) === "55% to win this game and the title, by season strength.");
    check("bye: title only", playoffOddsSentence({ title_pct: 0.3, alive: true, game_win_pct: null }) === "30% to win the title.");
    check("words style capitalizes an end band", playoffOddsSentence({ title_pct: 0.01, alive: true, game_win_pct: null }) === "Under 2% to win the title.");
    check("symbol style is the brief's", playoffOddsSentence({ title_pct: 0.01, alive: true, game_win_pct: null }, { style: "symbol" }) === "<2% to win the title.");
    check("out of the race: nothing", playoffOddsSentence({ title_pct: 0, alive: false, game_win_pct: null }) === null);

    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    console.log = () => {};
    const r = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: send, schedule, logTag: "eval", claimAdds: new Map() });
    console.log = log;
    if ("error" in r) throw new Error(r.error);
    const panel = r.panel;

    console.log(`\n1. Week ${ns.week}, Saturday's send: every league against the brief's loader`);
    let withGame = 0;
    let byes = 0;
    let off = 0;
    for (const entry of snap.leagues) {
      const league = entry.league as SleeperLeague;
      const name = String(league.name).trim();
      const rosters = entry.rosters as Roster[];
      const mine = rosters.find((x) => isRosterOwnedBy(x as never, me));
      if (!mine || ns.week < playoffSettings(league).playoffWeekStart) continue;
      // The brief's read, through its own fetch path.
      const po = await loadPlayoffOdds({ league, rosters, firstUnplayedWeek: ns.week, track: mine.roster_id });
      const o = teamPlayoffOdds(po, { rosterId: mine.roster_id, aheadWeek: ns.week });
      const l = panel.leagues.find((x) => x.leagueId === league.league_id);
      const skip = panel.skipped.find((s) => s.leagueName.trim() === name);
      const title = o ? formatOdds(o.title_pct) : null;
      if (l?.game?.playoff?.kind === "alive") {
        withGame++;
        const line = stakesLine(l.game);
        check(`${name}: the game line prints the brief's sentence`, !!o && line.includes(playoffOddsSentence(o)!), { line, o });
        check(`${name}: a title-path game names its game chance`, o?.game_win_pct != null && line.includes(`${formatOdds(o.game_win_pct)} to win this game`), { line, o });
        check(`${name}: the round still says what a win means`, /Win and you (advance|are the league champion)/.test(line), line);
      } else if (skip && /playoff bye/.test(skip.reason)) {
        byes++;
        check(`${name}: the bye line prints the title chance`, !!title && skip.reason.includes(`${title} to win the title`), { reason: skip.reason, o });
        check(`${name}: a bye prints no game chance`, !/this game/.test(skip.reason), skip.reason);
      } else {
        off++;
        const text = l?.game ? stakesLine(l.game) : skip?.reason ?? "";
        check(`${name}: off the title path, no title chance`, !/to win the title/.test(text), text);
      }
    }
    log(`\n  ${withGame} with a title-path game, ${byes} on a bye, ${off} off the path`);
    // Coverage is owed on the pinned week, which has both. A later week may have no bye, or nobody left in the race.
    if (!live) check("the snapshot has a league with a title-path game", withGame > 0);
    if (!live) check("the snapshot has a league on a bye", byes > 0);
  } finally {
    restore();
  }
  log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.log(err);
  process.exit(1);
});
