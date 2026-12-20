/**
 * The lineup panel's league rows follow the numbered move order (#953).
 *
 *   npx tsx --tsconfig tsconfig.json evals/lineup-row-order.test.ts
 *
 * Why: on /home (izzydabomb, capture 2026-12-19, Sun Dec 20 9:00 AM CT) the "in kickoff order"
 * panel listed Dynasty Disasters (a 0-14 consolation game) above Imaginary Football (a
 * win-or-go-home playoff game) because tied lock times fell back to the league name, while the
 * headline and the numbered order put Imaginary Football first ("when times tie, bigger stakes
 * first"). One comparator now: `byLock` breaks a tie on `stakesWeight`, the same weight
 * `collectMoves` uses. Real-league snapshot at the Saturday send and the Sunday 9 AM read.
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const L = await import("../src/lib/email/game-day/lineup");
  const P = await import("../src/lib/email/game-day/panel");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const quiet = { log: console.log, info: console.info, warn: console.warn };
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const sat = new Date(snap.captured_at);
    while (sat.getUTCDay() !== 6) sat.setUTCDate(sat.getUTCDate() + 1);
    sat.setUTCHours(16, 0, 0, 0);
    const sun = new Date(sat.getTime() + 23 * 3_600_000); // Sun 9:00 AM CT
    let tiesSeen = 0;
    for (const [label, now] of [["Sat 10 AM CT", sat], ["Sun 9 AM CT", sun]] as const) {
      console.info = () => {};
      console.warn = () => {};
      const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "row-order" });
      console.info = quiet.info;
      console.warn = quiet.warn;
      if ("error" in res) throw new Error(res.error);
      const p = res.panel;
      const rows = P.actionLeagues(p);
      const moves = P.collectMoves(p);
      if (moves.length && rows.length) {
        check(`${label}: the first league row is the league of the first numbered move`, rows[0].leagueId === moves[0].leagueId, `${rows[0].leagueName} vs ${moves[0].league}`);
      }
      const ordered = L.byLock(p.leagues);
      for (let i = 1; i < ordered.length; i++) {
        const [a, b] = [ordered[i - 1], ordered[i]];
        const ta = a.lock?.getTime() ?? Infinity, tb = b.lock?.getTime() ?? Infinity;
        if (ta !== tb) continue;
        tiesSeen++;
        check(`${label}: tied lock, ${a.leagueName} before ${b.leagueName} by stakes`, L.stakesWeight(a) >= L.stakesWeight(b), `${L.stakesWeight(a)} vs ${L.stakesWeight(b)}`);
      }
      // The Dec 20 case itself: the playoff game leads the consolation game when both lock at noon.
      const imag = rows.find((l) => /Imaginary/.test(l.leagueName));
      const dd = rows.find((l) => /Dynasty Disasters/.test(l.leagueName));
      if (imag && dd && imag.lock?.getTime() === dd.lock?.getTime()) {
        check(`${label}: Imaginary Football (playoff game) is listed above Dynasty Disasters (consolation)`, rows.indexOf(imag) < rows.indexOf(dd), rows.map((l) => l.leagueName).join(", "));
      }
    }
    check("the snapshot has a tied lock to guard", tiesSeen > 0, String(tiesSeen));
  } finally {
    console.info = quiet.info;
    console.warn = quiet.warn;
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main();
