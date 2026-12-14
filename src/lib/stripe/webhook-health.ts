/**
 * Stripe webhook delivery health: the one check for "are Stripe's events
 * reaching us", read by `/api/ops/stripe-webhook` and the hourly incident
 * watch (scripts/ops/incident-watch.mjs).
 *
 * Bug class (2026-12-11): the live endpoint "Dynasty Copilot Production"
 * pointed at the apex https://dynastygeneral.app, which Vercel 307-redirects
 * to www. Stripe does not follow redirects, so every event since Dec 8 failed
 * and Stripe warned it would disable the endpoint on Dec 17. Nobody on the
 * team knew until Stripe emailed Isaiah. Same root as issue 169 (#291): the
 * apex redirect drops server-to-server calls.
 *
 * Rules:
 * - An inbound webhook URL is the final origin (www), never one that
 *   redirects. `canonicalWebhookUrl` is that URL; `endpointIssues` flags any
 *   enabled endpoint aimed elsewhere and `fixFor` names the repair.
 * - Any live event Stripe could not deliver is a fault (`undelivered`).
 * - Pure functions here; the route does the Stripe and Supabase IO.
 */

import { SITE_ORIGIN } from "@/lib/site-url";

export const WEBHOOK_PATH = "/api/stripe/webhook";
export const CANONICAL_ORIGIN = SITE_ORIGIN;
/** Hosts that serve this app; an endpoint on one of them is ours. */
export const APP_HOSTS = new Set(["dynastygeneral.app", "www.dynastygeneral.app"]);
/** An event younger than this may still be on its first try. */
export const DELIVERY_GRACE_MS = 15 * 60 * 1000;

export function canonicalWebhookUrl(origin: string = CANONICAL_ORIGIN): string {
  return `${origin.replace(/\/$/, "")}${WEBHOOK_PATH}`;
}

export type EndpointLike = {
  id: string;
  url: string;
  status: string;
  description?: string | null;
  livemode?: boolean;
};

export type EndpointIssue = {
  id: string;
  url: string;
  description: string | null;
  problem: "redirecting_host" | "wrong_path" | "disabled";
  fix: { url?: string; disabled?: false } | null;
  detail: string;
};

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** An endpoint aimed at this app (either host). Endpoints for other apps on the account are left alone. */
export function isOurEndpoint(ep: { url: string }): boolean {
  const u = parse(ep.url);
  return !!u && APP_HOSTS.has(u.host);
}

/** Issues with OUR endpoints (those on an app host). Others are left alone. */
export function endpointIssues(endpoints: EndpointLike[], canonical = canonicalWebhookUrl()): EndpointIssue[] {
  const want = parse(canonical)!;
  const out: EndpointIssue[] = [];
  for (const ep of endpoints) {
    const u = parse(ep.url);
    if (!u || !APP_HOSTS.has(u.host)) continue;
    const description = ep.description ?? null;
    const pathOk = u.pathname.replace(/\/$/, "") === WEBHOOK_PATH;
    // An endpoint on our host with a bare or wrong path is still meant for
    // the Stripe webhook (we have no other Stripe receiver).
    if (u.host !== want.host || !pathOk || u.protocol !== "https:") {
      out.push({
        id: ep.id,
        url: ep.url,
        description,
        problem: u.host !== want.host ? "redirecting_host" : "wrong_path",
        fix: { url: canonical, ...(ep.status === "disabled" ? { disabled: false as const } : {}) },
        detail:
          u.host !== want.host
            ? `${u.host} redirects to ${want.host}; Stripe does not follow redirects, so every delivery fails`
            : `path ${u.pathname} is not ${WEBHOOK_PATH}`,
      });
      continue;
    }
    if (ep.status === "disabled") {
      out.push({ id: ep.id, url: ep.url, description, problem: "disabled", fix: { disabled: false }, detail: "Stripe disabled this endpoint" });
    }
  }
  return out;
}

export type EventLike = { id: string; type: string; created: number; pending_webhooks: number; livemode?: boolean };

/** Events Stripe still has not delivered, past the first-try grace. */
export function undelivered(events: EventLike[], nowMs: number, graceMs = DELIVERY_GRACE_MS): EventLike[] {
  return events.filter((e) => e.pending_webhooks > 0 && nowMs - e.created * 1000 > graceMs);
}

/** A probe of the inbound route: what Stripe would see when it POSTs. */
export type ProbeResult = { url: string; status: number; location: string | null; ok: boolean; detail: string };

/**
 * An unsigned POST must reach the handler and get its own 400
 * ("missing signature"). A 3xx means a redirect Stripe will not follow; a
 * 401/403 means an auth or deployment-protection gate; 404/405 means the
 * route moved; 5xx means it is down.
 */
export function judgeProbe(url: string, status: number, location: string | null): ProbeResult {
  if (status >= 300 && status < 400) return { url, status, location, ok: false, detail: `redirects to ${location ?? "?"}; Stripe does not follow redirects` };
  if (status === 401 || status === 403) return { url, status, location, ok: false, detail: "blocked by an auth or deployment-protection gate" };
  if (status === 400) return { url, status, location, ok: true, detail: "reaches the handler (unsigned request refused, as it should be)" };
  return { url, status, location, ok: false, detail: `unexpected ${status}` };
}

export type SubLike = { id: string; status: string; customer: string; user_id: string | null };
export type RowLike = { user_id: string; tier: string; status: string | null; stripe_subscription_id: string | null };

/**
 * Stripe subscriptions whose user should be Pro but whose row says otherwise
 * (or names another subscription): payments the webhook never landed.
 */
export function unsyncedSubscriptions(subs: SubLike[], rows: RowLike[]): SubLike[] {
  const byUser = new Map(rows.map((r) => [r.user_id, r]));
  return subs.filter((s) => {
    if (!s.user_id) return false;
    if (s.status !== "active" && s.status !== "trialing") return false;
    const row = byUser.get(s.user_id);
    return !row || row.tier !== "pro" || row.stripe_subscription_id !== s.id || row.status !== s.status;
  });
}
