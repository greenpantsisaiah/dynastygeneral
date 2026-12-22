/**
 * One move order by lock time on every surface (#844, customer seats Sat Dec 19, Dynasty Disasters):
 * the league page read "start Adonai Mitchell for DeMario Douglas by Sun 3:05 PM CT. Then start Brenton
 * Strange over Mike Washington Jr. by Sun 12:00 PM CT." A manager who follows the card in order can miss
 * the move that locks three hours earlier. `lineupMoves` built fixes, then swaps, with no time sort,
 * while the Game Day box (`collectMoves`) sorted by lock time.
 *
 * Guards:
 *   1. Unit: a fix that locks after a swap prints second in lineupMoves, the verdict, the /home row and Coach.
 *   2. Real-league snapshot at the Saturday send clock, every league: each league's moves are in lock
 *      order, and lineupMoves, Coach `lineup_call.moves` and the Game Day moves list name the same pairs
 *      in the same order.
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

const DAY: Record<string, number> = { Thu: 0, Fri: 1, Sat: 2, Sun: 3, Mon: 4, Tue: 5, Wed: 6 };
/** Minutes from Thursday midnight CT for every move's "by <Day> h:mm AM|PM CT" in a string, in order. "If X is ruled out by Sun 10:30 AM CT" is when to look, not a move, and the verdict prints it after the moves. */
function clocks(t: string): number[] {
  return [...t.matchAll(/(?<!ruled out )by (Thu|Fri|Sat|Sun|Mon|Tue|Wed) (\d{1,2}):(\d{2}) (AM|PM) CT/g)].map((m) => {
    const h = (Number(m[2]) % 12) + (m[4] === "PM" ? 12 : 0);
    return DAY[m[1]] * 1440 + h * 60 + Number(m[3]);
  });
}
const sorted = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] <= x);
/** "start A for B" / "start A over B" -> "A|B", the pair a move names. */
const pairs = (xs: string[]) => xs.map((m) => /start (.+?) (?:for|over) (.+?)(?: by | in |$| \()/i.exec(m)).filter(Boolean).map((m) => `${m![1]}|${m![2]}`);

async function main() {
  const P = await import("../src/lib/email/game-day/panel");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  type LL = import("../src/lib/email/game-day/lineup").LeagueLineup;

  // ---- 1. Unit: the Dynasty Disasters shape (a 3:05 PM fix and a 12:00 PM swap). ----
  const asOf = new Date("2026-12-19T08:30:00Z");
  const noon = new Date("2026-12-20T18:00:00Z");
  const late = new Date("2026-12-20T21:05:00Z");
  const pl = (name: string, at: Date) => ({ id: name, name, pos: "WR", team: "X", injury: null, offRoster: null, kickoff: { at, opponent: "Y" }, bye: false, locked: false, ppg: null });
  const l = {
    leagueId: "dd", leagueName: "Dynasty Disasters", asOf, rosterNames: ["Adonai Mitchell", "DeMario Douglas", "Brenton Strange", "Mike Washington Jr."],
    fixes: [{ kind: "cant_play", slot: "WR", starter: { ...pl("DeMario Douglas", late), injury: "Out" }, replacement: pl("Adonai Mitchell", late), lock: late }],
    swaps: [{ bench: pl("Brenton Strange", noon), starter: pl("Mike Washington Jr.", noon), lock: noon, slot: "FLEX" }],
    matchups: [], closeCalls: [], benchAtSend: [],
  } as unknown as LL;
  const moves = P.lineupMoves(l);
  check("the noon swap is the first move", /^start Brenton Strange over Mike Washington Jr\. by Sun 12:00 PM CT$/.test(moves[0] ?? ""), moves);
  check("the 3:05 PM fix is the second move", /^start Adonai Mitchell for DeMario Douglas \(out\) by Sun 3:05 PM CT$/.test(moves[1] ?? ""), moves);
  const verdict = P.lineupVerdict(l);
  check("the verdict names the noon move first and 'Then' the 3:05 PM one", sorted(clocks(verdict)) && clocks(verdict).length === 2, verdict);
  const row = P.rowLine(l);
  check("the /home and league-page row is in lock order", sorted(clocks(row)) && clocks(row).length >= 1, row);
  const call = coachLineupCall(l, 15);
  check("Coach lineup_call.moves match lineupMoves", JSON.stringify(call.moves) === JSON.stringify(moves), call.moves);
  check("Coach lineup_call.verdict is in lock order", sorted(clocks(call.verdict)), call.verdict);

  // ---- 2. Every league of the real snapshot at the Saturday send. ----
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date(snap.captured_at);
    while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
    now.setUTCHours(16, 0, 0, 0);
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "move-order" });
    if ("error" in res) throw new Error(res.error);
    const p = res.panel;
    const box = P.collectMoves(p);
    let multi = 0;
    for (const lg of p.leagues) {
      const ms = P.lineupMoves(lg);
      if (ms.length > 1) multi++;
      const t = ms.flatMap(clocks);
      check(`${lg.leagueName}: moves are in lock order`, sorted(t), ms);
      check(`${lg.leagueName}: the verdict is in lock order`, sorted(clocks(P.lineupVerdict(lg))), P.lineupVerdict(lg));
      check(`${lg.leagueName}: Coach moves equal lineupMoves`, JSON.stringify(coachLineupCall(lg, p.week).moves) === JSON.stringify(ms));
      const boxPairs = pairs(box.filter((m) => m.leagueId === lg.leagueId).map((m) => m.clause));
      const mine = pairs(ms);
      const common = mine.filter((x) => boxPairs.includes(x));
      check(`${lg.leagueName}: the Game Day moves list orders shared moves the same way`, JSON.stringify(common) === JSON.stringify(boxPairs.filter((x) => mine.includes(x))), { mine, boxPairs });
    }
    console.log(`  (${multi} league(s) with more than one move at the send clock)`);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
