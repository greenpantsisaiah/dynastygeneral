/**
 * Game Day / lineup baseline bugs, on the committed real-league snapshot (issues #293, #485, #460).
 *
 *   #293  A lineup is never "Already optimal" while a playable bench player's season average beats the starter he
 *         could replace. It reads "No clear swap" and names him, his average, and why the engine held.
 *   #485  The Sunday send's headline fits 3 phone lines, every numbered move has a verb and a clock, and no step
 *         is a bare "Nobody on that bench fits."
 *   #460  No lineup line says "a free agent" / "the best free-agent RB" with no name. A hole with no pickup says
 *         "no free-agent RB has a role" (the floor `freeAgentFor` applies), on every surface that prints it.
 * Run: npm run test:game-day-baseline
 */
import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://snapshot.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "snapshot";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

/** A lineup line that hands the free-agent search back to the manager. */
const NAMELESS = /\b(?:the best free-agent|a free-agent (?:QB|RB|WR|TE|player)|with a free agent|a free agent)\b/i;

async function main() {
  const P = await import("../src/lib/email/game-day/panel");
  const L = await import("../src/lib/email/game-day/lineup");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { ifOutRows } = await import("../src/lib/email/game-day/moves");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");

  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);

  async function at(now: Date) {
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "baseline" });
    if ("error" in res) throw new Error(res.error);
    const email = composeGameDayEmail({
      ownerName: "izzy", panel: res.panel, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
      unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true,
    });
    return { panel: res.panel, email, desk: P.buildLineupDesk(res.panel) };
  }
  // Saturday 10 AM CT and Sunday 10 AM CT of the snapshot's week (the two Game Day sends).
  const sat = new Date(snap.captured_at);
  while (sat.getUTCDay() !== 6) sat.setUTCDate(sat.getUTCDate() + 1);
  sat.setUTCHours(16, 0, 0, 0);
  const sun = new Date(sat.getTime() + 24 * 3_600_000);
  const clocks = [{ name: "Saturday send", now: sat }, { name: "Sunday send", now: sun }];

  for (const clock of clocks) {
    console.log(`\n${clock.name}`);
    const { panel, email, desk } = await at(clock.now);
    check(`${clock.name}: the snapshot has leagues to read`, panel.leagues.length >= 5, panel.leagues.length);

    // ---- #293 ----
    for (const l of panel.leagues) {
      for (const short of [false, true]) {
        const v = P.lineupVerdict(l, short);
        if (!/^Already optimal/.test(v)) continue;
        const beaten = (l.benchAtSend ?? []).filter((b) => b.playable && !b.injury && !b.offRoster && b.vs && b.games >= L.MIN_GAMES && b.ppg != null && b.vs.starterPpg != null && b.ppg > b.vs.starterPpg && !b.vs.clears);
        check(`${clock.name}: ${l.leagueName} is not "Already optimal" over a bench player who averages more than a starter`, beaten.length === 0, beaten.map((b) => `${b.name} ${b.ppg} vs ${b.vs?.starter} ${b.vs?.starterPpg}`));
      }
      const leaders = P.seasonLeaders(l);
      // #872: every number beside its own name; "expects 8.9 to 9.5" read as one player's range.
      for (const x of leaders) {
        const line = P.seasonLeaderLine(x, l);
        check(`${clock.name}: ${l.leagueName} no-clear-swap line never prints two players' numbers as "N to N"`, !/\d\.\d to \d/.test(line), line);
      }
      const quiet = !P.lineupMoves(l).length && !P.pendingChecks({ leagues: [l] }).length && !l.fixes.some(P.isEarlyHold) && !l.missedSlots?.length && l.scheduleKnown !== false;
      if (leaders.length && quiet) {
        const v = P.lineupVerdict(l, true);
        check(`${clock.name}: ${l.leagueName} says "No clear swap" and names ${leaders[0].bench} with both averages`, /^No clear swap: /.test(v) && v.includes(P.seasonLeaderLine(leaders[0], l)) && /averages \d+\.\d points a game to /.test(v), v);
      }
    }
    const imaginary = panel.leagues.find((l) => /Imaginary/.test(l.leagueName));
    if (imaginary && clock.name === "Saturday send") {
      // Since #661 this pair is a held close call (Skattebo ahead about 55% on projections), so the row names it once
      // as the close call and the season-leader line stands down for it (one pair, said once).
      const row = P.rowLine(imaginary);
      // Coach regression on a real held close call (#661's fixture week fired none): Coach gets this pair with the
      // email's numbers and the /home sentence, and lineup_call names no move for it.
      const coach = coachLineupCall(imaginary, panel.week);
      const cc = coach.close_calls.find((x) => /Skattebo/.test(x.bench) && /Douglas/.test(x.starter));
      const held = imaginary.closeCalls!.find((c) => /Skattebo/.test(c.bench.name))!;
      check("Coach lineup_call carries the Imaginary Football close call (Skattebo over Douglas)", !!cc, coach.close_calls);
      check("Coach close call has the email's compared numbers", !!cc && cc.bench_expected === Math.round(held.benchExp * 10) / 10 && cc.starter_expected === Math.round(held.starterExp * 10) / 10 && cc.bench_expected > cc.starter_expected, cc);
      check("Coach close call line is the /home sentence and is held, not a move", !!cc && row.includes(cc.line.replace(/\.$/, "").slice(0, 40)) && !coach.moves.some((m) => /Skattebo/.test(m)), { line: cc?.line, moves: coach.moves });
      check("Imaginary Football (Skattebo over Douglas) is named once, as the close call", /Close call at [A-Z]+: (Caleb )?Douglas starts, (Cam )?Skattebo on your bench is ahead/.test(row) && !P.seasonLeaders(imaginary).some((x) => /Skattebo/.test(x.bench)), row);
    }
    const optimalLine = email.text.split("\n").find((x) => /Already optimal:/.test(x)) ?? "";
    const quietLeaders = panel.leagues.filter((l) => P.seasonLeaders(l).length && !P.lineupMoves(l).length && !P.pendingChecks({ leagues: [l] }).length && !l.fixes.some(P.isEarlyHold));
    check(`${clock.name}: the email's "Already optimal" line never names a no-clear-swap league`, quietLeaders.every((l) => !optimalLine.includes(l.leagueName.trim().split(/[ .]/)[0])), optimalLine);

    // ---- parity: one verdict for a season-leader hold, /home and email (design-qa on #681, item 1) ----
    const held = panel.leagues.filter((l) => P.seasonLeaders(l).length && !P.actionLeagues(panel).includes(l));
    const homeSettled = desk?.settled ?? "";
    for (const l of held) {
      const nm = l.leagueName.trim();
      check(`${clock.name}: /home settled line says "No clear swap" for ${nm}, not "No changes needed"`, new RegExp(`No clear swap: [^.]*${nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(homeSettled) && !new RegExp(`No changes needed: [^.]*${nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(homeSettled), homeSettled);
      const row = desk?.settledRows?.find((r) => r.leagueId === l.leagueId)?.verdict ?? "";
      check(`${clock.name}: ${nm} /home row and the email read the same "No clear swap" line`, row.startsWith("No clear swap") && email.text.includes(P.seasonLeaderLine(P.seasonLeaders(l)[0], l)) && row.includes(P.seasonLeaderLine(P.seasonLeaders(l)[0], l)), row);
    }

    // ---- no "if X is ruled out" for a starter the same row benches; one clock per player ----
    for (const l of panel.leagues) {
      const benched = P.benchedByMove(l);
      const checks = P.pendingChecks({ leagues: [l] });
      check(`${clock.name}: ${l.leagueName} has no if-out check on a starter its moves bench`, l.fixes.every((f) => !(f.starter && benched.has(f.starter.id) && checks.some((c) => c.starter === f.starter!.name))), checks.map((c) => c.starter));
      const row = P.rowLine(l);
      const sat = [...row.matchAll(/(?:start|put) .+? (?:for|over) ([A-Z][\w.' -]+?)(?: by | \(|\.|,)/g)].map((m) => m[1].trim());
      check(`${clock.name}: ${l.leagueName} row never conditions on a player it benches`, sat.every((n) => !new RegExp(`If ${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is ruled out`).test(row)), row);
    }

    // ---- #485 ----
    // design-qa on #681: a headline surname never names a different player on that league's roster, and no move
    // sentence prints the same "projected N" twice (the tag and the bench comparison).
    {
      const head = P.panelHeadline(panel);
      const first = P.collectMoves(panel)[0];
      const fl = first && panel.leagues.find((l) => l.leagueName === first.league);
      const m = /free agent ([A-Z][^ ]*(?: [A-Z][^ ]*)*?)(?= by |,|\.|$)/.exec(head);
      const fa = fl?.fixes.find((f) => f.freeAgent)?.freeAgent?.name;
      const clash = !!(m && fl && fa && !m[1].includes(" ") && [...(fl.startersAtSend ?? []), ...(fl.benchAtSend ?? [])].some((x) => !!x.name && x.name !== fa && x.name.endsWith(` ${m[1]}`)));
      check(`${clock.name}: the headline's free-agent name is not another rostered player's surname`, !clash, head);
      const repeats = P.collectMoves(panel).flatMap((mv) => [mv.clause, mv.row]).filter((t) => { const ns = [...t.matchAll(/projected (\d+\.\d)/g)].map((x) => x[1]); return new Set(ns).size < ns.length; });
      check(`${clock.name}: no move prints the same "projected N" twice`, repeats.length === 0, repeats);
    }
    if (desk) check(`${clock.name}: /home headline fits 3 phone lines`, P.fitsHeadline(desk.headline), `${[...desk.headline].length}: ${desk.headline}`);
    check(`${clock.name}: email headline fits 3 phone lines`, P.fitsHeadline(P.panelHeadline(panel)), P.panelHeadline(panel));
    const ob = P.orderBox(panel.leagues);
    const box = `${ob.lead} ${ob.steps.map((t, i) => `${i + 1}. ${t}`).join(" ")} ${ob.after}`;
    const steps = ob.steps.map((t) => t.replace(/ Check the inactives[^]*$/, ""));
    const unclocked = steps.filter((t) => !/ by (?:(?:Sun|Mon|Thu|Sat) )?\d+:\d+ (?:AM|PM) CT/.test(t));
    check(`${clock.name}: every numbered move has a verb and a clock`, unclocked.length === 0, unclocked.join(" | "));
    check(`${clock.name}: no numbered step is a bare "Nobody on that bench fits."`, !steps.some((t) => /^Nobody on that bench fits\.?$/.test(t.trim())), steps.join(" | "));

    // ---- #460 ----
    const lines: string[] = [P.panelHeadline(panel), box, email.text];
    for (const l of panel.leagues) {
      lines.push(P.lineupVerdict(l), P.lineupVerdict(l, true), P.rowLine(l), ...P.lineupMoves(l), ...P.lineupMoves(l, { row: true, tightFa: true }));
    }
    lines.push(...P.ifOutLines(P.pendingChecks(panel)), ...(desk?.rows ?? []).map((r) => r.verdict));
    const bad = lines.flatMap((t) => t.split(/(?<=\.)\s+/)).filter((s) => NAMELESS.test(s) && !/^\s*(?:No claim|Free agents lock|Still a free agent)/.test(s) && !/waiver pool|Free agents lock/.test(s));
    check(`${clock.name}: no lineup line hands back the free-agent search nameless`, bad.length === 0, bad.slice(0, 3));
  }

  // A contingency with no bench fit, on a real league of the snapshot: starter Questionable, bench has nobody, and the
  // pool either had a player with a role (named) or nobody (said so). Built from the real panel's league and clock.
  console.log("\n#460 contingency");
  const { panel, email } = await at(sun);
  const base = panel.leagues.find((l) => /777/.test(l.leagueName)) ?? panel.leagues[0];
  const starter = { id: "s1", name: "Rico Dowdle", pos: "RB", team: "PIT", injury: "Questionable", offRoster: null, kickoff: null, bye: false, locked: false, ppg: null } as unknown as import("../src/lib/email/game-day/lineup").LineupPlayer;
  const at1 = new Date(sun.getTime() + 30 * 3_600_000);
  const fix = (extra: object) => ({ kind: "game_time", slot: "RB", starter, replacement: null, lock: at1, inactives: { at: at1, label: "at Mon 5:45 PM" }, ...extra }) as unknown as import("../src/lib/email/game-day/lineup").StrategistFix;
  const none = { ...base, fixes: [fix({ freeAgent: null, faNone: { pos: "RB" } })] };
  const named = { ...base, fixes: [fix({ freeAgent: { id: "f1", name: "Audric Estime", pos: "RB", team: "DEN", kickoff: at1, reason: "DEN's starting RB", depth: 1 }, faNone: null })] };
  const noneChecks = P.pendingChecks({ leagues: [none] });
  const namedChecks = P.pendingChecks({ leagues: [named] });
  const nClause = P.ifOutClause(noneChecks[0], true);
  check("no role in the pool: the clause says so, with the position and the clock", /no free-agent RB has a role either, so there is nothing to add/.test(nClause) && /ruled out by Mon 5:45 PM CT/.test(nClause), nClause);
  check("no role in the pool: never 'the best free-agent'", ![nClause, P.ifOutMoveShort(noneChecks[0]), ...P.ifOutLines(noneChecks), ...movesRows(noneChecks)].some((t) => NAMELESS.test(t)), nClause);
  check("a named free agent is named in the clause, the short form and the table", /Audric Estime/.test(P.ifOutClause(namedChecks[0], true)) && /Audric Estime/.test(P.ifOutMoveShort(namedChecks[0])) && movesRows(namedChecks).some((t) => /Audric Estime/.test(t)));
  const hole = { ...base, fixes: [{ ...fix({ freeAgent: null, faNone: { pos: "RB" } }), kind: "cant_play", inactives: undefined }] } as unknown as import("../src/lib/email/game-day/lineup").LeagueLineup;
  const holeMoves = P.lineupMoves(hole, { row: true });
  check("a hole with no pickup says why, with a verb and a clock", holeMoves.length === 1 && /^replace Rico Dowdle \(out\) by .+ CT, but no free-agent RB has a role$/.test(holeMoves[0]), holeMoves);
  check("a hole's card names the floor from the engine constants", /no free-agent RB has a role: none starts for his team or scored 5\+ points in 3 of his last 4 weeks/.test(P.noFaFact({ pos: "RB" }, { floor: true })), P.noFaFact({ pos: "RB" }, { floor: true }));
  check("the real Sunday email names no nameless free agent", !/add the best free-agent|the best free-agent|with a free agent/.test(email.text));

  function movesRows(cs: ReturnType<typeof P.pendingChecks>): string[] {
    return ifOutRows(cs).flatMap((r) => r.acts.map((a) => a.act));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
