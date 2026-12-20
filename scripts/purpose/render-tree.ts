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
export const CARD_PATH = join(__dirname, "../../docs/purpose/PURPOSE_CARD.md");

/**
 * How every seat judges its work. Owner-approved wording (project memory
 * "How to judge", 2026-12-14). Edit here, never in the generated card.
 */
export const HOW_TO_JUDGE = [
  "Before acting, ask: does this move a manager's decision or the money? If not, why are we doing it?",
  "Look at the product yourself, as a sharp dynasty manager would. If a smart player would say \"that's wrong\" or \"that makes no sense\", it is our failure to catch first.",
  "Decide what is clearly yours: bug fixes, obvious yeses, method and design details. Ask Isaiah only for money, legal or privacy, his accounts, or a change of goal, as one yes/no with exact clicks.",
  "When Isaiah corrects us, the example is a symptom: find the class, fix it at the shared layer, ship it the same day, and prove it with a real-league test.",
  "Subtract before adding. A lesson edits the one rule that owns it, or becomes a test; it is never appended as a new dated rule.",
  "Lead every report with failures and the people and money numbers.",
];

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

/**
 * The purpose card: the short block that loads first in every session, seat
 * prompt and Coach prompt (Option A, "thin core", chosen 2026-12-15). Only the
 * mission, its three parent purposes, the product pillars in one line each,
 * and how to judge. Kept under CARD_BUDGET characters by evals/context-budget.
 */
export function renderCard(): string {
  const byId = new Map(PILLARS.map((p) => [p.id, p]));
  const kids = (id: string) => PILLARS.filter((p) => p.parent === id);
  const mission = byId.get("mission")!;
  const lines = [
    "# Purpose card",
    "",
    "Generated from `evals/purpose/pillars.ts` by `scripts/purpose/render-tree.ts`; CI fails if stale. Full tree: `docs/purpose/PURPOSE_TREE.md`.",
    "",
    `**Mission.** ${mission.purpose}`,
    "",
    "**Purposes, in order.** Every task serves one of these. Name which before you start.",
    "",
  ];
  kids("mission").forEach((p, i) => {
    const children = kids(p.id).map((c) => c.name);
    lines.push(`${i + 1}. **${p.name}** (\`${p.id}\`): ${p.purpose.split(". ")[0].replace(/\.$/, "")}.${children.length ? ` Pillars: ${children.join(", ")}.` : ""}`);
  });
  lines.push("", "**How to judge.**", "", ...HOW_TO_JUDGE.map((h) => `- ${h}`), "");
  return lines.join("\n");
}

const OUTPUTS = [
  { path: TREE_PATH, render: renderTree, name: "docs/purpose/PURPOSE_TREE.md" },
  { path: CARD_PATH, render: renderCard, name: "docs/purpose/PURPOSE_CARD.md" },
];

if (process.argv[1]?.includes("render-tree")) {
  const check = process.argv.includes("--check");
  let stale = false;
  for (const o of OUTPUTS) {
    const next = o.render();
    if (check) {
      const cur = existsSync(o.path) ? readFileSync(o.path, "utf8") : "";
      if (cur !== next) {
        console.error(`${o.name} is stale. Run: npx tsx scripts/purpose/render-tree.ts`);
        stale = true;
      }
    } else {
      writeFileSync(o.path, next);
      console.log(`wrote ${o.path}`);
    }
  }
  if (stale) process.exit(1);
  if (check) console.log("purpose docs are current");
}
