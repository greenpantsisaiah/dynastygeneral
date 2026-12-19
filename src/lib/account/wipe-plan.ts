/**
 * What "Wipe my server data" removes (Isaiah, 2026-12-03, issue #370):
 * "Anything that we're scraping from other sites just by them linking things
 * up, we should not have to remove. Any of our own calculations or
 * interpretations, we should not have to remove. We want to remove what that
 * user setter did."
 *
 * So the wipe deletes everything the user typed, chose or set, and keeps what
 * came from Sleeper and every call the engine made. Every table that holds
 * user or league data is in exactly one list; `evals/privacy-tables.test.ts`
 * fails if a disclosed table is in neither.
 */

/** Rows the user wrote or set, deleted by `user_id`. */
export const WIPE_DELETE = [
  "chat_history",
  "pinned_briefings",
  "opponent_notes",
  "judgment_profiles",
  "league_doctrines",
  "league_goals",
  "mixer_feedback",
  "mixer_suggestions",
  "play_commitments",
  "play_dismissals",
  "path_commitments", // path_chronicle rows cascade
  "shared_trade_verdicts",
  "feedback",
] as const;

/** Engine rows that carry a field the user typed: the field is cleared, the row stays. */
export const WIPE_CLEAR_FIELDS: Record<string, string[]> = {
  expectations: ["thesis"],
};

/** Kept: the account itself, Sleeper-derived data, and the engine's own calls. */
export const WIPE_KEEP = [
  "profiles",
  "subscriptions",
  "webhook_events",
  "leagues",
  "notifications", // send log and unsubscribes: deleting an opt-out would resume email
  "emailed_decision_items",
  "expectations",
  "path_chronicle",
  "waitlist",
  "funnel_events",
  "product_events", // usage counts (#365): app logs, not something the user set; purged after 400 days
] as const;
