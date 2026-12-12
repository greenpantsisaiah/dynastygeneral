#!/usr/bin/env node
/**
 * Runs every eval: each evals/**\/*.test.ts and *.test.tsx file, in its own
 * process, in path order. `npm test` calls this, so a new test file is in the
 * gate the moment it exists and nobody edits package.json to add it.
 *
 * Before this, `npm test` was one long `npm run test:a && npm run test:b ...`
 * line that every new test appended to, so every two open PRs that each added
 * a test conflicted on that one line (2026-12-08: #548, #501 and #424 went
 * stale three times in one afternoon).
 *
 * Every file runs even after a failure; the run exits 1 if any failed and
 * lists them at the end.
 *
 *   node scripts/run-evals.mjs            # all
 *   node scripts/run-evals.mjs brief      # only files whose path contains "brief"
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

/** Files that also run with extra arguments (each entry is one more run). */
export const EXTRA_RUNS = {
  "evals/seller-line-offers.test.ts": [["--week13"]],
};

export function listEvalFiles(dir = "evals") {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "fixtures" || e.name === "node_modules") continue;
      out.push(...listEvalFiles(p));
    } else if (/\.test\.tsx?$/.test(e.name)) out.push(p.split("\\").join("/"));
  }
  return out.sort();
}

function main() {
  const filter = process.argv[2] ?? "";
  const files = listEvalFiles().filter((f) => f.includes(filter));
  const runs = files.flatMap((f) => [[f, []], ...(EXTRA_RUNS[f] ?? []).map((a) => [f, a])]);
  const failed = [];
  for (const [file, args] of runs) {
    const label = [file, ...args].join(" ");
    console.log(`\n=== ${label}`);
    const r = spawnSync(join("node_modules", ".bin", "tsx"), ["--tsconfig", "tsconfig.json", file, ...args], { stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, DG_EVAL_RUN: "1" } });
    if (r.status !== 0) failed.push(label);
  }
  console.log(`\n${runs.length - failed.length} of ${runs.length} eval runs passed`);
  if (failed.length) {
    console.log(`FAILED:\n${failed.map((f) => `  ${f}`).join("\n")}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
