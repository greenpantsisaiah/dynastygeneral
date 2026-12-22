/**
 * Writes INVARIANTS.md, the short index of every invariant, from the files in
 * docs/invariants/. The full rules load only when a task touches that part
 * (instructions architecture Option A, 2026-12-15).
 *   npx tsx scripts/invariants/render-index.ts          (write)
 *   npx tsx scripts/invariants/render-index.ts --check  (exit 1 if stale)
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");
export const INDEX_PATH = join(ROOT, "INVARIANTS.md");
export const PART_DIR = join(ROOT, "docs/invariants");

/** Files in reading order: data quirks first, then the rules built on them. */
const ORDER = ["sleeper-data.md", "architecture.md", "anti-patterns.md", "design-lessons.md"];

export interface InvariantPart {
  file: string;
  title: string;
  /** Section heading ("" for rules above any heading) to rule titles. */
  sections: { heading: string; rules: string[] }[];
}

export function parts(): InvariantPart[] {
  const files = readdirSync(PART_DIR).filter((f) => f.endsWith(".md"));
  const rank = (f: string) => (ORDER.includes(f) ? ORDER.indexOf(f) : ORDER.length);
  return files
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((f) => {
      const text = readFileSync(join(PART_DIR, f), "utf8");
      const title = (text.match(/^# Invariants: (.+)$/m)?.[1] ?? f).trim();
      const sections: InvariantPart["sections"] = [{ heading: "", rules: [] }];
      for (const line of text.split("\n")) {
        const h = line.match(/^#{2,4} (.+)$/);
        if (h) {
          sections.push({ heading: h[1].trim(), rules: [] });
          continue;
        }
        const r = line.match(/^- \*\*(.+?)\*\*/);
        if (r) sections[sections.length - 1].rules.push(r[1].replace(/[.:]$/, "").trim());
      }
      return { file: `docs/invariants/${f}`, title, sections: sections.filter((s) => s.rules.length) };
    });
}

export function renderIndex(): string {
  const all = parts();
  const count = all.reduce((n, p) => n + p.sections.reduce((m, s) => m + s.rules.length, 0), 0);
  const lines: string[] = [
    "# Dynasty General · Invariants",
    "",
    "Generated from `docs/invariants/*.md` by `scripts/invariants/render-index.ts`; CI fails if stale. Edit the part file, never this index.",
    "",
    `Hard-won knowledge about the data we read, the architecture we built and the mistakes we stopped making (${count} rules). Find the rule for what you touch, then read only that part (\`grep -n '<rule title>' docs/invariants/<file>.md\`). The pre-fix checklist is \`.claude/rules/engine.md\`; canonicals are in \`CANONICAL_SOURCES.md\`.`,
    "",
  ];
  for (const p of all) {
    lines.push(`## ${p.title} (\`${p.file}\`)`, "");
    for (const s of p.sections) {
      if (s.heading) lines.push(`- ${s.heading}: ${s.rules.join("; ")}`);
      else for (const r of s.rules) lines.push(`- ${r}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

if (require.main === module) {
  const check = process.argv.includes("--check");
  const next = renderIndex();
  const current = existsSync(INDEX_PATH) ? readFileSync(INDEX_PATH, "utf8") : "";
  if (check) {
    if (current !== next) {
      console.error("INVARIANTS.md is stale: run npx tsx scripts/invariants/render-index.ts (edit docs/invariants/*.md, not the index)");
      process.exit(1);
    }
    console.log("invariants index: fresh");
  } else {
    writeFileSync(INDEX_PATH, next);
    console.log(`wrote ${INDEX_PATH} (${next.length} chars)`);
  }
}
