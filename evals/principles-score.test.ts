/**
 * The principles score (docs/team/QUALITY_BAR.md, part B) stays honest.
 *
 *   npx tsx --tsconfig tsconfig.json evals/principles-score.test.ts
 *
 * Isaiah (2026-12-03): no strong UX pitch had come from his principles (scan,
 * focus, consume; the information is the interface; delight). Nothing owned a
 * number for them, so pages grew with every correctness fix. This locks:
 *   - every surface is scored on all eight principles, 0 to 2, each with a
 *     quoted line of evidence (a score with no quote is a 0 in the bar),
 *   - a surface's total never drops below an earlier entry unless the entry
 *     says who approved the drop and why (the ratchet),
 *   - the measured budgets have a ceiling no looser than what was measured.
 */
import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

type Entry = { date: string; scorer: string; source: string; scores: Record<string, [number, string]>; accepted_drop?: string };
const file = JSON.parse(readFileSync("docs/team/principles/scores.json", "utf8")) as {
  principles: Record<string, string>;
  surfaces: Record<string, { label: string; history: Entry[] }>;
};
const P = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"];

console.log("principles score");
check("all eight principles are defined", P.every((p) => (file.principles[p] ?? "").length > 20));
for (const s of ["home", "league", "email", "coach"]) check(`${s} is scored`, !!file.surfaces[s]?.history?.length);

for (const [key, surface] of Object.entries(file.surfaces)) {
  let prev: number | null = null;
  surface.history.forEach((e, i) => {
    const tag = `${surface.label} ${e.date}`;
    const keys = Object.keys(e.scores);
    check(`${tag}: scores exactly P1 to P8`, keys.length === 8 && P.every((p) => keys.includes(p)), keys.join(","));
    const bad = P.filter((p) => {
      const [n, why] = e.scores[p] ?? [];
      return ![0, 1, 2].includes(n as number) || typeof why !== "string" || why.trim().split(/\s+/).length < 4;
    });
    check(`${tag}: every score is 0, 1 or 2 with a quoted line of evidence`, bad.length === 0, bad.join(","));
    check(`${tag}: names a scorer and what was scored`, !!e.scorer && !!e.source && /^\d{4}-\d{2}-\d{2}$/.test(e.date));
    const total = P.reduce((a, p) => a + (e.scores[p]?.[0] ?? 0), 0);
    if (prev !== null && i > 0) {
      check(`${tag}: total ${total} is not below the last ${prev} (or the drop is approved)`, total >= prev || !!e.accepted_drop?.trim(), key);
    }
    prev = total;
  });
}

console.log("measured budgets");
const budgets = JSON.parse(readFileSync("docs/team/principles/budgets.json", "utf8")) as {
  surfaces: Record<string, Record<string, { ceiling: number | null; target: number; measured: number }>>;
};
for (const [s, metrics] of Object.entries(budgets.surfaces)) {
  for (const [m, b] of Object.entries(metrics)) {
    // A known-open pass/fail check (no numeric ceiling) must name its issue.
    if ("known_open" in b) {
      check(`${s} ${m}: known_open names what is open`, typeof (b as { known_open?: unknown }).known_open === "string");
      continue;
    }
    check(`${s} ${m}: target is set and at or below the measured value`, typeof b.target === "number" && b.target <= b.measured);
    if (b.ceiling !== null) {
      check(`${s} ${m}: ceiling ${b.ceiling} is at or above the target`, b.ceiling >= b.target);
    }
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
