/**
 * Roster room + drop candidates (src/lib/roster/roster-room.ts).
 *
 * Bug (Isaiah, 2026-12-01, 12 Man.): the brief said "add Dulcich, drop
 * McMillan" while he was already 1 over the roster limit, so the add
 * needed TWO drops; Coach, asked the same question, re-derived the drop
 * and named a different pair. One count, one candidate list, read by the
 * brief and by Coach. Real-league fixture: the 2026-11-26 roster pinned in
 * evals/fixtures/pinned (the live snapshot moves every week).
 *
 *   npx tsx --tsconfig tsconfig.json evals/roster-room.test.ts
 */
import { readFileSync } from "node:fs";
import { activeRosterSpots, dropCandidates, rosterRoom } from "../src/lib/roster/roster-room";
import { dropVoices } from "../src/lib/roster/drop-voices";
import { playerPosition } from "../src/lib/strategy/archetypes/schema";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

console.log("roster room arithmetic");
check("full roster: one add needs one drop", rosterRoom({ myPlayerIds: ["a", "b"], reserveIds: [], taxiIds: [], spots: 2 }).drops_for_one_add === 1);
const over = rosterRoom({ myPlayerIds: ["a", "b", "c"], reserveIds: [], taxiIds: [], spots: 2 });
check("1 over: one add needs two drops", over.over_by === 1 && over.drops_for_one_add === 2, JSON.stringify(over));
const open = rosterRoom({ myPlayerIds: ["a"], reserveIds: [], taxiIds: [], spots: 2 });
check("open spot: no drop", open.open === 1 && open.drops_for_one_add === 0);
check("IR and taxi never hold an active spot", rosterRoom({ myPlayerIds: ["a", "b", "c", "d"], reserveIds: ["c"], taxiIds: ["d"], spots: 2 }).drops_for_one_add === 1);
check("unknown limit assumes full", rosterRoom({ myPlayerIds: ["a"], reserveIds: [], taxiIds: [], spots: null }).drops_for_one_add === 1);
check("IR / TAXI entries in roster_positions are not active spots", activeRosterSpots(["QB", "BN", "IR", "TAXI"]) === 2 && activeRosterSpots(undefined) === null);

console.log("12 Man. (real league, izzydabomb)");
type Fixture = { user: { user_id: string }; players: Record<string, SleeperPlayer>; leagues: Array<{ league: { name: string; roster_positions: string[] }; rosters: Array<{ owner_id: string; players: string[]; reserve?: string[] | null; taxi?: string[] | null }> }> };
const fx = JSON.parse(readFileSync("evals/fixtures/pinned/izzydabomb-2026-11-26-rosters.json", "utf8")) as Fixture;
const L = fx.leagues.find((l) => l.league.name === "12 Man.")!;
const r = L.rosters.find((x) => x.owner_id === fx.user.user_id)!;
const spots = activeRosterSpots(L.league.roster_positions);
const base = rosterRoom({ myPlayerIds: r.players, reserveIds: r.reserve ?? [], taxiIds: r.taxi ?? [], spots });
check("fixture roster sits exactly at the 19-spot limit", spots === 19 && base.active === 19 && base.drops_for_one_add === 1, JSON.stringify(base));
// Isaiah's live state on Dec 1: one more active player than the fixture (1 over).
const live = rosterRoom({ myPlayerIds: [...r.players, "extra"], reserveIds: r.reserve ?? [], taxiIds: r.taxi ?? [], spots });
check("1 over the limit: adding Dulcich needs two drops", live.over_by === 1 && live.drops_for_one_add === 2);
const facts = (id: string) => {
  const p = fx.players[id];
  return p ? { id, name: p.full_name ?? id, position: playerPosition(p), injury: p.injury_status ?? null } : undefined;
};
// Value order from the Coach transcript (scoring values, 0-100): McMillan 5.46, Hill 9.09, Rudolph 10.01, Sutton 10.46.
const vals: Record<string, number> = { "11618": 5.46, "5995": 9.09, "4972": 10.01, "5045": 10.46 };
const { candidates, needed } = dropCandidates({
  myPlayerIds: r.players, reserveIds: r.reserve ?? [], taxiIds: r.taxi ?? [],
  starterReqs: { QB: 2, RB: 2, WR: 2, TE: 1 },
  facts, valueOf: (id) => vals[id] ?? 50,
});
const names = candidates.map((c) => c.name);
check("cheapest first: McMillan, Hill, Rudolph, Sutton", names.slice(0, 4).join() === "Jalen McMillan,Justice Hill,Mason Rudolph,Courtland Sutton", names.slice(0, 4).join());
check("McMillan is flagged out this week (IR status, not in a reserve slot)", candidates[0]?.out === true);
check("reserve and taxi players are never candidates", !candidates.some((c) => (r.reserve ?? []).includes(c.id) || (r.taxi ?? []).includes(c.id)));
check("lineup starters are never candidates", !candidates.some((c) => needed.includes(c.id)));

console.log("the three analysts on the 12 Man. drop (drop-voices.ts)");
const withAge = candidates.slice(0, 4).map((c) => ({ ...c, age: fx.players[c.id]?.age ?? null, injury: fx.players[c.id]?.injury_status ?? null }));
const dv = dropVoices(withAge, 2)!;
console.log("    " + dv.voices.map((v) => `${v.voice}: ${v.line}`).join("\n    ") + "\n    summary: " + dv.summary);
check("two drops when one add needs two", dv.count === 2 && dv.voices.every((v) => v.drops.length === 2));
check("the call is the Moneyballer's cheapest-first pair (same as the brief)", dv.call.map((d) => d.name).join() === "Jalen McMillan,Justice Hill");
check("every analyst picks only from the lineup-safe list", dv.voices.every((v) => v.drops.every((d) => withAge.some((c) => c.id === d.id))));
check("Gambler never ranks a one-week Out tag first (no lost job here: value order)", dv.voices.find((v) => v.voice === "gambler")!.drops[0].name === "Jalen McMillan");
check("summary is one line naming the dissent, or 'All three analysts agree.'", dv.agree ? dv.summary === "All three analysts agree." : /would cut .+ instead of /.test(dv.summary));
check("no em dash in any analyst line", ![dv.summary, ...dv.voices.map((v) => v.line)].some((l) => l.includes("\u2014")));
const same = dropVoices([{ id: "a", name: "A", position: "WR", value: 1, out: true, lost_role: false, recent: null, age: 30 }, { id: "b", name: "B", position: "WR", value: 50, out: false, lost_role: false, recent: null, age: 24 }], 1)!;
check("consensus collapses to one line", same.agree && same.summary === "All three analysts agree.");
check("no drop needed: no analyst read", dropVoices(withAge, 0) === null);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
