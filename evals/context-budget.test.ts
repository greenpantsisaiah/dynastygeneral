/**
 * Context budgets (Option A, "thin core, load on demand, enforce in code",
 * Isaiah 2026-12-15).
 *
 * The team kept forgetting rules because every session auto-loaded 344K
 * characters of them (CLAUDE.md -> AGENTS.md -> five large docs). Models miss
 * more instructions as the pile grows, so a rule that is present but buried
 * reads as forgotten. This test keeps the always-loaded core small and stops
 * every other instruction file from growing.
 *
 * Two kinds of limit:
 *   - HARD budgets: the always-loaded core, path rules, the purpose card.
 *   - CEILINGS: today's size of every large instruction file. A ceiling only
 *     goes down. Over it, cut or move content (fold the lesson into the rule
 *     that owns it); never raise the number here. `target` is where the file
 *     is headed in the migration (docs: "How our agent team should hold its
 *     knowledge").
 *
 *   npx tsx --tsconfig tsconfig.json evals/context-budget.test.ts
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = join(__dirname, "..");

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.error(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const read = (p: string) => readFileSync(p, "utf8");
const lines = (s: string) => s.split("\n").length;

/** Follows `@path` imports from a file the way Claude Code does (max 4 hops). */
export function alwaysLoaded(entry: string, depth = 0, seen = new Set<string>()): string[] {
  const abs = resolve(entry);
  if (seen.has(abs) || depth > 4 || !existsSync(abs)) return [];
  seen.add(abs);
  const out = [abs];
  for (const line of read(abs).split("\n")) {
    const m = /^@(\S+)\s*$/.exec(line.trim());
    if (m) out.push(...alwaysLoaded(join(dirname(abs), m[1]), depth + 1, seen));
  }
  return out;
}

// 1. The always-loaded core.
console.log("always-loaded core");
const CORE_CHAR_BUDGET = 12_000;
const CORE_LINE_BUDGET = 200;
const IMPORT_FILE_MAX = 10_000;
const core = alwaysLoaded(join(ROOT, "CLAUDE.md"));
const coreChars = core.reduce((n, f) => n + read(f).length, 0);
const coreLines = core.reduce((n, f) => n + lines(read(f)), 0);
check(
  `CLAUDE.md and its imports load ${coreChars} chars (budget ${CORE_CHAR_BUDGET})`,
  coreChars <= CORE_CHAR_BUDGET,
  core.map((f) => relative(ROOT, f)).join(", "),
);
check(`CLAUDE.md and its imports are ${coreLines} lines (budget ${CORE_LINE_BUDGET})`, coreLines <= CORE_LINE_BUDGET);
for (const f of core) {
  check(
    `${relative(ROOT, f)} is small enough to import (${read(f).length} chars, max ${IMPORT_FILE_MAX})`,
    read(f).length <= IMPORT_FILE_MAX,
    "move it to a path rule or read it on demand instead of importing it",
  );
}
check(
  "the purpose card loads first",
  read(join(ROOT, "AGENTS.md")).trimStart().startsWith("@docs/purpose/PURPOSE_CARD.md"),
);

// 2. Path rules and the purpose card.
console.log("path rules");
const RULE_BUDGET = 8_000;
const rulesDir = join(ROOT, ".claude/rules");
const rules = existsSync(rulesDir) ? readdirSync(rulesDir).filter((f) => f.endsWith(".md")) : [];
check("at least one path rule exists", rules.length > 0);
for (const r of rules) {
  const body = read(join(rulesDir, r));
  check(`.claude/rules/${r} is ${body.length} chars (budget ${RULE_BUDGET})`, body.length <= RULE_BUDGET);
  check(
    `.claude/rules/${r} is path-scoped`,
    /^---\n(?:[\s\S]*?\n)?paths:\n[\s\S]*?\n---\n/.test(body),
    "a rule without paths frontmatter loads in every session; put it in AGENTS.md or scope it",
  );
}
const card = read(join(ROOT, "docs/purpose/PURPOSE_CARD.md"));
check(`purpose card is ${card.length} chars (budget 3000)`, card.length <= 3_000);

