/**
 * The season plan never points to an email that already went (#918, customer seats Sun Dec 20).
 * On Sunday at 2:20 AM CT the league page plan card for 777. and Imaginary Football said
 * "Saturday's game-day email sets your lineup against ...", one card under this week's lineup call,
 * on the day the playoff lineup locks.
 *
 * On the committed real-league pin (every one-season league of izzydabomb):
 *   - `gameDayEmailSent` is false Tuesday to Saturday before 16:00 UTC, true from the Saturday send
 *     through Monday (the clock grid below);
 *   - before the send, a league with a lineup to set still names Saturday's email;
 *   - from the send until the next brief, no plan move names the game-day email, and the move says
 *     the action ("Set your lineup ... before kickoff") with the same opponent;
 *   - with no clock (the Tuesday brief path's older callers), the wording is unchanged.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/season-plan-email-clock.test.ts
 */

import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { gameDayEmailSent } = await import("../src/lib/email/brief-schedule");
  const grid: Array<[string, boolean]> = [
    ["2026-12-15T14:00:00Z", false], // Tue 8 AM CT, brief day
    ["2026-12-17T20:00:00Z", false], // Thu
    ["2026-12-19T15:59:00Z", false], // Sat 9:59 AM CT, before the send
    ["2026-12-19T16:00:00Z", true], // Sat 10 AM CT, the send
    ["2026-12-20T08:20:00Z", true], // Sun 2:20 AM CT, the council screenshot
    ["2026-12-20T19:00:00Z", true], // Sun 1 PM CT, games on
    ["2026-12-22T02:00:00Z", true], // Mon night
    ["2026-12-22T13:00:00Z", false], // Tue 7 AM CT, the next brief: next week's email is coming again
  ];
  for (const [iso, want] of grid) check(`gameDayEmailSent(${iso}) = ${want}`, gameDayEmailSent(new Date(iso)) === want);

  const s = loadRegularSeasonSnapshot();
  const restore = installSnapshotFetch(s);
  const quiet = console.error;
  console.error = () => {};
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { buildSeasonPlan, isOneSeasonKind, seasonPlanHold } = await import("../src/lib/strategy/posture/season-plan");
    const ns = s.nfl_state as { season: string; week: number; season_type: string };
    const { leagues } = await buildBriefLeagues({ username: s.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: new Date(s.captured_at), lastCalls: [] });
    console.error = quiet;
    const oneSeason = leagues.filter((l) => isOneSeasonKind(l.kind));
    check("the pin has one-season leagues", oneSeason.length >= 2, String(oneSeason.length));
    let withLineup = 0;
    for (const l of oneSeason) {
      const name = l.leagueName.trim();
      const base = { claim: null, hold: seasonPlanHold(l) };
      const none = buildSeasonPlan(l, base).move.text;
      const before = buildSeasonPlan(l, { ...base, now: new Date("2026-12-19T15:00:00Z") }).move.text;
      const sunday = buildSeasonPlan(l, { ...base, now: new Date("2026-12-20T08:20:00Z") }).move.text;
      const monday = buildSeasonPlan(l, { ...base, now: new Date("2026-12-22T02:00:00Z") }).move.text;
      check(`${name}: no clock reads as before (unchanged wording)`, none === before, `${none} | ${before}`);
      check(`${name}: Sunday names no game-day email`, !/game-day email/i.test(sunday), sunday);
      check(`${name}: Monday names no game-day email`, !/game-day email/i.test(monday), monday);
      if (/game-day email sets your lineup/.test(before)) {
        withLineup++;
        check(`${name}: Sunday says the action instead`, /Set your lineup/.test(sunday), sunday);
        const opp = /against (.+?)\.$/.exec(before)?.[1];
        if (opp) check(`${name}: Sunday names the same opponent (${opp})`, sunday.includes(`against ${opp}`), sunday);
      }
    }
    check("at least one league names Saturday's email before the send", withLineup >= 1, String(withLineup));
  } finally {
    console.error = quiet;
    restore();
  }
  console.log(`\nseason plan email clock: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
