/**
 * Plain words for a browser request that never got an answer.
 *
 * Bug class (2026-12-11, Isaiah, Dynasty Disasters): Coach showed the raw
 * browser string "Failed to fetch" under a trade question. That string is
 * what Chrome puts on a fetch() that lost its connection before any response
 * arrived (Safari says "Load failed", Firefox "NetworkError when attempting
 * to fetch resource."). It tells the user nothing and reads as a crash.
 *
 * Every client surface that calls fetch() and shows the error to a person
 * goes through `friendlyFetchError`. Server-sent reasons (a 4xx/5xx body we
 * turned into an Error ourselves) pass through unchanged; only browser
 * network and timeout errors are rewritten. Locked by evals/fetch-error.test.ts.
 */

/** Browser wording for "the connection dropped before a response". */
const NETWORK_MESSAGES = [
  /^failed to fetch$/i, // Chrome, Edge
  /^load failed$/i, // Safari, iOS
  /networkerror when attempting to fetch resource/i, // Firefox
  /^network ?error$/i,
  /^the network connection was lost\.?$/i, // older Safari
  /^the internet connection appears to be offline\.?$/i,
  /^network request failed$/i,
];

export function isNetworkError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: unknown; message?: unknown };
  const message = typeof e.message === "string" ? e.message.trim() : "";
  if (e.name === "TypeError" && NETWORK_MESSAGES.some((re) => re.test(message))) return true;
  return NETWORK_MESSAGES.some((re) => re.test(message));
}

/** An AbortController timeout we set ourselves, or the browser's TimeoutError. */
export function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "AbortError" || name === "TimeoutError";
}

/**
 * The sentence a person sees. `action` names what failed in their words
 * ("Coach's answer", "your note"); `retry` says what to do next.
 */
export function friendlyFetchError(
  err: unknown,
  opts: { action?: string; retry?: string } = {},
): string {
  // `action` sits mid-sentence and may open one: "Coach's answer", "the save".
  const action = opts.action ?? "the request";
  const retry = opts.retry ?? "try again.";
  const Action = action[0].toUpperCase() + action.slice(1);
  const Retry = retry[0].toUpperCase() + retry.slice(1);
  if (isTimeoutError(err)) {
    return `${Action} took too long and was stopped. ${Retry}`;
  }
  if (isNetworkError(err)) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return offline
      ? `You're offline, so ${action} didn't go through. Reconnect, then ${retry}`
      : `The connection dropped before ${action} came back. ${Retry}`;
  }
  if (err instanceof Error && err.message.trim()) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  return `${Action} didn't go through. ${Retry}`;
}
