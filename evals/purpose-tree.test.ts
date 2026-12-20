/**
 * The purpose tree is whole (docs/purpose/README.md):
 *   - every pillar's parent exists and every chain reaches "mission";
 *   - every product pillar has an owner, paths, failure modes or journeys;
 *   - every live/partial journey points at a test file that exists, and every
 *     non-live journey says what is not checked;
 *   - every file under the product directories belongs to at least one pillar,
 *     so new code cannot land outside the tree unseen;
 *   - the PR check accepts a well-formed body and rejects a missing one.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PILLARS, ancestry, pillarsForFile } from "./purpose/pillars";
import { checkPr, enforcementFor, ENFORCE_FROM, GRANDFATHER_ENDS, wipExemption } from "../scripts/purpose/check-pr";
import { renderCard, renderTree, CARD_PATH, TREE_PATH } from "../scripts/purpose/render-tree";
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.error(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const ROOT = join(__dirname, "..");

console.log("purpose tree");
const ids = new Set(PILLARS.map((p) => p.id));
check("pillar ids are unique", ids.size === PILLARS.length);
for (const p of PILLARS) {
  if (p.parent) check(`${p.id} parent exists`, ids.has(p.parent), p.parent);
  const chain = ancestry(p.id);
  check(`${p.id} reaches mission`, chain[chain.length - 1]?.id === "mission");
  check(`${p.id} purpose is short (under 500 characters)`, p.purpose.length > 20 && p.purpose.length < 500);
  if (p.paths) {
    check(`${p.id} has an owner`, !!p.owner);
    check(`${p.id} says how it serves its parent`, !!p.serves_parent_by);
    check(`${p.id} has at least one journey`, (p.journeys ?? []).length > 0);
  }
  for (const j of p.journeys ?? []) {
    if (j.status !== "missing") {
      check(`${p.id}/${j.id} test named`, !!j.test);
      if (j.test) check(`${p.id}/${j.id} test exists`, existsSync(join(ROOT, j.test)), j.test);
    }
    if (j.status !== "live") check(`${p.id}/${j.id} gap stated`, !!j.gap && j.gap.length > 10);
  }
}

// Coverage: product code must belong to a pillar.
const COVERED_DIRS = [
  "src/lib/decisions",
  "src/lib/email",
  "src/lib/coach",
  "src/lib/home",
  "src/lib/billing",
  "src/lib/stripe",
  "src/app/home",
  "src/app/leagues",
  "src/app/api/coach",
  "src/app/api/cron",
  "src/app/api/email",
  "src/components/home",
];
function walk(dir: string): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).flatMap((n) => {
    const full = join(abs, n);
    return statSync(full).isDirectory() ? walk(relative(ROOT, full)) : [relative(ROOT, full)];
  });
}
const orphans = COVERED_DIRS.flatMap(walk)
  .filter((f) => /\.(ts|tsx)$/.test(f))
  .filter((f) => pillarsForFile(f).length === 0);
check("every product file belongs to a pillar", orphans.length === 0, orphans.join(", "));

check(
  "docs/purpose/PURPOSE_TREE.md matches pillars.ts (run npx tsx scripts/purpose/render-tree.ts)",
  existsSync(TREE_PATH) && readFileSync(TREE_PATH, "utf8") === renderTree(),
);
check(
  "docs/purpose/PURPOSE_CARD.md matches pillars.ts (run npx tsx scripts/purpose/render-tree.ts)",
  existsSync(CARD_PATH) && readFileSync(CARD_PATH, "utf8") === renderCard(),
);

console.log("pr check");
const touched = ["src/lib/coach/turn.ts"];
const good = checkPr({
  body:
    "Pillar: coach\nServes: Coach repeats the engine's drop instead of picking its own.\nJourneys: coach-matches-engine\nDesign note: not needed (one guard)",
  changedFiles: touched,
  srcLinesChanged: 40,
  srcFilesAdded: 0,
  fileExists: () => true,
});
check("well-formed body passes", good.errors.length === 0, good.errors.join(" | "));
const bare = checkPr({ body: "fixes a thing", changedFiles: touched, srcLinesChanged: 40, srcFilesAdded: 0, fileExists: () => true });
check("bare body fails on Pillar, Serves, Journeys", bare.errors.length === 3, bare.errors.join(" | "));
const big = checkPr({
  body: "Pillar: coach\nServes: x y z\nJourneys: coach-mobile-ask\nDesign note: not needed (small)",
  changedFiles: touched,
  srcLinesChanged: 400,
  srcFilesAdded: 1,
  fileExists: () => true,
});
check("large change without a design note fails", big.errors.some((e) => e.includes("design note")));
const placeholder = checkPr({
  body: "Pillar: <ids>\nServes: <how>\nJourneys: <ids>",
  changedFiles: touched,
  srcLinesChanged: 10,
  srcFilesAdded: 0,
  fileExists: () => true,
});
check("template placeholders do not count", placeholder.errors.length === 3);
const docsOnly = checkPr({ body: "", changedFiles: ["docs/x.md"], srcLinesChanged: 0, srcFilesAdded: 0, fileExists: () => true });
check("docs-only change needs no purpose lines", docsOnly.errors.length === 0);

console.log("renders reviewers can open (#803)");
const ok = "Pillar: coach\nServes: x\nJourneys: coach-matches-engine\n";
const uf = (refs: string) => `${ok}\n## User-facing? (pages)\n- [x] Screenshots linked below\n\n${refs}\n\n## Notes\n![later](/tmp/not-in-section.png)\n`;
const run = (body: string) => checkPr({ body, changedFiles: touched, srcLinesChanged: 10, srcFilesAdded: 0, fileExists: () => true });
const tmpOnly = run(uf("Screenshots: /tmp/shots/home-390.png and ![desk](file:///tmp/shots/desk.png)"));
check("User-facing renders only under /tmp or file:// fail", tmpOnly.errors.some((e) => /local paths/.test(e) && /baseline\/<issue>/.test(e)), tmpOnly.errors.join(" | "));
check("renders only under /mnt/ fail (review sessions cannot open it)", run(uf("![390](/mnt/project-files/renders/home-390.png)")).errors.some((e) => /local paths/.test(e) && /baseline\/<issue>/.test(e)));
const committed = run(uf("![390](https://github.com/greenpantsisaiah/dynastygeneral/blob/claude/x/baseline/803/home-390.png?raw=1)\nalso /tmp/home-390.png"));
check("a committed render passes even beside a local copy", committed.errors.length === 0, committed.errors.join(" | "));
const committedMnt = run(uf("![390](https://github.com/greenpantsisaiah/dynastygeneral/blob/claude/x/baseline/803/home-390.png?raw=1)\ncopy: /mnt/project-files/renders/home-390.png"));
check("a committed render beside a /mnt/ copy passes", committedMnt.errors.length === 0, committedMnt.errors.join(" | "));
const uploaded = run(uf('<img src="https://github.com/user-attachments/assets/abc123" width="390">'));
check("an uploaded PR attachment passes", uploaded.errors.length === 0, uploaded.errors.join(" | "));
check("no image references in the section is left to the reviewer", run(uf("Copy-only change, one line.")).errors.length === 0);
check("a /tmp path outside the User-facing section is not checked", run(`${ok}\n## Checks\n/tmp/x.png`).errors.length === 0);
const docsMnt = checkPr({ body: uf("![x](/tmp/x.png)"), changedFiles: ["docs/x.md"], srcLinesChanged: 0, srcFilesAdded: 0, fileExists: () => true });
check("the render check applies even when no pillar code changed", docsMnt.errors.some((e) => /local paths/.test(e)));

console.log("rollout");
const before = "2026-12-03T10:00:00Z";
const during = new Date("2026-12-08T00:00:00Z");
check("an open PR from before the cutoff only warns", enforcementFor(before, during) === "warn");
check("it blocks once the grace period ends", enforcementFor(before, new Date(GRANDFATHER_ENDS)) === "enforce");
check("a PR opened on the cutoff blocks from its first run", enforcementFor(ENFORCE_FROM, during) === "enforce");
check("an unknown open date blocks (fail closed)", enforcementFor(null, during) === "enforce" && enforcementFor("garbage", during) === "enforce");
check("the grace period ends after enforcement starts", Date.parse(GRANDFATHER_ENDS) > Date.parse(ENFORCE_FROM));

console.log("WIP limit exemptions (no magic words for Isaiah)");
check("a bug fix skips the WIP limit", wipExemption("Pillar: game-day-email\nKind: fix (false hold on & league names)") !== null);
check("work Isaiah already approved skips the WIP limit", wipExemption("Kind: approved Isaiah's go on PR 435, 2026-12-06") !== null);
check("approved with no reference does not", wipExemption("Kind: approved") === null);
check("a feature does not", wipExemption("Kind: feature") === null && wipExemption("Pillar: home") === null);
check("the template placeholder does not", wipExemption("Kind: <fix | approved where>") === null);

if (failures) {
  console.error(`\n${failures} purpose-tree check(s) failed`);
  process.exit(1);
}
console.log("\npurpose tree: all checks passed");
