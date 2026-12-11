/**
 * Coach eval spend guard: keeps the CI Coach eval inside what Isaiah approved.
 *
 * Approval (2026-12-02): automated Coach scoring in CI, about $80 a month
 * ($20 a run, weekly). What happened instead (Dec 4 to Dec 11): 15 full
 * $20 runs, 14 of them from PRs labelled `coach-eval`, about $310, roughly
 * $40 a day. Nothing counted spend across runs, so every label was a fresh
 * $20.
 *
 * This runs before scoring and decides how much the run may spend:
 *   - a hard calendar-month ceiling (default $80, repo variable
 *     COACH_EVAL_MONTHLY_USD), counted from earlier runs' logs;
 *   - weekly Monday run: up to $15, the whole test set;
 *   - PR label run: up to $5, regression rows only, once per head commit;
 *   - manual run: up to $5 unless the dispatch asks for less.
 * When the month is spent the run still builds every Coach prompt (dry run),
 * so a broken prompt still fails, but makes no paid call.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/coach-eval-budget.ts
 * Env: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, MODE (weekly|pr|manual),
 * HEAD_SHA, COACH_EVAL_MONTHLY_USD, MANUAL_USD. Writes GITHUB_OUTPUT keys
 * run, max_usd, ids, spent, reason.
 */

import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_MONTHLY_USD = 80;
export const MODE_CAP_USD = { weekly: 15, pr: 5, manual: 5 } as const;
export type Mode = keyof typeof MODE_CAP_USD;
/** Below this there is no room for even a couple of questions. */
export const MIN_RUN_USD = 2;
/** The per-run cap every run used before this guard existed. */
const OLD_RUN_CAP_USD = 20;
/** A full $20 run took about 30 minutes; used only when a log is gone. */
const FULL_RUN_SECONDS = 1800;

export interface PastRun {
  id: number;
  head_sha: string;
  conclusion: string | null;
  seconds: number;
  /** null when the log could not be read (cancelled runs often have none). */
  log: string | null;
}

/** Dollars one earlier run spent, read from its log. */
export function costOfRun(run: PastRun): number {
  if (run.conclusion === "skipped" || run.conclusion === "startup_failure") return 0;
  if (run.log == null) {
    // No log: estimate from wall time at the old full-run rate (conservative).
    if (run.seconds < 60) return 0;
    return Math.min(OLD_RUN_CAP_USD, (OLD_RUN_CAP_USD * run.seconds) / FULL_RUN_SECONDS);
  }
  const marker = run.log.match(/COACH_EVAL_SPEND_USD=([0-9.]+)/);
  if (marker) return Number(marker[1]);
  // Runs before the marker: the eval's own stop or closing line comes first,
  // before the summary step reprints older run notes.
  const stop = run.log.match(/Stopping at \$([0-9.]+): the next question/);
  if (stop) return Number(stop[1]);
  const closing = run.log.match(/Cost \$([0-9.]+) of the \$[0-9.]+ cap/);
  if (closing) return Number(closing[1]);
  return 0; // a prompt-only or probe run
}

export interface Decision {
  run: boolean;
  maxUsd: number;
  spent: number;
  reason: string;
}

export function decide(args: {
  mode: Mode;
  monthlyUsd: number;
  past: PastRun[];
  headSha?: string;
  manualUsd?: number;
}): Decision {
  const spent = Math.round(args.past.reduce((s, r) => s + costOfRun(r), 0) * 100) / 100;
  const left = Math.max(0, args.monthlyUsd - spent);
  if (args.mode === "pr" && args.headSha) {
    const already = args.past.some((r) => r.head_sha === args.headSha && costOfRun(r) >= 0.5);
    if (already) {
      return { run: false, maxUsd: 0, spent, reason: `this commit (${args.headSha.slice(0, 7)}) was already scored; push a new commit to score again` };
    }
  }
  let cap: number = MODE_CAP_USD[args.mode];
  if (args.mode === "manual" && args.manualUsd && args.manualUsd > 0) cap = Math.min(cap, args.manualUsd);
  const maxUsd = Math.floor(Math.min(cap, left) * 100) / 100;
  if (maxUsd < MIN_RUN_USD) {
    return {
      run: false,
      maxUsd: 0,
      spent,
      reason: `the monthly Coach eval budget is spent ($${spent.toFixed(2)} of $${args.monthlyUsd} this month); prompts are built but not scored`,
    };
  }
  return { run: true, maxUsd, spent, reason: `$${spent.toFixed(2)} of $${args.monthlyUsd} spent this month; this run may spend up to $${maxUsd.toFixed(2)}` };
}

