/**
 * Writes docs/purpose/PURPOSE_TREE.md from evals/purpose/pillars.ts, so the
 * readable tree can never drift from the one CI enforces.
 *   npx tsx scripts/purpose/render-tree.ts          (write)
 *   npx tsx scripts/purpose/render-tree.ts --check  (exit 1 if stale)
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PILLARS, WIP_LIMIT_PER_PILLAR, type Pillar } from "../../evals/purpose/pillars";

export const TREE_PATH = join(__dirname, "../../docs/purpose/PURPOSE_TREE.md");

const STATUS = { live: "checked in CI", partial: "partly checked", missing: "not checked" } as const;

export function renderTree(): string {
  const kids = (id: string | null) => PILLARS.filter((p) => p.parent === id);
  const outline: string[] = [];
  const walk = (p: Pillar, depth: number) => {
    outline.push(`${"  ".repeat(depth)}- **${p.name}** (\`${p.id}\`): ${p.purpose}`);
    for (const k of kids(p.id)) walk(k, depth + 1);
  };
  for (const r of kids(null)) walk(r, 0);

  const sections = PILLARS.filter((p) => p.paths).map((p) => {
    const lines = [
      `## ${p.name} (\`${p.id}\`)`,
      "",
      `**Purpose.** ${p.purpose}`,
      "",
      `**Serves** \`${p.parent}\`: ${p.serves_parent_by ?? ""}`,
      "",
      `**Owner.** ${p.owner}. Open PRs touching this pillar: no cap (more than ${WIP_LIMIT_PER_PILLAR} gets an overlap note).`,
      "",
    ];
    if (p.failure_modes?.length) {
      lines.push("**How it fails users.**", "", ...p.failure_modes.map((f) => `- ${f}`), "");
    }
    lines.push("**Journeys.**", "");
    for (const j of p.journeys ?? []) {
      lines.push(
        `- \`${j.id}\` (${STATUS[j.status]}${j.test ? `, \`${j.test}\`` : ""}): ${j.story} Passes when: ${j.passes_when}${j.gap ? ` Gap: ${j.gap}` : ""}`,
      );
    }
    lines.push("", `**Code.** ${(p.paths ?? []).map((g) => `\`${g}\``).join(", ")}`, "");
    return lines.join("\n");
  });

  return [
    "# Purpose tree",
    "",
    "Generated from `evals/purpose/pillars.ts` by `scripts/purpose/render-tree.ts`. Edit the .ts file, then re-run the script; CI fails if this file is stale. How it is enforced: `docs/purpose/README.md`.",
    "",
    "## The tree",
    "",
    ...outline,
    "",
    ...sections,
  ].join("\n");
}

if (process.argv[1]?.includes("render-tree")) {
  const next = renderTree();
  if (process.argv.includes("--check")) {
    const cur = existsSync(TREE_PATH) ? readFileSync(TREE_PATH, "utf8") : "";
    if (cur !== next) {
      console.error("docs/purpose/PURPOSE_TREE.md is stale. Run: npx tsx scripts/purpose/render-tree.ts");
      process.exit(1);
    }
    console.log("purpose tree doc is current");
  } else {
    writeFileSync(TREE_PATH, next);
    console.log(`wrote ${TREE_PATH}`);
  }
}
