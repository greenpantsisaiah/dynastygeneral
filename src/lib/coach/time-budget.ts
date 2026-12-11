/**
 * Coach's time budget inside one Vercel function call.
 *
 * The route runs with `maxDuration = 60`. Before 2026-12-11 the model call
 * carried a fixed 50 s timeout and the SDK's default 2 retries, on top of the
 * 5 to 15 s spent building the league context. A slow, web-search turn could
 * therefore never reach the route's clean "Coach took too long" reply: the
 * platform killed the function first, with no log, and the browser showed
 * "Failed to fetch" (Isaiah, Dynasty Disasters, Dec 11).
 *
 * The rule: the model call gets whatever is left of the function's time after
 * the context build, minus a margin to write the reply, and it is not retried
 * (a retry can't fit). If too little is left to try at all, Coach answers that
 * it ran out of time instead of starting a call the platform will kill.
 * Locked by evals/fetch-error.test.ts.
 */

/** Must equal `maxDuration` in src/app/api/coach/[leagueId]/route.ts, in ms. */
export const COACH_FUNCTION_MS = 60_000;
/** Time kept back for the post-model checks, spend record and history write. */
export const COACH_REPLY_MARGIN_MS = 6_000;
/** Below this, a model call has no realistic chance to finish. */
export const COACH_MIN_MODEL_MS = 8_000;
/** Never wait longer than this on the model, even with time to spare. */
export const COACH_MAX_MODEL_MS = 50_000;
/** A turn slower than this logs `[coach:slow]` (opens an incident). */
export const COACH_SLOW_TURN_MS = 40_000;

/** Ms the model call may run, or null when there is no time left to try. */
export function coachModelTimeoutMs(elapsedMs: number): number | null {
  const left = COACH_FUNCTION_MS - COACH_REPLY_MARGIN_MS - Math.max(0, elapsedMs);
  if (left < COACH_MIN_MODEL_MS) return null;
  return Math.min(COACH_MAX_MODEL_MS, left);
}

/**
 * How long the browser waits for Coach before giving up: the function's
 * limit plus room for the network. Past this the server has been killed, so
 * waiting longer only leaves the user staring at a spinner.
 */
export const COACH_CLIENT_TIMEOUT_MS = COACH_FUNCTION_MS + 10_000;
