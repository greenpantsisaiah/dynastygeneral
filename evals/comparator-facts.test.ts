/**
 * Every number on an inflection-card example matches nflverse, and no
 * example claims a record (#1114: "86 catches, a rookie tight end record"
 * outlived the record by two seasons; three rows counted games with a stat as
 * games played).
 *
 *   npx tsx --tsconfig tsconfig.json evals/comparator-facts.test.ts
 *
 * Facts: evals/fixtures/inflection/comparator-facts.json, written by
 * scripts/build-comparator-facts.ts.
 */
import { readFileSync } from "node:fs";
import { ALL_SOURCED_COMPARATORS } from "../src/lib/engine/inflection/comparators";
import { comparatorFaults, type ComparatorFacts } from "./lib/comparator-facts";

const facts = JSON.parse(readFileSync("evals/fixtures/inflection/comparator-facts.json", "utf8")) as ComparatorFacts;
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

console.log("\n── 1. Every comparator line matches nflverse ──");
for (const c of ALL_SOURCED_COMPARATORS) {
  const faults = comparatorFaults(c, facts);
  check(`${c.player} ${c.year}`, faults.length === 0, faults.join("; "));
}

console.log("\n── 2. The check catches the lines that shipped wrong ──");
const shipped = [
  { player: "Sam LaPorta", year: 2023, pick: 34, outcome_summary: "86 catches, a rookie tight end record, as the No. 34 pick." },
  { player: "Jalen Tolbert", year: 2022, pick: 88, outcome_summary: "2 catches for 12 yards in 3 games as the No. 88 pick." },
  { player: "Kendre Miller", year: 2023, pick: 71, outcome_summary: "156 rushing yards in 7 games as the No. 71 pick." },
  { player: "Kyren Williams", year: 2022, pick: 164, outcome_summary: "139 rushing yards in 8 games as the No. 164 pick." },
  { player: "Clyde Edwards-Helaire", year: 2020, pick: 32, outcome_summary: "803 rushing yards and 4 touchdowns as the No. 32 pick." },
];
for (const c of shipped) {
  const faults = comparatorFaults(c, facts);
  check(`${c.player}: the old line fails`, faults.length === 1, faults.join("; ") || "no fault found");
}
check(
  "a number no rule reads is a fault, not a pass",
  comparatorFaults({ player: "Sam LaPorta", year: 2023, pick: 34, outcome_summary: "120 targets as the No. 34 pick." }, facts).length === 1,
);
check(
  "a player with no facts is a fault, not a pass",
  comparatorFaults({ player: "Nobody Real", year: 2023, outcome_summary: "A quiet year." }, facts).length === 1,
);

console.log(`\n${passed} passed · ${failed} failed`);
if (failed > 0) process.exit(1);
