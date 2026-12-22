/**
 * Close calls: start/sits the engine compared and held, printed with both numbers
 * (Isaiah, 2026-12-06, 12 Man.: Barkley sat at FLEX while Sleeper projected him
 * above Josh Cameron and Malachi Fields, and nothing said a comparison was made.
 * His words: "This is exactly the type of situation our product should be
 * anticipating and reassuring me on.").
 *
 * Guards the class on every league of the real snapshot, at the Saturday 10 AM CT send clock:
 *   - every close call is ahead on BOTH numbers (expected points and Sleeper's projection), held under
 *     SWAP_GAP_PTS (or held only because a Questionable player may sit), and never also a move;
 *   - one call per starter and per bench player, at most MAX_CLOSE_CALLS per league;
 *   - the Game Day email (HTML and text), the /home row and Coach print the same calls and numbers;
 *   - every printed chance is formatOdds of the chance, and "coin flip" is keyed on the printed number;
 *   - a /home row never runs past ROW_MAX_CHARS because of a close call.
 * And the Barkley case itself (Dec 6 numbers) as a unit: held, said with both numbers and his status.
 */
import { readFileSync } from "node:fs";
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

async function main() {
  const L = await import("../src/lib/email/game-day/lineup");
  const P = await import("../src/lib/email/game-day/panel");
  const { formatOdds } = await import("../src/lib/strategy/verdict/format-odds");
  type LP = import("../src/lib/email/game-day/lineup").LineupPlayer;

  // ---- 1. The Barkley case (12 Man., Dec 6): a unit on closeCallsFor with Sleeper's numbers. ----
  const sun = new Date("2026-12-06T18:00:00Z");
  const pl = (id: string, name: string, pos: "RB" | "WR", proj: number, injury: string | null = null): LP => ({
    id, name, pos, team: "X", injury, offRoster: null, kickoff: { at: sun, opponent: "Y" } as LP["kickoff"], bye: false, locked: false, ppg: null, proj,
  });
  const fitsFlex = (slot: string, p: LP) => slot === "FLEX" && !!p.pos;
  const barkley = pl("b", "Saquon Barkley", "RB", 10.8, "Questionable");
  const cameron = pl("c", "Josh Cameron", "WR", 8.4);
  const fields = pl("f", "Malachi Fields", "WR", 7.9);
  const calls = L.closeCallsFor({ starters: [{ slot: "FLEX", p: cameron }], bench: [barkley, fields], fits: fitsFlex });
  check("Barkley vs Cameron at FLEX is a close call (Sleeper had him ahead; Questionable)", calls.length === 1 && calls[0].bench.id === "b", calls.map((c) => c.bench.name));
  check("Fields (Sleeper below Cameron) is not a close call", !calls.some((c) => c.bench.id === "f"));
  const fakeLeague = { leagueName: "12 Man.", rosterNames: ["Saquon Barkley", "Josh Cameron", "Malachi Fields"], asOf: new Date("2026-12-05T16:00:00Z"), fixes: [], swaps: [] } as unknown as import("../src/lib/email/game-day/lineup").LeagueLineup;
  if (calls[0]) {
    const why = P.closeCallWhy(calls[0], fakeLeague);
    check("Barkley's reason names both Sleeper projections as the inputs", /Barkley 10\.8/.test(why) && /Cameron 8\.4/.test(why) && /Sleeper's projections/.test(why), why);
    check("Barkley's reason says he is Questionable, counts his chance to play, and says who stays in", /Questionable/.test(why) && /7 in 10/.test(why) && /Cameron stays in/.test(why), why);
    check("Barkley's reason gives the status check time", /Check his status Sun at 10:30 AM CT/.test(why), why);
    check("the title says who is in the lineup now (design-qa on #661, AI1)", /^Cameron starts at 8\.4 points expected, Barkley is on your bench at 10\.8 if he plays$/.test(P.closeCallTitle(calls[0], fakeLeague)), P.closeCallTitle(calls[0], fakeLeague));
    // The /home and Coach line prints the counted number the engine compared and the email's verdict: Barkley counted
    // (7.6) is under Cameron (8.4), so the line never calls him "ahead" (QA 2026-12-20, 12 Man. Gordon II vs Cameron).
    const short = P.closeCallShort(calls[0], fakeLeague);
    check("the /home line says both numbers, his status and the counted number", /^Close call at FLEX: Cameron starts at 8\.4 points expected, Barkley on your bench is Questionable: 10\.8 if he plays, 7\.6 counting a 7 in 10 chance he plays/.test(short), short);
    check("the /home line gives the email's verdict (Cameron stays in), never 'ahead'", /so Cameron stays in\.$/.test(short) && !/ahead/.test(short) && /Cameron stays in/.test(why), short);
    // A tagged bench player whose counted number still beats the starter: ahead, with the chance named as his outscore chance.
    const ahead = { ...calls[0], benchExp: 10.2, starterExp: 5.5, benchCounted: 7.1, p_higher: 0.6 };
    const aheadLine = P.closeCallShort(ahead, fakeLeague);
    check("a tagged bench player ahead on the counted number reads 'ahead 60% of the time, your call'", /Questionable: 10\.2 if he plays, 7\.1 counting a 7 in 10 chance he plays, Barkley ahead 60% of the time, your call\.$/.test(aheadLine), aheadLine);
  }
  // The numbers follow the names: starter first, then bench (#1089: "Addison starts, Meyers on your bench, a coin
  // flip (10.0 to 9.7 points expected)" gave Addison, the 9.7, Meyers's 10.0).
  if (calls[0]) {
    const flip = { ...calls[0], bench: { ...calls[0].bench, injury: null }, playRate: 1, benchExp: 10, benchCounted: 10, starterExp: 9.7, p_higher: 0.5 };
    const flipLine = P.closeCallShort(flip, fakeLeague);
    check("a coin flip lists the starter's number first, in the order it names them", /Cameron starts, Barkley on your bench, a coin flip \(9\.7 to 10\.0 points expected\)/.test(flipLine), flipLine);
  }
  // A 2-point healthy edge is a move (the swap path), never a close call.
  const big = L.closeCallsFor({ starters: [{ slot: "FLEX", p: cameron }], bench: [pl("x", "Big Edge", "WR", 10.5)], fits: fitsFlex });
  check(`an edge of ${L.SWAP_GAP_PTS}+ points is a move, not a close call`, big.length === 0);
  // Out / Doubtful bench players are never a close call.
  const out = L.closeCallsFor({ starters: [{ slot: "FLEX", p: cameron }], bench: [pl("o", "Out Guy", "WR", 9.5, "Out"), pl("d", "Doubt Guy", "WR", 9.5, "Doubtful")], fits: fitsFlex });
  check("Out and Doubtful bench players are never close calls", out.length === 0);

  // ---- 2. Every league of the real snapshot at the Saturday send. ----
  const snap = loadOr39Snapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
    const { closeCallsOf } = await import("../src/lib/email/game-day/moves");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date(snap.captured_at);
    while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
    now.setUTCHours(16, 0, 0, 0);
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "close-calls" });
    if ("error" in res) throw new Error(res.error);
    const p = res.panel;
    const all = closeCallsOf(p);
    check("the snapshot has at least one close call to guard", all.length > 0, all.length);
    for (const l of p.leagues) {
      const cc = l.closeCalls ?? [];
      check(`${l.leagueName}: at most ${L.MAX_CLOSE_CALLS} close calls`, cc.length <= L.MAX_CLOSE_CALLS, cc.length);
      check(`${l.leagueName}: one call per starter and per bench player`, new Set(cc.map((c) => c.starter.id)).size === cc.length && new Set(cc.map((c) => c.bench.id)).size === cc.length);
      for (const c of cc) {
        const who = `${l.leagueName}: ${c.bench.name} over ${c.starter.name}`;
        check(`${who}: ahead on expected points and on Sleeper's projection`, c.benchExp > c.starterExp && (c.bench.proj ?? 0) > (c.starter.proj ?? 0), [c.benchExp, c.starterExp, c.bench.proj, c.starter.proj]);
        check(`${who}: held under the ${L.SWAP_GAP_PTS}-point bar`, c.benchCounted - c.starterExp < L.SWAP_GAP_PTS);
        check(`${who}: not also a move`, !l.swaps.some((s) => s.bench.id === c.bench.id || s.starter.id === c.starter.id) && !P.lineupMoves(l).some((m) => m.includes(c.bench.name.split(" ").slice(-1)[0]) && m.includes(c.starter.name.split(" ").slice(-1)[0])));
        if (c.playRate < 1) {
          // The /home and Coach line agrees with the email's verdict on a tagged bench player, and prints the counted number.
          const short = P.closeCallShort(c, l);
          const counted = (Math.round(c.benchCounted * 10) / 10).toFixed(1);
          check(`${who}: the /home line prints the counted ${counted} and never calls a player behind on it "ahead"`, short.includes(` ${counted} counting a `) && (c.benchCounted >= c.starterExp || !/ ahead /.test(short)), short);
        }
        if (c.playRate === 1 && P.isCoinFlip(c)) {
          const n = P.closeCallShort(c, l).match(/a coin flip \((\d+\.\d) to (\d+\.\d) points/);
          check(`${who}: the /home coin flip pairs each number with its player`, n?.[1] === c.starterExp.toFixed(1) && n?.[2] === c.benchExp.toFixed(1), n?.[0]);
        }
        const why = P.closeCallWhy(c, l);
        const pcts = [...why.matchAll(/(\d+)%/g)].map((m) => `${m[1]}%`);
        check(`${who}: every printed chance is the one odds formatter's`, pcts.every((x) => x === formatOdds(c.p_higher)), `${pcts} vs ${formatOdds(c.p_higher)}`);
        check(`${who}: 'coin flip' only when the printed chance is under 55%`, /coin flip/i.test(why) === (P.isCoinFlip(c) && c.playRate === 1 ? true : /coin flip/i.test(why) && P.isCoinFlip(c)), why);
        check(`${who}: the title and the /home line say who starts now`, / starts at \d+\.\d points expected, .* is on your bench at \d+\.\d/.test(P.closeCallTitle(c, l)) && / starts(,| at \d+\.\d points expected,) /.test(P.closeCallShort(c, l)));
        check(`${who}: no em dash`, !why.includes("—") && !P.closeCallTitle(c, l).includes("—"));
        // A status check only when it comes before the slot locks (QA 2026-12-15: "Check his status Sun at
        // 1:55 PM" for Lamb while Nabers locked at 12:00 PM).
        if (c.playRate < 1 && c.bench.kickoff) {
          const checkAt = c.bench.kickoff.at.getTime() - 90 * 60_000;
          check(`${who}: says "check his status" only before the lock`, /Check his status/.test(why) === checkAt < c.lock.getTime(), why);
        }
      }
      const row = P.rowLine(l);
      if (cc.length) check(`${l.leagueName}: a league with a close call is never "Already optimal" on /home`, !/Already optimal/.test(row) && !/Already optimal/.test(P.lineupVerdict(l)), row);
      check(`${l.leagueName}: /home row fits ${P.ROW_MAX_CHARS} characters`, [...row].length <= P.ROW_MAX_CHARS, `${[...row].length}: ${row}`);
      const call = coachLineupCall(l, p.week);
      check(`${l.leagueName}: Coach gets the same close calls as the email`, call.close_calls.length === cc.length && call.close_calls.every((x, i) => x.bench === cc[i].bench.name && x.starter === cc[i].starter.name && x.bench_expected === Math.round(cc[i].benchExp * 10) / 10));
    }
    const email = composeGameDayEmail({
      ownerName: "izzy", panel: p, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
      unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true,
    });
    check("email (HTML and text) has the Close calls part", email.html.includes("Close calls") && email.text.includes("Close calls"));
    // /home: a settled league with a close call says the call, never just "No changes needed" (design-qa on #661).
    const settled = p.leagues.filter((l) => !P.actionLeagues(p).includes(l));
    const sl = P.settledLine(settled) ?? "";
    for (const l of settled.filter((x) => x.closeCalls?.length)) {
      check(`${l.leagueName}: /home settled line names its close call, not "No changes needed"`, sl.includes(`In ${l.leagueName.trim()}, close call at`) && !(sl.match(/No changes needed:[^.]*\./)?.[0] ?? "").includes(l.leagueName.trim()), sl);
    }
    // No league is both in the close-call list and in the "Already optimal" line right under it (design-qa on #661).
    const setNames = (email.text.split("\n").find((x) => x.includes("Already optimal:")) ?? "").replace(/^.*Already optimal:/, "");
    for (const l of p.leagues.filter((x) => x.closeCalls?.length)) {
      check(`${l.leagueName}: has a close call, so it is not in "Already optimal: ${setNames}"`, !setNames.includes(l.leagueName.trim().split(" ")[0]), setNames);
    }
    for (const { c, l } of all) {
      const t = P.closeCallTitle(c, l);
      check(`email prints "${t}"`, email.text.includes(t) && email.html.includes(t.replace(/'/g, "&#39;")));
    }
    check("email: the send lint is clean", email.lint.length === 0, email.lint.join(" | "));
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
