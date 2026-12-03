/**
 * One drop call for the brief, /home and Coach (Isaiah, 2026-12-03, Europa).
 *
 * The brief said "add Anthony Richardson Sr., drop Jalen McMillan (the
 * lowest-value player on your bench, IR)". McMillan was about to come back
 * from IR to a real role; Deshaun Watson sat healthy with no points in his
 * recent games. Coach's first reply hedged, its second flipped to Watson.
 * Root cause: the drop was ranked by trade value alone. The fix is one drop
 * order (`compareDrops`, roster-room.ts) read by `waiverClaims` (the brief
 * and /home) and by `dropCandidates` + `dropVoices` (Coach).
 *
 * Fixture: the real Europa roster (evals/fixtures/real-leagues, captured
 * week 12). McMillan joined the roster after capture, so he is added here
 * as he was on Dec 3 (WR, TB, IR). Watson's weeks 9 to 11 are his real
 * league points; weeks 12 and 13 are 0 as on Dec 3. Values are the scoring
 * values Coach cited in that chat (0-100).
 *
 *   npx tsx --tsconfig tsconfig.json evals/drop-call.test.ts
 */
import { readFileSync } from "node:fs";
import { compareDrops, dropCandidates } from "../src/lib/roster/roster-room";
import { dropVoices } from "../src/lib/roster/drop-voices";
import { waiverClaims, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
import { claimAsk, claimDrop, claimTitle } from "../src/lib/email/trade-desk/render";
import { lostRole, projectedReader, recentProductionReader } from "../src/lib/players/recent-production";
import { scrubFieldNames, contextKeys } from "../src/lib/coach/reply-hygiene";
import { playerPosition } from "../src/lib/strategy/archetypes/schema";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

type Row = { roster_id: number; players_points?: Record<string, number> };
type Fixture = {
  user: { user_id: string };
  players: Record<string, SleeperPlayer>;
  leagues: Array<{ league: { name: string; league_id: string }; rosters: Array<{ roster_id: number; owner_id: string; players: string[]; reserve?: string[] | null; taxi?: string[] | null }>; matchups: Record<string, Row[]> }>;
};
const fx = JSON.parse(readFileSync("evals/fixtures/real-leagues/izzydabomb.json", "utf8")) as Fixture;
const L = fx.leagues.find((l) => l.league.name === "Europa")!;
const me = L.rosters.find((x) => x.owner_id === fx.user.user_id)!;
const FERGUSON_ID = "8110";
const WATSON = "4017", MCMILLAN = "11618", RICHARDSON = "9229", HURTS = "6904", GOFF = "3163", MCCARTHY = "11565";
const myIds = [...me.players, MCMILLAN];
const reserve = me.reserve ?? [];
const taxi = me.taxi ?? [];

// Weeks 9-11 real; 12 and 13 as on Dec 3 (Watson 0, McMillan on IR).
const matchups: Record<number, Row[]> = {};
for (const w of [9, 10, 11]) matchups[w] = L.matchups[String(w)];
for (const w of [12, 13]) matchups[w] = [{ roster_id: me.roster_id, players_points: { [WATSON]: 0, [GOFF]: 18, [MCCARTHY]: 15 } }];
const recentOf = recentProductionReader({ matchupsByWeek: matchups, throughWeek: 13 });

const vals: Record<string, number> = { [WATSON]: 12.7, [MCMILLAN]: 5.5, [RICHARDSON]: 18.1, [HURTS]: 30, [GOFF]: 25, [MCCARTHY]: 22 };
const valueOf = (id: string) => vals[id] ?? 50;
const fact = (id: string): WaiverPlayerFact | undefined => {
  const p = fx.players[id];
  if (!p) return undefined;
  return { id, name: p.full_name ?? id, position: playerPosition(p), team: p.team ?? null, injury: p.injury_status ?? null, status: (p as { status?: string }).status ?? null, depthOrder: p.depth_chart_order ?? null, yearsExp: p.years_exp ?? null, age: p.age ?? null };
};
const starterReqs = { QB: 2, RB: 3, WR: 3, TE: 1 } as const;

console.log("lost role (recent-production.ts)");
const w = recentOf(WATSON);
check("Watson: healthy veteran, scored in 1 of his last 4 games -> lost his job", lostRole({ recent: w, out: false, yearsExp: fx.players[WATSON].years_exp }), JSON.stringify(w));
check("an injured player is never 'lost his job' (he has a role to return to)", !lostRole({ recent: w, out: true, yearsExp: 8 }));
check("a rookie or sophomore waiting for a job is not 'lost his job'", !lostRole({ recent: w, out: false, yearsExp: 1 }));
check("a starter with a bye and one quiet game has not lost his job (Warren, weeks 8-11: 21.3, bye, 9.1, 4.9)", !lostRole({ recent: { known: 4, scored: 2, avg: 8.8, perGame: 11.8, lastWeek: 11, last: 4.9, quiet: 1 }, out: false, yearsExp: 3 }));
check("too few known weeks is not a fact", !lostRole({ recent: { known: 3, scored: 0, avg: 0, perGame: null, lastWeek: 13, last: 0, quiet: 3 }, out: false, yearsExp: 5 }));

console.log("the drop order (compareDrops)");
check("a lost job goes before a cheaper player with a role", compareDrops({ id: "w", value: 12.7, lost_role: true }, { id: "m", value: 5.5, lost_role: false }) < 0);
check("otherwise the least value goes first", compareDrops({ id: "a", value: 3, lost_role: false }, { id: "b", value: 9, lost_role: false }) < 0);

console.log("the brief's 'Worth claiming' card (waiverClaims)");
const active = myIds.filter((id) => !reserve.includes(id) && !taxi.includes(id)).length;
const claims = waiverClaims({
  leagueId: L.league.league_id, leagueName: "Europa", settings: { waiver_type: 2, waiver_day_of_week: 2 },
  myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, startable: { QB: 2, RB: 3, WR: 3, TE: 1 },
  available: [fact(RICHARDSON)!], facts: fact, valueOf, rosterSpots: active, recentOf,
});
const c = claims.find((x) => x.add.id === RICHARDSON);
check("the claim adds Richardson", !!c);
check("the brief drops Watson, not McMillan", c?.drop?.id === WATSON, c?.drop?.name);
check("the card says why in plain words", !!c && /Deshaun Watson is healthy, scored in 1 of his last 4 weeks: he has lost his job/.test(claimDrop(c)), c ? claimDrop(c) : "");
check("the card names the analysts' split in one line", !!c?.dropVoices && /Moneyballer would cut Jalen McMillan instead of Deshaun Watson\./.test(claimDrop(c!)), c?.dropVoices?.summary);
check("title reads 'Add Anthony Richardson Sr., drop Deshaun Watson.'", !!c && claimTitle(c) === "Add Anthony Richardson Sr., drop Deshaun Watson.");
check("the Coach prefill is the brief's exact call, short enough for a phone", !!c && claimAsk(c) === "The brief says add Anthony Richardson Sr., drop Deshaun Watson in Europa. Is that the right drop?" && claimAsk(c).length < 120, c ? claimAsk(c) : "");

console.log("Coach's drop list and analysts (dropCandidates + dropVoices)");
const { candidates } = dropCandidates({ myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, facts: fact, valueOf, recentOf });
const dv = dropVoices(candidates.map((x) => ({ ...x, age: fx.players[x.id]?.age ?? null, injury: fx.players[x.id]?.injury_status ?? null })), 1)!;
check("Coach's call is the brief's call (Watson)", dv.call[0]?.id === c?.drop?.id, dv.call.map((d) => d.name).join());
check("Coach's analysts print the same summary as the card", dv.summary === c?.dropVoices?.summary, dv.summary);
check("Strategist and Gambler cut Watson; the Moneyballer dissents on value", dv.voices.filter((v) => v.drops[0].id === WATSON).map((v) => v.voice).sort().join() === "gambler,strategist");
check("no analyst line carries an em dash", !dv.voices.some((v) => v.line.includes("—")));

console.log("real Europa snapshot, no edits: an Out starter with a role is never cut first");
// design-qa 2026-12-03: the Gambler ranked Out-this-week first, so the card read
// "Gambler would cut Jake Ferguson instead of Kayshon Boutte". Ferguson (TE, Out
// this week) has a job to return to; Boutte is a healthy bench WR.
const FERGUSON = FERGUSON_ID, BOUTTE = "9504";
const realRecent = recentProductionReader({ matchupsByWeek: Object.fromEntries([9, 10, 11].map((w) => [w, L.matchups[String(w)]])), throughWeek: 11 });
const realVals: Record<string, number> = { ...vals, [FERGUSON]: 28, [BOUTTE]: 9 };
const real = dropCandidates({ myPlayerIds: me.players, reserveIds: reserve, taxiIds: taxi, starterReqs: { QB: 2, RB: 2, WR: 2, TE: 0 }, facts: fact, valueOf: (id) => realVals[id] ?? 50, recentOf: realRecent });
const realDv = dropVoices(real.candidates.map((x) => ({ ...x, age: fx.players[x.id]?.age ?? null, injury: fx.players[x.id]?.injury_status ?? null })), 1)!;
const rank = (ids: { id: string }[], id: string) => ids.findIndex((d) => d.id === id);
check("both are on the lineup-safe list", rank(real.candidates, FERGUSON) >= 0 && rank(real.candidates, BOUTTE) >= 0, real.candidates.map((x) => x.name).join());
check("Ferguson is flagged out this week", real.candidates.find((x) => x.id === FERGUSON)?.out === true);
check("no analyst cuts Ferguson ahead of Boutte", realDv.voices.every((v) => v.drops[0].id !== FERGUSON), realDv.voices.map((v) => `${v.voice}:${v.drops[0].name}`).join());
check("the card never reads 'would cut Jake Ferguson instead of Kayshon Boutte'", !/cut Jake Ferguson instead/.test(realDv.summary), realDv.summary);

console.log("live Dec 3 facts: Sleeper projections decide who will not score");
// Live Sleeper, Dec 3: Watson IR (ACL surgery), no projection weeks 13-14;
// McMillan IR (PCL sprain), projected 7.2 a week; Ferguson Questionable,
// DAL TE1, projected 7.7. Live Coach told Isaiah to cut Ferguson because the
// weeks he missed hurt read as "no job" from points alone.
const proj13 = new Map<string, number>(), proj14 = new Map<string, number>();
for (const id of myIds) { proj13.set(id, 10); proj14.set(id, 10); }
proj13.delete(WATSON); proj14.delete(WATSON);
proj13.set(MCMILLAN, 7.23); proj14.set(MCMILLAN, 7.21);
proj13.set(FERGUSON_ID, 7.71); proj14.set(FERGUSON_ID, 0);
const projectedOf = projectedReader([proj13, proj14]);
const liveFacts = (id: string) => { const f = fact(id); if (!f) return f; if (id === WATSON) return { ...f, injury: "IR" }; if (id === FERGUSON_ID) return { ...f, injury: "Questionable" }; return f; };
const fergRecent = { known: 4, scored: 1, avg: 2.5, perGame: 10.1, lastWeek: 13, last: 0, quiet: 4 };
check("Ferguson, projected to play, has not lost his job even with 1 scored week of 4", !lostRole({ recent: fergRecent, out: false, yearsExp: 4, projected: projectedOf(FERGUSON_ID) }));
check("Watson, IR with no projection, will not score", lostRole({ recent: null, out: true, yearsExp: 9, projected: projectedOf(WATSON) }));
check("McMillan, IR but projected to return, has a role", !lostRole({ recent: null, out: true, yearsExp: 2, projected: projectedOf(MCMILLAN) }));
check("projections down (empty maps): unknown, never 'will not score'", projectedReader([new Map(), new Map()])(WATSON) === null);
const liveClaims = waiverClaims({
  leagueId: L.league.league_id, leagueName: "Europa", settings: { waiver_type: 2, waiver_day_of_week: 2 },
  myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, startable: { QB: 2, RB: 3, WR: 3, TE: 1 },
  available: [fact(RICHARDSON)!], facts: liveFacts, valueOf, rosterSpots: active, projectedOf,
});
const lc = liveClaims.find((x) => x.add.id === RICHARDSON);
check("live: the brief drops Watson", lc?.drop?.id === WATSON, lc?.drop?.name);
check("live: the card says he is not projected to play", !!lc && /Deshaun Watson is not projected to play the next 2 weeks \(IR\): he will not score for you/.test(claimDrop(lc)), lc ? claimDrop(lc) : "");
const liveCand = dropCandidates({ myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, facts: liveFacts, valueOf, projectedOf }).candidates;
check("live: Coach's call is Watson too", liveCand[0]?.id === WATSON, liveCand.map((x) => x.name).slice(0, 3).join());
check("live: Ferguson is never flagged as not scoring", !liveCand.find((x) => x.id === FERGUSON_ID)?.lost_role);

console.log("Coach replies never show field names (reply-hygiene.ts)");
const leak = "His value is low, and `taxi_advisable` flags him as active-roster caliber. drop_voices agree.";
const sc = scrubFieldNames(leak, contextKeys({ me: { drop_voices: {}, players: [{ taxi_advisable: true }] } }));
check("field names are rewritten into plain words", !/taxi_advisable|drop_voices|`/.test(sc.text), sc.text);
check("each leak is reported for the incident log", sc.leaked.sort().join() === "drop_voices,taxi_advisable");
check("plain prose is untouched", scrubFieldNames("Drop Watson, add Richardson.", new Set(["drop_voices"])).text === "Drop Watson, add Richardson.");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
