/**
 * No CI job may bill the Anthropic API. Isaiah approved about $80 a month for
 * CI Coach scoring; Dec 4 to Dec 11 2026 the coach-eval workflow billed about
 * $310 to his card through the ANTHROPIC_API_KEY GitHub secret (14 PR-label
 * runs at $20 each). On 2026-12-11 he moved scoring to Claude Code team runs on
 * his Max plan. This test fails if any workflow reads an Anthropic key again.
 * Production Coach keeps its key in Vercel, not in GitHub.
 * Run: npx tsx --tsconfig tsconfig.json evals/no-ci-api-key.test.ts
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const dir = ".github/workflows";
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
check("found the workflows", files.length > 0);
for (const f of files) {
  const text = readFileSync(join(dir, f), "utf8")
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n");
  check(`${f}: no Anthropic key`, !/secrets\.ANTHROPIC|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN/.test(text));
}

const wf = readFileSync(join(dir, "coach-eval.yml"), "utf8");
check("coach-eval has no schedule (scoring moved to the Max-plan team run)", !/^\s*schedule:/m.test(wf));
check("coach-eval only builds prompts", /coach-eval\.ts --dry-run/.test(wf));

const evalScript = readFileSync("scripts/coach-eval.ts", "utf8");
check("coach-eval.ts can export requests for a team run", /arg\("export"\)/.test(evalScript));
check("coach-eval.ts can tally judged answers", /arg\("tally"\)/.test(evalScript));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
