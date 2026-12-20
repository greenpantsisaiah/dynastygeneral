/**
 * A full roster's hole that no pickup can fill is a hold with its reason, never a counted change
 * (design-qa round 3 on #939).
 *
 * Real data: the pinned playoff-week capture (week 15) at Sun Dec 20, 1:30 PM CT, after the early
 * games. Europa is full; Sione Vaki is out and no bench player fits. Free agent Isiah Pacheco is the
 * best add, and every player Europa can still cut is worth more than him. Rico Dowdle (12.73) is
 * cheaper but his noon game is underway, so Sleeper will not drop him: he is never the named cut.
 * The /home row, the headline count, the email moves, the Strategist card and Coach must all read
 * the hold, and the printed values never say "worth more" beside two equal numbers. The email heads it
 * "No pickup worth a cut:" and /home prints its own row (design-qa round 4 on #939).
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-full-roster-hold.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  console.log("1. Two values print with enough decimals to differ, or say 'about the same'");
  const { valuePair } = await import("../src/lib/email/game-day/lineup");
  const P = await import("../src/lib/email/game-day/panel");
  check("12.731 vs 12.651 prints 12.73 and 12.65", JSON.stringify(valuePair(12.731, 12.651)) === JSON.stringify(["12.73", "12.65"]), valuePair(12.731, 12.651));
  check("16.2 vs 12.7 stays at one decimal", JSON.stringify(valuePair(16.2, 12.7)) === JSON.stringify(["16.2", "12.7"]));
  const same = P.noFaFact({ pos: "RB", full: { name: "Isiah Pacheco", points: 2.8, addValue: 12.651, cheapest: { name: "Rico Dowdle", value: 12.653 } } });
  check("equal at two decimals reads 'about the same', never 'worth more'", /about the same as free agent Isiah Pacheco \(12\.65\)/.test(same) && !/worth more/.test(same), same);
  const more = P.noFaFact({ pos: "RB", full: { name: "Isiah Pacheco", points: 2.8, addValue: 12.651, cheapest: { name: "Rico Dowdle", value: 12.731 } } });
  check("a real gap prints the decimals that show it", /Rico Dowdle \(12\.73\), is worth more than free agent Isiah Pacheco \(12\.65\)/.test(more), more);

  const snap = loadPlayoffWeekSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const quiet = { error: console.error, warn: console.warn };
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
    const { movesSummary } = await import("../src/lib/email/game-day/moves");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date("2026-12-20T19:30:00Z"); // Sun Dec 20, 1:30 PM CT
    console.error = () => {};
    console.warn = () => {};
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "full-roster-hold" }).finally(() => Object.assign(console, quiet));
    if ("error" in res) throw new Error(res.error);
    const p = res.panel;
    const eu = p.leagues.find((l) => l.leagueName === "Europa");
    if (!eu) throw new Error("Europa missing from the playoff-week pin");

    console.log("\n2. Sun 1:30 PM CT: Europa's Vaki hole is a hold, not a change");
    const hold = (eu.fullHolds ?? []).find((h) => h.starter?.name === "Sione Vaki");
    check("Europa carries the Sione Vaki hold", !!hold, eu.fullHolds?.map((h) => h.starter?.name));
    check("the hold names the free agent passed over", hold?.pass.name === "Isiah Pacheco", hold?.pass.name);
    check("no Europa fix for Vaki (nothing to count or press)", !eu.fixes.some((f) => f.starter?.name === "Sione Vaki"), eu.fixes.map((f) => f.starter?.name));
    // Healthy, on the roster and not playable: his game has kicked off (Sleeper locks him).
    const lockedNames = new Set((eu.benchAtSend ?? []).filter((b) => b.playable === false && !b.injury && !b.offRoster).map((b) => b.name));
    check("Rico Dowdle's game has started at this clock (the case is live)", lockedNames.has("Rico Dowdle"), [...lockedNames]);
    check("the cheapest cut named is never a player whose game has started", !!hold?.pass.cheapest && !lockedNames.has(hold.pass.cheapest.name), hold?.pass.cheapest);
    const row = P.rowLine(eu);
    check("the /home row opens 'No change:', never 'Make 1 change'", row.startsWith("No change:") && !/Make \d+ change/.test(row), row);
    check("the row says the hold and why", /Sione Vaki is out and no bench player fits, but your roster is full/.test(row), row);
    check("no 'worth more' beside two equal printed values", !/\((\d+\.\d+)\), is worth more than free agent [^(]+\(\1\)/.test(row), row);
    check("the Europa button is not 'Fix'", P.actionVerb(eu) !== "Fix", P.actionVerb(eu));
    const coach = coachLineupCall(eu, ns.week);
    check("Coach's verdict is the row and its moves are empty", coach.verdict === row && coach.moves.length === 0, coach);
    check("Coach's verb is not 'Fix'", coach.verb !== "Fix", coach.verb);

    console.log("\n3. The count, the First: line, the email and the Strategist card agree");
    const moves = P.collectMoves(p);
    check("no collected move is in Europa (kickoff list, First:, order box)", !moves.some((m) => m.league === "Europa"), moves.map((m) => `${m.league}: ${m.row}`));
    const head = P.panelHeadline(p);
    check("the headline's first move is not the Europa hold", !/Vaki|Europa/.test(head), head);
    const n = moves.length;
    check(`the headline counts the ${n} real moves`, new RegExp(`^${n} decisions?\\b`).test(head) || (n === 0 && !/^\d/.test(head)), head);
    check("the count line puts Europa with the set lineups", !/Europa/.test(P.moveCountLine(p)) && P.moveCountLine(p).startsWith(`${p.leagues.filter((l) => P.lineupVerdict(l).startsWith("Make ")).length} of`), P.moveCountLine(p));
    const strat = P.strategistRead(p.leagues).lines;
    check("the Strategist card says the hold with its reason", strat.some((x) => /^Sione Vaki is out in Europa and no bench player fits, but your roster is full/.test(x)), strat);
    const sum = movesSummary({ panel: p } as Parameters<typeof movesSummary>[0]) as unknown as Record<string, unknown>;
    check("the email lists the hold among decisions kept, not as a move", JSON.stringify(sum).includes("Sione Vaki is out in Europa"), Object.keys(sum));

    console.log("\n3. Round 4 on #939: the hold has its own heading and its own /home row");
    const { renderMovesText, FULL_HOLD_HEAD } = await import("../src/lib/email/game-day/moves");
    const s2 = sum as unknown as { decided: string[]; fullHeld: string[]; agree: string };
    check("the hold is not filed under 'Decided before the news'", !s2.decided.some((x) => /Sione Vaki/.test(x)), s2.decided);
    check("the hold is in its own list", s2.fullHeld.some((x) => /^Sione Vaki is out in Europa/.test(x)), s2.fullHeld);
    const txt = renderMovesText({ panel: p, lineupHref: (id: string) => `/lineup/${id}` } as unknown as Parameters<typeof renderMovesText>[0]);
    const vakiLine = txt.split("\n").find((x) => /Sione Vaki is out in Europa/.test(x)) ?? "";
    check(`the email heads it "${FULL_HOLD_HEAD}"`, vakiLine.trim().startsWith(FULL_HOLD_HEAD), vakiLine);
    const settled = P.settledLine(p.leagues.filter((l) => !P.actionLeagues(p).includes(l))) ?? "";
    check("/home never lists Europa under 'No changes needed'", !/No changes needed:[^.]*Europa/.test(settled), settled);
    check("/home prints Europa's hold row with its reason", /In Europa, no change: Sione Vaki is out/.test(settled), settled);
    check("two agreed moves read 'both', never 'all 2'", !/all 2\b/.test(s2.agree), s2.agree);
    const ifOut = P.ifOutMove({ starter: "Quinshon Judkins", freeAgent: "Pat Bryant (DEN WR), dropping Jalen McMillan (the lowest trade value you can cut)", startWho: "Pat Bryant" } as unknown as Parameters<typeof P.ifOutMove>[0]);
    check("a drop tail is closed by a comma before 'and start'", /\), and start Pat Bryant$/.test(ifOut), ifOut);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
