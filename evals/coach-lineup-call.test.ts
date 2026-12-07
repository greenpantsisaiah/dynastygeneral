/**
 * Coach's lineup call is /home's lineup call (launch gate 2026-12-04,
 * Dynasty Disasters at 390px: /home said start LeQuint Allen over Tank
 * Bigsby, Coach said the matchup was "not in my context" and listed a
 * player on IR among the starters).
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-lineup-call.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperPlayer, SleeperRoster } from "../src/lib/sleeper/schemas";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { buildLeagueLineup, type LeagueLineup } from "../src/lib/email/game-day/lineup";
import { buildLineupDesk, lineupMoves } from "../src/lib/email/game-day/panel";
import { coachLineupCall, findLineupContradictions, unreadLineupClaim } from "../src/lib/coach/lineup-call";
import { bannedPhrasesIn, scrubFieldNames } from "../src/lib/coach/reply-hygiene";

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
check("the unread-surface guard skips lineup / matchup questions when the call is present or the league was skipped", /coachLineup\.call \|\| lineupSkipped \? STILL_UNREAD_RE\.test\(message\) : UNREAD_SURFACE_RE\.test\(message\)/.test(src));
check("STILL_UNREAD_RE no longer names matchup or starting lineup", (() => { const m = src.match(/STILL_UNREAD_RE =\s*\n?\s*(\/.*\/i);/); return !!m && !/matchup|starting lineup|this week/.test(m[1]); })());
check("STILL_UNREAD_RE still guards projected and live scores (lineup_call carries no projections)", (() => { const m = src.match(/STILL_UNREAD_RE =\s*\n?\s*(\/.*\/i);/); return !!m && /projected score/.test(m[1]) && /live score/.test(m[1]); })());
check("a skipped league (best ball) answers a lineup question with the skip reason, not a refusal", /lineupSkipGuard =\s*\n\s*lineupSkipped && UNREAD_SURFACE_RE\.test\(message\)/.test(src) && src.includes("${unreadSurfaceGuard}${lineupSkipGuard}") && src.includes("that\nreason IS the answer"));
check("the prompt says a hurt bench player is not a starter", src.includes("Call a player a starter ONLY when he is in \\`starters\\`"));
check("an em dash in a Coach reply becomes a comma", scrubFieldNames(`No lineup moves needed or possible ${String.fromCharCode(0x2014)} the platform plays it.`, new Set()).text === "No lineup moves needed or possible, the platform plays it.");
check("injury answers: counts match the list, and a hurt bench player gets 'nothing changes'", src.includes("In every injury answer, give a count only") && src.includes('never "worth monitoring"'));
check("markdown bold never reaches the plain-text chat", scrubFieldNames("Make 1 change: **start LeQuint Allen Jr. for Tank Bigsby** by Sun 12:00 PM CT.", new Set()).text === "Make 1 change: start LeQuint Allen Jr. for Tank Bigsby by Sun 12:00 PM CT.");
check("bold across a line break is unwrapped too", scrubFieldNames("**start LeQuint Allen Jr.\nfor Tank Bigsby** by Sun", new Set()).text === "start LeQuint Allen Jr.\nfor Tank Bigsby by Sun");
check("a stray unpaired ** never reaches the chat", !scrubFieldNames("Make 1 change: **start Allen", new Set()).text.includes("*"));
check("a banned voice phrase in a reply is found for [coach:voice]", JSON.stringify(bannedPhrasesIn("Strange is Questionable, worth monitoring.")) === '["worth monitoring"]' && bannedPhrasesIn("Nothing changes.").length === 0);
check("the route logs [coach:voice]", readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8").includes('console.error("[coach:voice]"'));
check("every roster entry carries injury_status", readFileSync("src/lib/coach/my-roster.ts", "utf8").includes("injury_status:"));

console.log("3. Real leagues (snapshot captured 2026-12-01, week 13): starters carry their injury tag");
{
  const snap = JSON.parse(readFileSync(join(process.cwd(), "evals/fixtures/look-back/izzydabomb-week12-final.json"), "utf8"));
  const sched13 = parseNflSchedule(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 13);
  const pl = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
  const byName: Record<string, ReturnType<typeof coachLineupCall> | string> = {};
  for (const x of snap.leagues as Array<{ league: SleeperLeague; rosters: SleeperRoster[]; users: SleeperLeagueUser[]; matchups: Record<string, SleeperMatchup[]> }>) {
    const m: Record<number, SleeperMatchup[]> = {};
    for (const [k, v] of Object.entries(x.matchups)) m[Number(k)] = v;
    const r = buildLeagueLineup({ input: { league: x.league, rosters: x.rosters, users: x.users, matchupsByWeek: m }, sleeperUserId: snap.user.user_id, week: 13, schedule: sched13, players: pl, now: new Date("2026-12-02T22:00:00Z"), playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7 });
    byName[x.league.name.trim()] = "skip" in r ? r.skip : coachLineupCall(r as LeagueLineup, 13);
  }
  const dd = byName["Dynasty Disasters"];
  const strange = typeof dd === "string" ? undefined : dd?.starters.find((s) => s.name === "Brenton Strange");
  check("Dynasty Disasters: the Out starter carries his tag on the starter entry", strange?.injury_status === "Out", JSON.stringify(strange));
  check("Dynasty Disasters: the tagged starter is the one a move replaces", typeof dd !== "string" && !!dd && dd.moves.some((mv) => mv.includes("Brenton Strange")));
  const eu = byName["Europa"];
  const watson = typeof eu === "string" ? undefined : eu?.starters.find((s) => s.name === "Deshaun Watson");
  check("Europa: an IR starter reads IR and cannot play", watson?.injury_status === "IR" && !!watson.cannot_play, JSON.stringify(watson));
  let tagged = 0;
  let missing = 0;
  for (const c of Object.values(byName)) {
    if (typeof c === "string") continue;
    for (const s of c.starters) {
      const p = [...pl.values()].find((q) => (q as { full_name?: string }).full_name === s.name) as { injury_status?: string | null } | undefined;
      if (p?.injury_status) { tagged++; if (s.injury_status !== p.injury_status) missing++; }
    }
  }
  check("every tagged starter in every real league carries Sleeper's tag", tagged > 0 && missing === 0, `${tagged} tagged, ${missing} missing`);
  check("best ball is skipped with the reason Coach quotes", byName["Smells like jabroni spirit"] === "best ball sets itself", String(byName["Smells like jabroni spirit"]));
}

console.log("4. A bench player is never called a starter (Isaiah 2026-12-06, 12 Man.)");
{
  // Isaiah's live 12 Man. lineup on Sunday: Barkley moved to the bench, Emmett Johnson (played Thursday) at RB2.
  const snap = JSON.parse(readFileSync(join(process.cwd(), "evals/fixtures/look-back/izzydabomb-week12-final.json"), "utf8"));
  const sched13 = parseNflSchedule(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 13);
  const pl = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
  const x = (snap.leagues as Array<{ league: SleeperLeague; rosters: SleeperRoster[]; users: SleeperLeagueUser[]; matchups: Record<string, SleeperMatchup[]> }>).find((y) => y.league.name.trim().startsWith("12 Man"))!;
  const m: Record<number, SleeperMatchup[]> = {};
  for (const [k, v] of Object.entries(x.matchups)) m[Number(k)] = JSON.parse(JSON.stringify(v));
  const mine = x.rosters.find((r) => r.owner_id === snap.user.user_id || ((r as { co_owners?: string[] }).co_owners ?? []).includes(snap.user.user_id))!;
  const row = m[13].find((r) => r.roster_id === mine.roster_id)! as unknown as { starters: string[] };
  row.starters = row.starters.map((id) => (id === "4866" ? "13337" : id === "13337" ? "13285" : id));
  const r = buildLeagueLineup({ input: { league: x.league, rosters: x.rosters, users: x.users, matchupsByWeek: m }, sleeperUserId: snap.user.user_id, week: 13, schedule: sched13, players: pl, now: new Date("2026-12-06T17:50:00Z"), playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7 });
  const c = "skip" in r ? null : coachLineupCall(r as LeagueLineup, 13);
  const barkley = c?.bench.find((b) => b.name === "Saquon Barkley");
  check("12 Man.: Barkley is on the bench in the call, not in starters", !!barkley && !c!.starters.some((s) => s.name === "Saquon Barkley"), JSON.stringify(c?.starters.map((s) => s.name)));
  check("12 Man.: the bench entry carries his points a game and the starter he would replace", !!barkley && barkley.ppg != null && !!barkley.vs?.starter, JSON.stringify(barkley));
  const reply = "Your lineup is already set and optimal. No changes needed.\n\nBarkley is healthy with no injury tag and is starting at RB in your current lineup. The engine already has him in and sees no bench player who beats him this week.";
  const issues = findLineupContradictions(reply, c);
  check("12 Man.: Coach's exact reply is caught", issues.length === 1 && issues[0].name === "Saquon Barkley", JSON.stringify(issues));
  check("12 Man.: the correction says he is on the bench and names the starter", !!issues[0] && issues[0].detail.startsWith("Saquon Barkley is on your bench") && issues[0].detail.includes(barkley?.vs?.starter ?? "?"), issues[0]?.detail);
  check("12 Man.: a reply that says he is on the bench is not flagged", findLineupContradictions("Barkley is on your bench behind Ollie Gordon II. Start him over Gordon.", c).length === 0);
  check("12 Man.: a starter called a starter is not flagged", findLineupContradictions("Ollie Gordon II is starting at RB.", c).length === 0);
  check("no lineup call, no check", findLineupContradictions(reply, null).length === 0);
  const routeSrc = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
  check("the route runs the check, logs [coach:lineup-contradiction] and appends the correction", routeSrc.includes("findLineupContradictions(rawText, built.lineupCall)") && routeSrc.includes('"[coach:lineup-contradiction]"') && routeSrc.includes("Correction from your Sleeper lineup:"));
  check("the prompt tells Coach a bench name is on the bench and to answer from vs", readFileSync("src/lib/coach/build-prompt.ts", "utf8").includes("A name in\n\\`bench\\` is on the bench"));
}

console.log("5. With no lineup read, Coach never guesses who is starting");
{
  const guess = "Your lineup is already set and optimal. Barkley is starting at RB in your current lineup.";
  check("an unread lineup plus a starting claim is caught", unreadLineupClaim(guess, true));
  check("an unread lineup plus an honest reply is not flagged", !unreadLineupClaim("I could not read your lineup this turn. Open the lineup page.", true));
  check("with the read present, this check stays off", !unreadLineupClaim(guess, false));
  const routeSrc = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
  check("the route appends the correction and logs [coach:lineup-unread-claim]", routeSrc.includes("unreadLineupClaim(rawText, built.lineupUnread)") && routeSrc.includes('"[coach:lineup-unread-claim]"') && routeSrc.includes("UNREAD_LINEUP_CORRECTION"));
  check("lineupUnread is set only when the league has a lineup but the read failed", readFileSync("src/lib/coach/build-prompt.ts", "utf8").includes("lineupUnread: !!me && !coachLineup.call && !coachLineup.skipped"));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
