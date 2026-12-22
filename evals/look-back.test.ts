import { callChips, callsHeadline, GRADE, lookBackResult, subOf } from "@/lib/email/trade-desk/render";
/**
 * The weekly brief's look-back (Isaiah, 2026-12-01: "some reflection on the
 * last week"): lineups in hindsight and last week's trade calls, checked.
 * Unit checks on the lineup solver, then the live build path on the
 * committed real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json evals/look-back.test.ts
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { bestLineup, callReceipt, checkedTradeCall, gradeGameDayCalls, lineupLookBack, scoresFinal, tradeItemPlayerId } from "../src/lib/email/trade-desk/look-back";
import { shrinkPpg } from "../src/lib/email/game-day/lineup";
import { topClaims, waiverClaims, waiverRuns, type WaiverClaim } from "../src/lib/email/trade-desk/waivers";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("lineup solver");
  const P = (id: string, pts: number, pos: string[]) => ({ id, pts, pos });
  check("a -1 defense still starts over an empty slot", bestLineup(["DEF"], [P("d", -1, ["DEF"])]).ids.join() === "d");
  check("an ineligible player never fills a slot", bestLineup(["TE"], [P("w", 30, ["WR"])]).ids.length === 0);
  const flex = bestLineup(["RB", "WR", "FLEX"], [P("r1", 10, ["RB"]), P("r2", 9, ["RB"]), P("w1", 4, ["WR"]), P("w2", 3, ["WR"])]);
  check("FLEX takes the best leftover RB/WR/TE", flex.total === 23 && flex.ids.includes("r2"), String(flex.total));
  const sf = bestLineup(["QB", "SUPER_FLEX"], [P("q1", 20, ["QB"]), P("q2", 15, ["QB"]), P("w", 14, ["WR"])]);
  check("SUPER_FLEX starts a second QB", sf.total === 35, String(sf.total));
  const swap = bestLineup(["WR", "TE"], [P("a", 12, ["WR", "TE"]), P("b", 11, ["WR"]), P("c", 2, ["TE"])]);
  check("a two-position player goes where the total is highest", swap.total === 23, String(swap.total));
  check("trade item id yields the player id", tradeItemPlayerId("trade:2026w12:123:4866") === "4866" && tradeItemPlayerId("league_call:x") === null);

  console.log("best ball and missing data");
  const row = { roster_id: 1, matchup_id: 1, points: 10, starters: ["a"], players: ["a", "b"], players_points: { a: 10, b: 20 } };
  const players = new Map([["a", { position: "WR" }], ["b", { position: "WR" }]]) as never;
  const base = { rosterPositions: ["WR", "BN"], rows: [row as never, { roster_id: 2, matchup_id: 1, points: 15 } as never], myRosterId: 1, players, nameOf: (id: string) => id.toUpperCase() };
  check("best ball is skipped", lineupLookBack({ ...base, bestBall: true }) === null);
  const lb = lineupLookBack({ ...base, bestBall: false })!;
  check("bench scorer over the starter: 10 pts left, flips a 10-15 loss", lb.left === 10 && lb.won === false && lb.flipped === true);
  check("swap names both players", lb.swaps.length === 1 && lb.swaps[0].sat.name === "B" && lb.swaps[0].started?.name === "A");
  check("no players_points, no read", lineupLookBack({ ...base, rows: [{ ...row, players_points: null } as never], bestBall: false }) === null);
  const item = { id: "trade:2026w11:L1:b", league_id: "L1", manager: "Buyer", week: 11 } as never;
  const kept = callReceipt({ item, leagueName: "Lg", myPlayerIds: ["a", "b"], myRow: row as never, nameOf: (id) => id.toUpperCase() })!;
  check("kept call carries his points and bench status", kept.outcome === "kept" && kept.points === 20 && kept.started === false);
  const gone = callReceipt({ item, leagueName: "Lg", myPlayerIds: ["a"], myRow: row as never, nameOf: (id) => id })!;
  check("traded or dropped: gone, no points", gone.outcome === "gone" && gone.points === null && gone.started === null);

  console.log("averages skip bye weeks");
  const hist = [
    { roster_id: 1, players: ["a", "b"], players_points: { a: 8, b: 0 } },
    { roster_id: 1, players: ["a", "b"], players_points: { a: 12, b: 6 } },
  ] as never;
  const lbAvg = lineupLookBack({ ...base, bestBall: false, history: hist } as never)!;
  check("a 0-point week is a bye, not a zero", lbAvg.swaps[0]?.satAvg === 6 && lbAvg.swaps[0]?.startedAvg === 10, JSON.stringify(lbAvg.swaps[0]));

  console.log("game-day calls, graded (#316 rules)");
  const gdRow = { roster_id: 1, matchup_id: 1, points: 30, starters: ["s1", "b2"], players: ["s1", "s2", "b1", "b2"], players_points: { s1: 10, s2: 3, b1: 14, b2: 9 } } as never;
  const it = (kind: string, item: Record<string, unknown>) => ({ item_id: `gd:2026:13:L1:${kind}`, kind, item: { league_id: "L1", week: 13, ...item } });
  const rows = [
    it("lineup_verdict", { status: "swaps", starters: [{ id: "s1" }, { id: "s2" }, { id: "k1" }] }),
    it("lineup_swap", { bench: { id: "b1", name: "Bench One" }, starter: { id: "s1", name: "Start One" } }),
    it("lineup_swap", { bench: { id: "b2", name: "Bench Two" }, starter: { id: "s2", name: "Start Two" } }),
    it("lineup_swap", { bench: { id: "k1", name: "Kicker" }, starter: { id: "k0", name: "Old Kicker" } }),
    it("lineup_fallback", { replacement: { id: "x", name: "Henry" }, starter: { id: "y", name: "Hall" }, start_fallback: true }),
    { item_id: "gd:other", kind: "lineup_swap", item: { league_id: "L2", week: 13, bench: { id: "z", name: "Z" }, starter: { id: "q", name: "Q" } } },
  ];
  const g = gradeGameDayCalls({ rows, week: 13, leagueId: "L1", leagueName: "Lg", myRow: gdRow, lineup: null });
  const by = (q: string) => g.checked.find((c) => c.quote.includes(q));
  check("only this league's calls are graded", g.checked.length === 3, String(g.checked.length));
  check("ignored call that would have won is Right, and says ignoring it cost points", by("Bench One")?.grade === "right" && by("Bench One")?.did.startsWith("You kept") === true && by("Bench One")?.sub === "-4 pts by ignoring it", by("Bench One")?.sub);
  {
    // Isaiah, Dec 15: a Wrong call he ignored read "4.1 pts saved", as if the call saved points.
    const wrongRow = { ...(gdRow as object), players_points: { s1: 11.3, s2: 3, b1: 7.2, b2: 9 } } as never;
    const gw = gradeGameDayCalls({ rows, week: 13, leagueId: "L1", leagueName: "Lg", myRow: wrongRow, lineup: null });
    const w1 = gw.checked.find((c) => c.quote.includes("Bench One"));
    check("ignored call that lost is Wrong, and says ignoring it gained the points", w1?.grade === "wrong" && w1?.sub === "+4.1 pts by ignoring it", w1?.sub);
    check("no scorecard line reads 'saved' or 'left'", gw.checked.every((c) => !/\b(saved|left)\b/.test(c.sub)), gw.checked.map((c) => c.sub).join(" | "));
  }
  check("followed call is graded on final scores", by("Bench Two")?.grade === "right" && by("Bench Two")?.sub === "+6 pts", by("Bench Two")?.sub);
  check("a call you had already made is stale, no credit", by("Kicker")?.grade === "stale" && by("Kicker")?.sub === "no credit");
  check("fallbacks are listed as not graded", g.notGraded.length === 1 && g.notGraded[0] === '"start Henry if Hall sits"', g.notGraded.join());
  const opt = gradeGameDayCalls({
    rows: [it("lineup_verdict", { status: "optimal", starters: [] })], week: 13, leagueId: "L1", leagueName: "Lg", myRow: gdRow,
    lineup: { swaps: [{ sat: { id: "b1", name: "B", pts: 14 }, started: { id: "s1", name: "S", pts: 10 }, satAvg: 9, startedAvg: 7, visible: true }], flipped: false } as never,
  });
  check("'already optimal' is Wrong when a visible swap lost points", opt.checked.length === 1 && opt.checked[0].grade === "wrong" && opt.checked[0].sub === "-4 pts");
  const optOk = gradeGameDayCalls({
    rows: [it("lineup_verdict", { status: "optimal", starters: [] })], week: 13, leagueId: "L1", leagueName: "Lg", myRow: gdRow,
    lineup: { swaps: [{ sat: { id: "b1", name: "B", pts: 14 }, started: { id: "s1", name: "S", pts: 10 }, satAvg: 5, startedAvg: 7, visible: false }], flipped: false } as never,
  });
  check("'already optimal' is not graded on a swap nobody could see", optOk.checked.length === 0);
  // A tie (bench and starter scored the same) once read "0 pts left" / "0 pts",
  // which the content check flags as a zero value line and blocks the whole
  // brief (incidents #340-#342, 2026-12-03).
  const tieRow = { roster_id: 1, matchup_id: 1, points: 20, starters: ["s1", "b2"], players: ["s1", "s2", "b1", "b2"], players_points: { s1: 9, s2: 0, b1: 9, b2: 0 } } as never;
  const tie = gradeGameDayCalls({
    rows: [
      it("lineup_verdict", { status: "swaps", starters: [{ id: "s1" }, { id: "s2" }] }),
      it("lineup_swap", { bench: { id: "b1", name: "Bench One" }, starter: { id: "s1", name: "Start One" } }),
      it("lineup_swap", { bench: { id: "b2", name: "Bench Two" }, starter: { id: "s2", name: "Start Two" } }),
    ],
    week: 13, leagueId: "L1", leagueName: "Lg", myRow: tieRow, lineup: null,
  });
  const zeroLine = /\b0 (value )?(points|pts)\b|about 0\b|worth 0\b/;
  check("a tied call you ignored reads 'same score', never '0 pts left'", tie.checked.find((c) => c.quote.includes("Bench One"))?.sub === "same score", tie.checked.map((c) => c.sub).join());
  check("a tied call you followed reads 'same score', never '0 pts'", tie.checked.find((c) => c.quote.includes("Bench Two"))?.sub === "same score", tie.checked.map((c) => c.sub).join());
  check("no graded call sub trips the zero value lint", tie.checked.every((c) => !zeroLine.test(c.sub)));
  console.log("OR18 (#316): calls already made, stud keeps, final scores only");
  // (a) Zvada: "fill the empty K" when the lineup saved at send already had a K.
  const zv = gradeGameDayCalls({
    rows: [
      it("lineup_verdict", { status: "changes", starters: [{ slot: "QB", id: "s1" }, { slot: "K", id: "kz" }] }),
      it("lineup_fallback", { fix: "empty", slot: "K", starter: null, replacement: { id: "kz2", name: "Dominic Zvada" } }),
      it("lineup_fallback", { fix: "empty", slot: "K", starter: null, replacement: { id: "kz", name: "Dominic Zvada" } }),
    ],
    week: 13, leagueId: "L1", leagueName: "777.", myRow: gdRow, lineup: null,
  });
  check("an empty-slot call when the slot was filled at send is No credit (stale), never Right", zv.checked.length === 2 && zv.checked.every((c) => c.grade === "stale" && c.sub === "no credit") && zv.notGraded.length === 0, JSON.stringify(zv));
  // design-qa #391: a stale call reads as one sentence, and the headline never calls it a "real call".
  check("a stale call is one sentence, no repeated why", zv.checked.every((c) => c.why === "" && /^Your K was already filled when the email went out\.$/.test(c.did)), zv.checked.map((c) => c.did).join(" | "));
  const staleModel = { resultsWeek: 12, leagues: [{ lookBack: { checked: [zv.checked[0]], notGraded: [] } }] } as unknown as Parameters<typeof callsHeadline>[0];
  const staleHead = callsHeadline(staleModel);
  check("headline: an all-stale week never says 'real call' or 'It was wrong'", !/real call|It was wrong/.test(staleHead) && /1 call, and it was a move you had already made/.test(staleHead), staleHead);
  const mixedModel = { resultsWeek: 12, leagues: [{ lookBack: { checked: [zv.checked[0], { ...zv.checked[0], grade: "right", sub: "+4.1 pts" }], notGraded: [] } }] } as unknown as Parameters<typeof callsHeadline>[0];
  const mixedHead = callsHeadline(mixedModel);
  check("headline: real calls counted apart from stale ones", /made 1 real call\. It was right\. 1 call was a move you had already made/.test(mixedHead), mixedHead);
  // design-qa #391 round 2: a stale call is not wrong. Its pill is neutral and the chips match the headline.
  const staleCall = zv.checked[0];
  check("a stale call's pill is a neutral No credit, not a red Wrong", GRADE[staleCall.grade].label === "No credit" && GRADE[staleCall.grade].tone === "grey", JSON.stringify(GRADE[staleCall.grade]));
  check("a stale call's pill note does not repeat the pill", subOf(staleCall) === "", subOf(staleCall));
  const mixedChips = callChips([staleCall, { ...staleCall, grade: "right", sub: "+4.1 pts" }]);
  check("chips: a stale call is never counted wrong", !/wrong/.test(mixedChips) && /1 right/.test(mixedChips) && /1 no credit/.test(mixedChips), mixedChips);
  check("chips: a real wrong call still counts wrong", /1 wrong/.test(callChips([{ ...staleCall, grade: "wrong", sub: "-3.2 pts" }])));
  const realHole = gradeGameDayCalls({
    rows: [it("lineup_verdict", { status: "changes", starters: [{ slot: "QB", id: "s1" }, { slot: "K", id: null }] }), it("lineup_fallback", { fix: "empty", slot: "K", starter: null, replacement: { id: "kz", name: "Dominic Zvada" } })],
    week: 13, leagueId: "L1", leagueName: "777.", myRow: gdRow, lineup: null,
  });
  check("a real empty slot stays a listed fix, not graded", realHole.checked.length === 0 && realHole.notGraded.join() === '"start Dominic Zvada"', JSON.stringify(realHole));
  // (b) "Obviously I'll play JSN": a stud keep is neither graded nor listed; a close keep stays listed.
  const jsn = { id: "jsn", name: "Jaxon Smith-Njigba", pos: "WR" };
  const fb = { id: "fb", name: "Fallback WR", pos: "WR" };
  const keepRow = (extra: Record<string, unknown>) => it("lineup_fallback", { fix: "game_time", slot: "WR", starter: jsn, replacement: fb, start_fallback: false, ...extra });
  const studSaved = gradeGameDayCalls({ rows: [keepRow({ stud_keep: true })], week: 13, leagueId: "L1", leagueName: "Lg", myRow: gdRow, lineup: null });
  check("a saved stud keep is not graded and not listed", studSaved.checked.length === 0 && studSaved.notGraded.length === 0, JSON.stringify(studSaved));
  const rates: Record<string, ReturnType<typeof shrinkPpg>> = { jsn: shrinkPpg("WR", 11, 21), fb: shrinkPpg("WR", 9, 6) };
  const studOld = gradeGameDayCalls({ rows: [keepRow({})], week: 13, leagueId: "L1", leagueName: "Lg", myRow: gdRow, lineup: null, ppgOf: (id) => rates[id] ?? null });
  check("an older row with no stud_keep is judged from season rates (21 vs 6 a game: left out)", studOld.notGraded.length === 0 && studOld.checked.length === 0, JSON.stringify(studOld));
  const close = gradeGameDayCalls({ rows: [keepRow({ stud_keep: false })], week: 13, leagueId: "L1", leagueName: "Lg", myRow: gdRow, lineup: null });
  check("a close keep call stays listed with its condition", close.notGraded.join() === '"start Fallback WR if Jaxon Smith-Njigba sits"', close.notGraded.join());
  // (c) Final scores only.
  const sched = parseNflSchedule(readFileSync(join(__dirname, "fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 12);
  const teams = [...sched.byTeam.keys()];
  const lastKick = Math.max(...[...sched.byTeam.values()].map((k) => k.at.getTime()));
  const fRow = { roster_id: 1, starters: ["p1", "p2", "p3", "p4"], players: ["p1", "p2", "p3", "p4"], players_points: { p1: 12.4, p2: 8, p3: 0, p4: 15.2 } } as never;
  const teamOf = (id: string) => (id === "byeguy" ? "BYE" : teams[Number(id.slice(1)) % teams.length]);
  const tue = new Date(lastKick + 30 * 3_600_000);
  check("a week with every starter scored is final", scoresFinal({ myRow: fRow, schedule: sched, teamOf, now: tue }).final === true);
  check("Monday night still on: not final", scoresFinal({ myRow: fRow, schedule: sched, teamOf, now: new Date(lastKick + 3_600_000) }).final === false);
  const missing = { ...(fRow as object), players_points: { p1: 12.4, p2: 8, p3: 0 } } as never;
  check("a started player in a completed game with no score: not final", scoresFinal({ myRow: missing, schedule: sched, teamOf, now: tue }).final === false);
  const mostZero = { ...(fRow as object), players_points: { p1: 3.1, p2: 0, p3: 0, p4: 0 } } as never;
  check("Dynasty Disasters at 14.4 with most starters at 0: not final", scoresFinal({ myRow: mostZero, schedule: sched, teamOf, now: tue }).final === false);
  check("no schedule: still refuses an unscored starter", scoresFinal({ myRow: missing, schedule: null, teamOf, now: tue }).final === false);

  check("a kept trade call reads 'You passed', graded Jan", checkedTradeCall(kept).did === "You passed on it." && checkedTradeCall(kept).grade === "jan");
  check("a traded player is 'gone', graded Jan", checkedTradeCall(gone).grade === "gone" && checkedTradeCall(gone).sub === "graded Jan");

  console.log("waiver claims");
  check("Sleeper waiver day counts from Monday (2 = Wed)", waiverRuns({ waiver_day_of_week: 2 }).label === "Waivers run Wed");
  check("daily waivers and FAAB read", waiverRuns({ daily_waivers: 1, waiver_type: 2 }).label === "Waivers run daily" && waiverRuns({ waiver_type: 2 }).faab);
  const F = (id: string, name: string, position: string, injury: string | null = null, team: string | null = "BUF") => ({ id, name, position: position as never, team, injury });
  const facts = new Map([F("q1", "Star QB", "QB", "IR"), F("q2", "Backup QB", "QB"), F("w1", "WR1", "WR"), F("fa1", "Hurt FA", "QB", "Out"), F("fa2", "No Team", "QB", null, null), F("fa3", "Good FA", "QB")].map((f) => [f.id, f]));
  const vals: Record<string, number> = { q1: 60, q2: 5, w1: 40, fa1: 30, fa2: 25, fa3: 12 };
  const claims = waiverClaims({
    leagueId: "L1", leagueName: "Lg", settings: { waiver_day_of_week: 2 }, myPlayerIds: ["q1", "q2", "w1"], reserveIds: [], taxiIds: [],
    starterReqs: { QB: 1, WR: 1 }, startable: { QB: 1, WR: 1 }, available: [facts.get("fa1")!, facts.get("fa2")!, facts.get("fa3")!],
    facts: (id) => facts.get(id), valueOf: (id) => vals[id],
  });
  check("an injured starter fires a claim for a healthy, rostered-on-a-team FA", claims.length === 1 && claims[0].add.name === "Good FA" && claims[0].reasonKind === "stash", JSON.stringify(claims[0]?.add));
  check("the drop is the lowest-value bench player there", claims[0]?.drop?.name === "Backup QB" && claims[0]?.gain === 7);
  check("an IR starter with healthy cover reads as bench depth, not a hole (no age on file: never a stash, #983)", claims[0]?.reason === "Star QB is on IR, but you still have 1 healthy QB for 1 starting spot, so Good FA is bench depth, not a lineup fix.", claims[0]?.reason);
  const none = waiverClaims({
    leagueId: "L1", leagueName: "Lg", settings: {}, myPlayerIds: ["q2", "w1"], reserveIds: [], taxiIds: [], starterReqs: { QB: 1 }, startable: { QB: 1 },
    available: [facts.get("fa3")!], facts: (id) => facts.get(id), valueOf: (id) => vals[id],
  });
  check("no need at a position, no claim", none.length === 0);
  const mk = (n: string, kind: WaiverClaim["reasonKind"], gain: number) => ({ add: { name: n }, reasonKind: kind, gain }) as WaiverClaim;
  const top = topClaims([mk("a", "thin", 30), mk("b", "stash", 5), mk("c", "stash", 9)]);
  check("email shows at most 2 claims, injured starters first", top.map((c) => c.add.name).join() === "c,b");
  // #739: a lineup fix for a team still in the title race beats a stash, but only when the add would
  // start this week (#752: Mayfield projected under Bryce Young is no lineup fix and ranks as an upgrade).
  const race = topClaims([{ ...mk("fix", "thin", 5), inTitleRace: true, startsThisWeek: true }, mk("freiermuth", "stash", 4), mk("other", "stash", 3)]);
  check("a title-race lineup fix that starts outranks a stash", race.map((c) => c.add.name).join() === "fix,freiermuth", race.map((c) => c.add.name).join());
  const bench = topClaims([{ ...mk("mayfield", "thin", 5), inTitleRace: true, startsThisWeek: false }, mk("freiermuth", "stash", 4), mk("other", "stash", 3)]);
  check("a title-race thin add that would not start does not outrank a stash", bench.map((c) => c.add.name).join() === "freiermuth,other", bench.map((c) => c.add.name).join());

  // Isaiah, 2026-12-01: in 12 Man. both TEs were Out and the email said nothing about TE.
  const tf = new Map([F("t1", "Brock Bowers", "TE", "Out"), F("t2", "Backup TE", "TE", "IR"), F("r1", "RB1", "RB"), F("r2", "Bench RB", "RB"), F("r3", "Deep RB", "RB"), F("w2", "WR2", "WR"), F("fte", "Waiver TE", "TE")].map((f) => [f.id, f]));
  const tv: Record<string, number> = { t1: 70, t2: 20, r1: 50, r2: 9, r3: 8, w2: 30, fte: 4 };
  const te = waiverClaims({
    leagueId: "L2", leagueName: "12 Man.", settings: { waiver_day_of_week: 2 }, myPlayerIds: ["t1", "t2", "r1", "r2", "r3", "w2"], reserveIds: [], taxiIds: [],
    starterReqs: { RB: 1, WR: 1, TE: 1 }, startable: { RB: 1, WR: 1, TE: 1 }, available: [tf.get("fte")!], facts: (id) => tf.get(id), valueOf: (id) => tv[id],
  });
  check("no healthy TE fires an empty-slot claim, even for a low-value TE", te.length === 1 && te[0].reasonKind === "empty_slot" && te[0].add.name === "Waiver TE", JSON.stringify(te[0]));
  check("the empty-slot reason names both hurt TEs", te[0]?.reason === "No healthy TE to start: Brock Bowers (Out) and Backup TE (IR) can't start.", te[0]?.reason);
  check("the drop comes from the bench at any position, never the hurt TE", te[0]?.drop?.name === "Deep RB", te[0]?.drop?.name);
  check("the drop says why, and names the close second", /is your lowest-value bench player in [^.]+\./.test(te[0]?.dropWhy ?? "") && te[0]?.dropAlt?.name === "Bench RB", JSON.stringify([te[0]?.dropWhy, te[0]?.dropAlt]));
  // 2026-12-02 Send now: the same lowest bench player in two leagues rendered one
  // sentence twice, and a 0-value drop read "0 value points"; both blocked briefs.
  const twin = (name: string) => waiverClaims({
    leagueId: name, leagueName: name, settings: {}, myPlayerIds: ["t1", "t2", "r1", "r2", "r3", "w2"], reserveIds: [], taxiIds: [],
    starterReqs: { RB: 1, WR: 1, TE: 1 }, startable: { RB: 1, WR: 1, TE: 1 }, available: [tf.get("fte")!], facts: (id) => tf.get(id), valueOf: (id) => (id === "r3" ? 0.2 : tv[id]),
  })[0]?.dropWhy ?? "";
  check("the same drop in two leagues reads as two different sentences", twin("Europa") !== twin("Dynasty Disasters") && twin("Europa").includes("lowest-value bench player in Europa."), twin("Europa"));
  check("a drop worth under 1 never reads as 0 value points", twin("Europa").includes("under 1 value point") && !/\b0 value points\b/.test(twin("Europa")), twin("Europa"));
  const open = waiverClaims({
    leagueId: "L2", leagueName: "12 Man.", settings: {}, myPlayerIds: ["t1", "t2", "r1", "r2", "r3", "w2"], reserveIds: [], taxiIds: [],
    starterReqs: { RB: 1, WR: 1, TE: 1 }, startable: { RB: 1, WR: 1, TE: 1 }, available: [tf.get("fte")!], facts: (id) => tf.get(id), valueOf: (id) => tv[id], rosterSpots: 10,
  });
  // Coordinator, 2026-12-01: 12 Man. was 1 over the limit; one add needed two drops and the email named one.
  const over = waiverClaims({
    leagueId: "L2", leagueName: "12 Man.", settings: {}, myPlayerIds: ["t1", "t2", "r1", "r2", "r3", "w2"], reserveIds: [], taxiIds: [],
    starterReqs: { RB: 1, WR: 1, TE: 1 }, startable: { RB: 1, WR: 1, TE: 1 }, available: [tf.get("fte")!], facts: (id) => tf.get(id), valueOf: (id) => tv[id], rosterSpots: 5,
  });
  check("1 over the roster limit: the add names two drops", over[0]?.overLimit === 1 && over[0]?.drop?.name === "Deep RB" && over[0]?.extraDrops?.map((d) => d.name).join() === "Bench RB", JSON.stringify([over[0]?.drop, over[0]?.extraDrops]));
  check("the over-limit drop line says why there are two", /1 over the roster limit, so this add needs 2 drops: Deep RB .* and Bench RB/.test(over[0]?.dropWhy ?? ""), over[0]?.dropWhy ?? "");
  // Two empty slots in a league 1 over: the overage is paid once (2 drops, then 1), not twice.
  const tf2 = new Map([...tf, ...[F("k1", "Hurt WR", "WR", "Out"), F("fwr", "Waiver WR", "WR"), F("r4", "Spare RB", "RB")].map((f) => [f.id, f] as const)]);
  const tv2: Record<string, number> = { ...tv, k1: 35, fwr: 6, r4: 7 };
  const two = waiverClaims({
    leagueId: "L2", leagueName: "12 Man.", settings: {}, myPlayerIds: ["t1", "t2", "r1", "r2", "r3", "r4", "k1"], reserveIds: [], taxiIds: [],
    starterReqs: { RB: 1, WR: 1, TE: 1 }, startable: { RB: 1, WR: 1, TE: 1 }, available: [tf2.get("fte")!, tf2.get("fwr")!], facts: (id) => tf2.get(id), valueOf: (id) => tv2[id], rosterSpots: 6,
  });
  const dropCount = two.map((c) => (c.drop ? 1 : 0) + (c.extraDrops?.length ?? 0));
  check("two empty slots, 1 over: the overage is paid once (2 drops, then 1)", two.length === 2 && dropCount.join() === "2,1", JSON.stringify(two.map((c) => [c.position, c.drop?.name, c.extraDrops?.map((d) => d.name)])));
  check("at the limit, one drop and no extras", te[0]?.extraDrops?.length === 0 && te[0]?.overLimit === 0);
  check("an open roster spot needs no drop", open[0]?.drop === null && /open roster spot/.test(open[0]?.dropWhy ?? ""));
  // 2026-12-02 Send now: two empty-slot claims in one league both said "You have an open roster spot in X, so nobody has to go."
  check("an open-spot line names the add, so two claims in one league never repeat it", (open[0]?.dropWhy ?? "").includes(`adding ${open[0]?.add.name} needs no drop`), open[0]?.dropWhy ?? "");
  check("an empty lineup reads 'no points', never '0.0 pts'", lookBackResult({ actual: 0, opp: null, won: null } as never) === "no points");
  const capped = topClaims([mk("a", "thin", 30), mk("b", "stash", 5), mk("e1", "empty_slot", 1), mk("e2", "empty_slot", 2), mk("e3", "empty_slot", 1)]);
  check("every empty slot makes the email, past the 2-claim cap", capped.filter((c) => c.reasonKind === "empty_slot").length === 3 && capped.length === 3, capped.map((c) => c.add.name).join());

  console.log("buttons");
  const { buttonContrast } = await import("../src/lib/email/trade-desk/lint");
  check("the shorthand background is flagged (Gmail strips it)", buttonContrast(`<td style="background:#15181D"><a href="x" style="color:#ffffff;">Go</a></td>`).length > 0);
  check("white text with no fill of its own is flagged", buttonContrast(`<td style="background-color:#15181D"><a href="x" style="color:#fff;">Go</a></td>`).some((x) => /no background-color/.test(x)));
  check("low contrast is flagged", buttonContrast(`<a href="x" style="color:#ffffff;background-color:#F2C46B;">Go</a>`).some((x) => /contrast/.test(x)));
  check("an empty button is flagged", buttonContrast(`<a href="x" style="color:#ffffff;background-color:#15181D;"> </a>`).some((x) => /no visible label/.test(x)));
  check("a dark filled button passes", buttonContrast(`<td bgcolor="#15181D" style="background-color:#15181D"><a href="x" style="color:#ffffff;background-color:#15181D;">Open 777. &rarr;</a></td>`).length === 0);

  console.log("real leagues");
  const origWarn = console.warn;
  const origLog = console.log;
  const origError = console.error;
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { lookBackHeadline, lookBackRows, swapAvgLine } = await import("../src/lib/email/trade-desk/render");
  type TradeItem = import("../src/lib/decisions/items").TradeItem;
  for (const username of listRealLeagueSnapshots()) {
    // izzydabomb reads the Dec 1 capture, where week 12 is final in every league
    // (the shared fixture was pulled while Dynasty Disasters was still live).
    const snap = username === "izzydabomb" ? (JSON.parse(readFileSync(join(__dirname, "fixtures/look-back/izzydabomb-week12-final.json"), "utf8")) as ReturnType<typeof loadRealLeagueSnapshot>) : loadRealLeagueSnapshot(username, { allowStale: true });
    const restore = installSnapshotFetch(snap);
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    const errors: string[] = [];
    console.warn = () => {};
    console.log = () => {};
    console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
    const args = { username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now };
    const first = await buildBriefLeagues(args);
    const compose = (leagues: typeof first.leagues) =>
      composeWeeklyBrief({
        ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
        sleeperUsername: snap.user.username,
        tier: "pro", leagues, resultsWeek: first.resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
        appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)",
        sendDate: now, preview: true,
      });
    const lastCalls = compose(first.leagues).items.filter((i) => i.kind === "trade") as TradeItem[];
    const { leagues } = await buildBriefLeagues({ ...args, lastCalls });
    const brief = compose(leagues);
    console.warn = origWarn;
    console.log = origLog;
    console.error = origError;
    restore();
    console.log(`\n${username}`);
    check("no look-back errors logged", !errors.some((e) => e.includes("[eval:look-back]")), errors.find((e) => e.includes("[eval:look-back]")));
    const read = leagues.filter((l) => l.lookBack?.lineup);
    check("lineups read for the head-to-head leagues", read.length >= 1, String(read.length));
    for (const l of leagues) {
      const x = l.lookBack?.lineup;
      if (l.kind === "best_ball") check(`${l.leagueName}: best ball has no lineup read`, !x);
      if (!x) continue;
      check(`${l.leagueName}: best >= started, left = best - started`, x.best + 0.05 >= x.actual && Math.abs(x.left - Math.max(0, Math.round((x.best - x.actual) * 10) / 10)) < 0.11, `${x.actual} / ${x.best} / ${x.left}`);
      check(`${l.leagueName}: every swap names players, not ids`, x.swaps.every((s) => !/^\d+$/.test(s.sat.name) && (!s.started || !/^\d+$/.test(s.started.name))));
      check(`${l.leagueName}: no swap benches a scorer for a lower one`, x.swaps.every((s) => s.sat.pts > (s.started?.pts ?? 0)));
      if (x.flipped) check(`${l.leagueName}: a flip is a loss the best lineup clears`, x.won === false && x.opp != null && x.actual + x.left > x.opp);
    }
    if (username === "izzydabomb") {
      // Week 12 final (Isaiah, 2026-12-01: "Dynasty Disasters should've been final"): L 103.74-134.78.
      const dd = leagues.find((l) => l.leagueName.startsWith("Dynasty Disasters"))?.lookBack?.lineup;
      check("Dynasty Disasters: week 12 final, 103.7-134.8, 5.7 left, no flip", dd?.actual === 103.7 && dd.opp === 134.8 && dd.left === 5.7 && dd.flipped === false, JSON.stringify(dd && { a: dd.actual, o: dd.opp, l: dd.left, f: dd.flipped }));
      check("Dynasty Disasters: Matt Hibner over Xavier Hutchinson leads the swaps", dd?.swaps[0]?.sat.name === "Matt Hibner" && dd.swaps[0].started?.name === "Xavier Hutchinson", dd?.swaps[0] && `${dd.swaps[0].sat.name} / ${dd.swaps[0].started?.name}`);
      // Reviewer follow-up on #317: Loveland started, scored 0 and is listed Out; that miss was a tag, not "not visible".
      const eu = leagues.find((l) => l.leagueName.startsWith("Europa"))?.lookBack?.lineup;
      const lov = eu?.swaps.find((s) => s.started?.name === "Colston Loveland");
      check("Europa: Loveland's 0 carries his Out tag", lov?.startedTag === "Out" && lov.started?.pts === 0, JSON.stringify(lov && { tag: lov.startedTag, pts: lov.started?.pts }));
      check("Europa: the swap line says listed Out, never 'not visible'", !!lov && /Loveland is listed Out and scored 0: check tags before kickoff$/.test(swapAvgLine(lov) ?? "") && !/not visible/.test(swapAvgLine(lov) ?? ""), lov ? swapAvgLine(lov) ?? "null" : "no swap");
      check("Europa: the brief never calls Loveland's miss 'not visible'", !/Loveland avg [\d.]+, \S+ [\d.]+: not visible/.test(brief.text));
      const calls = leagues.flatMap((l) => l.lookBack?.calls ?? []);
      check("every emailed trade comes back as a checked call", calls.length === lastCalls.length, `${calls.length} of ${lastCalls.length}`);
      check("a kept call reads his results-week points", calls.every((c) => c.outcome === "gone" || c.points != null));
      const checked = leagues.flatMap((l) => l.lookBack?.checked ?? []);
      check("trade calls show up in 'Week N, checked'", checked.filter((c) => c.source === "Weekly brief").length === calls.length);

      // OR18 (#316) test (c) on the real snapshot: blank one Dynasty Disasters starter's week-12 score.
      // The brief must withhold that league's look-back, log [lookback:not-final], and never print "not final".
      const broken = JSON.parse(JSON.stringify(snap)) as typeof snap;
      const ddLeague = (broken.leagues as unknown as Array<{ league: { name: string }; rosters: Array<{ roster_id: number; owner_id: string | null; co_owners?: string[] | null }>; matchups: Record<string, Array<{ roster_id: number; starters?: string[]; players_points?: Record<string, number> }>> }>).find((x) => x.league.name.startsWith("Dynasty Disasters"))!;
      const myRid = ddLeague.rosters.find((r) => r.owner_id === (snap.user as { user_id: string }).user_id || (r.co_owners ?? []).includes((snap.user as { user_id: string }).user_id))!.roster_id;
      const myWeek = ddLeague.matchups[String(first.resultsWeek)].find((r) => r.roster_id === myRid)!;
      const victim = (myWeek.starters ?? []).find((id) => id && id !== "0" && !/^[A-Z]+$/.test(id))!;
      delete myWeek.players_points![victim];
      const restore2 = installSnapshotFetch(broken);
      const errs2: string[] = [];
      console.warn = () => {};
      console.log = () => {};
      console.error = (...a: unknown[]) => void errs2.push(a.map(String).join(" "));
      const nf = await buildBriefLeagues({ ...args, lastCalls });
      const nfBrief = compose(nf.leagues);
      console.warn = origWarn;
      console.log = origLog;
      console.error = origError;
      restore2();
      const ddNf = nf.leagues.find((l) => l.leagueName.startsWith("Dynasty Disasters"));
      check("not final: Dynasty Disasters look-back is withheld", ddNf != null && ddNf.lookBack == null, JSON.stringify(ddNf?.lookBack?.lineup ?? null));
      check("not final: [lookback:not-final] is logged (opens an incident)", errs2.some((e) => e.startsWith("[lookback:not-final]") && e.includes(victim)), errs2.filter((e) => e.includes("lookback")).join(" | "));
      check("not final: the other leagues still get their look-back", nf.leagues.filter((l) => !l.leagueName.startsWith("Dynasty Disasters") && l.lookBack?.lineup).length === leagues.filter((l) => !l.leagueName.startsWith("Dynasty Disasters") && l.lookBack?.lineup).length);
      check("not final: the brief never prints 'not final' and lint stays clean", !/not final|final games/i.test(nfBrief.text) && nfBrief.lint.length === 0, nfBrief.lint.join(" | "));
    }
    const m = { leagues, resultsWeek: first.resultsWeek } as never;
    const head = lookBackHeadline(m);
    const wk = first.resultsWeek;
    check("'Week N, checked' renders in HTML and text", brief.html.includes(`Week ${wk}, checked`) && brief.text.includes(`WEEK ${wk}, CHECKED`));
    // Isaiah 2026-12-07: "Lineups in hindsight" and "Checked waivers" are out of the email.
    check("'Lineups in hindsight' is out of the email (HTML and text)", !brief.html.includes("Lineups in hindsight") && !brief.text.includes("LINEUPS IN HINDSIGHT"));
    check("'Checked waivers' is out of the email", !brief.html.includes("Checked waivers") && !brief.text.includes("Checked waivers"));
    check("headline leads with the points left", head != null && (lookBackRows(m).length === 0 || /^\d+(\.\d)? points? sat on your benches/.test(head)), head ?? "null");
    check("brief lint stays clean with the look-back", brief.lint.length === 0, brief.lint.join(" | "));
    check("look-back copy says games, never 'final games' or 'not final' (OR18)", !/final games|not final/i.test(brief.text));
    check("the final-scores check passes every league in this capture", !errors.some((e) => e.startsWith("[lookback:not-final]")), errors.find((e) => e.startsWith("[lookback:not-final]")));
    check("every button is legible in Gmail (own fill, 4.5:1, a label)", buttonContrast(brief.html).length === 0, buttonContrast(brief.html).join(" | "));
    const sellers = leagues.flatMap((l) => l.week?.shifts ?? []).filter((x) => x.role === "seller" && x.action);
    check("a seller line names a player to get, one to give, and who he replaces", sellers.every((x) => /^(At [<>]?\d+% to make the playoffs, .+ is worth more to them as a trade chip\. )?Offer .+ \(\d+(, [a-z A-Z]+)?\) for .+ \(\d+\), (about even by the engine's trade values|you add \d+% by the engine's trade values|\d+% under his value, so expect a counter): he would start over your .+ \(\d+\)\.$/.test(x.action!)), sellers.map((x) => x.action).join(" | "));
    const { approvedSections } = await import("../src/lib/email/trade-desk/lint");
    const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
    const dm = buildTradeDeskModel({ ownerName: "x", tier: "pro", resultsWeek: first.resultsWeek, leagues, seasonStartDate: ns.season_start_date, now });
    const stripped = brief.html.replace(new RegExp(`Week ${wk}, checked`, "gi"), "").replace(/Worth claiming/gi, "");
    check("QA fails a preview that drops an approved section", approvedSections(dm, brief.html).length === 0 && approvedSections(dm, stripped).length > 0, approvedSections(dm, stripped).join(" | "));
    const { rankableClaims } = await import("../src/lib/email/trade-desk/model");
    // The model ranks claims with each team's title-race state (claimRank), so the test does too.
    const claims = rankableClaims(leagues);
    if (claims.length) check("waiver claims render as 'Worth claiming' with add and drop", brief.html.includes("Worth claiming") && topClaims(claims).every((c) => brief.text.includes(`Add ${c.add.name}`)));

    // design-qa round 2 on #317.
    const lb = (t: string) => t.slice(t.indexOf(`WEEK ${wk}, CHECKED`), t.indexOf("WORTH CLAIMING") > 0 ? t.indexOf("WORTH CLAIMING") : undefined);
    // The send day comes from GAME_DAY_CRON (Saturday since 2026-12-05); the Friday Hold notice is never named.
    check("look-back names the game-day send day, never the notice day", !/Friday's game-day|Sunday's game-day/.test(brief.text) && (dm.leagues.some((l) => l.lookBack?.checked?.length) || /The next ones come with Saturday's game-day email/.test(brief.text)));
    check("look-back copy never says 'we' for the model", !/\b(we|We|us|our|ours)\b/.test(lb(brief.text)), (lb(brief.text).match(/[^.]*\b(we|We|us|our|ours)\b[^.]*\./) ?? [""])[0]);
    check("QA flags a removed section that comes back", approvedSections(dm, brief.html + "Lineups in hindsight").some((x) => /removed section is back/.test(x)));
    const graded = dm.leagues.some((l) => (l.lookBack?.checked ?? []).length > 0);
    check("the grading key shows only when a graded call renders", graded === brief.text.includes("How calls are graded"));
    const claimLine = dm.claims?.length ? `${dm.claims.length === 1 ? "1 claim" : `${dm.claims.length} claims`} worth making: add ${dm.claims[0].add.name}` : null;
    if (claimLine && dm.cards.length === 0) check("the hero names the first claim, like the subject", brief.text.includes(claimLine) && brief.subject.includes(dm.claims![0].add.name), brief.subject);
    for (const c of dm.claims ?? []) {
      if (c.reasonKind === "stash" && c.horizon !== "next_season") check(`${c.leagueName}: an out starter with healthy cover is a stash or bench depth, not a hole`, /still have \d+ healthy [A-Z]+s? for \d+ starting spots?, so .+ is (a stash|bench depth), not a lineup fix\.$/.test(c.reason), c.reason);
      // #626: who starts is the lineup engine's call, so a claim reason never names a healthy
      // rostered player as a starter (Dynasty Disasters, Dec 12: "Woody Marks and Mike Washington Jr.
      // start at RB either way" beside "Start Woody Marks for Tank Bigsby" and Strange over Washington Jr.).
      check(`${c.leagueName}: the claim reason names no player as a starter (#626)`, !/\bstarts? at [A-Z]+ either way\b/.test(c.reason), c.reason);
      const needed = c.drop ? 1 + (c.overLimit ?? 0) : 0;
      check(`${c.leagueName}: the claim names every drop the roster limit needs`, (c.drop ? 1 : 0) + (c.extraDrops?.length ?? 0) === needed, `${c.drop?.name} + ${c.extraDrops?.map((d) => d.name).join()}`);
    }

    // #643: every "No claim" line that ranked out compares two gains; no claim COUNT after the comparison word.
    const { buildDecisionItems } = await import("../src/lib/decisions/items");
    const { allShifts, MAX_SHIFT_ROWS } = await import("../src/lib/email/trade-desk/render");
    const holdLines = [...(dm.claimHolds ?? []).map((h) => h.line)].filter((x) => /^No claim in .+ would gain/.test(x));
    check("#643: ranked-out lines never put a claim count after 'less than'", holdLines.every((x) => !/(less|smaller) than the (\d+ claims|claim) named/.test(x) && !/your leagues/.test(x)), holdLines.join(" | "));
    check("#643: each ranked-out line compares a gain on both sides, with units", holdLines.every((x) => /would gain \d+ value points?.*(less than the (\d+|under 1)-point gain from claiming .+ in .+|and the brief names a claim of the same size first, .+ in .+ \((\d+|under 1)-point gain\))\.$/.test(x) || /would gain under 1 value point/.test(x) || /gain from claiming .+ in /.test(x) || /more than the (\d+|under 1)-point gain from .+ in .+, but the brief caps its claims/.test(x)), holdLines.join(" | "));
    const { rankedOutLine } = await import("../src/lib/email/trade-desk/waivers");
    const eqLine = rankedOutLine({ leagueName: "A", add: { name: "X Y", value: 10 } as never, drop: null, position: "WR", gain: 5 }, [{ leagueName: "12 Man.", add: { name: "Greg Dulcich" } as never, gain: 5 }]);
    const kindLine = rankedOutLine({ leagueName: "Imaginary Football", add: { name: "Baker Mayfield", value: 12 } as never, drop: null, position: "QB", gain: 5, reasonKind: "thin" }, [{ leagueName: "Europa", add: { name: "Pat Freiermuth" } as never, gain: 4, reasonKind: "stash" }]);
    check("#739: a larger gain cut by claim kind says the kind, never \"same size\"", !/same size/.test(kindLine) && /more than the 4-point gain from Pat Freiermuth in Europa, but the brief caps its claims and puts cover for a hurt starter ahead of a room upgrade\.$/.test(kindLine), kindLine);
    check("#643: an equal-gain ranked-out line reads as a gain", /same size first, Greg Dulcich in 12 Man\. \(5-point gain\)\.$/.test(eqLine) && !/first \(5 value points\)/.test(eqLine), eqLine);
    // #647: an injured player who is the key injury on several rows prints once, and outlook moves lead.
    const shiftRows = allShifts(dm, Number.POSITIVE_INFINITY);
    const injuryClauses = new Map<string, number>();
    for (const r of shiftRows) for (const inj of r.injury ? [r.injury] : []) if (r.why.includes(`${inj.player} is ${inj.status}`)) injuryClauses.set(inj.player, (injuryClauses.get(inj.player) ?? 0) + 1);
    check("#647: no injury clause repeats across league shift rows", [...injuryClauses.values()].every((n) => n <= 1), JSON.stringify([...injuryClauses]));
    const firstInjuryOnly = shiftRows.findIndex((r) => !(r.from && r.to));
    check("#647: outlook changes lead the shift rows", firstInjuryOnly === -1 || shiftRows.slice(firstInjuryOnly).every((r) => !(r.from && r.to)), shiftRows.map((r) => (r.from && r.to ? "move" : "injury")).join());
    const homeItems = buildDecisionItems({ model: dm, season: String(new Date(now).getFullYear()) });
    const homeShift = homeItems.items.filter((i) => i.kind === "shift") as Array<{ cause: string }>;
    const hdr = homeItems.digest.shifts_summary ?? "";
    const repeated = new Set(shiftRows.flatMap((r) => (r.repeatedInjury ? [r.repeatedInjury.player] : [])));
    check("#647: /home rows say a repeated injury once and the summary names no injured player", [...repeated].every((p) => homeShift.filter((i) => i.cause.includes(`${p} is `)).length <= 1 && !hdr.includes(p)), hdr);
    const { shiftsHeadline } = await import("../src/lib/email/trade-desk/render");
    const { statusRecital } = await import("../src/lib/voice/tagline-rules");
    const headline = shiftsHeadline(shiftRows, dm);
    check("#647/OR20: the shifts headline lists no injury and names no injured player", !/Key injur/.test(headline) && ![...repeated].some((p) => headline.includes(p)) && !shiftRows.some((r) => r.injury && headline.includes(r.injury.player)) && statusRecital(headline) === null, headline);
    const shown = allShifts(dm);
    // #196 design QA: inside each outlook group, a row with a move for you is never cut while a row
    // without one is shown (12 Man. no-move rows cut Texas Mustangs' "Offer Tyler Allgeier for Dak Prescott").
    const { forYou } = await import("../src/lib/email/trade-desk/render");
    const group = (r: { from?: unknown; to?: unknown }) => !!(r.from && r.to);
    const cut = shiftRows.slice(shown.length);
    const wrongCut = cut.filter((r) => forYou(r, dm) !== null && shown.some((x) => group(x) === group(r) && forYou(x, dm) === null));
    check("#196: a shift row with a move is never cut for a no-move row in its outlook group", wrongCut.length === 0, wrongCut.map((r) => `${r.league}: ${r.manager} ${r.why}`).join(" | "));
    const firstSaid = new Map<string, number>();
    shown.forEach((r, i) => { if (r.repeatedInjury && r.why.includes(`${r.repeatedInjury.player} is `)) firstSaid.set(r.repeatedInjury.player, (firstSaid.get(r.repeatedInjury.player) ?? 0) + 1); });
    check("#647/OR20: a repeated injury prints once, inside a shown row", [...repeated].every((p) => (firstSaid.get(p) ?? 0) <= 1), JSON.stringify([...firstSaid]));

    // Synthetic: one star (Gibbs) is the key injury on 8 rows. The headline stays a count; "is Out" prints once, in row 1.
    const gibbsLeagues = Array.from({ length: 8 }, (_, i) => ({
      ...dm.leagues[i % dm.leagues.length],
      leagueId: `gibbs-${i}`,
      leagueName: `Gibbs League ${i}`,
      playoff: false,
      week: { ...(dm.leagues[i % dm.leagues.length].week as object), shifts: [{ roster_id: i + 1, manager: `Manager ${i}`, from: "in_the_hunt", to: "bubble", injury: { player: "Jahmyr Gibbs", status: "Out" }, why: `Lost 90-100; Jahmyr Gibbs is Out; playoff chance 55% to 40%`, role: null, action: null, action_players: [] }] },
    }));
    const gm = { ...dm, leagues: gibbsLeagues, cards: [] } as typeof dm;
    const gRows = allShifts(gm);
    const gHead = shiftsHeadline(gRows, gm);
    check("OR20 synthetic: Gibbs on 8 rows, headline names no injured player and has no roll call", gRows.length === 8 && !gHead.includes("Gibbs") && !/injur/i.test(gHead) && statusRecital(gHead) === null, gHead);
    check("OR20 synthetic: 'Gibbs is Out' prints once, in the first row", gRows.filter((r) => r.why.includes("Jahmyr Gibbs is Out")).length === 1 && gRows[0].why.includes("Jahmyr Gibbs is Out"), gRows.map((r) => r.why).join(" | "));
    void MAX_SHIFT_ROWS;

    // Edge cases the matrix asked for: no leagues, best ball only, and a week with real game-day calls.
    const empty = compose([]);
    check("no leagues: the brief passes lint with no look-back or claims", empty.lint.length === 0 && !empty.html.includes("Lineups in hindsight") && !empty.html.includes("Worth claiming"), empty.lint.join(" | "));
    const bbOnly = leagues.filter((l) => l.kind === "best_ball");
    if (bbOnly.length) {
      const bbb = compose(bbOnly);
      check("best ball only: no hindsight table, lint clean", bbb.lint.length === 0 && !bbb.html.includes("Lineups in hindsight"), bbb.lint.join(" | "));
    }
    const h2h = leagues.find((l) => l.lookBack?.lineup);
    if (h2h && h2h.lookBack) {
      const calls = [
        { leagueId: h2h.leagueId, leagueName: h2h.leagueName, source: "Game-day email", quote: "Start A Bench over B Starter.", did: "You started A Bench.", grade: "right" as const, sub: "+4.1", why: "A Bench scored 14.1, B Starter scored 10." },
        { leagueId: h2h.leagueId, leagueName: h2h.leagueName, source: "Game-day email", quote: "Start C Bench over D Starter.", did: "You kept D Starter in.", grade: "wrong" as const, sub: "+2 pts by ignoring it", why: "C Bench scored 8, D Starter scored 10." },
      ];
      const withCalls = leagues.map((l) => (l === h2h ? { ...l, lookBack: { ...h2h.lookBack!, checked: calls } } : l));
      const gb = compose(withCalls);
      check("real game-day calls: graded rows, the key, and a plain headline", gb.lint.length === 0 && gb.text.includes("Last week's emails made 2 real calls. 1 right, 1 wrong.") && gb.text.includes("How calls are graded"), gb.lint.join(" | "));
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
