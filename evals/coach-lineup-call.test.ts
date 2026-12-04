/**
 * Coach's lineup call is /home's lineup call (launch gate 2026-12-04,
 * Dynasty Disasters at 390px: /home said start LeQuint Allen over Tank
 * Bigsby, Coach said the matchup was "not in my context" and listed a
 * player on IR among the starters).
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-lineup-call.test.ts
 */
import { readFileSync } from "node:fs";
import type { SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperPlayer, SleeperRoster } from "../src/lib/sleeper/schemas";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { buildLeagueLineup, type LeagueLineup } from "../src/lib/email/game-day/lineup";
import { buildLineupDesk, lineupMoves } from "../src/lib/email/game-day/panel";
import { coachLineupCall } from "../src/lib/coach/lineup-call";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

// The game-day fixture (evals/game-day.test.ts): an Out RB starter with a bench fit, and a clear WR swap.
const CSV = [
  "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team",
  "2026_12_CHI_DET,2026,REG,12,2026-11-26,Thursday,13:00,CHI,,DET",
  "2026_12_BAL_HOU,2026,REG,12,2026-11-29,Sunday,13:00,BAL,,HOU",
  "2026_12_NYJ_MIA,2026,REG,12,2026-11-29,Sunday,13:00,NYJ,,MIA",
  "2026_12_SEA_SF,2026,REG,12,2026-11-29,Sunday,16:25,SEA,,SF",
  "2026_12_CAR_TB,2026,REG,12,2026-11-30,Monday,20:15,CAR,,TB",
].join("\n");
const schedule = parseNflSchedule(CSV, "2026", 12);
const P = (id: string, name: string, position: string, team: string, injury: string | null = null) =>
  [id, { player_id: id, full_name: name, position, team, injury_status: injury } as unknown as SleeperPlayer] as const;
const players = new Map<string, SleeperPlayer>([
  P("q1", "Quinn Arm", "QB", "BAL"), P("r1", "Ray Out", "RB", "HOU", "Out"), P("r2", "Rex Back", "RB", "MIA"),
  P("w1", "Will Slow", "WR", "SF"), P("w2", "Walt Fast", "WR", "NYJ"), P("w3", "Wes Locked", "WR", "DET"),
  P("t1", "Ty Q", "TE", "SEA", "Questionable"), P("t2", "Tad Hurt", "TE", "BAL", "Questionable"), P("k1", "Kip Kick", "K", "TB"),
]);
const SLOTS = ["QB", "RB", "WR", "TE", "FLEX", "K", "BN", "BN", "BN", "BN"];
const starters = ["q1", "r1", "w1", "t1", "w3", "0"];
const rosterPlayers = ["q1", "r1", "w1", "t1", "w3", "r2", "w2", "t2", "k1"];
const pts = (week: number): Record<string, number> => ({ q1: 20, r1: 12, w1: 5 + (week % 2), t1: 8, w3: 9, r2: 11, w2: 15 + (week % 3), t2: 7, k1: 8 });
const matchupsByWeek: Record<number, SleeperMatchup[]> = {};
for (let w = 1; w <= 14; w++) {
  const played = w < 12;
  matchupsByWeek[w] = [
    { roster_id: 1, matchup_id: 1, points: played ? 100 + w : 0, starters, players: rosterPlayers, players_points: played ? pts(w) : {} },
    { roster_id: 2, matchup_id: 1, points: played ? 95 : 0, starters: [], players: [] },
    { roster_id: 3, matchup_id: 2, points: played ? 110 - w : 0, starters: [], players: [] },
    { roster_id: 4, matchup_id: 2, points: played ? 90 + (w % 4) * 5 : 0, starters: [], players: [] },
  ] as unknown as SleeperMatchup[];
}
const league = { league_id: "L1", name: "Test League ", roster_positions: SLOTS, settings: { best_ball: 0 } } as unknown as SleeperLeague;
const rosters = [1, 2, 3, 4].map((id) => ({ roster_id: id, owner_id: `u${id}`, players: id === 1 ? rosterPlayers : [], starters: id === 1 ? starters : [] })) as unknown as SleeperRoster[];
const users = [1, 2, 3, 4].map((id) => ({ user_id: `u${id}`, display_name: `mgr${id}` })) as unknown as SleeperLeagueUser[];
const l = buildLeagueLineup({
  input: { league, rosters, users, matchupsByWeek }, sleeperUserId: "u1", week: 12, schedule, players,
  playoffWeekStart: 15, playoffTeams: 2, medianGame: false, seed: 7, now: new Date("2026-11-29T16:00:00Z"),
}) as LeagueLineup;

console.log("1. Coach's call is /home's call");
const call = coachLineupCall(l, 12);
const desk = buildLineupDesk({ week: 12, leagues: [l], skipped: [] })!;
const row = desk.rows.find((r) => r.leagueId === "L1");
check("the fixture needs a change", call.verb === "Fix" && call.moves.length > 0, JSON.stringify(call.moves));
check("verdict is the exact /home row line", !!row && call.verdict === row.verdict, `${call.verdict} | ${row?.verdict}`);
check("verb is the /home button verb", !!row && call.verb === row.verb);
check("moves are the game-day moves, in order", JSON.stringify(call.moves) === JSON.stringify(lineupMoves(l)));
check("the first move is /home's first move", desk.firstMoves?.L1?.toLowerCase().startsWith(call.moves[0].slice(0, 20).toLowerCase()) ?? false, `${desk.firstMoves?.L1} | ${call.moves[0]}`);
check("the Out starter is named in a move", call.moves.some((m) => m.includes("Ray Out")), JSON.stringify(call.moves));
check("starters come through slot by slot", call.starters.length === (l.startersAtSend ?? []).length);

console.log("2. The prompt reads it and never refuses a lineup question");
const src = readFileSync("src/lib/coach/build-prompt.ts", "utf8");
check("me.lineup_call is in the payload", /lineup_call: coachLineup\.call/.test(src));
check("the system prompt cites me.lineup_call by name", src.includes("## This week's lineup (read from \\`me.lineup_call\\`"));
check("the unread-surface guard skips lineup / matchup questions when the call is present", /coachLineup\.call \? STILL_UNREAD_RE\.test\(message\) : UNREAD_SURFACE_RE\.test\(message\)/.test(src));
check("STILL_UNREAD_RE no longer names matchup or starting lineup", (() => { const m = src.match(/STILL_UNREAD_RE =\s*\n?\s*(\/.*\/i);/); return !!m && !/matchup|starting lineup|this week/.test(m[1]); })());
check("STILL_UNREAD_RE still guards projected and live scores (lineup_call carries no projections)", (() => { const m = src.match(/STILL_UNREAD_RE =\s*\n?\s*(\/.*\/i);/); return !!m && /projected score/.test(m[1]) && /live score/.test(m[1]); })());
check("every roster entry carries injury_status", readFileSync("src/lib/coach/my-roster.ts", "utf8").includes("injury_status:"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
