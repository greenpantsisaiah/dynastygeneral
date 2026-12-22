/**
 * One rule for cutting a player who will score (Isaiah, 2026-12-07, issue #477).
 *
 * The Tuesday preview told 12 Man. "Add Mason Rudolph, drop Jalen McMillan"
 * with only "the lowest-value player on your bench" as the reason, while a
 * Europa line on the same page said "Keep Jalen McMillan". Both calls follow
 * one rule: a player projected to score goes only to fill an empty starting
 * spot (12 Man.: no healthy second QB); a value stash never costs him. The
 * cards did not say so, so they read as a contradiction.
 *
 * Fixture: the real 12 Man. roster (the pinned Dec 19 capture, OR39_PIN).
 * As on Dec 7: Penix Out (QB spot empty with Shough Out and Sanders on taxi),
 * McMillan healthy and projected 7.2 a week, Adam Randall gone from the
 * roster (the spot refilled, so the roster is full). Values are the brief's
 * scoring values in that preview (McMillan 6, Rudolph 10).
 *
 *   npx tsx --tsconfig tsconfig.json evals/drop-call-empty-spot.test.ts
 */
import { readFileSync } from "node:fs";
import { OR39_PIN } from "./fixtures/real-leagues/load";
import { waiverClaims, type ClaimHold, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
import { claimDrop } from "../src/lib/email/trade-desk/render";
import { dropCandidates } from "../src/lib/roster/roster-room";
import { projectedReader } from "../src/lib/players/recent-production";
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
  leagues: Array<{ league: { name: string; league_id: string }; rosters: Array<{ roster_id: number; owner_id: string | null; co_owners?: string[] | null; players: string[] | null; reserve?: string[] | null; taxi?: string[] | null }> }>;
};
const fx = JSON.parse(readFileSync(OR39_PIN.file, "utf8")) as Fixture;
const byName = (n: string) => Object.keys(fx.players).find((id) => fx.players[id].full_name === n)!;
const L = fx.leagues.find((l) => l.league.name.startsWith("12 Man"))!;
const me = L.rosters.find((r) => isRosterOwnedBy(r, fx.user.user_id))!;
const MCMILLAN = byName("Jalen McMillan");
const RANDALL = byName("Adam Randall");
const PENIX = byName("Michael Penix Jr.");
const HILL = byName("Justice Hill");
const LOVELAND = byName("Colston Loveland");
const RUDOLPH = byName("Mason Rudolph");
const FREIERMUTH = byName("Pat Freiermuth");
// The live roster keeps moving (Dec 7 to 15: McMillan dropped, Rudolph added; Dec 15 to 19: Rudolph dropped,
// Josh Cuevas added), so the case pins the roster as captured on Dec 15, by name, and resolves each name through
// the snapshot's players blob. A weekly refresh can no longer break the scenario; it still checks that every
// player is a known Sleeper player. Run below puts Rudolph back on waivers and McMillan back on the bench (Dec 7).
const DEC15_ROSTER = [
  "Michael Penix Jr.", "Jayden Daniels", "Jonathon Brooks", "Jayden Higgins", "Ollie Gordon II", "Tory Horton",
  "Colston Loveland", "Shedeur Sanders", "Jaylin Noel", "Tyler Shough", "Konata Mumpfield", "Elijah Sarratt",
  "Carnell Tate", "Malachi Fields", "Caleb Douglas", "Adam Randall", "Emmett Johnson", "Josh Cameron",
  "Saquon Barkley", "Mason Rudolph", "Justice Hill", "George Pickens", "Greg Dulcich", "Brenton Strange",
];
const rosterIds = DEC15_ROSTER.map(byName);
check("fixture: every player on the Dec 15 12 Man. roster, and McMillan, is a known player", rosterIds.every((id) => !!id && !!fx.players[id]) && !!fx.players[MCMILLAN], DEC15_ROSTER.filter((_, i) => !rosterIds[i]).join(", "));

// Reserve and taxi as captured on Dec 15 (ids), for the same reason the roster is pinned.
const reserve = ["12484", "12536"];
const taxi = ["12497", "12524", "13268"];
void me;
const starterReqs = { QB: 2, RB: 2, WR: 3, TE: 1 };

