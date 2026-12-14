/**
 * Signed-in browser journeys (launch gate, 2026-12-04).
 *
 * The nightly journeys (scripts/journeys/run.cjs) must walk the product the
 * way a signed-in user does: /home, each league page, Coach typed on a phone.
 * They sign in as ONE fixed test account, the same one the customer council
 * uses (docs/team/council/README.md), by asking /api/ops/journey-signin for a
 * one-time /auth/confirm link. Nobody reads an inbox and nobody pastes a
 * code.
 *
 * Scope is deliberately narrow: the route mints a link only for the
 * addresses below and never for an address taken from the request.
 */

export const JOURNEY_TEST_ACCOUNTS: readonly string[] = ["isaiah+dgtest@nextupleader.com"];

export function journeyAccount(requested: string | null | undefined): string | null {
  const email = (requested ?? JOURNEY_TEST_ACCOUNTS[0]).trim().toLowerCase();
  return JOURNEY_TEST_ACCOUNTS.includes(email) ? email : null;
}

export function bearerMatches(header: string | null | undefined, token: string | null | undefined): boolean {
  const t = token?.trim();
  if (!t) return false;
  return header?.trim() === `Bearer ${t}`;
}

/**
 * Which secret may sign the journey runner in (#593). Production and local
 * accept only HEALTH_TOKEN. A Vercel PREVIEW also accepts the protection
 * bypass secret (VERCEL_AUTOMATION_BYPASS_SECRET), which the journey runner
 * already holds to open the protected preview, so a PR's own build gets its
 * signed-in journeys before merge without a second secret in the Vercel
 * dashboard. Returns which secret matched, or why none did, so a 401 can say
 * which secret is missing.
 */
export type JourneyAuth =
  | { ok: true; via: "health_token" | "preview_bypass" }
  | { ok: false; reason: "no_secret_configured" | "bad_bearer" };

export function journeyAuth(
  header: string | null | undefined,
  env: { HEALTH_TOKEN?: string; VERCEL_ENV?: string; VERCEL_AUTOMATION_BYPASS_SECRET?: string },
): JourneyAuth {
  if (bearerMatches(header, env.HEALTH_TOKEN)) return { ok: true, via: "health_token" };
  const preview = env.VERCEL_ENV === "preview";
  const bypass = preview ? env.VERCEL_AUTOMATION_BYPASS_SECRET : undefined;
  if (bearerMatches(header, bypass)) return { ok: true, via: "preview_bypass" };
  const configured = Boolean(env.HEALTH_TOKEN?.trim() || bypass?.trim());
  return { ok: false, reason: configured ? "bad_bearer" : "no_secret_configured" };
}
