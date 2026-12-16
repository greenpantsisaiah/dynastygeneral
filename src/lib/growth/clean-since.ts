// Client-safe: no imports. Re-exported by ./funnel and read by landing/message-test.

/**
 * THE moment funnel visits count from (issue #639). Before it, our own
 * browser journeys and renders were stored as visits (`isAutomatedVisit`
 * started dropping them 2026-12-11), so a visit, form start or submit row
 * older than this is not a person. Midnight Central, Sat Dec 12. Every
 * report that counts `funnel_events` (daily, weekly, the message-test arms)
 * filters through `cleanFunnelEvents`; a second cutoff is the F2 bug class.
 */
export const FUNNEL_CLEAN_SINCE = "2026-12-12T06:00:00.000Z";
export const FUNNEL_CLEAN_SINCE_MS = Date.parse(FUNNEL_CLEAN_SINCE);

/** The rows at or after the clean cutoff (`sinceMs` defaults to FUNNEL_CLEAN_SINCE; tests pass 0). Pure. */
export function cleanFunnelEvents<T extends { created_at: string }>(events: T[], sinceMs: number = FUNNEL_CLEAN_SINCE_MS): T[] {
  return events.filter((e) => {
    const t = Date.parse(e.created_at);
    return Number.isFinite(t) && t >= sinceMs;
  });
}
