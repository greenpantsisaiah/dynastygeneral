/**
 * Writes CANONICAL_SOURCES.md, the short index of every canonical, from the
 * per-domain files in docs/canonical/. The full entries live in those files
 * and load only when a task needs that domain (instructions architecture
 * Option A, 2026-12-15).
 *   npx tsx scripts/canonical/render-index.ts          (write)
 *   npx tsx scripts/canonical/render-index.ts --check  (exit 1 if stale)
 */

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");
export const INDEX_PATH = join(ROOT, "CANONICAL_SOURCES.md");
export const DOMAIN_DIR = join(ROOT, "docs/canonical");

export interface CanonicalEntry {
  file: string;
  name: string;
  canonical: string | null;
}

export interface DomainFile {
  file: string;
  title: string;
  entries: CanonicalEntry[];
}

export function domainFiles(): DomainFile[] {
  return readdirSync(DOMAIN_DIR)
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .sort()
    .map((f) => {
      const text = readFileSync(join(DOMAIN_DIR, f), "utf8");
      const title = (text.match(/^# Canonical sources: (.+)$/m)?.[1] ?? f).trim();
      const entries = text
        .split(/\n(?=### )/)
        .filter((s) => s.startsWith("### "))
        .map((s) => {
          const name = s.slice(4, s.indexOf("\n") === -1 ? undefined : s.indexOf("\n")).trim();
          return { file: `docs/canonical/${f}`, name, canonical: shortCanonical(s) };
        });
      return { file: `docs/canonical/${f}`, title, entries };
    });
}

/** "`fn(args)` in `src/x.ts` ..." becomes "`fn` in `src/x.ts`". */
function shortCanonical(entry: string): string | null {
  const line = entry.match(/^- \*\*Canonical[^*]*\*\*:\s*(.+)$/m)?.[1];
  if (!line) return null;
  const ticks = [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const fn = ticks.find((t) => !t.includes("/"));
  const path = ticks.find((t) => t.includes("/"));
  if (fn && path) return `\`${fn.replace(/\([\s\S]*$/, "")}\` in \`${path}\``;
  if (path) return `\`${path}\``;
  return line.length > 120 ? `${line.slice(0, 117)}...` : line;
}

export function renderIndex(): string {
  const files = domainFiles();
  const count = files.reduce((n, f) => n + f.entries.length, 0);
  const lines: string[] = [
    "# Dynasty General · Canonical Sources",
    "",
    "Generated from `docs/canonical/*.md` by `scripts/canonical/render-index.ts`; CI fails if stale. Edit the domain file, never this index.",
    "",
    `For each computation class, the one function that owns it (${count} domains). Find your domain below, then read only that entry in its file (\`grep -n '^### ' docs/canonical/<file>.md\`). CI backs the canonicals with \`evals/anti-patterns.test.ts\`.`,
    "",
    "## Rules of engagement",
    "",
    "1. Before adding a helper that returns a number, label, or boolean used in user-facing copy or scoring, find the domain here.",
    "2. If the domain has a canonical, IMPORT it. Do not re-implement.",
    "3. If the domain has no canonical, decide whether yours becomes the canonical (add an entry to the domain file that fits, template in `docs/canonical/README.md`) or whether you can extend an existing one.",
    "4. An existing duplicate not listed here is a bug. Consolidate; add the entry.",
    "",
  ];
  for (const f of files) {
    lines.push(`## ${f.title} (\`${f.file}\`)`, "");
    for (const e of f.entries) lines.push(`- ${e.name}: ${e.canonical ?? "no canonical line"}`);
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
      console.error("CANONICAL_SOURCES.md is stale: run npx tsx scripts/canonical/render-index.ts (add entries to docs/canonical/*.md, not the index)");
      process.exit(1);
    }
    console.log("canonical index: fresh");
  } else {
    writeFileSync(INDEX_PATH, next);
    console.log(`wrote ${INDEX_PATH} (${next.length} chars)`);
  }
}
