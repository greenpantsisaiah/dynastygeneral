/**
 * #1099: the nightly Coach journey reported a production failure because it
 * read "CT. Then" and "CT. Daniels" out of /home's line as player names. The
 * same reader made the league-page journey pass on any page that printed
 * "CT. Then". Checked here on every lineup line the committed real-league
 * captures produce for /home.
 *
 *   npx tsx --tsconfig tsconfig.json evals/journey-home-move-names.test.ts
 */
import { loadOr39Snapshot, loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { lineupMoves as readMoves, movePlayers, namesPlayer } from "../scripts/lib/home-move-names.cjs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// The exact line from the failed run (12 Man., Dec 22).
const live =
  "start Johnson for Barkley (out) by Thu 7:15 PM CT. Then start Fields for Tate (out) by Sun 3:05 PM CT. Check Daniels or Hill after inactives. Auto-subs are on here, so Sleeper can swap in a bench player if he is ruled inactive.";
check("the Dec 22 line reads as its two starters", same(movePlayers(live), ["Johnson", "Fields"]), JSON.stringify(movePlayers(live)));
check("an answer that gives the move passes", movePlayers(live).some((n) => namesPlayer("Start Emmett Johnson for Saquon Barkley before Thursday 7:15 PM CT.", n)));
check("an answer that only repeats the clock fails", !movePlayers(live).some((n) => namesPlayer("Your lineup locks Thu 7:15 PM CT. Then check Daniels.", n)));
check("a surname inside another word is not him", !namesPlayer("Johnsonville is a sausage.", "Johnson"));
check("a full name matches the surname form", namesPlayer("start Rodriguez for Charbonnet", "Chris Rodriguez Jr."));

// Shapes a quiet week may not produce.
const shapes: [string, string[]][] = [
  ["put Tank Bigsby in the empty FLEX slot by Sun 12:00 PM CT.", ["Tank Bigsby"]],
  ["fill the empty QB with free agent Marcus Mariota, dropping Josh Cuevas, by Sun 12:00 PM CT.", ["Marcus Mariota"]],
  ["replace Tate (out) with free agent Devaughn Vele, dropping Tyjae Spears, by Sun 12:00 PM CT.", ["Devaughn Vele"]],
  ["replace Ja'Marr Chase (bye) by Sun 12:00 PM CT, no free agent fits.", ["Ja'Marr Chase"]],
  ["start Amon-Ra St. Brown over D.K. Metcalf by Sun 12:00 PM CT.", ["Amon-Ra St. Brown"]],
];
for (const [line, want] of shapes) check(`reads "${line}"`, same(movePlayers(line), want), JSON.stringify(movePlayers(line)));

async function realLeagues() {
  const ow = console.warn;
  const oe = console.error;
  let lines = 0;
  for (const [label, snap] of [
    ["latest", loadRealLeagueSnapshot("izzydabomb", { allowStale: true })],
    ["Dec 19", loadOr39Snapshot()],
    ["regular season", loadRegularSeasonSnapshot()],
  ] as const) {
    installSnapshotFetch(snap, { sleeperWeeks: true });
    const { loadWeekInputs } = await import("../src/lib/decisions/week-decisions");
    const nfl = snap.nfl_state as { week: number; season: string; season_type: string };
    console.warn = () => {};
    console.error = () => {};
    const inputs = await loadWeekInputs({ username: "izzydabomb", season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now: new Date(snap.captured_at), logTag: "journey-home-move-names" }).finally(() => {
      console.warn = ow;
      console.error = oe;
    });
    for (const r of inputs.lineups?.rows ?? []) {
      const count = Number(r.verdict.match(/^Make (\d+) changes?: /)?.[1] ?? 0);
      if (!count) continue;
      lines++;
      const read = readMoves(r.verdict);
      check(`${label}, ${r.leagueName}: one read per move`, read.length === count, `${r.verdict} read as ${JSON.stringify(read)}`);
      const known = Object.values(snap.players as Record<string, { full_name?: string }>).map((p) => p.full_name ?? "");
      const strangers = movePlayers(r.verdict).filter((n) => !known.some((k) => k.endsWith(n) || k.replace(/\s+(Jr|Sr|II|III|IV)\.?$/, "").endsWith(n)));
      check(`${label}, ${r.leagueName}: every name is a player`, strangers.length === 0, strangers.join(", "));
    }
  }
  check("the captures produced lineup lines to read", lines >= 6, `${lines} lines`);
}

realLeagues().then(() => {
  console.log(`journey-home-move-names: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
