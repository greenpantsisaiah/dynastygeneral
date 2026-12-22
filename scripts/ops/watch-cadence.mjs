/**
 * When the incident watch runs (issues #944, #973).
 *
 * GitHub ran the hourly `7 * * * *` schedule 5 times on 2026-12-20, not 24,
 * so detection was off for 3 to 6 hours at a stretch. The Vercel kick
 * (src/lib/ops/watch-kick.ts) can restart it only with GH_WATCH_TOKEN, an
 * owner step. So the workflow no longer leans on one trigger: it also runs
 * after every `ci` run and every push to main, which happen all day while
 * the team ships. Those extra triggers would run the watch several times an
 * hour, so a run from them exits early when the last real watch run is
 * fresh. The schedule and a manual dispatch always run.
 */

/** Events that always run the full watch. */
export const ALWAYS_RUN_EVENTS = new Set(["schedule", "workflow_dispatch"]);

/** A piggyback run skips when the last watch run is newer than this. */
export const FRESH_MINUTES = 45;

/**
 * Whether this run should exit early. `lastRunMs` is the watch's own
 * heartbeat (cron_last_ok["incident-watch"]); null or missing means unknown,
 * so the run goes ahead.
 */
export function skipFreshRun({ event, lastRunMs, nowMs, freshMinutes = FRESH_MINUTES }) {
  if (!event || ALWAYS_RUN_EVENTS.has(event)) return false;
  if (typeof lastRunMs !== "number" || !Number.isFinite(lastRunMs)) return false;
  return nowMs - lastRunMs < freshMinutes * 60_000;
}
