/**
 * Which uncaught request errors are OUR faults.
 *
 * `onRequestError` (src/instrumentation.ts) feeds two alarms: the
 * post-deploy tripwire's per-commit error count (auto-revert at 20 in the
 * watch window) and the incident log (red interrupt to Isaiah at 50). A
 * request can only reach either alarm if the error is something our code
 * did wrong.
 *
 * Not our fault (incident #654, 2026-12-14): a request that names a Server
 * Action this deployment does not have. Next throws "Failed to find Server
 * Action" (error codes E974 / E975) before any of our code runs. It comes
 * from a crafted POST (the #654 row was a multipart POST to `/`, a page
 * with no server action) or from a browser holding a page from another
 * deployment (skew). Neither is a fault in the deploy being watched, and
 * counting them lets a burst of scanner traffic revert a good merge.
 *
 * Framework control flow (notFound, redirect: digests starting NEXT_) is
 * also not a failure; that rule moved here from instrumentation.ts so one
 * function answers the question.
 */

export type RequestErrorClass = "fault" | "framework_control_flow" | "unknown_server_action";

const UNKNOWN_ACTION_CODES = new Set(["E974", "E975"]);
const UNKNOWN_ACTION_PREFIX = "Failed to find Server Action";

export function classifyRequestError(err: unknown): RequestErrorClass {
  if (err == null || typeof err !== "object") return "fault";
  const e = err as { digest?: unknown; message?: unknown; __NEXT_ERROR_CODE?: unknown };
  if (typeof e.digest === "string" && e.digest.startsWith("NEXT_")) return "framework_control_flow";
  if (typeof e.__NEXT_ERROR_CODE === "string" && UNKNOWN_ACTION_CODES.has(e.__NEXT_ERROR_CODE)) return "unknown_server_action";
  if (typeof e.message === "string" && e.message.startsWith(UNKNOWN_ACTION_PREFIX)) return "unknown_server_action";
  return "fault";
}
