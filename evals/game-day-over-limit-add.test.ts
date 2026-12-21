/**
 * A roster already over its limit never gets a one-drop add from the lineup fix (#837 follow-up).
 *
 * #939 gave a full roster's add its drop. A roster OVER the limit (Dynasty Disasters, 28 active players for
 * 27 spots on the week-14 pin) still read as "full": one cut and one add leave it over, so Sleeper refuses
 * the move. The same class Isaiah hit on 2026-12-01 in 12 Man. ("add Dulcich, drop McMillan" while one over,
 * so the add needed two drops). Now an over-limit roster names no free agent; the bench fit stands, or the
 * hold says how many cuts the add takes.
 *
 * Part 1: the committed week-14 pin, both Game Day send clocks: no fix in an over-limit league names a free agent.
 * Part 2: a fixture where the free agent outprojects the bench fit and a cheap drop exists, on a roster one over.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-over-limit-add.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperPlayer, SleeperRoster } from "../src/lib/sleeper/schemas";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://snapshot.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "snapshot";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

async function main() {
  const L = await import("../src/lib/email/game-day/lineup");
  const P = await import("../src/lib/email/game-day/panel");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { activeRosterSpots, rosterRoom } = await import("../src/lib/roster/roster-room");

  // ---------- Part 1: week-14 pin ----------
  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
  const uid = (snap.user as { user_id: string }).user_id;
  const sat = new Date(snap.captured_at);
  while (sat.getUTCDay() !== 6) sat.setUTCDate(sat.getUTCDate() + 1);
  sat.setUTCHours(16, 0, 0, 0);
  let overLeagues = 0;
  for (const now of [sat, new Date(sat.getTime() + 24 * 3_600_000)]) {
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "over-limit-test" });
    if ("error" in res) throw new Error(res.error);
    for (const l of res.panel.leagues) {
      const lg = (snap.leagues as unknown as Array<{ league: SleeperLeague; rosters: SleeperRoster[] }>).find((x) => x.league.league_id === l.leagueId);
      const mine = lg?.rosters.find((r) => r.owner_id === uid || ((r as { co_owners?: string[] }).co_owners ?? []).includes(uid));
      if (!lg || !mine) continue;
      const room = rosterRoom({
        myPlayerIds: (mine.players as string[] | undefined) ?? [],
        reserveIds: (mine.reserve as string[] | undefined) ?? [],
        taxiIds: (mine.taxi as string[] | undefined) ?? [],
        spots: activeRosterSpots(lg.league.roster_positions as string[]),
      });
      if (room.over_by === 0) continue;
      overLeagues++;
      const adds = l.fixes.filter((f) => f.freeAgent).map((f) => `${f.freeAgent!.name} (drop ${f.freeAgent!.drop?.name ?? "none"})`);
      check(`${l.leagueName} (${room.active} of ${room.spots}, ${now.toISOString().slice(0, 10)}): no lineup fix names a one-drop add`, adds.length === 0, adds);
    }
  }
  check("the week-14 pin has an over-limit league to check (Dynasty Disasters 28 of 27)", overLeagues > 0, overLeagues);

  // ---------- Part 2: fixture ----------
  const CSV = [
    "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team",
    "2026_12_BAL_HOU,2026,REG,12,2026-11-29,Sunday,13:00,BAL,,HOU",
    "2026_12_NYJ_MIA,2026,REG,12,2026-11-29,Sunday,13:00,NYJ,,MIA",
    "2026_12_SEA_SF,2026,REG,12,2026-11-29,Sunday,16:25,SEA,,SF",
    "2026_12_CAR_TB,2026,REG,12,2026-11-30,Monday,20:15,CAR,,TB",
  ].join("\n");
  const sched = parseNflSchedule(CSV, "2026", 12);
  const sunday10 = new Date("2026-11-29T16:00:00Z");
  const Pl = (id: string, full_name: string, position: string, team: string, injury: string | null = null) =>
    [id, { player_id: id, full_name, position, team, injury_status: injury, years_exp: 3 } as unknown as SleeperPlayer] as const;
  const players = new Map<string, SleeperPlayer>([
    Pl("q1", "Quinn Arm", "QB", "BAL"), Pl("r1", "Ray Out", "RB", "HOU", "Out"), Pl("r2", "Rex Back", "RB", "MIA"),
    Pl("w1", "Will Slow", "WR", "SF"), Pl("w2", "Walt Fast", "WR", "NYJ"), Pl("w3", "Wes Third", "WR", "SEA"),
    Pl("t1", "Ty End", "TE", "SEA"), Pl("t2", "Tad Spare", "TE", "BAL"), Pl("k1", "Kip Kick", "K", "TB"), Pl("x1", "Xavier Extra", "WR", "NYJ"),
  ]);
  const starters = ["q1", "r1", "w1", "t1", "w3", "k1"];
  const build = (roster: string[]) => {
    const mw: Record<number, SleeperMatchup[]> = {};
    for (let w = 1; w <= 11; w++) {
      mw[w] = [
        { roster_id: 1, matchup_id: 1, points: 100, starters, players: roster, players_points: { q1: 20, r1: 12, w1: 9, t1: 8, w3: 9, k1: 8, r2: 6, w2: 7, t2: 5, x1: 5 } },
        { roster_id: 2, matchup_id: 1, points: 95, starters: [], players: [] },
      ] as unknown as SleeperMatchup[];
    }
    mw[12] = [{ roster_id: 1, matchup_id: 1, points: 0, starters, players: roster }, { roster_id: 2, matchup_id: 1, points: 0, starters: [], players: [] }] as unknown as SleeperMatchup[];
    const projections = new Map<string, number>([["fa1", 14], ["r2", 6], ["q1", 20], ["w1", 9], ["w3", 9], ["t1", 8], ["w2", 7], ["t2", 4], ["k1", 8], ["x1", 4]]);
    for (let i = 0; projections.size < 220; i++) projections.set(`pad${i}`, 1);
    const values: Record<string, number> = { q1: 90, r1: 80, w1: 60, t1: 50, w3: 45, r2: 35, w2: 40, t2: 10, x1: 12, fa1: 25 };
    const league = { league_id: "L1", name: "Fixture League", roster_positions: ["QB", "RB", "WR", "TE", "WR", "K", "BN", "BN", "BN"], settings: { best_ball: 0 } } as unknown as SleeperLeague;
    const rosters = [{ roster_id: 1, owner_id: "u1", players: roster, starters }, { roster_id: 2, owner_id: "u2", players: [], starters: [] }] as unknown as SleeperRoster[];
    const users = [1, 2].map((id) => ({ user_id: `u${id}`, display_name: `mgr${id}` })) as unknown as SleeperLeagueUser[];
    return L.buildLeagueLineup({
      input: { league, rosters, users, matchupsByWeek: mw }, sleeperUserId: "u1", week: 12, schedule: sched, players, now: sunday10,
      playoffWeekStart: 15, playoffTeams: 2, medianGame: false, seed: 7, projections,
      freeAgents: [{ id: "fa1", name: "Fred Agent", position: "RB", team: "BAL", injury: null, status: "Active", depthOrder: 1 }],
      playerValue: (id) => values[id], starterReqs: { QB: 1, RB: 1, WR: 2, TE: 1 },
    }) as import("../src/lib/email/game-day/lineup").LeagueLineup;
  };
  const base = ["q1", "r1", "w1", "t1", "w3", "k1", "r2", "w2", "t2"];
  const full = build(base).fixes.find((f) => f.starter?.name === "Ray Out");
  check("control: a full roster (9 of 9) adds the free agent with one drop", full?.freeAgent?.name === "Fred Agent" && !!full.freeAgent.drop, full?.freeAgent);
  const overL = build([...base, "x1"]);
  const over = overL.fixes.find((f) => f.starter?.name === "Ray Out");
  check("one over (10 of 9): no add, the bench fit starts", !over?.freeAgent && over?.replacement?.name === "Rex Back", { fa: over?.freeAgent, rep: over?.replacement?.name });
  check("one over: the fix says the add takes 2 cuts", over?.faPassed?.overBy === 1, over?.faPassed);
  const why = P.collectMoves({ week: 12, leagues: [overL], skipped: [] }).find((m) => m.clause.includes("Rex Back"))?.why ?? "";
  check("one over: the move's why says the roster is 1 over the limit and the add takes 2 cuts", /roster is 1 over the limit, so adding him takes 2 cuts/.test(why), why);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
