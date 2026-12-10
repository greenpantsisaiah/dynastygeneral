/**
 * The Tuesday brief prints the live-bracket title chance in playoff weeks
 * (issue #324, surfaces slice 1).
 *
 * Dec 15 is the first brief inside the fantasy playoffs for all of Isaiah's
 * leagues. Before this the playoff row said only "Playoffs, round 1 vs X:
 * win and you advance." with no number, because the season simulator stops
 * at playoff_week_start. The row now reads title_odds@v3 from the ONE
 * loader (loadPlayoffOdds) through teamPlayoffOdds.
 *
 * Every real league on the committed snapshot, every roster, as if week 15
 * (round 1) were next:
 *   - a team still in the title race (alive or on a bye) prints its title
 *     chance, and the printed number is the loader's number through formatOdds (the brief's symbol style, fmtPct);
 *   - a team with a game this week also prints its chance to win that game;
 *     a bye team never does;
 *   - a team out of the bracket, in a consolation game, or eliminated
 *     prints no title chance.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/playoff-brief-odds.test.ts
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";
import type { DeskLeague } from "../src/lib/email/trade-desk/model";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  if (!cond) console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
}

type Roster = { roster_id: number; players?: string[] | null; settings?: Record<string, number> | null };

async function main() {
  const { loadPlayoffOdds, teamPlayoffOdds } = await import("../src/lib/strategy/verdict/playoff-odds");
  const { playoffSettings } = await import("../src/lib/strategy/verdict/load");
  const { playoffStatus, playoffStatusLine } = await import("../src/lib/sleeper/playoff-status");
  const { playoffOddsText } = await import("../src/lib/email/trade-desk/render");
  const { formatOdds } = await import("../src/lib/strategy/verdict/format-odds");

  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const players = new Map(Object.entries(snap.players as Record<string, SleeperPlayer>));
  const restore = installSnapshotFetch(snap);
  const quiet = console.error;
  console.error = () => {};

  // Same frame as evals/playoff-odds.test.ts: weeks 1-12 final, round 1 next.
  const scoredThrough = 12;
  let leagues = 0;
  let racers = 0;
  let games = 0;
  let outs = 0;
  try {
    for (const entry of snap.leagues) {
      const league = entry.league as SleeperLeague;
      const winners = (entry.winners_bracket ?? []) as SleeperBracketEntry[];
      if (winners.length === 0) continue;
      const ps = playoffSettings(league);
      const matchupsByWeek: Record<number, SleeperMatchup[]> = {};
      for (const [w, rows] of Object.entries(entry.matchups as Record<string, SleeperMatchup[]>)) {
        if (Number(w) <= scoredThrough) matchupsByWeek[Number(w)] = rows;
      }
      const rosters = entry.rosters as Roster[];
      const name = String(league.name).trim();
      const week = ps.playoffWeekStart;
      const roundType = Number((league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
      leagues++;
      for (const r of rosters) {
        const po = await loadPlayoffOdds({ league, rosters, firstUnplayedWeek: week, track: r.roster_id, matchupsByWeek, playersMap: players, winners, sims: 4000 });
        check(`${name}: the bracket sim runs`, po.ok, po.ok ? undefined : po.reason);
        if (!po.ok) continue;
        const odds = teamPlayoffOdds(po, { rosterId: r.roster_id, aheadWeek: week });
        const status = playoffStatus({ week, playoffWeekStart: ps.playoffWeekStart, roundType, rosterId: r.roster_id, winners });
        const l = { playoff: { status, line: playoffStatusLine(status, "Team X"), result: null, odds } } as unknown as DeskLeague;
        const text = playoffOddsText(l);
        const tag = `${name} roster ${r.roster_id} (${status.kind})`;
        if (status.kind === "alive" || status.kind === "bye") {
          racers++;
          check(`${tag}: prints a title chance`, !!text && /to win the title\.$/.test(text), String(text));
          check(`${tag}: the title chance is the loader's number`, !!text && !!odds && text.includes(`${formatOdds(odds.title_pct, { style: "symbol" })} to win the title`), `${text} vs ${odds?.title_pct}`);
          if (status.kind === "alive") {
            games++;
            check(`${tag}: a game this week prints its win chance`, !!odds && odds.game_win_pct != null && !!text && text.startsWith(`${formatOdds(odds.game_win_pct, { style: "symbol" })} to win this game`), String(text));
          } else {
            check(`${tag}: a bye prints no game chance`, !!text && !/this game/.test(text), String(text));
          }
        } else {
          outs++;
          check(`${tag}: no title chance off the title path`, text == null, String(text));
        }
        check(`${tag}: no em dash`, !(text ?? "").includes("—"));
      }
    }
  } finally {
    console.error = quiet;
    restore();
  }
  check("covered real leagues", leagues >= 6, String(leagues));
  check("covered alive teams with a game", games >= 8, String(games));
  check("covered teams off the title path", outs >= 4, String(outs));
  console.log(`playoff brief odds: ${leagues} leagues, ${racers} teams in the race, ${games} with a game, ${outs} off the path`);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
