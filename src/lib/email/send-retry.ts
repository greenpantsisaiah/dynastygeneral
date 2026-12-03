/**
 * Resend send with a retry on rate limits (2026-12-02: the third Send now
 * sent 12 and failed 1, most likely a 429 from Resend's default 2 requests
 * per second while the cron sends 3 at a time). A rate-limited send is
 * retried with a growing wait; any other error returns at once. The claim
 * row is already "sending", so a retry inside this call can never reach the
 * same person twice.
 */

export const RATE_LIMIT_RETRIES = 3;

type SendResult = { error: { name?: string; message: string; statusCode?: number | null } | null };

export function isRateLimited(err: SendResult["error"]): boolean {
  if (!err) return false;
  return err.name === "rate_limit_exceeded" || err.statusCode === 429 || /rate limit|too many requests/i.test(err.message ?? "");
}

export async function sendWithRateLimitRetry<T extends SendResult>(
  send: () => Promise<T>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<T> {
  let res = await send();
  for (let attempt = 1; attempt <= RATE_LIMIT_RETRIES && isRateLimited(res.error); attempt++) {
    await wait(700 * attempt);
    res = await send();
  }
  return res;
}
