/**
 * One players map for the season simulator (#297, #299).
 *
 * The playoff and title odds read Sleeper player records (position, injury
 * status) to take injured starters off their roster's mean. The league
 * bench level in that correction reads every bench week of the season, so
 * a map built from today's rosters alone drops everyone cut since and moves
 * the odds (777. read 90% on one surface and 95% on another; 12 Man. read
 * 45% in the game-day email and 50% on /home). The fix: every surface
 * resolves the same id set (simPlayerIds: rostered plus every matchup
 * player) through loadSimPlayers, and a matchup player missing from the map
 * logs [sim:players-missing] instead of changing the math silently.
 *
 * Runs on the committed real-league snapshot, offline.
 * Run: npm run test:sim-players
 */

import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { buildSimInputFromSleeper, simPlayerIds, missingSimPlayerIds } = await import("../src/lib/strategy/verdict/from-sleeper");
  const { loadSimPlayers, playoffSettings } = await import("../src/lib/strategy/verdict/load");
  const { simulateSeason } = await import("../src/lib/strategy/verdict/season-sim");
  const { lastCompletedWeek } = await import("../src/lib/strategy/verdict/weeks");

  // Expected [sim:players-missing] lines are captured, not printed.
  const logged: string[] = [];
  const origError = console.error;
  console.error = (...a: unknown[]) => { logged.push(String(a[0])); };

  let leaguesSimmed = 0;
  let droppedPlayersSeen = 0;
  let narrowMapsMoved = 0;

  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const nfl = snap.nfl_state as { week: number; season_type: string };
    const blob = snap.players as Record<string, SleeperPlayer>;
    const restore = installSnapshotFetch(snap);
    try {
      for (const entry of snap.leagues) {
        const lg = entry.league as Parameters<typeof playoffSettings>[0];
        const name = `${username} / ${String(lg.name).trim()}`;
        const ps = playoffSettings(lg);
        const matchupsByWeek: Record<number, SleeperMatchup[]> = {};
        for (const [w, rows] of Object.entries(entry.matchups as Record<string, SleeperMatchup[]>)) {
          if (Number(w) < ps.playoffWeekStart) matchupsByWeek[Number(w)] = rows;
        }
        const rosters = entry.rosters as Array<{ roster_id: number; players?: string[] | null }>;
        const rosterPlayerIds = rosters.flatMap((r) => r.players ?? []);
        const resultsWeek = lastCompletedWeek({ nflWeek: nfl.week, matchupsByWeek, now: new Date(snap.captured_at) });
        const firstUnplayedWeek = resultsWeek + 1;
        if (nfl.season_type !== "regular" || resultsWeek < 2 || firstUnplayedWeek >= ps.playoffWeekStart) continue;

        // The id set covers every rostered player and every matchup player.
        const ids = new Set(simPlayerIds({ rosterPlayerIds, matchupsByWeek }));
        const onRoster = new Set(rosterPlayerIds);
        let allCovered = true;
        for (const rows of Object.values(matchupsByWeek)) for (const r of rows) for (const id of r.players ?? []) {
          if (!ids.has(id)) allCovered = false;
          if (!onRoster.has(id)) droppedPlayersSeen++;
        }
        check(`${name}: simPlayerIds covers every rostered and matchup player`, allCovered && rosterPlayerIds.every((id) => ids.has(id)));

        const full = await loadSimPlayers({ rosterPlayerIds, matchupsByWeek });
        // Missing after the canonical load means Sleeper's blob lacks the id, not a caller choice.
        const missing = missingSimPlayerIds({ matchupsByWeek, firstUnplayedWeek, playoffWeekStart: ps.playoffWeekStart, players: full });
        check(`${name}: every missing id is one the player blob does not carry`, missing.every((id) => !(id in blob)), missing.filter((id) => id in blob).join(","));

        const base = {
          rosterIds: rosters.map((r) => r.roster_id),
          matchupsByWeek,
          firstUnplayedWeek,
          playoffWeekStart: ps.playoffWeekStart,
          playoffTeams: ps.playoffTeams,
          medianGame: ps.medianGame,
        };
        const run = (players: Map<string, SleeperPlayer>) => {
          const res = simulateSeason(buildSimInputFromSleeper({ ...base, players }), { seed: 7 });
          return res.ok ? JSON.stringify(Object.entries(res.odds).map(([rid, o]) => [rid, o.playoff_pct, o.title_pct])) : `not ok: ${res.reason}`;
        };
        const fullOdds = run(full);
        leaguesSimmed++;

        // Unrelated players (not on any roster, never in a matchup row) never move a number.
        const padded = new Map(full);
        let added = 0;
        for (const [id, p] of Object.entries(blob)) {
          if (ids.has(id)) continue;
          padded.set(id, p);
          if (++added >= 200) break;
        }
        check(`${name}: ${added} unrelated players in the map leave every team's odds unchanged`, run(padded) === fullOdds);

        // A caller building its map in a different order or from a superset of
        // the roster list gets the same odds: the sim reads only matchup ids.
        const shuffled = await loadSimPlayers({ rosterPlayerIds: [...rosterPlayerIds].reverse(), matchupsByWeek });
        check(`${name}: the same id set in another order gives the same odds`, run(shuffled) === fullOdds);

        // A roster-only map (the pre-#297 verdict and brief) is detected and logged.
        const narrow = new Map([...full].filter(([id]) => onRoster.has(id)));
        const narrowMissing = missingSimPlayerIds({ matchupsByWeek, firstUnplayedWeek, playoffWeekStart: ps.playoffWeekStart, players: narrow });
        const before = logged.length;
        if (run(narrow) !== fullOdds) narrowMapsMoved++;
        const warned = logged.slice(before).includes("[sim:players-missing]");
        // A league where every matchup player is still rostered has nothing to miss.
        check(
          `${name}: a roster-only map ${narrowMissing.length > 0 ? `logs [sim:players-missing] (${narrowMissing.length} ids)` : "misses nothing and logs nothing"}`,
          narrowMissing.length > 0 ? warned : !warned || missing.length > 0,
        );
      }
    } finally {
      restore();
    }
  }

  console.error = origError;
  // A parity test that simulates nothing proves nothing.
  check(`simulated at least 3 real leagues (got ${leaguesSimmed})`, leaguesSimmed >= 3);
  check(`the real snapshot has matchup players no longer on a roster (got ${droppedPlayersSeen})`, droppedPlayersSeen > 0);
  console.log(`  (roster-only maps changed the odds in ${narrowMapsMoved} of ${leaguesSimmed} leagues: the bug class this guards)`);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
