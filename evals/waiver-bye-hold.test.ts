/**
 * Issue #818 (customer seats, Dec 18 and 19): on a playoff bye the "Checked waivers" hold said
 * "nobody on your bench should go for him: ... everyone else is projected to score" and then
 * "Keep Simi Fehoko, the would-be drop" (The Final Countdown, MacCheese13), and in Europa
 * (ladovina11) "Jalon Daniels is a young stash to hold ... Keep Jalon Daniels, the would-be drop".
 * Two answers in one paragraph, on a week with no game.
 *
 * Rules locked here, on the committed real-league capture, from those two managers' seats:
 *   1. A hold that names a would-be drop gives his reason alone: no bench scan beside him.
 *   2. The would-be drop appears at most once, and the hold's keep is the player the line names.
 *   3. On a playoff bye the line says which week it checked ("No claim in X for week N").
 *
 *   npx tsx --tsconfig tsconfig.json evals/waiver-bye-hold.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

// The two seats from the issue (the replay answers /user/<name> with snap.user).
const SEATS: [string, string][] = [
  ["MacCheese13", "942925945483186176"],
  ["ladovina11", "1132545318966460416"],
];

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const own = { ...snap.user };
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { playoffStatus } = await import("../src/lib/sleeper/playoff-status");
  const holds: { where: string; line: string; keep: string | null; bye: number | null }[] = [];
  for (const [seat, uid] of SEATS) {
    (snap as { user: typeof own }).user = { user_id: uid, username: seat, display_name: seat };
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      console.log = () => {};
      const { leagues } = await buildBriefLeagues({
        username: seat, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
        now: new Date(new Date(snap.captured_at).getTime() + 3600_000), lastCalls: [],
      });
      console.log = log;
      for (const l of leagues) {
        const entry = snap.leagues.find((e) => e.league.league_id === l.leagueId);
        const roster = entry?.rosters.find((r) => r.owner_id === uid || (r.co_owners ?? []).includes(uid));
        const settings = entry?.league.settings as Record<string, unknown> | undefined;
        const start = Number(settings?.playoff_week_start ?? 0);
        // The week the brief reads ahead: Sleeper's current NFL week (results week + 1 in build-brief).
        const st = roster && entry?.winners_bracket
          ? playoffStatus({ playoffWeekStart: start, roundType: Number(settings?.playoff_round_type ?? 0), rosterId: roster.roster_id as number, winners: entry.winners_bracket as never, losers: (entry.losers_bracket ?? []) as never, week: ns.week })
          : null;
        for (const h of l.waiverHolds ?? []) holds.push({ where: `${seat} · ${l.leagueName.trim()}`, line: h.line, keep: h.keep?.name ?? null, bye: st?.kind === "bye" ? st.next?.week ?? null : null });
      }
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
    }
  }
  (snap as { user: typeof own }).user = own;

  check("the replay produced hold lines from both seats", SEATS.every(([s]) => holds.some((h) => h.where.startsWith(`${s} ·`))), holds.map((h) => h.where));
  for (const name of ["MacCheese13 · The Final Countdown", "ladovina11 · Europa"]) {
    check(`${name}: a hold line is printed`, holds.some((h) => h.where === name), holds.map((h) => h.where));
  }

  console.log("\n1. A hold that names a would-be drop gives one answer");
  for (const h of holds) {
    const drops = (h.line.match(/the would-be drop/g) ?? []).length;
    check(`${h.where}: no bench scan beside the would-be drop`, !(drops && /should go for|everyone else is projected|everyone on your bench/.test(h.line)), h.line);
    check(`${h.where}: the would-be drop at most once`, drops <= 1, h.line);
  }

  console.log("\n2. The hold's keep is the player the line names");
  for (const h of holds) {
    const named = /Keep (.+?), the would-be drop/.exec(h.line)?.[1] ?? null;
    check(`${h.where}: keep matches the line`, named === h.keep, { line: h.line, keep: h.keep });
  }

  console.log("\n3. On a playoff bye the line says which week it checked");
  const byes = holds.filter((h) => h.bye != null);
  check("both issue leagues are on a bye in this capture", ["MacCheese13 · The Final Countdown", "ladovina11 · Europa"].every((w) => byes.some((h) => h.where === w)), byes.map((h) => h.where));
  for (const h of byes) check(`${h.where}: "for week ${h.bye}"`, h.line.includes(`for week ${h.bye}:`), h.line);
  for (const h of holds.filter((x) => x.bye == null)) check(`${h.where}: no week named when this week has a game`, !/ for week \d+:/.test(h.line), h.line);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(`${a.join(" ")}\n`);
  console.error(err);
  process.exit(1);
});
