/**
 * Issues #872 and #873 (design-qa advisories A and D on #865): the "No clear swap" line printed two players'
 * expected points as "the engine expects 8.9 to 9.5", which reads as one player's range, and said "under the
 * 2 points a move needs" even when the starter was the one ahead. Its unrated-bench branch dropped the
 * starter's rate. Every number now sits beside its own name, the verdict follows the numbers, and each side
 * prints its rate or why it has none. The real-league check is in evals/game-day-baseline.test.ts.
 *
 *   npx tsx --tsconfig tsconfig.json evals/season-leader-line.test.ts
 */
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const P = await import("../src/lib/email/game-day/panel");
  type LL = import("../src/lib/email/game-day/lineup").LeagueLineup;
  type SL = import("../src/lib/email/game-day/panel").SeasonLeader;
  const l = { leagueName: "Europa", rosterNames: ["Josh Meyers", "Jordan Addison"], asOf: new Date("2026-12-19T16:00:00Z"), fixes: [], swaps: [] } as unknown as LL;
  const base: SL = { bench: "Josh Meyers", starter: "Jordan Addison", benchPpg: 12.4, starterPpg: 11.0, games: 6, starterGames: 9, benchRate: 11.2, starterRate: 10.8, benchProj: 8.2, starterProj: 9.1, benchExp: 8.9, starterExp: 9.5 };

  const ahead = P.seasonLeaderLine(base, l);
  check("both expected numbers sit beside their names (#872)", /the engine expects Meyers 8\.9 and Addison 9\.5/.test(ahead), ahead);
  check("no number pair reads as a range", !/\d\.\d to \d/.test(ahead), ahead);
  check("the starter ahead is said plainly, not 'under the bar'", /so it has Addison ahead$/.test(ahead) && !/a move needs/.test(ahead), ahead);
  check("the shrunk rates name each player", /\(Meyers 11\.2 and Addison 10\.8 adjusted for sample size\)/.test(ahead), ahead);
  check("Sleeper's projections follow the engine's numbers, in the same order", /Meyers 8\.9 and Addison 9\.5 this week from Sleeper's 8\.2 and 9\.1, /.test(ahead), ahead);

  const benchEdge = P.seasonLeaderLine({ ...base, benchExp: 10.1, starterExp: 9.5 }, l);
  check("a bench edge under the bar still says so", /the engine expects Meyers 10\.1 and Addison 9\.5 this week from Sleeper's 8\.2 and 9\.1, under the 2 points a move needs$/.test(benchEdge), benchEdge);

  const unratedBench = P.seasonLeaderLine({ ...base, games: 2, benchRate: null }, l);
  check("an unrated bench player keeps the starter's rate (#873)", /\(Meyers has 2 games for you; Addison 10\.8 adjusted for sample size\)/.test(unratedBench), unratedBench);
  const unratedStarter = P.seasonLeaderLine({ ...base, starterGames: 1, starterRate: null }, l);
  check("an unrated starter is named with his games", /\(Meyers 11\.2 adjusted for sample size; Addison has 1 game for you\)/.test(unratedStarter), unratedStarter);
  const neither = P.seasonLeaderLine({ ...base, games: 2, benchRate: null, starterGames: 0, starterRate: null }, l);
  check("neither rated: both say why", /\(Meyers has 2 games for you; Addison has no games for you\)/.test(neither), neither);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
