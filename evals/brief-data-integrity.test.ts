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
import { waiverClaims, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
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
  const forcedOut = new Set<string>(L.league.name.startsWith("12 Man") ? [PENIX] : []);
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
    check("12 Man.: with Penix Out the QB claim names Sanders as on taxi", !!qb && qb.reason.includes("Shedeur Sanders (on taxi)"), qb?.reason ?? "no QB claim");
    check("12 Man.: Sanders is the real taxi id", taxi.includes(SANDERS));
  }
}

console.log("a preview built before the week is final says so (weekly-brief.ts)");

check("Monday preview (Week 12 results, send reads Week 13) carries the note", /shows Week 12 results\. The send recomputes every number from Week 13 final scores\./.test(previewWeekNote({ preview: true, resultsWeek: 12, nflWeek: 13, hasLeagues: true }) ?? ""));
check("Tuesday send: no note", previewWeekNote({ preview: false, resultsWeek: 12, nflWeek: 13, hasLeagues: true }) === null);
check("preview with the send's week: no note", previewWeekNote({ preview: true, resultsWeek: 13, nflWeek: 13, hasLeagues: true }) === null);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
