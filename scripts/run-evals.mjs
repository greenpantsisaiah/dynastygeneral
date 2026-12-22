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
 * Files run in parallel, one per CPU (EVAL_JOBS overrides), and each file's
 * output prints as one block when it finishes. Run serially the suite passed
 * the CI job's 25 minutes on 2026-12-20 (#876, #882, #884 cancelled at the
 * limit); the fix is to use the runner's cores, not a higher limit. Evals do
 * not share files: every write is a mkdtemp dir or an env-gated dump.
 *
 *   node scripts/run-evals.mjs            # all
 *   node scripts/run-evals.mjs brief      # only files whose path contains "brief"
 *   EVAL_JOBS=1 node scripts/run-evals.mjs  # serial
 */
import { readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

/** Files that also run with extra arguments (each entry is one more run). */
export const EXTRA_RUNS = {
  "evals/coach-playoff-odds.test.ts": [["--live"]],
  "evals/game-day-playoff-odds.test.ts": [["--live"]],
  "evals/seller-line-offers.test.ts": [["--week13"], ["--playoffs"]],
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

/** How many eval files run at once: EVAL_JOBS, else one per CPU. */
export function evalJobs(env = process.env, cpus = availableParallelism()) {
  const n = Number(env.EVAL_JOBS);
  return Number.isInteger(n) && n > 0 ? n : Math.max(1, cpus);
}

function runOne(file, args) {
  return new Promise((resolve) => {
    const started = Date.now();
    const chunks = [];
    const child = spawn(join("node_modules", ".bin", "tsx"), ["--tsconfig", "tsconfig.json", file, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    child.stdout.on("data", (c) => chunks.push(c));
    child.stderr.on("data", (c) => chunks.push(c));
    child.on("error", (err) => {
      chunks.push(Buffer.from(`[run-evals] could not start: ${err.message}\n`));
      resolve({ ok: false, out: Buffer.concat(chunks).toString(), ms: Date.now() - started });
    });
    child.on("close", (code) => resolve({ ok: code === 0, out: Buffer.concat(chunks).toString(), ms: Date.now() - started }));
  });
}

async function main() {
  const filter = process.argv[2] ?? "";
  const files = listEvalFiles().filter((f) => f.includes(filter));
  const runs = files.flatMap((f) => [[f, []], ...(EXTRA_RUNS[f] ?? []).map((a) => [f, a])]);
  const jobs = Math.min(evalJobs(), runs.length || 1);
  console.log(`Running ${runs.length} eval runs, ${jobs} at a time`);
  const failed = [];
  let next = 0;
  const worker = async () => {
    while (next < runs.length) {
      const [file, args] = runs[next++];
      const label = [file, ...args].join(" ");
      const r = await runOne(file, args);
      process.stdout.write(`\n=== ${label} (${(r.ms / 1000).toFixed(1)}s${r.ok ? "" : ", FAILED"})\n${r.out}`);
      if (!r.ok) failed.push(label);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  failed.sort();
  console.log(`\n${runs.length - failed.length} of ${runs.length} eval runs passed`);
  if (failed.length) {
    console.log(`FAILED:\n${failed.map((f) => `  ${f}`).join("\n")}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
