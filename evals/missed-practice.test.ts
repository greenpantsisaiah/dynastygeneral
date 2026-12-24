/**
 * A Questionable starter who sat out practice is not counted like any other (#1130, Finders
 * Keepers, 2026-12-24): the page said "Keep Carnell Tate in over Konata Mumpfield" at a 7 in 10
 * chance, when he had not practiced and the call locked before his news.
 *
 * Runs his exact numbers through the call, then the live loader on the pinned Dec 12 capture with
 * a practice report added for every early hold it makes.
 */
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch, PRACTICE_REPORT_HEADER } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

type Row = { name: string; pos: string; team: string };
/** Rows as nflverse publishes them ("LA" for the Rams), each a missed practice on the final report of `week`. */
const csv = (week: number, rows: Row[], practice = "Did Not Participate In Practice", injury = "Ankle", status = "Questionable") =>
  [PRACTICE_REPORT_HEADER, ...rows.map((r) => `2026,REG,REG,${r.team === "LAR" ? "LA" : r.team},${week},00-0000000,${r.pos},${r.name},,,,,${status},${injury},,${practice}`)].join("\n");

async function main() {
  const { earlyCallFor, PLAY_RATE, PLAY_RATE_MISSED_PRACTICE } = await import("../src/lib/email/game-day/lineup");
  const { parseMissedPractice, practiceKey } = await import("../src/lib/players/practice-report");

  // His row as published on Dec 24, 2026: no game status yet, so he may still practice.
  const tate = "2026,REG,REG,TEN,16,00-0041438,WR,Carnell Tate,Carnell,Tate,,,,Ankle,,Did Not Participate In Practice";
  check("Tate's midweek row, before the final report, does not count", parseMissedPractice([PRACTICE_REPORT_HEADER, tate].join("\n"), 16)!.size === 0);
  const final = tate.replace("Tate,,,,Ankle", "Tate,Ankle,,Questionable,Ankle");
  const missed = parseMissedPractice([PRACTICE_REPORT_HEADER, final].join("\n"), 16)!;
  check("the same row with a final game status reads as a missed practice", missed.has(practiceKey("Carnell Tate", "WR", "TEN")));
  check("and only in its own week", parseMissedPractice([PRACTICE_REPORT_HEADER, final].join("\n"), 15)!.size === 0);

  // 11.5 points at 7 in 10 is 16.3 if he plays; Mumpfield 10.9.
  const side = (proj: number) => ({ ppg: null, proj });
  const before = earlyCallFor({ injury: "Questionable", ...side(16.3) }, side(10.9));
  const after = earlyCallFor({ injury: "Questionable", missedPractice: true, ...side(16.3) }, side(10.9));
  check("with no practice news the tag's average still decides (keep, 11.5 to 10.9)", !before.start && before.playRate === PLAY_RATE.Questionable, before);
  check("Tate with no practice: start Mumpfield", after.start && after.playRate === PLAY_RATE_MISSED_PRACTICE, after);
  check("a missed practice never raises a Doubtful player's chance", earlyCallFor({ injury: "Doubtful", missedPractice: true, ...side(16.3) }, side(10.9)).playRate === PLAY_RATE.Doubtful);

  const one = [{ name: "Some One", pos: "WR", team: "LAR" }];
  check("a Rams row joins Sleeper's team code", parseMissedPractice(csv(14, one), 14)!.has(practiceKey("Some One", "WR", "LAR")));
  check("limited practice is not a missed practice", parseMissedPractice(csv(14, one, "Limited Participation in Practice"), 14)!.size === 0);
  check("a rest day is not a missed practice", parseMissedPractice(csv(14, one, undefined, "Not injury related - resting player"), 14)!.size === 0);
  check("a file with other columns is a failed read, not an empty one", parseMissedPractice("a,b\n1,2", 14) === null);

  // The live loader on real leagues: the same early holds with a missed practice on the report.
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { earlyReason, namerFor } = await import("../src/lib/email/game-day/panel");
  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  const now = new Date("2026-12-12T16:00:00Z");
  const run = async (report?: string) => {
    const restore = installSnapshotFetch({ ...snap, practice_report_csv: report }, { sleeperWeeks: true });
    try {
      const r = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, logTag: "missed-practice", claimAdds: new Map() });
      if ("error" in r) throw new Error(r.error);
      return r.panel.leagues.flatMap((l) => l.fixes.filter((f) => f.kind === "game_time" && f.earlyCall && f.starter?.injury === "Questionable").map((f) => ({ l, f })));
    } finally {
      restore();
    }
  };
  const plain = await run();
  check("the capture holds early calls on Questionable starters", plain.length > 0);
  const report = csv(ns.week, plain.map(({ f }) => ({ name: f.starter!.name, pos: f.starter!.pos!, team: f.starter!.team! })));
  const told = await run(report);
  for (const { l, f } of plain) {
    const t = told.find((x) => x.l.leagueName === l.leagueName && x.f.starter!.id === f.starter!.id);
    const c = t?.f.earlyCall;
    const label = `${l.leagueName}: ${f.starter!.name}`;
    check(`${label} counts at the missed-practice rate`, c?.playRate === PLAY_RATE_MISSED_PRACTICE, c);
    if (!t || !c) continue;
    check(`${label}: the call follows the lower number`, c.thinFallbackGames != null || c.start === c.fallback > c.starter * PLAY_RATE_MISSED_PRACTICE, c);
    const words = earlyReason(t.f, namerFor(t.l));
    check(`${label}: the reason says why, in 30 words or fewer`, words.split(/\s+/).length <= 30 && (!/chance he plays/.test(words) || /a 4 in 10 chance he plays after missing practice/.test(words)), words);
    console.log(`      ${words}`);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
