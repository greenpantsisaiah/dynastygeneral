/**
 * Issue #798 (customer seats, Thu Dec 17): in a playoff week the "Checked waivers" hold led with the
 * highest-value free agent, a backup QB with no projection (Europa: "Mac Jones (QB) no projection"),
 * and ended with "Keep Courtland Sutton, projected for 5.1 points a week": a bench player nobody had
 * proposed cutting (777.: "Keep Brevyn Spann-Ford, projected for 1.2 points a week").
 *
 * Rules locked here, on the committed real-league capture (week 15, Sleeper's projections replayed),
 * from three managers' seats (izzydabomb, Shhhh777 in Europa and 12 Man., thomas798354 in 777.):
 *   1. In a week that counts, with projections, a hold never names a free agent with no projection
 *      while a projected one exists; when no free agent clears the lineup edge, the line names the one
 *      closest to the lineup with both numbers (the brief's checked wording, one sentence builder).
 *   2. "Keep X" never appears on its own: a keep is printed only as the would-be drop, and says so.
 *   4. A projected-points figure in a hold or a claim always names its window (#868: the brief's two-week
 *      mean "9.3 points a week" for Rico Dowdle read as a second number beside Game Day's "projected 8.4").
 *
 *   npx tsx --tsconfig tsconfig.json evals/waiver-hold-line.test.ts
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

// Each seat sees the same leagues from its own roster (the replay answers /user/<name> with snap.user).
const SEATS: [string, string][] = [
  ["izzydabomb", ""],
  ["Shhhh777", "1269133136407568384"],
  ["thomas798354", "1265314664598736896"],
];

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  // The Dec 15 week-15 cases this file names (incident #854: the live refresh moved past them).
  const snap = loadPlayoffWeekSnapshot();
  const own = { ...snap.user };
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const lines = new Map<string, string[]>();
  const claimText: string[] = [];
  for (const [seat, uid] of SEATS) {
    (snap as { user: typeof own }).user = uid ? { user_id: uid, username: seat, display_name: seat } : own;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      console.log = () => {};
      const { leagues } = await buildBriefLeagues({
        username: seat, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
        now: new Date("2026-12-15T15:00:00Z"), lastCalls: [],
      });
      console.log = log;
      for (const l of leagues) claimText.push(JSON.stringify(l.waiverClaims ?? []));
      for (const l of leagues) for (const h of l.waiverHolds ?? []) lines.set(`${seat} · ${l.leagueName.trim()}`, [...(lines.get(`${seat} · ${l.leagueName.trim()}`) ?? []), h.line]);
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
    }
  }
  (snap as { user: typeof own }).user = own;
  // thomas798354's 777. gets a claim since #805 (Chig Okonkwo for the hurt TE), not a hold line;
  // evals/waiver-hurt-starter-projection.test.ts locks that claim.
  const holdSeats = SEATS.filter(([s]) => s !== "thomas798354");
  check("the replay produced hold lines from izzydabomb's and Shhhh777's seats", holdSeats.every(([s]) => [...lines.keys()].some((k) => k.startsWith(`${s} ·`))), [...lines.keys()]);
  check("thomas798354 · 777.: no hold line, the hurt TE gets a claim (#805)", !lines.has("thomas798354 · 777."), lines.get("thomas798354 · 777."));

  console.log("\n1. A projected week never leads with a free agent who has no projection");
  for (const [where, ls] of lines) {
    for (const line of ls) {
      const projected = /is expected to score|Sleeper points this week|by Sleeper's projection/.test(line);
      if (!projected) continue;
      check(`${where}: no "no projection" headline`, !/no Sleeper projection|\) no projection vs/.test(line), line);
    }
  }
  const europa = lines.get("Shhhh777 · Europa")?.[0] ?? "";
  check("Shhhh777 · Europa: the line names the free agent closest to the lineup, with both numbers", /the closest to your lineup, .+ is expected to score \d+\.\d points this week, .+\(\d+\.\d\), under the 2-point edge a lineup change needs\. .*Sleeper's/.test(europa), europa);
  check("Shhhh777 · Europa: Mac Jones (no projection) is not the check", !europa.includes("Mac Jones"), europa);

  console.log('\n2. "Keep X" only as the would-be drop, and it says so');
  for (const [where, ls] of lines) {
    for (const line of ls) {
      check(`${where}: no bare "Keep X"`, !/\bKeep [A-Z]/.test(line.replace(/Keep [^,]*, the would-be drop/g, "")), line);
      if (/the would-be drop/.test(line)) check(`${where}: the would-be drop keeps his projection`, /Keep [A-Z][^,]*, the would-be drop(, projected for [\d.]+ points a week( over the next \d+ weeks?)?|, (a young stash|bench depth) to hold|, who will not score but is worth at least as much as (him|either of them|any of them))?\.$/.test(line), line);
    }
  }
  const thomas = (lines.get("thomas798354 · 777.") ?? []).join(" | ");

  console.log("\n4. Every projected-points figure names its window (#868)");
  const texts = [...[...lines.values()].flat(), ...claimText];
  const figures = texts.flatMap((t) => t.match(/projected for [\d.]+ points[^,.;"]*/g) ?? []);
  // The figures this replay used to print were for out-of-race dynasty teams, which now argue from next season
  // (OR38, evals/next-season-moves.test.ts), so the one builder of the phrase is checked on its own too.
  const { projectedPtsLine } = await import("../src/lib/roster/roster-room");
  figures.push(projectedPtsLine({ weeks: 2, of: 2, perWeek: 9.3 }) ?? "none", projectedPtsLine({ weeks: 1, of: 1, perWeek: 7.2 }) ?? "none");
  for (const f of figures) check(`"${f}" names its window`, /points (a week over the next \d+ weeks|in the coming week)$/.test(f), f);
  check("thomas798354 · 777.: no line tells him to keep Brevyn Spann-Ford", !/Keep Brevyn Spann-Ford/.test(thomas), thomas);

  console.log("\n3. The comparison word follows the printed numbers (#919: \"7.9, under ... (7.9)\")");
  const { startWords } = await import("../src/lib/email/trade-desk/waivers");
  const vs = { id: "x", name: "Sam LaPorta", pts: 7.9, rank: 1 };
  check('a printed tie reads "level with"', /7\.9 points this week, level with your best TE, Sam LaPorta \(7\.9\)/.test(startWords({ addPts: 7.94, vs, gap: 0 }, "TE")), startWords({ addPts: 7.94, vs, gap: 0 }, "TE"));
  check('a printed shortfall reads "under"', /, under your best TE/.test(startWords({ addPts: 7.5, vs, gap: -0.4 }, "TE")));
  check('a printed edge reads "N over"', /, 0\.4 over your best TE/.test(startWords({ addPts: 8.3, vs, gap: 0.4 }, "TE")));
  let compared = 0;
  for (const [where, ls] of lines) {
    for (const line of ls) {
      for (const m of line.matchAll(/expected to score (\d+\.\d) points this week, (under|level with|(\d+\.\d) over) [^(]*\((?:[A-Z]+, )?(\d+\.\d)\)/g)) {
        compared++;
        const a = Number(m[1]);
        const b = Number(m[4]);
        const d = Math.round((a - b) * 10) / 10;
        const ok = m[2] === "under" ? d < 0 : m[2] === "level with" ? d === 0 : Number(m[3]) === d && d > 0;
        check(`${where}: "${m[2]}" matches ${a} vs ${b}`, ok, line);
      }
    }
  }
  check("the replay printed at least one comparison to check", compared >= 1, compared);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(err);
  process.exit(1);
});
