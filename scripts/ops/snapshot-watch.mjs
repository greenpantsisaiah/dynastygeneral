/**
 * Real-league snapshot watch for the hourly incident watch.
 *
 * Every data-touching test replays the committed snapshot
 * (evals/fixtures/real-leagues), and the loader refuses one older than
 * MAX_AGE_DAYS (8). The weekly refresh (capture-snapshot.yml) opens a PR
 * with a fresh capture; if a test fails on the fresh data, that PR sits red
 * and the snapshot on main keeps ageing until CI fails on every branch at
 * once. That happened 2026-12-12: refresh PRs 483 and 518 failed, nobody saw
 * it, and every merge was blocked when the snapshot on main passed 8 days.
 *
 * Two faults, each an incident the on-call engineer turns into a fix:
 *   1. A refresh PR (branch snapshot/...) whose CI failed: found the day the
 *      fresh data breaks a test, a week before the snapshot expires.
 *   2. The snapshot on main older than SNAPSHOT_WARN_DAYS: the refresh did not
 *      run, did not open a PR, or its PR never merged.
 */

/** Keep in step with MAX_AGE_DAYS in evals/fixtures/real-leagues/load.ts. */
export const SNAPSHOT_MAX_AGE_DAYS = 8;
/** A Monday capture merged the same day is 7 days old the next Monday. */
export const SNAPSHOT_WARN_DAYS = 7.25;
/** Branch prefix the weekly refresh opens its PR from. */
export const REFRESH_BRANCH_PREFIX = "snapshot/";

/** Age fault for one committed snapshot, or null when it is fresh enough. */
export function snapshotAgeFault({ file, capturedAt, nowMs }) {
  const t = Date.parse(capturedAt ?? "");
  if (!Number.isFinite(t)) return `${file} has no readable captured_at, so every real-league test refuses it.`;
  const days = (nowMs - t) / 86_400_000;
  if (days <= SNAPSHOT_WARN_DAYS) return null;
  const left = SNAPSHOT_MAX_AGE_DAYS - days;
  const when = left > 0 ? `CI fails on every branch in ${(left * 24).toFixed(0)} hours` : "CI is failing on every branch now";
  return `${file} on main was captured ${days.toFixed(1)} days ago (limit ${SNAPSHOT_MAX_AGE_DAYS}); ${when}. Merge the open snapshot refresh PR, or fix the tests it fails, or run capture-snapshot.yml.`;
}

/**
 * Refresh PRs whose latest CI failed. `pulls` are open PRs from the GitHub
 * REST API; `checksFor(sha)` returns that commit's check runs.
 */
export function failedRefreshes(pulls, checksFor) {
  const out = [];
  for (const p of pulls) {
    if (!String(p?.head?.ref ?? "").startsWith(REFRESH_BRANCH_PREFIX)) continue;
    const runs = checksFor(p.head.sha) ?? [];
    const failed = runs.filter((r) => r.status === "completed" && ["failure", "timed_out", "cancelled"].includes(r.conclusion));
    if (!failed.length) continue;
    out.push({
      number: p.number,
      ref: p.head.ref,
      message: `Snapshot refresh PR #${p.number} (${p.head.ref}) fails CI (${failed.map((r) => r.name).join(", ")}). A test that fails on fresh league data is a real finding: update facts that changed, fix real bugs, then the reviewer merges it. Until it merges the snapshot on main keeps ageing toward the ${SNAPSHOT_MAX_AGE_DAYS}-day limit.`,
    });
  }
  return out;
}
