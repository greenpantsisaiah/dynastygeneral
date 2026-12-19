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
 *   - from 2026-12-14 every entry grades Value and Delight, 0 to 10, each with
 *     a quoted line (Isaiah: "Deliver VALUE and DELIGHT. We should be grading
 *     our work based on those criteria"),
 *   - a surface's Value and Delight (and, before then, its P total) never
 *     drop below an earlier entry unless the entry says who approved the drop
 *     and why (the ratchet),
 *   - the tripwires carry no target (no invented length goal) and a ceiling
 *     no looser than what was measured.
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

type Grade = [number, string];
type Entry = { date: string; scorer: string; source: string; scores: Record<string, [number, string]>; value?: Grade; delight?: Grade; accepted_drop?: string };
const GRADED_FROM = "2026-12-14";
const file = JSON.parse(readFileSync("docs/team/principles/scores.json", "utf8")) as {
  principles: Record<string, string>;
  grades: Record<string, string>;
  surfaces: Record<string, { label: string; history: Entry[] }>;
};
const P = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"];

console.log("principles score");
check("value and delight are defined with anchors", ["value", "delight"].every((g) => (file.grades?.[g] ?? "").length > 60));
check("all eight principles are defined", P.every((p) => (file.principles[p] ?? "").length > 20));
for (const s of ["home", "league", "email", "coach"]) check(`${s} is scored`, !!file.surfaces[s]?.history?.length);

for (const [key, surface] of Object.entries(file.surfaces)) {
  let prev: number | null = null;
  const prevGrade: Record<string, number | null> = { value: null, delight: null };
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
    if (e.date >= GRADED_FROM) {
      for (const g of ["value", "delight"] as const) {
        const [n, why] = e[g] ?? [];
        check(`${tag}: ${g} is 0 to 10 with a quoted line`, typeof n === "number" && n >= 0 && n <= 10 && typeof why === "string" && why.trim().split(/\s+/).length >= 4);
        const last = prevGrade[g];
        if (last !== null && typeof n === "number") {
          check(`${tag}: ${g} ${n} is not below the last ${last} (or the drop is approved)`, n >= last || !!e.accepted_drop?.trim(), key);
        }
        if (typeof n === "number") prevGrade[g] = n;
      }
    }
  });
}

console.log("tripwires");
const budgets = JSON.parse(readFileSync("docs/team/principles/budgets.json", "utf8")) as {
  surfaces: Record<string, Record<string, { ceiling: number | null; measured: number; target?: unknown }>>;
};
for (const [s, metrics] of Object.entries(budgets.surfaces)) {
  for (const [m, b] of Object.entries(metrics)) {
    // A known-open pass/fail check (no numeric ceiling) must name its issue.
    if ("known_open" in b) {
      check(`${s} ${m}: known_open names what is open`, typeof (b as { known_open?: unknown }).known_open === "string");
      continue;
    }
    check(`${s} ${m}: no target (tripwires are not goals)`, !("target" in b));
    check(`${s} ${m}: ceiling is a number at or above the measured value`, typeof b.ceiling === "number" && b.ceiling >= b.measured);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
