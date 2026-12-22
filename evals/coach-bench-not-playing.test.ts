/**
 * Coach knows why a healthy bench player with a better rate is not a move this week (Gate 7 on #1078, row r016).
 *
 * On the week-14 pin, 12 Man.: George Pickens (15.7 points a game) sits on the bench behind Konata Mumpfield
 * (7.0) at FLEX and the engine makes no move, because Pickens has no game to play. Coach's lineup call carried
 * his rate but not the reason, so a reply read as the engine benching a WR1 for nothing. Each bench entry now
 * says `not_playing_this_week` ("bye", "locked" or "no game"), and the prompt says to name it.
 *
 * Real data: the week-14 pin the Coach eval replays (loadRegularSeasonSnapshot), at the eval's Saturday clock.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-bench-not-playing.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  // The Coach eval's lineup clock (scripts/coach-eval.ts): the Saturday 10 AM CT send after the capture.
  const now = new Date(snap.captured_at);
  while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
  now.setUTCHours(16, 0, 0, 0);
  const nfl = snap.nfl_state as { week: number; season: string };
  console.log = () => {};
  const r = await loadLineupPanel({ username: "izzydabomb", season: nfl.season, week: nfl.week, now, logTag: "bench-idle" });
  console.log = log;
  if ("error" in r) throw new Error(r.error);

  console.log("1. 12 Man., week-14 pin: Pickens has no game, and Coach is told so");
  const l = r.panel.leagues.find((x) => x.leagueName.trim() === "12 Man.")!;
  const call = coachLineupCall(l, nfl.week);
  const pickens = call.bench.find((b) => b.name === "George Pickens");
  check("Pickens is on the bench with a better rate than the FLEX starter", !!pickens && (pickens.ppg ?? 0) > (pickens.vs?.starter_ppg ?? Infinity), pickens);
  check("his bench entry says why he is no move this week", !!pickens?.not_playing_this_week, pickens);
  check("and the lineup moves name no Pickens swap", !call.moves.some((m) => m.includes("Pickens")), call.moves);

  console.log("\n2. Every real league: the reason is set exactly when a healthy bench player cannot start");
  let idle = 0;
  for (const x of r.panel.leagues) {
    const c = coachLineupCall(x, nfl.week);
    for (const b of x.benchAtSend ?? []) {
      const entry = c.bench.find((e) => e.name === b.name);
      const healthy = !b.injury && !b.offRoster;
      if (b.idle) idle++;
      check(`${x.leagueName.trim()}: ${b.name} ${b.idle ?? "can play"}`, healthy ? (b.playable ? !b.idle : !!b.idle) && entry?.not_playing_this_week === (b.idle ?? null) : !b.idle, { b, entry });
    }
  }
  check("the pin has at least one idle bench player to read", idle > 0, idle);

  console.log("\n3. The prompt names the field");
  check("build-prompt tells Coach to say why", readFileSync("src/lib/coach/build-prompt.ts", "utf8").includes("not_playing_this_week"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.log(e);
  process.exit(1);
});
