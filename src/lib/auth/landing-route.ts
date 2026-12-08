/**
 * Where a visit to the homepage ("/") should go.
 *
 * The homepage is the signed-out front door: a signup form, made-up sample
 * leagues and "no login" copy. A person who already has their leagues here
 * gains nothing from it (Isaiah, 2026-12-08, signed in on desktop: "Is this
 * the homepage we want somebody to see when they are already logged in? I
 * don't think it is."). So:
 *
 * - Signed in (a real Supabase session): go to /home, their own teams.
 * - Signed out, but signed up in this browser in the last 24 hours (the
 *   view-only /home preview cookie): go to /home too. They already typed
 *   their username; asking again is the same miss.
 * - Everyone else: the homepage, unchanged. Ad and message-test visitors are
 *   signed out, so every landing variant still renders for them.
 *
 * The query string rides along, so a utm-tagged link opened by a signed-in
 * user keeps its tags in the address bar. `?view=public` keeps the homepage
 * for anyone (the team reviewing the marketing page while signed in).
 *
 * Pure: the proxy (src/proxy.ts) resolves the session and the preview
 * cookie, then asks this function. Locked by evals/landing-route.test.ts.
 */

/** Query value that keeps the public homepage for a signed-in visitor. */
export const PUBLIC_VIEW_PARAM = "view";
export const PUBLIC_VIEW_VALUE = "public";

export type LandingVisitor = {
  /** A verified Supabase session. */
  signedIn: boolean;
  /** A valid, unexpired homepage-signup preview cookie. */
  hasPreview: boolean;
};

/**
 * The path (with query) to redirect to, or null to show the homepage.
 * `search` is the raw query string, with or without the leading "?".
 */
export function landingRedirect(visitor: LandingVisitor, search: string): string | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get(PUBLIC_VIEW_PARAM) === PUBLIC_VIEW_VALUE) return null;
  if (!visitor.signedIn && !visitor.hasPreview) return null;
  const qs = params.toString();
  return qs ? `/home?${qs}` : "/home";
}

/**
 * True when the request carries a Supabase auth cookie at all. Only then is
 * the session worth verifying, so a first-time visitor (every ad click) pays
 * no auth round trip.
 */
export function hasSupabaseAuthCookie(names: string[]): boolean {
  return names.some((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n));
}