/** Regression rows the eval can run from the committed snapshot. */
export function regressionIds(testSet: string): string[] {
  return testSet
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { id: string; category?: string; league_fixture: string })
    .filter((r) => r.category === "regression" && r.league_fixture.startsWith("evals/fixtures/real-leagues/izzydabomb.json#"))
    .map((r) => r.id);
}

async function gh(path: string): Promise<Response> {
  return fetch(`https://api.github.com${path}`, {
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
  });
}

async function loadPastRuns(repo: string, currentRunId: string, monthStart: string): Promise<PastRun[]> {
  const out: PastRun[] = [];
  for (let page = 1; page < 20; page++) {
    const res = await gh(`/repos/${repo}/actions/workflows/coach-eval.yml/runs?per_page=100&page=${page}&created=%3E%3D${monthStart}`);
    if (!res.ok) throw new Error(`run list ${res.status}`);
    const body = (await res.json()) as {
      workflow_runs: Array<{ id: number; head_sha: string; conclusion: string | null; created_at: string; run_started_at?: string; updated_at: string }>;
    };
    for (const r of body.workflow_runs) {
      if (String(r.id) === currentRunId) continue;
      if (r.conclusion === "skipped" || r.conclusion === "startup_failure") continue;
      const seconds = (Date.parse(r.updated_at) - Date.parse(r.run_started_at ?? r.created_at)) / 1000;
      let log: string | null = null;
      const jobs = await gh(`/repos/${repo}/actions/runs/${r.id}/jobs`);
      if (jobs.ok) {
        const parts: string[] = [];
        for (const j of ((await jobs.json()) as { jobs: Array<{ id: number }> }).jobs) {
          const l = await gh(`/repos/${repo}/actions/jobs/${j.id}/logs`);
          if (l.ok) parts.push(await l.text());
        }
        if (parts.length) log = parts.join("\n");
      }
      out.push({ id: r.id, head_sha: r.head_sha, conclusion: r.conclusion, seconds, log });
    }
    if (body.workflow_runs.length < 100) break;
  }
  return out;
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !process.env.GITHUB_TOKEN) throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN are required");
  const mode = (process.env.MODE ?? "manual") as Mode;
  if (!(mode in MODE_CAP_USD)) throw new Error(`unknown MODE ${mode}`);
  const monthlyUsd = Number(process.env.COACH_EVAL_MONTHLY_USD) > 0 ? Number(process.env.COACH_EVAL_MONTHLY_USD) : DEFAULT_MONTHLY_USD;
  const now = new Date();
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const past = await loadPastRuns(repo, process.env.GITHUB_RUN_ID ?? "", monthStart);
  const d = decide({ mode, monthlyUsd, past, headSha: process.env.HEAD_SHA, manualUsd: Number(process.env.MANUAL_USD) || undefined });
  const ids = mode === "pr" ? regressionIds(readFileSync(join(__dirname, "..", "docs/team/coach-quality/test-set.jsonl"), "utf8")).join(",") : "";
  console.log(`Coach eval budget (${mode}): ${d.reason}.`);
  const out = process.env.GITHUB_OUTPUT;
  if (out) {
    appendFileSync(out, `run=${d.run}\nmax_usd=${d.maxUsd}\nspent=${d.spent}\nids=${ids}\nreason=${d.reason}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Coach eval budget\n${d.run ? "Scoring" : "Not scoring"}: ${d.reason}.\n\n`);
  }
}

if (process.argv[1]?.endsWith("coach-eval-budget.ts")) {
  main().catch((err) => {
    // Fail closed: if spend cannot be counted, the run does not score.
    console.error("[coach-eval-budget]", err?.message, err?.stack);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=false\nmax_usd=0\nids=\nreason=could not count this month's spend\n`);
    process.exit(0);
  });
}
