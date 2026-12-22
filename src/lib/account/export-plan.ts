/**
 * What "Export my data" returns (issue #361): every table /privacy discloses as
 * holding user data, scoped to the signed-in user. `evals/privacy-tables.test.ts`
 * fails when a disclosed table is in neither EXPORT_TABLES nor EXPORT_SKIP, and
 * when an exported table's scope column is not in its migration.
 *
 * Scope rules (the pre-mortem on #361: a table keyed by league leaks other
 * users' rows): a row is the user's only through its own `user_id` (or `id` on
 * profiles, `email` on waitlist), or through a parent row that is (path_chronicle
 * through the user's path_commitments). Never by league id alone.
 */

export type ExportScope =
  | { by: "user_id" }
  | { by: "id" }
  | { by: "email" }
  /** Child rows of the user's own rows in `parent` (matched on `column` = parent.id). */
  | { by: "parent"; parent: string; column: string };

export interface ExportTable {
  table: string;
  scope: ExportScope;
  /** Stable order for paging: a time column, then a unique tiebreak where the table has one. */
  order: string[];
}

export const EXPORT_TABLES: readonly ExportTable[] = [
  { table: "profiles", scope: { by: "id" }, order: ["id"] },
  { table: "subscriptions", scope: { by: "user_id" }, order: ["created_at", "user_id"] },
  { table: "leagues", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "chat_history", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "pinned_briefings", scope: { by: "user_id" }, order: ["pinned_at", "id"] },
  { table: "notifications", scope: { by: "user_id" }, order: ["sent_at", "id"] },
  { table: "emailed_decision_items", scope: { by: "user_id" }, order: ["sent_at", "id"] },
  { table: "expectations", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "play_commitments", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "play_dismissals", scope: { by: "user_id" }, order: ["dismissed_at", "id"] },
  { table: "path_commitments", scope: { by: "user_id" }, order: ["committed_at", "id"] },
  { table: "path_chronicle", scope: { by: "parent", parent: "path_commitments", column: "commitment_id" }, order: ["event_at", "id"] },
  { table: "opponent_notes", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "judgment_profiles", scope: { by: "user_id" }, order: ["created_at", "user_id"] },
  { table: "league_doctrines", scope: { by: "user_id" }, order: ["created_at", "league_id"] },
  { table: "mixer_feedback", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "mixer_suggestions", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "shared_trade_verdicts", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "feedback", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "product_events", scope: { by: "user_id" }, order: ["created_at", "id"] },
  { table: "waitlist", scope: { by: "email" }, order: ["created_at", "id"] },
];

/** Disclosed tables with no row that names the account, and why. */
export const EXPORT_SKIP: Record<string, string> = {
  webhook_events: "Stripe event ids and types with no user column; the subscription row carries the result",
  funnel_events: "anonymous signup counts with no account, email or username on the row",
};

/** Rows per read. Supabase caps a select at 1,000 rows, so larger tables are paged. */
export const EXPORT_PAGE = 1000;
