/**
 * `npm test` runs every eval file by glob (scripts/run-evals.mjs), so adding
 * a test never edits package.json (2026-12-08: three PRs went stale on the one
 * long test line in an afternoon).
 *
 *   npx tsx --tsconfig tsconfig.json evals/run-evals.test.ts
 */
import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { listEvalFiles, EXTRA_RUNS, evalJobs } = (await import("../scripts/run-evals.mjs")) as {
    listEvalFiles: () => string[];
    EXTRA_RUNS: Record<string, string[][]>;
    evalJobs: (env: Record<string, string | undefined>, cpus: number) => number;
  };
  const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;
  const files = listEvalFiles();
  check("npm test runs the glob runner, not a hand-kept list", /node scripts\/run-evals\.mjs/.test(scripts.test) && !/test:[a-z]/.test(scripts.test), scripts.test);
  check("the runner finds this file", files.includes("evals/run-evals.test.ts"));
  check("the runner skips fixtures", files.every((f) => !f.includes("/fixtures/")));
  const named = Object.values(scripts).flatMap((c) => c.match(/evals\/[\w./-]+\.test\.tsx?/g) ?? []);
  const missed = [...new Set(named)].filter((f) => !files.includes(f));
  check("every eval a test:* script names is in the run", missed.length === 0, missed.join(", "));
  check("extra runs name real files", Object.keys(EXTRA_RUNS).every((f) => files.includes(f)));
  // Parallel runs (2026-12-20: the serial suite passed CI's 25 minutes). One per CPU, EVAL_JOBS overrides.
  check("one job per CPU by default", evalJobs({}, 4) === 4);
  check("EVAL_JOBS overrides", evalJobs({ EVAL_JOBS: "1" }, 4) === 1 && evalJobs({ EVAL_JOBS: "8" }, 4) === 8);
  check("a bad EVAL_JOBS falls back to CPUs", evalJobs({ EVAL_JOBS: "0" }, 4) === 4 && evalJobs({ EVAL_JOBS: "x" }, 4) === 4);
  check("never zero jobs", evalJobs({}, 0) === 1);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
