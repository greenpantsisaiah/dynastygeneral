/**
 * Issues #828 and #829 (customer seats, Dec 18): a league name that ends in a period ("12 Man.", "777.")
 * sat mid-sentence in the weekly brief: "the lowest-value player on your 12 Man. bench" reads as a sentence
 * end on a phone, and "the claim in 777.?" doubled the mark. The fix builds those sentences from parts with
 * no league name inside them, and the brief lint now holds any league name ending in "." that is followed by
 * a colon, a question mark or "bench".
 *
 * Locked on the committed real-league capture (Dec 15 pin, week 15, Sleeper projections replayed) from three seats:
 * izzydabomb (12 Man.), Shhhh777 (Europa, 12 Man.) and thomas798354 (777.).
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-name-marks.test.ts
 */
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

const SEATS: [string, string][] = [
  ["izzydabomb", ""],
  ["Shhhh777", "1269133136407568384"],
  ["thomas798354", "1265314664598736896"],
];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const { leagueNameMarkFindings } = await import("../src/lib/email/trade-desk/lint");
  let dottedLeagues = 0;
  let claimLines = 0;
  // The Dec 15 pin (one snapshot per process: the projection cache is module-level, so a second capture
  // in the same run would read the first one's projections). The 12 Man. McMillan drop line itself is
  // locked word for word, on the real roster, by evals/drop-call-empty-spot.test.ts.
  for (const [label, snap, now] of [["Dec 15 pin", loadPlayoffWeekSnapshot(), new Date("2026-12-15T15:00:00Z")]] as const) {
    console.log(`\n== ${label}`);
    const own = { ...snap.user };
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const at = now ?? new Date(snap.captured_at);
    const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    for (const [seat, uid] of SEATS) {
      (snap as { user: typeof own }).user = uid ? { user_id: uid, username: seat, display_name: seat } : own;
      const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
      try {
        console.log = () => {};
        const { leagues, resultsWeek } = await buildBriefLeagues({
          username: seat, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: at, lastCalls: [],
        });
        const brief = composeWeeklyBrief({
          ownerName: briefOwnerName(seat, seat), sleeperUsername: seat, tier: "pro", leagues, resultsWeek,
          nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
          appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?preview=1",
          mailingAddress: "1 Sample Street, Chicago, IL (sample render)", sendDate: at, preview: true,
        });
        console.log = log;
        console.log(`\n${seat}`);
        const dotted = leagues.map((l) => l.leagueName.trim()).filter((n) => n.endsWith("."));
        dottedLeagues += dotted.length;
        for (const l of leagues) {
          for (const c of (l as { waivers?: { dropWhy?: string | null }[] }).waivers ?? []) {
            claimLines++;
            const why = c.dropWhy ?? "";
            for (const n of dotted) check(`${seat} · ${l.leagueName.trim()}: drop line has no "${n}" mid-sentence`, !new RegExp(`${esc(n)}(?: bench\\b|[:?])`).test(why), why);
          }
        }
        for (const n of dotted) {
          const bad = new RegExp(`${esc(n)}(?:[:?]| bench\\b)`);
          check(`${seat}: brief text has no "${n}" before a mark or "bench"`, !bad.test(brief.text), brief.text.match(new RegExp(`[^\\n]{0,40}${esc(n)}(?:[:?]| bench)[^\\n]{0,20}`))?.[0]);
          check(`${seat}: brief HTML has no "${n}" before a mark or "bench"`, !bad.test(brief.html));
        }
        check(`${seat}: brief lint has no league-name mark finding`, !brief.lint.some((f) => /after a league name ending/.test(f)), brief.lint);
      } finally {
        console.log = log;
        (restore as unknown as (() => void) | undefined)?.();
      }
    }
    (snap as { user: typeof own }).user = own;
  }
  check("the replay covered leagues whose names end in a period", dottedLeagues >= 2, dottedLeagues);
  check("the replay produced claim drop lines to check", claimLines > 0, claimLines);

  console.log("\nThe lint holds the #828 and #829 shapes");
  for (const [label, body] of [
    ["the #828 drop line", "Josh Cameron is the lowest-value player on your 12 Man. bench."],
    ["the #829 reply ask", "Reply yes to make the claim in 12 Man.?"],
    ["the #739 colon", "No claim in 12 Man.: checked waivers."],
  ] as const) {
    check(`${label} is held`, leagueNameMarkFindings(["12 Man."], [body]).length === 1, body);
  }
  check("the bridged form passes", leagueNameMarkFindings(["12 Man."], ["No claim in 12 Man. this week: checked waivers."]).length === 0);
  check("a comma after the name passes (as after Jr.)", leagueNameMarkFindings(["777."], ["In 777., start Okonkwo."]).length === 0);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(err);
  process.exit(1);
});