function run(opts: { withRandall: boolean; out: Set<string>; rudolphRostered?: boolean }) {
  const myIds = [...rosterIds.filter((id) => (opts.rudolphRostered || id !== RUDOLPH) && (opts.withRandall || id !== RANDALL)), MCMILLAN];
  const active = myIds.filter((id) => !reserve.includes(id) && !taxi.includes(id)).length;
  const fact = (id: string): WaiverPlayerFact | undefined => {
    const p = fx.players[id];
    if (!p) return undefined;
    const injury = opts.out.has(id) ? "Out" : id === MCMILLAN ? null : (p.injury_status ?? null);
    return { id, name: p.full_name ?? id, position: playerPosition(p), team: p.team ?? (id === RUDOLPH ? "PIT" : null), injury, status: "Active", depthOrder: p.depth_chart_order ?? null, yearsExp: p.years_exp ?? null, age: p.age ?? null };
  };
  const value: Record<string, number> = { [MCMILLAN]: 6, [RANDALL]: 5, [HILL]: 8, [RUDOLPH]: 10, [FREIERMUTH]: 12, [LOVELAND]: 40, [byName("Greg Dulcich")]: 7, [byName("Brenton Strange")]: 8 };
  const valueOf = (id: string) => value[id] ?? 25;
  // Sleeper projections, next 2 weeks: McMillan 7.2 a week, Randall (Out, rookie) nothing, everyone else plays.
  const w1 = new Map<string, number>(), w2 = new Map<string, number>();
  for (const id of myIds) { w1.set(id, 10); w2.set(id, 10); }
  w1.set(MCMILLAN, 7.2); w2.set(MCMILLAN, 7.2);
  w1.delete(RANDALL); w2.delete(RANDALL);
  const projectedOf = projectedReader([w1, w2]);
  const holds: ClaimHold[] = [];
  const claims = waiverClaims({
    leagueId: L.league.league_id, leagueName: "12 Man.", settings: { waiver_type: 2 },
    myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, startable: { QB: 2, RB: 2, WR: 3, TE: 1 },
    available: [...(opts.rudolphRostered ? [] : [fact(RUDOLPH)!]), { ...fact(FREIERMUTH)!, team: "PIT", injury: null }], facts: fact, valueOf, rosterSpots: active, projectedOf,
    onHold: (h) => holds.push(h),
  });
  return { claims, holds, myIds, fact, valueOf, projectedOf };
}

console.log("empty QB spot: cutting a player projected to score says why (12 Man., Dec 7)");
const qbHole = run({ withRandall: false, out: new Set([PENIX]) });
const qb = qbHole.claims.find((c) => c.position === "QB");
check("the claim fills the empty QB spot", qb?.add.id === RUDOLPH && qb.reasonKind === "empty_slot", qb?.reason);
check("McMillan is the drop (lowest value, roster full)", qb?.drop?.id === MCMILLAN, qb?.drop?.name);
check(
  "the card names his projection and the empty spot",
  !!qb && /Jalen McMillan \(6 value points\) is your lowest-value bench player in 12 Man\. He is projected for 7\.2 points a week over the next 2 weeks, but a QB spot in your lineup is empty, and an empty spot scores 0\./.test(claimDrop(qb)),
  qb ? claimDrop(qb) : "",
);
const coach = dropCandidates({ myPlayerIds: qbHole.myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, facts: qbHole.fact, valueOf: qbHole.valueOf, projectedOf: qbHole.projectedOf, addValue: 10 }).candidates;
check("Coach's drop list leads with the same player", coach[0]?.id === MCMILLAN, coach.slice(0, 3).map((c) => c.name).join());

console.log("a value stash never costs him, and the keep line cites the same number");
// Loveland (the TE1) Out with Strange / Dulcich covering: a Freiermuth add is a stash.
// Rudolph is rostered (as in the live snapshot), so the QB room is full and only the TE stash is on the table.
const stash = run({ withRandall: false, out: new Set([LOVELAND]), rudolphRostered: true });
const keep = stash.holds.find((h) => h.keep?.id === MCMILLAN);
check("no TE claim: the stash would cost a player projected to score", !stash.claims.some((c) => c.position === "TE"), stash.claims.map((c) => c.add.name).join());
check("the hold keeps McMillan with his projection", !!keep && /Keep Jalen McMillan, the would-be drop, projected for 7\.2 points a week( over the next 2 weeks)?\.$/.test(keep.line), keep?.line ?? stash.holds.map((h) => h.line).join(" | "));

console.log("close call is never a player who will score against one who will not");
const withRandall = run({ withRandall: true, out: new Set([PENIX]) });
const qb2 = withRandall.claims.find((c) => c.position === "QB");
check("Randall (Out, not projected) is the drop", qb2?.drop?.id === RANDALL, qb2?.drop?.name);
check("McMillan is not offered as the close call", !!qb2 && !/Close call: Jalen McMillan/.test(claimDrop(qb2)), qb2 ? claimDrop(qb2) : "");
check("a drop who will not score gets no 'empty spot' sentence", !!qb2 && !/an empty spot scores 0/.test(claimDrop(qb2)), qb2 ? claimDrop(qb2) : "");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
