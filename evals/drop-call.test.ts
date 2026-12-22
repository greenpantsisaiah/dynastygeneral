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
 * Fixture: the real Europa roster (evals/fixtures/pinned, the 2026-11-26
 * capture pinned so weekly snapshot refreshes cannot move it). McMillan joined the roster after capture, so he is added here
 * as he was on Dec 3 (WR, TB, IR). Watson's weeks 9 to 11 are his real
 * league points; weeks 12 and 13 are 0 as on Dec 3. Values are the scoring
 * values Coach cited in that chat (0-100).
 *
 *   npx tsx --tsconfig tsconfig.json evals/drop-call.test.ts
 */
import { readFileSync } from "node:fs";
import { compareDrops, dropCandidates, dropRoleOf, recentScoredPhrase, wontScoreLine } from "../src/lib/roster/roster-room";
import { dropVoices } from "../src/lib/roster/drop-voices";
import { waiverClaims, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
import { claimAsk, claimDrop, claimTitle, holdAsk } from "../src/lib/email/trade-desk/render";
import { lostRole, noReturn, projectedReader, recentProductionReader } from "../src/lib/players/recent-production";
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
const fx = JSON.parse(readFileSync("evals/fixtures/pinned/izzydabomb-2026-11-26-rosters.json", "utf8")) as Fixture;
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
check("a starter with a bye and one quiet game has not lost his job (Warren, weeks 8-11: 21.3, bye, 9.1, 4.9)", !lostRole({ recent: { known: 4, scored: 2, avg: 8.8, perGame: 11.8, games: 3, lastWeek: 11, last: 4.9, quiet: 1 }, out: false, yearsExp: 3 }));
check("too few known weeks is not a fact", !lostRole({ recent: { known: 3, scored: 0, avg: 0, perGame: null, games: 0, lastWeek: 13, last: 0, quiet: 3 }, out: false, yearsExp: 5 }));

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
check("several known weeks: a count of weeks", recentScoredPhrase({ known: 4, scored: 1 }) === "scored in 1 of his last 4 weeks");
check("one known week is never \"of his last 1 weeks\"", recentScoredPhrase({ known: 1, scored: 1 }) === "scored in his 1 recent week on record" && recentScoredPhrase({ known: 1, scored: 0 }) === "did not score in his 1 recent week on record");
check("the brief's reason reads the same phrase", wontScoreLine({ recent: { known: 1, scored: 0 } }) === "healthy, did not score in his 1 recent week on record", wontScoreLine({ recent: { known: 1, scored: 0 } }));
check("the card names the analysts' split in one line", !!c?.dropVoices && /Moneyballer would cut Jalen McMillan instead of Deshaun Watson\./.test(claimDrop(c!)), c?.dropVoices?.summary);
check("title reads 'Add Anthony Richardson Sr., drop Deshaun Watson.'", !!c && claimTitle(c) === "Add Anthony Richardson Sr., drop Deshaun Watson.");
check("the Coach prefill is the brief's exact call, short enough for a phone", !!c && claimAsk(c) === "The brief says add Anthony Richardson Sr., drop Deshaun Watson in Europa. Is that the right drop?" && claimAsk(c).length < 120, c ? claimAsk(c) : "");
check("in the app the prefill never cites a brief the user may not have had (ad funnel audit 2026-12-04)", !!c && claimAsk(c, { from: "app" }) === "Add Anthony Richardson Sr., drop Deshaun Watson in Europa. Is that the right drop?", c ? claimAsk(c, { from: "app" }) : "");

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
const fergRecent = { known: 4, scored: 1, avg: 2.5, perGame: 10.1, games: 3, lastWeek: 13, last: 0, quiet: 4 };
check("Ferguson, projected to play, has not lost his job even with 1 scored week of 4", !lostRole({ recent: fergRecent, out: false, yearsExp: 4, projected: projectedOf(FERGUSON_ID) }));
check("Watson, IR with no projection: not 'lost his job' (projections never set that for a hurt player)", !lostRole({ recent: null, out: true, yearsExp: 9, projected: projectedOf(WATSON) }));
check("Watson, IR with no projection: a hurt veteran with nothing to return to soon", noReturn({ out: true, yearsExp: 9, projected: projectedOf(WATSON) }));
check("McMillan, IR but projected to return: not 'no return'", !noReturn({ out: true, yearsExp: 2, projected: projectedOf(MCMILLAN) }));
check("McMillan, IR but projected to return, has a role", !lostRole({ recent: null, out: true, yearsExp: 2, projected: projectedOf(MCMILLAN) }));
check("projections down (empty maps): unknown, never 'will not score'", projectedReader([new Map(), new Map()])(WATSON) === null);
const liveClaims = waiverClaims({
  leagueId: L.league.league_id, leagueName: "Europa", settings: { waiver_type: 2, waiver_day_of_week: 2 },
  myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, startable: { QB: 2, RB: 3, WR: 3, TE: 1 },
  available: [fact(RICHARDSON)!], facts: liveFacts, valueOf, rosterSpots: active, projectedOf,
});
const lc = liveClaims.find((x) => x.add.id === RICHARDSON);
check("live: the brief drops Watson", lc?.drop?.id === WATSON, lc?.drop?.name);
check("live: the card says he is not projected to play", !!lc && /Deshaun Watson is not projected to play the next 2 weeks, on IR: he will not score for you/.test(claimDrop(lc)), lc ? claimDrop(lc) : "");
const liveCand = dropCandidates({ myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs, facts: liveFacts, valueOf, projectedOf }).candidates;
check("live: Coach's call is Watson too", liveCand[0]?.id === WATSON, liveCand.map((x) => x.name).slice(0, 3).join());
check("live: Ferguson is never flagged as not scoring", !liveCand.find((x) => x.id === FERGUSON_ID)?.lost_role);

check("live: the Gambler line never says Watson 'still has a job'", !!lc?.dropVoices && !lc.dropVoices.voices.some((v) => /still have a job: Deshaun Watson/.test(v.line)), lc?.dropVoices?.voices.find((v) => v.voice === "gambler")?.line);
check("live: no analyst calls Watson (on IR) healthy", !!lc?.dropVoices && lc.dropVoices.voices.every((v) => !/Deshaun Watson \(healthy/.test(v.line)), lc?.dropVoices?.voices.map((v) => v.line).join(" | "));
check("live: no nested parentheses in the analysts' lines", !!lc?.dropVoices && lc.dropVoices.voices.every((v) => !/\([^()]*\(/.test(v.line)), lc?.dropVoices?.voices.map((v) => v.line).join(" | "));

console.log("real snapshot: projecting 0 never makes a stash, a hurt star or a valuable QB2 the drop (reviewer on #357)");
// Sleeper projects 0 for players who will not play soon for reasons that are
// not "no job": a rookie stash, a hurt starter out a few weeks, a backup QB.
// Only a healthy veteran may be flagged from projections, and only below the
// add's value. Rosters are the committed snapshot, unedited.
for (const name of ["The Final Countdown ", "Dynasty Disasters"]) {
  const lg = fx.leagues.find((l) => l.league.name === name)!;
  const mine = lg.rosters.find((x) => x.owner_id === fx.user.user_id)!;
  const ids = mine.players;
  const zero = projectedReader([new Map(ids.map((id) => [id, 0])), new Map(ids.map((id) => [id, 0]))]);
  const run = (addValue: number) => dropCandidates({ myPlayerIds: ids, reserveIds: mine.reserve ?? [], taxiIds: mine.taxi ?? [], starterReqs, facts: fact, valueOf: (id) => vals[id] ?? 50, projectedOf: zero, addValue }).candidates;
  // Add-value gate off (a huge add), so only the healthy-veteran guard is tested.
  const open_ = run(1000);
  const young = open_.filter((c) => (fx.players[c.id]?.years_exp ?? 0) < 2);
  check(`${name.trim()}: the bench has rookie or second-year players to test`, young.length > 0);
  const youngFlagged = open_.filter((c) => (fx.players[c.id]?.years_exp ?? 0) < 2 && (c.lost_role || c.no_return));
  check(`${name.trim()}: no rookie or second-year stash is flagged as will not score`, youngFlagged.length === 0, youngFlagged.map((c) => c.name).join());
  const cands = run(20);
  const valuable = cands.filter((c) => c.value >= 20 && (c.lost_role || c.no_return));
  check(`${name.trim()}: nobody worth more than the add is flagged`, valuable.length === 0, valuable.map((c) => c.name).join());
}
{
  const lg = fx.leagues.find((l) => l.league.name === "The Final Countdown ")!;
  const mine = lg.rosters.find((x) => x.owner_id === fx.user.user_id)!;
  const SIMPSON = "13275";
  check("Ty Simpson (rookie QB, Out) is on that bench", mine.players.includes(SIMPSON));
  const simpson = dropRoleOf({ injury: "Out", yearsExp: 0, projected: { of: 2, weeks: 0, perWeek: 0 }, recent: null });
  check("Ty Simpson, rookie and Out, projected 0: neither flag", !simpson.lost_role && !simpson.no_return);
}
{
  // A starter Out for 3 weeks (projected 0) worth more than the add stays; one
  // worth less than the add is cut. Same facts, the add's value decides.
  const STAR = "X1", CHEAP = "X2", BENCH = "X3";
  const facts = (id: string) => ({ X1: { id, name: "Star", position: "WR" as const, injury: "IR", yearsExp: 5 }, X2: { id, name: "Cheap", position: "WR" as const, injury: "IR", yearsExp: 6 }, X3: { id, name: "Bench", position: "WR" as const, injury: null, yearsExp: 3 } } as Record<string, { id: string; name: string; position: "WR"; injury: string | null; yearsExp: number }>)[id];
  const v: Record<string, number> = { X1: 60, X2: 8, X3: 12 };
  const proj = projectedReader([new Map([[BENCH, 6]]), new Map([[BENCH, 6]])]);
  const order = dropCandidates({ myPlayerIds: [STAR, CHEAP, BENCH], reserveIds: [], taxiIds: [], starterReqs: { WR: 0 }, facts, valueOf: (id) => v[id], projectedOf: proj, addValue: 20 }).candidates.map((c) => c.name);
  check("hurt star (value 60) out 3 weeks is never the drop for a value-20 add", order[0] !== "Star" && order[order.length - 1] === "Star", order.join());
  check("hurt veteran worth less than the add, not projected back, goes first", order[0] === "Cheap", order.join());
  const qb2 = dropRoleOf({ injury: null, yearsExp: 6, projected: { of: 2, weeks: 0, perWeek: 0 }, recent: null });
  check("a healthy backup QB projected 0 reads as no job...", qb2.lost_role);
  const qbOrder = dropCandidates({ myPlayerIds: ["Q2", BENCH], reserveIds: [], taxiIds: [], starterReqs: { QB: 0, WR: 0 }, facts: (id) => (id === "Q2" ? { id, name: "QB2", position: "QB" as const, injury: null, yearsExp: 6 } : facts(id)), valueOf: (id) => (id === "Q2" ? 35 : v[id]), projectedOf: proj, addValue: 20 }).candidates;
  check("...but a QB2 worth more than the add is never lifted to the front", qbOrder[0].name === "Bench" && !qbOrder.find((c) => c.name === "QB2")?.lost_role, qbOrder.map((c) => c.name).join());
}

console.log("live Dec 3, after the Watson drop: a value stash never costs a player projected to score");
{
  // Isaiah, Dec 3 (02:12): "I wanted to keep Jalen McMillan. He's finally about
  // to play." After he dropped Watson and added Richardson, the live engine said
  // "add Mac Jones, drop Jalen McMillan": a QB who would not start for him for a
  // WR Sleeper projects back this week. Roster: live Sleeper Europa, Dec 3.
  // Projections: live Sleeper weeks 14-15 for the six bench players the call
  // turns on (Sanders, McMillan, Okonkwo, Dowdle, Meyers, Ferguson); every
  // other rostered player is set to 10 a week (a starter's projection).
  // Values: the snapshot's FantasyCalc superflex scale (0-100).
  const roster = ["11565","11618","11631","12512","12517","12524","12530","13320","13424","2133","3163","5947","6794","6904","7021","8110","8150","8210","8228","9229","9488","9756"];
  const res = ["2133", "6904"], tx = ["12530", "13320", "13424"];
  const MAC = "7527";
  const v2: Record<string, number> = { "6904": 30, "2133": 15, "9488": 100, "6794": 57.1, "12517": 40.1, "3163": 35.9, "8150": 28.6, "12512": 27.1, "8228": 24, "11565": 20.3, "9756": 16.2, "11631": 16.2, "9229": 13.9, "8210": 13.1, "8110": 11.9, "7021": 11.9, "5947": 11.8, "12524": 8.5, "11618": 6.8, [MAC]: 14 };
  const w14 = new Map<string, number>(roster.map((id) => [id, 10])), w15 = new Map<string, number>(roster.map((id) => [id, 10]));
  const live: Record<string, [number, number]> = { "12524": [14, 14.18], "11618": [3.13, 3.18], "8210": [9.28, 9.63], "7021": [8.23, 7.78], "5947": [8.79, 8.89], "8110": [0, 8.31] };
  for (const [id, [a, b]] of Object.entries(live)) { w14.set(id, a); w15.set(id, b); }
  w14.delete("6904"); w15.delete("6904"); w14.delete("2133"); w15.delete("2133");
  const proj = projectedReader([w14, w15]);
  const f2 = (id: string): WaiverPlayerFact | undefined => {
    if (id === MAC) return { id, name: "Mac Jones", position: "QB", team: "SF", injury: null, status: "Active", depthOrder: 2, yearsExp: 5, age: 28 };
    const f = fact(id); if (!f) return f;
    if (id === "11618") return { ...f, injury: null }; // activated: projected back this week
    if (id === "6904") return { ...f, injury: "IR" };
    return f;
  };
  const sq = { QB: 2, RB: 2, WR: 2, TE: 1 } as const;
  const args = {
    leagueId: L.league.league_id, leagueName: "Europa", settings: { waiver_type: 2, waiver_day_of_week: 3 },
    myPlayerIds: roster, reserveIds: res, taxiIds: tx, starterReqs: sq, startable: { QB: 2, RB: 2, WR: 2, TE: 1 },
    available: [f2(MAC)!], facts: f2, valueOf: (id: string) => v2[id] ?? 0, rosterSpots: roster.length - res.length - tx.length,
  };
  const before = waiverClaims(args).find((x) => x.add.id === MAC);
  check("without projections (old behavior) the stash cuts McMillan, the miss Isaiah reported", before?.drop?.id === "11618", before?.drop?.name);
  const holds: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  const after = waiverClaims({ ...args, projectedOf: proj, onHold: (h) => holds.push(h) }).find((x) => x.add.id === MAC);
  check("with projections: no 'add Mac Jones, drop Jalen McMillan'", !after || after.drop?.id !== "11618", after ? `${after.add.name} / ${after.drop?.name}` : "no claim");
  check("every drop candidate is projected to score, so the stash is not made", !after, after ? `${after.add.name} / ${after.drop?.name}` : "");
  check("the brief says what it checked (OR16): no claim, keep McMillan", holds.length === 1 && holds[0].line === "No claim in Europa: Mac Jones (14 value points) has no Sleeper projection this week, so the engine has no number for him against your 2nd-best QB, J.J. McCarthy (10.0); he would not start for you. Keep Jalen McMillan, the would-be drop, projected for 3.2 points a week over the next 2 weeks.", holds[0]?.line);
  check("app hold prefill states the call without citing a brief", holds.length === 1 && holdAsk(holds[0], { from: "app" }).startsWith("No claim in Europa, keep Jalen McMillan.") && holdAsk(holds[0]).startsWith("The brief says no claim"), holds[0] ? holdAsk(holds[0], { from: "app" }) : "");
  // Two stashes withdrawn in one league print one line (live Dec 4: Europa showed Mac Jones and Pat Freiermuth as two cards).
  const FREI = "7600";
  const v4: Record<string, number> = { ...v2, [FREI]: 12 };
  const twoHolds: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  // Loveland Out, as on Dec 4, so the TE slot is a hurt starter covered by Ferguson.
  const f4 = (id: string): WaiverPlayerFact | undefined => {
    if (id === FREI) return { id, name: "Pat Freiermuth", position: "TE", team: "PIT", injury: null, status: "Active", depthOrder: 1, yearsExp: 5, age: 27 };
    const f = f2(id);
    return id === "12517" && f ? { ...f, injury: "Out" } : f;
  };
  waiverClaims({ ...args, available: [f4(MAC)!, f4(FREI)!], facts: f4, valueOf: (id: string) => v4[id] ?? 0, projectedOf: proj, onHold: (h) => twoHolds.push(h) });
  check("two withdrawn stashes in one league make one hold line", twoHolds.length === 1, twoHolds.map((h) => h.line).join(" | "));
  check("the line names both adds", /none of them would change your lineup this week, by the engine's expected points: Mac Jones \(QB\) no projection vs your J\.J\. McCarthy 10\.0; Pat Freiermuth \(TE\) no projection vs your Chig Okonkwo 9\.3\. /.test(twoHolds[0].line), twoHolds[0].line);
  // Live Dec 4: Loveland (Out) is projected 0, so both holds share the
  // young-stash reason; the merged line speaks of both adds, never "him".
  const noLov = (m: Map<string, number>) => new Map([...m].filter(([id]) => id !== "12517"));
  const projLov = projectedReader([noLov(w14), noLov(w15)]);
  const lovHolds: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  waiverClaims({ ...args, available: [f4(MAC)!, f4(FREI)!], facts: f4, valueOf: (id: string) => v4[id] ?? 0, projectedOf: projLov, onHold: (h) => lovHolds.push(h) });
  check("Loveland projected 0: one merged line", lovHolds.length === 1 && lovHolds[0].alsoAdds?.length === 1, lovHolds.map((h) => h.line).join(" | "));
  // #818: a hold that names its would-be drop gives his reason alone, never a bench scan beside him.
  check("the merged line gives one answer: the would-be drop and his reason", !/should go for/.test(lovHolds[0]?.line ?? "should go for") && /Keep Jalen McMillan, the would-be drop, projected for 3\.2 points a week/.test(lovHolds[0]?.line ?? ""), lovHolds[0]?.line);
  // Loveland the cheapest player on the bench: he is the would-be drop, and the line says why he stays.
  const lovKeep: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  waiverClaims({ ...args, available: [f4(MAC)!, f4(FREI)!], facts: f4, valueOf: (id: string) => ({ ...v4, "12517": 1 })[id] ?? 0, projectedOf: projLov, onHold: (h) => lovKeep.push(h) });
  check("a young stash as the would-be drop: 'a young stash to hold'", lovKeep.some((h) => /Keep Colston Loveland, the would-be drop, a young stash to hold\.$/.test(h.line) && !/should go for/.test(h.line)), lovKeep.map((h) => h.line).join(" | "));
  // A veteran without a job worth more than both adds: "worth more than either of them".
  const projDow = projectedReader([new Map([...w14].filter(([id]) => id !== "7021")), new Map([...w15].filter(([id]) => id !== "7021"))]);
  const dowHolds: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  waiverClaims({ ...args, available: [f4(MAC)!, f4(FREI)!], facts: f4, valueOf: (id: string) => ({ ...v4, "7021": 20 })[id] ?? 0, projectedOf: projDow, onHold: (h) => dowHolds.push(h) });
  check("worth-more case: one merged line", dowHolds.length === 1 && dowHolds[0].alsoAdds?.length === 1, dowHolds.map((h) => h.line).join(" | "));
  check("the merged line never says 'him' and gives one answer", !/\bhim\b/.test(dowHolds[0]?.line.replace(/no number for him/g, "") ?? "him") && !/should go for/.test(dowHolds[0]?.line ?? ""), dowHolds[0]?.line);
  const oneLov: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  waiverClaims({ ...args, available: [f4(MAC)!], facts: f4, valueOf: (id: string) => v4[id] ?? 0, projectedOf: projLov, onHold: (h) => oneLov.push(h) });
  check("a single hold names its would-be drop once", (oneLov[0]?.line.match(/the would-be drop/g) ?? []).length === 1 && !/should go for/.test(oneLov[0]?.line ?? ""), oneLov[0]?.line);
  // A merged line must be true for every add: the keep is the lowest-value player
  // in each position's pool, so when Chig Okonkwo (the healthy TE) is the cheapest
  // TE option the two holds disagree on who stays, and each prints its own line.
  const diffHolds: import("../src/lib/email/trade-desk/waivers").ClaimHold[] = [];
  const v5: Record<string, number> = { ...v4, "8210": 5 };
  waiverClaims({ ...args, available: [f4(MAC)!, f4(FREI)!], facts: f4, valueOf: (id: string) => v5[id] ?? 0, projectedOf: proj, onHold: (h) => diffHolds.push(h) });
  check("holds that keep different players print one line each", diffHolds.length === 2 && diffHolds.every((h) => !h.alsoAdds), diffHolds.map((h) => h.line).join(" | "));
  check("each separate line names only its own add", diffHolds.some((h) => /^No claim in Europa: Mac Jones \(14 value points\) has no Sleeper projection this week, so the engine has no number for him against your 2nd-best QB/.test(h.line)) && diffHolds.some((h) => /^No claim in Europa: Pat Freiermuth \(12 value points\) has no Sleeper projection this week, so the engine has no number for him against your best TE/.test(h.line)), diffHolds.map((h) => h.line).join(" | "));
  // Same roster, but Shedeur Sanders is CLE's QB3 again (projected 0): he goes, McMillan stays.
  // Same roster, but Rico Dowdle (a healthy veteran) is projected for nothing: he goes, McMillan stays.
  const DOWDLE = "7021";
  const dowdleOff = projectedReader([new Map([...w14].filter(([id]) => id !== DOWDLE)), new Map([...w15].filter(([id]) => id !== DOWDLE))]);
  const v3: Record<string, number> = { ...v2, [DOWDLE]: 9 };
  const withDowdle = waiverClaims({ ...args, valueOf: (id: string) => v3[id] ?? 0, projectedOf: dowdleOff }).find((x) => x.add.id === MAC);
  check("a veteran projected for nothing goes before McMillan", withDowdle?.drop?.id === DOWDLE, withDowdle?.drop?.name);
  check("the card says why in plain words", !!withDowdle && /Rico Dowdle is not projected to play the next 2 weeks: he will not score for you/.test(claimDrop(withDowdle)), withDowdle ? claimDrop(withDowdle) : "");
  const coach = dropCandidates({ myPlayerIds: roster, reserveIds: res, taxiIds: tx, starterReqs: sq, facts: f2, valueOf: (id) => v3[id] ?? 0, projectedOf: dowdleOff, addValue: 14 }).candidates;
  check("Coach's list matches: Dowdle first, McMillan after", coach[0]?.id === DOWDLE && coach.findIndex((c) => c.id === "11618") > 0, coach.map((c) => c.name).slice(0, 3).join());
  // A second-year stash (Shedeur Sanders) projected for nothing is never the stash drop (design-qa on #358).
  const sandersOff = projectedReader([new Map([...w14].filter(([id]) => id !== "12524")), new Map([...w15].filter(([id]) => id !== "12524"))]);
  const stashHolds: typeof holds = [];
  const withStash = waiverClaims({ ...args, projectedOf: sandersOff, onHold: (h) => stashHolds.push(h) }).find((x) => x.add.id === MAC);
  check("a second-year QB projected 0 is not cut for a stash; the claim is withdrawn", !withStash && stashHolds.length === 1, withStash ? withStash.drop?.name : "");
  check("the hold names the would-be drop's own reason, not a bench scan", !/everyone on your bench is projected|should go for/.test(stashHolds[0]?.line ?? "x should go for") && /, the would-be drop, /.test(stashHolds[0]?.line ?? ""), stashHolds[0]?.line);
  check("Coach never flags Ferguson (projected week 15)", !coach.find((c) => c.id === "8110")?.lost_role && !coach.find((c) => c.id === "8110")?.no_return);
}

console.log("Coach replies never show field names (reply-hygiene.ts)");
const leak = "His value is low, and `taxi_advisable` flags him as active-roster caliber. drop_voices agree.";
const sc = scrubFieldNames(leak, contextKeys({ me: { drop_voices: {}, players: [{ taxi_advisable: true }] } }));
check("field names are rewritten into plain words", !/taxi_advisable|drop_voices|`/.test(sc.text), sc.text);
check("each leak is reported for the incident log", sc.leaked.sort().join() === "drop_voices,taxi_advisable");
check("plain prose is untouched", scrubFieldNames("Drop Watson, add Richardson.", new Set(["drop_voices"])).text === "Drop Watson, add Richardson.");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
