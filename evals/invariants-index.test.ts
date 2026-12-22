/**
 * INVARIANTS.md is a generated index of the rules in docs/invariants/*.md,
 * so a session reads a 5K index and one part instead of 49K (Option A,
 * 2026-12-15).
 *
 * Fails when: the index is stale or hand-edited, a part has no rules, or a
 * rule title repeats (two homes for one rule).
 *
 *   npx tsx --tsconfig tsconfig.json evals/invariants-index.test.ts
 */

import { readFileSync } from "node:fs";
import { INDEX_PATH, parts, renderIndex } from "../scripts/invariants/render-index";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.error(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

check(
  "INVARIANTS.md matches docs/invariants/*.md",
  readFileSync(INDEX_PATH, "utf8") === renderIndex(),
  "edit docs/invariants/<file>.md, then run npx tsx scripts/invariants/render-index.ts",
);

const all = parts();
const seen = new Map<string, string>();
let count = 0;
for (const p of all) {
  const rules = p.sections.flatMap((s) => s.rules);
  count += rules.length;
  check(`${p.file} holds rules`, rules.length > 0);
  for (const r of rules) {
    const key = r.toLowerCase();
    const prior = seen.get(key);
    check(`"${r}" has one home`, !prior, `also in ${prior}; keep the fuller one and delete the other`);
    seen.set(key, p.file);
  }
}
check(`${count} rules across ${all.length} parts`, count >= 80, "rules went missing in the split");

if (failures) {
  console.error(`\n${failures} invariants index check(s) failed`);
  process.exit(1);
}
console.log("\ninvariants index holds");
