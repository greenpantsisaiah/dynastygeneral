/**
 * The canonical registry is split by domain (docs/canonical/*.md) and
 * CANONICAL_SOURCES.md is a generated index, so a session reads a 15K index
 * plus one domain file instead of 209K (Option A, 2026-12-15).
 *
 * Fails when: the index is stale or hand-edited, an entry has no Canonical
 * line, a domain name repeats, or an entry is written into the index.
 *
 *   npx tsx --tsconfig tsconfig.json evals/canonical-index.test.ts
 */

import { readFileSync } from "node:fs";
import { INDEX_PATH, domainFiles, renderIndex } from "../scripts/canonical/render-index";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.error(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const index = readFileSync(INDEX_PATH, "utf8");
check(
  "CANONICAL_SOURCES.md matches docs/canonical/*.md",
  index === renderIndex(),
  "add or edit entries in docs/canonical/<file>.md, then run npx tsx scripts/canonical/render-index.ts",
);
check("the index holds no full entries", !/^### /m.test(index), "move the entry into docs/canonical/");

const files = domainFiles();
const all = files.flatMap((f) => f.entries);
check(`${all.length} entries across ${files.length} domain files`, all.length >= 100, "entries went missing in the split");

const seen = new Map<string, string>();
for (const e of all) {
  check(`"${e.name}" names its canonical`, e.canonical !== null, `${e.file} needs a "- **Canonical**:" line`);
  const prior = seen.get(e.name.toLowerCase());
  check(`"${e.name}" is listed once`, !prior, `also in ${prior}`);
  seen.set(e.name.toLowerCase(), e.file);
}

if (failures) {
  console.error(`\n${failures} canonical index check(s) failed`);
  process.exit(1);
}
console.log("\ncanonical index holds");
