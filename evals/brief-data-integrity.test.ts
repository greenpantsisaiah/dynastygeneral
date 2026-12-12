/**
 * The weekly brief never states a fact that is not so (Isaiah, 2026-12-07).
 *
 * 1. A taxi player is "on taxi", never "Out". The brief's waiver reason listed
 *    every QB who could not start under one status and defaulted a missing
 *    injury tag to "Out", so Shedeur Sanders (12 Man. taxi squad, no tag) read
 *    as Out. Real 12 Man. roster from the committed snapshot; Penix is marked
 *    Out (as on a Sunday with a questionable starter) to force the QB hole.
 * 2. A preview built before the week is final (Monday) shows last week's
 *    results; it now says so at the top, so a Week 12 number is never read as
 *    this weekend's. (Layout checks: look-back.test.ts, team-build.test.ts.)
 *
 *   npx tsx --tsconfig tsconfig.json evals/brief-data-integrity.test.ts
 */
import { readFileSync } from "node:fs";
import { minClaimGain, waiverClaims, type ClaimHold, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
import { previewWeekNote } from "../src/lib/email/weekly-brief";
import { playerPosition } from "../src/lib/strategy/archetypes/schema";
import { isRosterOwnedBy } from "../src/lib/sleeper/roster-identity";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

type Fixture = {
  user: { user_id: string };
  players: Record<string, SleeperPlayer & { status?: string }>;
  leagues: Array<{ league: { name: string; league_id: string; roster_positions?: string[] }; rosters: Array<{ roster_id: number; owner_id: string | null; co_owners?: string[] | null; players: string[] | null; reserve?: string[] | null; taxi?: string[] | null }> }>;
};
const fx = JSON.parse(readFileSync("evals/fixtures/real-leagues/izzydabomb.json", "utf8")) as Fixture;

console.log("a taxi player is never called Out (waivers.ts)");
const SANDERS = Object.keys(fx.players).find((id) => fx.players[id].full_name === "Shedeur Sanders")!;
const PENIX = Object.keys(fx.players).find((id) => fx.players[id].full_name === "Michael Penix Jr.")!;
for (const L of fx.leagues) {
  const me = L.rosters.find((r) => isRosterOwnedBy(r, fx.user.user_id));
  const taxi = me?.taxi ?? [];
  if (!me || taxi.length === 0) continue;
  const myIds = me.players ?? [];
  const rostered = new Set(fx.leagues.find((x) => x === L)!.rosters.flatMap((r) => r.players ?? []));
  // Force the QB hole: every 12 Man. QB off taxi is Out (#623: by the Dec 12 capture Jayden Daniels
  // and Mason Rudolph were back, so Penix alone no longer opened a hole). Penix is always among them.
  const qbsOffTaxi = myIds.filter((id) => !taxi.includes(id) && playerPosition(fx.players[id] ?? ({} as SleeperPlayer)) === "QB");
  const forcedOut = new Set<string>(L.league.name.startsWith("12 Man") ? [PENIX, ...qbsOffTaxi] : []);
  const fact = (id: string): WaiverPlayerFact | undefined => {
    const p = fx.players[id];
    if (!p) return undefined;
    return { id, name: p.full_name ?? id, position: playerPosition(p), team: p.team ?? null, injury: forcedOut.has(id) ? "Out" : (p.injury_status ?? null), status: p.status ?? null, depthOrder: p.depth_chart_order ?? null, yearsExp: p.years_exp ?? null, age: p.age ?? null };
  };
  const available = Object.keys(fx.players)
    .filter((id) => !rostered.has(id))
    .map(fact)
    .filter((f): f is WaiverPlayerFact => !!f && !!f.team && !f.injury && f.status === "Active" && ["QB", "RB", "WR", "TE"].includes(f.position ?? ""))
    .slice(0, 200);
  const claims = waiverClaims({
    leagueId: L.league.league_id, leagueName: L.league.name, settings: { waiver_type: 2 },
    myPlayerIds: myIds, reserveIds: me.reserve ?? [], taxiIds: taxi,
    starterReqs: { QB: 2, RB: 2, WR: 3, TE: 1 }, startable: { QB: 2, RB: 2, WR: 3, TE: 1 },
    available, facts: fact, valueOf: (id) => (rostered.has(id) ? 10 : 40), rosterSpots: null,
  });
  for (const id of taxi) {
    const f = fact(id);
    if (!f || f.injury) continue;
    for (const c of claims) {
      if (!c.reason.includes(f.name)) continue;
      check(`${L.league.name.trim()}: ${f.name} (taxi, no tag) reads "on taxi", not Out`, c.reason.includes(`${f.name} (on taxi)`) || /on taxi/.test(c.reason), c.reason);
      check(`${L.league.name.trim()}: no "Out" attached to ${f.name}`, !new RegExp(`${f.name} \\(Out\\)|${f.name}[^.]*(is|are both|are all) Out`).test(c.reason), c.reason);
    }
  }
  if (L.league.name.startsWith("12 Man")) {
    const qb = claims.find((c) => c.position === "QB");
    check("12 Man.: with Penix and every other QB off taxi Out, the QB claim names Sanders as on taxi", !!qb && qb.reason.includes("Shedeur Sanders (on taxi)"), qb?.reason ?? "no QB claim");
    check("12 Man.: Sanders is the real taxi id", taxi.includes(SANDERS));
  }
}

console.log("an upgrade claim clears the minimum gain over its drop (#321, waivers.ts)");
{
  // 12 Man. from the real snapshot. Bench players are worth 10; the best free
  // agent is worth 11 (a 1-point gain) or 16 (a 6-point gain). Every position
  // reads thin, so each one is an upgrade that costs a drop.
  const L = fx.leagues.find((x) => x.league.name.startsWith("12 Man"))!;
  const me = L.rosters.find((r) => isRosterOwnedBy(r, fx.user.user_id))!;
  const rostered = new Set(L.rosters.flatMap((r) => r.players ?? []));
  const fact = (id: string): WaiverPlayerFact | undefined => {
    const p = fx.players[id];
    if (!p) return undefined;
    return { id, name: p.full_name ?? id, position: playerPosition(p), team: p.team ?? null, injury: p.injury_status ?? null, status: p.status ?? null, depthOrder: p.depth_chart_order ?? null, yearsExp: p.years_exp ?? null, age: p.age ?? null };
  };
  const available = Object.keys(fx.players)
    .filter((id) => !rostered.has(id))
    .map(fact)
    .filter((f): f is WaiverPlayerFact => !!f && !!f.team && !f.injury && f.status === "Active" && ["QB", "RB", "WR", "TE"].includes(f.position ?? ""))
    .slice(0, 200);
  const runWith = (benchValue: number, addValue: number) => {
    const holds: ClaimHold[] = [];
    const claims = waiverClaims({
      leagueId: L.league.league_id, leagueName: L.league.name, settings: { waiver_type: 2 },
      myPlayerIds: me.players ?? [], reserveIds: me.reserve ?? [], taxiIds: me.taxi ?? [],
      starterReqs: { QB: 1, RB: 2, WR: 2, TE: 1 }, startable: { QB: 0, RB: 0, WR: 0, TE: 0 },
      available, facts: fact, valueOf: (id) => (rostered.has(id) ? benchValue : addValue), rosterSpots: null,
      onHold: (h) => holds.push(h),
    });
    return { claims, holds };
  };
  const run = (addValue: number, over: { rosterSpots?: number | null; starterReqs?: Record<string, number> } = {}) => {
    const holds: ClaimHold[] = [];
    const claims = waiverClaims({
      leagueId: L.league.league_id, leagueName: L.league.name, settings: { waiver_type: 2 },
      myPlayerIds: me.players ?? [], reserveIds: me.reserve ?? [], taxiIds: me.taxi ?? [],
      starterReqs: over.starterReqs ?? { QB: 1, RB: 2, WR: 2, TE: 1 }, startable: { QB: 0, RB: 0, WR: 0, TE: 0 },
      available, facts: fact, valueOf: (id) => (rostered.has(id) ? 10 : addValue), rosterSpots: over.rosterSpots ?? null,
      onHold: (h) => holds.push(h),
    });
    return { claims, holds };
  };
  const close = run(11);
  check("a 1-point upgrade over the drop makes no claim", close.claims.length === 0, close.claims.map((c) => `${c.add.name} gain ${c.gain}`).join("; "));
  const line = close.holds[0]?.line ?? "";
  console.log("    line: " + line);
  check("the league still says what was checked, with both numbers and the floor", close.holds.length === 1 && close.holds[0].kind === "checked" && /\(\w+, 11 value points\) is only 1 value point better than .+ \(10\)\. A claim needs 2\.$/.test(line), line);
  check("the hold line stays inside the OR7 budget (30 words)", line.split(/\s+/).length <= 30, `${line.split(/\s+/).length} words`);
  // design-qa on #502: fractional values printed "by 2 value points, under the 2
  // value points". The printed gain is the difference of the printed values and
  // the printed floor is the floor the rule acts on, so they can never tie.
  for (const [bench, add] of [[12.6, 14.6], [20, 23], [9.6, 11.4]] as const) {
    const r = runWith(bench, add);
    const l = r.holds[0]?.line ?? "";
    const m = /\(\w+, (\d+) value points\) is only (\d+) value points? better than .+ \((\d+)\)\. A claim needs (\d+)\./.exec(l);
    const ok = !!m && r.claims.length === 0 && Number(m[1]) - Number(m[3]) === Number(m[2]) && Number(m[2]) < Number(m[4]);
    check(`bench ${bench} / add ${add}: printed gain = printed add - printed drop, and under the printed floor`, ok, l);
  }
  const clear = run(16);
  check("a 6-point upgrade still claims", clear.claims.length === 1 && clear.claims[0].gain >= minClaimGain(16), clear.claims.map((c) => `${c.add.name} gain ${c.gain}`).join("; "));
  const open = run(11, { rosterSpots: 99 });
  check("an open roster spot claims at any gain (nothing is cut)", open.claims.length === 1 && open.claims[0].drop === null);
  const empty = run(11, { starterReqs: { QB: 1, RB: 2, WR: 2, TE: 9 } });
  check("an empty starting slot claims at any gain (OR13)", empty.claims.some((c) => c.reasonKind === "empty_slot"));
  check("floor: 2 value points, or 15% of the add's value rounded up when larger", minClaimGain(5) === 2 && minClaimGain(40) === 6 && minClaimGain(14.6) === 3 && minClaimGain(23) === 4);
}

console.log("a preview built before the week is final says so (weekly-brief.ts)");

check("Monday preview (Week 12 results, send reads Week 13) carries the note", /shows Week 12 results\. The send recomputes every number from Week 13 final scores\./.test(previewWeekNote({ preview: true, resultsWeek: 12, nflWeek: 13, hasLeagues: true }) ?? ""));
check("Tuesday send: no note", previewWeekNote({ preview: false, resultsWeek: 12, nflWeek: 13, hasLeagues: true }) === null);
check("preview with the send's week: no note", previewWeekNote({ preview: true, resultsWeek: 13, nflWeek: 13, hasLeagues: true }) === null);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
