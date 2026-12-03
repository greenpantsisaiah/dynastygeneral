/**
 * New-account signal for analytics (GA4 `sign_up`, the Google Ads
 * conversion for paid tests).
 *
 * Three doors create an account: the homepage form (/api/brief-signup),
 * Google on /login (/auth/callback) and an emailed sign-in link
 * (/auth/confirm). Only the homepage form runs in the browser, so the two
 * server doors mark a brand-new account with a one-time query flag on the
 * redirect; <SignupTracker /> reads it, sends `sign_up` once and strips it.
 *
 * Everything here is pure and never throws, so a measurement bug can never
 * block or change a sign-in: on any doubt the helpers return "no signal" and
 * the redirect is exactly what it was before.
 */

export const SIGNUP_FLAG_PARAM = "dg_signup";

export const SIGNUP_METHODS = ["homepage", "google", "email_link"] as const;
export type SignupMethod = (typeof SIGNUP_METHODS)[number];

/** An account counts as new when it was created this recently. */
export const NEW_ACCOUNT_WINDOW_MS = 2 * 60 * 1000;

export function isSignupMethod(v: unknown): v is SignupMethod {
  return typeof v === "string" && (SIGNUP_METHODS as readonly string[]).includes(v);
}

/**
 * True when `createdAt` (an ISO timestamp from the auth user) is within the
 * window before `now`. Missing, unparseable or future-dated values are false.
 */
export function isNewAccount(
  createdAt: string | null | undefined,
  now: number,
  windowMs = NEW_ACCOUNT_WINDOW_MS,
): boolean {
  if (typeof createdAt !== "string" || createdAt.length === 0) return false;
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return false;
  const age = now - t;
  return age >= 0 && age <= windowMs;
}

/** Map the auth provider of a server-side sign-in to a signup method. */
export function methodForProvider(provider: unknown, fallback: SignupMethod): SignupMethod {
  if (provider === "google") return "google";
  if (provider === "email") return "email_link";
  return fallback;
}

/**
 * Append the one-time flag to a same-origin path (already passed through
 * safeNextPath). Keeps any existing query and hash. Returns the path
 * unchanged if it cannot be parsed.
 */
export function withSignupFlag(path: string, method: SignupMethod): string {
  try {
    const u = new URL(path, "https://x.invalid");
    if (u.origin !== "https://x.invalid") return path;
    u.searchParams.set(SIGNUP_FLAG_PARAM, method);
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return path;
  }
}

/**
 * Read the flag from a full URL. Returns the method (null when absent or
 * unknown) and the same URL with the flag removed, so a reload never counts
 * the signup twice.
 */
export function readSignupFlag(href: string): { method: SignupMethod | null; cleanHref: string } {
  try {
    const u = new URL(href);
    if (!u.searchParams.has(SIGNUP_FLAG_PARAM)) return { method: null, cleanHref: href };
    const raw = u.searchParams.get(SIGNUP_FLAG_PARAM);
    u.searchParams.delete(SIGNUP_FLAG_PARAM);
    return { method: isSignupMethod(raw) ? raw : null, cleanHref: u.toString() };
  } catch {
    return { method: null, cleanHref: href };
  }
}