// 3. Ceilings: large instruction files may shrink, never grow.
console.log("ceilings (only go down)");
const ROLE_TARGET = 4_000;
const CEILINGS: Record<string, { ceiling: number; target: number }> = {
  // Generated index; full entries live in docs/canonical/*.md (checked below).
  "CANONICAL_SOURCES.md": { ceiling: 15_040, target: 15_040 },
  // Generated index; the rules live in docs/invariants/*.md (checked below).
  "INVARIANTS.md": { ceiling: 5_178, target: 5_178 },
  "REDESIGN_INTENTIONS.md": { ceiling: 62_380, target: 20_000 },
  "MODEL_LIVE_PLAN.md": { ceiling: 47_211, target: 20_000 },
  "BRAND_VOICE.md": { ceiling: 8_142, target: 7_399 },
  "docs/team/OWNER_RULES.md": { ceiling: 34_164, target: 8_000 },
  "docs/team/RUBRICS.md": { ceiling: 16_814, target: 8_000 },
  "docs/team/QUALITY_BAR.md": { ceiling: 17_591, target: 10_000 },
  "docs/team/FRUSTRATION_CODEBOOK.md": { ceiling: 19_957, target: 10_000 },
  "docs/team/CHARTER.md": { ceiling: 11_628, target: 8_000 },
  // The Coach prompt (SYSTEM_PROMPT + COACH_CONTRACT). Target: a core of
  // about 20K plus modules the route picks by question type and season.
  "src/lib/engine/system-prompt.ts": { ceiling: 46_219, target: 20_000 },
  "src/lib/coach/build-prompt.ts": { ceiling: 129_094, target: 60_000 },
  // Role files over the 4K target today.
  ".claude/agents/chief-of-staff.md": { ceiling: 11_395, target: ROLE_TARGET },
  ".claude/agents/claims-steward.md": { ceiling: 4_262, target: ROLE_TARGET },
  ".claude/agents/coach-quality.md": { ceiling: 5_175, target: ROLE_TARGET },
  ".claude/agents/customer-council.md": { ceiling: 7_902, target: ROLE_TARGET },
  ".claude/agents/design-qa.md": { ceiling: 11_269, target: ROLE_TARGET },
  ".claude/agents/dynasty-assumption-auditor.md": { ceiling: 13_835, target: ROLE_TARGET },
  ".claude/agents/dynasty-bug-investigator.md": { ceiling: 5_541, target: ROLE_TARGET },
  ".claude/agents/dynasty-canon-keeper.md": { ceiling: 17_463, target: ROLE_TARGET },
  ".claude/agents/dynasty-context-doctor.md": { ceiling: 5_865, target: ROLE_TARGET },
  ".claude/agents/dynasty-cost-watcher.md": { ceiling: 4_921, target: ROLE_TARGET },
  ".claude/agents/dynasty-legal-privacy-checker.md": { ceiling: 7_991, target: ROLE_TARGET },
  ".claude/agents/dynasty-security-auditor.md": { ceiling: 5_334, target: ROLE_TARGET },
  ".claude/agents/dynasty-trade-realism-tester.md": { ceiling: 4_377, target: ROLE_TARGET },
  ".claude/agents/engineer.md": { ceiling: 9_946, target: ROLE_TARGET },
  ".claude/agents/evaluator.md": { ceiling: 4_997, target: ROLE_TARGET },
  ".claude/agents/growth-paid.md": { ceiling: 5_560, target: ROLE_TARGET },
  ".claude/agents/growth-partnerships.md": { ceiling: 4_951, target: ROLE_TARGET },
  ".claude/agents/historical-signal-extractor.md": { ceiling: 11_682, target: ROLE_TARGET },
  ".claude/agents/marketing-lead.md": { ceiling: 5_397, target: ROLE_TARGET },
  ".claude/agents/microcopy-sweeper.md": { ceiling: 7_066, target: ROLE_TARGET },
  ".claude/agents/product-steward.md": { ceiling: 10_218, target: ROLE_TARGET },
  ".claude/agents/reviewer.md": { ceiling: 11_392, target: ROLE_TARGET },
  ".claude/agents/stats-steward.md": { ceiling: 6_528, target: ROLE_TARGET },
};

for (const [file, { ceiling, target }] of Object.entries(CEILINGS)) {
  const p = join(ROOT, file);
  if (!existsSync(p)) {
    console.log(`  ok   ${file} is gone (remove its ceiling here)`);
    continue;
  }
  const size = read(p).length;
  check(
    `${file} is ${size} chars (ceiling ${ceiling}, target ${target})`,
    size <= ceiling,
    "cut or move content instead of growing this file; a lesson edits the rule that owns it",
  );
}

// Canonical domain files: each one is read whole when a task touches its
// domain, so none may grow past 32K. Split a file rather than raise this.
const DOMAIN_MAX = 32_000;
const canonDir = join(ROOT, "docs/canonical");
for (const f of readdirSync(canonDir).filter((f) => f.endsWith(".md"))) {
  const size = read(join(canonDir, f)).length;
  check(`docs/canonical/${f} is ${size} chars (max ${DOMAIN_MAX})`, size <= DOMAIN_MAX, "split the file by domain");
}

// Invariant parts: same rule as the canonical domain files.
const invDir = join(ROOT, "docs/invariants");
for (const f of readdirSync(invDir).filter((f) => f.endsWith(".md"))) {
  const size = read(join(invDir, f)).length;
  check(`docs/invariants/${f} is ${size} chars (max ${DOMAIN_MAX})`, size <= DOMAIN_MAX, "split the part by topic");
}

// Role files without a ceiling entry must stay within the 4K target.
const agentsDir = join(ROOT, ".claude/agents");
for (const f of readdirSync(agentsDir).filter((f) => f.endsWith(".md"))) {
  const key = `.claude/agents/${f}`;
  if (CEILINGS[key]) continue;
  const size = read(join(agentsDir, f)).length;
  check(`${key} is ${size} chars (target ${ROLE_TARGET})`, size <= ROLE_TARGET);
}

if (failures) {
  console.error(`\n${failures} context budget check(s) failed`);
  process.exit(1);
}
console.log("\ncontext budgets hold");
