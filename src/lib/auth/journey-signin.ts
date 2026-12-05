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
