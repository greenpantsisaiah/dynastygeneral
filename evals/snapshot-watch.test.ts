/**
 * Snapshot refresh watch (scripts/ops/snapshot-watch.mjs).
 *
 *   npx tsx --tsconfig tsconfig.json evals/snapshot-watch.test.ts
 *
 * Why (2026-12-12): the weekly refresh PRs 483 and 518 failed CI on fresh
 * league data and sat unnoticed until the snapshot on main passed its 8-day
 * limit and CI failed on every branch, blocking every merge. The hourly
 * incident watch now opens an incident the day a refresh PR fails, and again
 * when the snapshot on main is close to the limit.
 */
import { readFileSync } from "node:fs";
import { MAX_AGE_DAYS } from "./fixtures/real-leagues/load";
import { failedRefreshes, snapshotAgeFault, SNAPSHOT_MAX_AGE_DAYS, SNAPSHOT_WARN_DAYS } from "../scripts/ops/snapshot-watch.mjs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DAY = 86_400_000;
const captured = "2026-12-04T13:00:00Z";
const t0 = Date.parse(captured);

console.log("Age limit");
check("watch limit matches the loader's MAX_AGE_DAYS", SNAPSHOT_MAX_AGE_DAYS === MAX_AGE_DAYS, `${SNAPSHOT_MAX_AGE_DAYS} vs ${MAX_AGE_DAYS}`);
check("warns before the limit", SNAPSHOT_WARN_DAYS < SNAPSHOT_MAX_AGE_DAYS);
check("a 6-day-old snapshot is fresh", snapshotAgeFault({ file: "x.json", capturedAt: captured, nowMs: t0 + 6 * DAY }) === null);
const warn = snapshotAgeFault({ file: "x.json", capturedAt: captured, nowMs: t0 + 7.5 * DAY }) as string | null;
check("a 7.5-day-old snapshot is an incident with hours left", !!warn && /in 12 hours/.test(warn), String(warn));
const late = snapshotAgeFault({ file: "x.json", capturedAt: captured, nowMs: t0 + 9 * DAY }) as string | null;
check("a 9-day-old snapshot says CI is failing now", !!late && /failing on every branch now/.test(late), String(late));
check("an unreadable captured_at is an incident", snapshotAgeFault({ file: "x.json", capturedAt: null, nowMs: t0 }) !== null);

console.log("Refresh PRs");
const pulls = [
  { number: 518, head: { ref: "snapshot/2026-12-07", sha: "bad" } },
  { number: 621, head: { ref: "snapshot/2026-12-12", sha: "pending" } },
  { number: 600, head: { ref: "claude/other", sha: "bad" } },
  { number: 622, head: { ref: "snapshot/2026-12-14", sha: "green" } },
];
const runs: Record<string, Array<{ name: string; status: string; conclusion: string | null }>> = {
  bad: [{ name: "test", status: "completed", conclusion: "failure" }, { name: "Vercel", status: "completed", conclusion: "success" }],
  pending: [{ name: "test", status: "in_progress", conclusion: null }],
  green: [{ name: "test", status: "completed", conclusion: "success" }],
};
const found = failedRefreshes(pulls, (sha: string) => runs[sha]) as Array<{ number: number; message: string }>;
check("only the failing refresh PR is flagged", found.length === 1 && found[0].number === 518, JSON.stringify(found.map((f) => f.number)));
check("the incident names the failing check", /\(test\)/.test(found[0]?.message ?? ""), found[0]?.message);
check("a running CI is not a failure", !found.some((f) => f.number === 621));
check("a non-refresh PR is not flagged", !found.some((f) => f.number === 600));

console.log("Wiring");
const watch = readFileSync("scripts/ops/incident-watch.mjs", "utf8");
check("the hourly watch imports the snapshot watch", /from "\.\/snapshot-watch\.mjs"/.test(watch));
check("the watch calls both checks", watch.includes("snapshotAgeFault(") && watch.includes("failedRefreshes("));
const wf = readFileSync(".github/workflows/incident-watch.yml", "utf8");
check("the watch workflow can read PRs and checks", /pull-requests: read/.test(wf) && /checks: read/.test(wf));
const capture = readFileSync(".github/workflows/capture-snapshot.yml", "utf8");
check("the refresh still opens its PR from the snapshot/ branch the watch reads", /BRANCH="snapshot\//.test(capture));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
