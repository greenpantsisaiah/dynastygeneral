/**
 * The one origin every link, tag, email and webhook we configure points at.
 *
 * Vercel serves https://www.dynastygeneral.app and 307-redirects the apex
 * (https://dynastygeneral.app) to it. A redirect breaks server-to-server
 * callers (issue 169: fetch drops Authorization across the hop; 2026-12-11:
 * Stripe does not follow redirects, so its webhook failed for 3 days) and
 * costs every email click and crawler an extra hop to a "temporary" 307.
 *
 * Rule: build our URLs from `siteOrigin()` / `siteUrl(path)`, never from a
 * literal or a raw env read. An env value naming the apex (or http) is
 * normalized to www here, so a stale Vercel setting cannot bring the apex
 * back. Other hosts (localhost, Vercel previews) pass through unchanged.
 * Client-safe: reads only NEXT_PUBLIC_* values.
 */

export const SITE_ORIGIN = "https://www.dynastygeneral.app";
export const APEX_HOST = "dynastygeneral.app";
export const WWW_HOST = "www.dynastygeneral.app";

/** Our origin for a configured value: apex and http forms become www; anything else is kept. */
export function normalizeOrigin(raw: string | null | undefined): string {
  const v = raw?.trim();
  if (!v) return SITE_ORIGIN;
  let u: URL;
  try {
    u = new URL(v.includes("://") ? v : `https://${v}`);
  } catch {
    return SITE_ORIGIN;
  }
  if (u.host === APEX_HOST || u.host === WWW_HOST) return SITE_ORIGIN;
  return u.origin;
}

/** The origin this deployment links to. */
export function siteOrigin(): string {
  return normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL);
}

/** A full URL on our origin. `path` starts with "/" (or is empty). */
export function siteUrl(path = ""): string {
  return `${siteOrigin()}${path}`;
}
