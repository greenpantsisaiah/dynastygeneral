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

import { createHmac, timingSafeEqual } from "node:crypto";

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

/**
 * Journey links are tagged so a spent one is not an incident (#653).
 *
 * Every journey run signs in as the same account, and minting a new link
 * spends the last one. When runs overlap (several deployments after a merge),
 * one run clicks a link another run spent, and /auth/confirm fails. That is
 * test traffic, not a user who cannot sign in, so the route logs it as a
 * warning; the runner retries with a fresh link and fails red itself if every
 * retry does. A real user's failed link still logs `[auth:confirm]` and opens
 * an incident.
 *
 * The tag is an HMAC of the token hash under the deployment's journey secret,
 * so only the deployment that minted the link can mark it, and a tag copied
 * onto another link does not verify.
 */

export function journeyLinkSecret(env: { HEALTH_TOKEN?: string; VERCEL_AUTOMATION_BYPASS_SECRET?: string }): string | null {
  return env.HEALTH_TOKEN?.trim() || env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim() || null;
}

export function journeyLinkTag(tokenHash: string, secret: string | null | undefined): string | null {
  if (!secret || !tokenHash) return null;
  return createHmac("sha256", secret).update(`journey-link:${tokenHash}`).digest("base64url").slice(0, 32);
}

/** Who a failed /auth/confirm belongs to: the journey runner or a user. */
export function confirmFailure(args: {
  tokenHash: string;
  tag: string | null | undefined;
  secret: string | null | undefined;
}): "journey" | "user" {
  const want = journeyLinkTag(args.tokenHash, args.secret);
  const got = args.tag ?? "";
  if (!want || got.length !== want.length) return "user";
  return timingSafeEqual(Buffer.from(got), Buffer.from(want)) ? "journey" : "user";
}
