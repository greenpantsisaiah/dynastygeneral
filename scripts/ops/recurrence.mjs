/**
 * A closed incident that comes back goes back in the on-call queue (#821).
 *
 * The on-call engineer works open `incident` issues without `fix-in-progress`
 * (docs/team/INCIDENTS.md). The watch reopened a recurring issue but left the
 * labels of the fix that failed, so the comment said "on-call re-opens the
 * investigation" while the queue filter skipped it: #821 sat a day and #973
 * was hidden the same way on 2026-12-21.
 */

/** Labels that say a fix is under way or done. None is true once the fault recurs. */
export const FIX_STATE_LABELS = ["fix-in-progress", "in-progress", "shipped", "verified"];

/** `gh issue edit` arguments that refresh a reopened issue's body and drop the failed fix's labels it carries. */
export function requeueArgs(number, labels) {
  const stale = FIX_STATE_LABELS.filter((l) => labels.includes(l));
  const args = ["issue", "edit", String(number), "--body-file", "-"];
  if (stale.length) args.push("--remove-label", stale.join(","));
  return args;
}
