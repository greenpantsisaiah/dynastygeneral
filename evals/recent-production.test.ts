/**
 * Recent production (src/lib/players/recent-production.ts): the "is he
 * playing?" read behind a named free agent and a seller line's "he would
 * start over your X" (design-qa on #332).
 *
 *   npx tsx --tsconfig tsconfig.json evals/recent-production.test.ts
 */

import { hasRecentRole, recentProductionReader, SCORED_WEEK_PTS } from "../src/lib/players/recent-production";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const rows = (pp: Record<string, number>) => [{ players_points: pp }];
const matchups = {
  9: rows({ a: 12, b: 0.4 }),
  10: rows({ a: 14 }),
  11: rows({ a: 3 }),
  12: rows({ a: 21.8, b: 1.0 }),
};

const r = recentProductionReader({ matchupsByWeek: matchups, throughWeek: 12 });
const a = r("a");
check("league rows: four known weeks, latest first", a?.known === 4 && a.lastWeek === 12 && a.last === 21.8, JSON.stringify(a));
check(`scored counts weeks at ${SCORED_WEEK_PTS}+ points`, a?.scored === 3);
check("3 of 4 scored weeks is a role", hasRecentRole(a));
const b = r("b");
check("a backup with 0.4 and 1.0 has no role", !!b && !hasRecentRole(b) && b.known === 2, JSON.stringify(b));
check("never rostered and no stats: unknown, not zero", r("c") === null);

const stats = new Map([[11, new Map([["c", 9]])], [12, new Map([["c", 22]])], [10, new Map<string, number>()]]);
const r2 = recentProductionReader({ matchupsByWeek: matchups, throughWeek: 12, statsByWeek: stats });
const c = r2("c");
check("weekly stats fill weeks he was not rostered; an empty stats week stays unknown", c?.known === 2 && c.last === 22 && c.scored === 2, JSON.stringify(c));
check("a week with stats but no line for him is a zero (he did not play)", r2("b")?.known === 3 && r2("b")?.avg === (0.4 + 0 + 1.0) / 3, JSON.stringify(r2("b")));
check("league rows win over stats for the same week", r2("a")?.last === 21.8);
check("per game skips zero weeks (a bye is not a bad game)", r2("b")?.perGame === 0.7 && r("a")?.perGame === 12.7);
check("games counts the weeks behind perGame, not the weeks read (a pickup has his own window)", r2("b")?.games === 2 && r("a")?.games === 4 && r2("b")?.known === 3, JSON.stringify([r("a"), r2("b")]));

console.log(`\n${passed} passed · ${failed} failed`);
if (failed) process.exit(1);
