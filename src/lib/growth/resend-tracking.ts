/**
 * Email open and click tracking on the sending domain (Resend).
 *
 * Resend records opens and clicks only when the domain has
 * `open_tracking` / `click_tracking` on AND a tracking subdomain whose
 * CNAME is verified. `ensureResendTracking` switches both on through the
 * API (idempotent), asks Resend to re-verify while the CNAME is pending,
 * and returns the one DNS record still missing, so the daily report can
 * name it instead of printing 0% opens.
 *
 * Called by POST /api/ops/email-tracking (HEALTH_TOKEN) from the daily
 * funnel workflow. Never throws.
 */
import { briefFrom } from "@/lib/email/sender";
import type { TrackingStatus } from "./daily-funnel";

export const TRACKING_SUBDOMAIN = "links";
const API = "https://api.resend.com";

type ResendRecord = { record: string; name: string; type: string; value: string; status: string };
type ResendDomain = {
  id: string;
  name: string;
  status?: string;
  open_tracking?: boolean;
  click_tracking?: boolean;
  tracking_subdomain?: string | null;
  records?: ResendRecord[];
};

/** The bare domain the brief, game day and welcome emails send from. */
export function sendingDomain(from: string = briefFrom()): string | null {
  const addr = from.match(/<([^>]+)>/)?.[1] ?? from;
  const at = addr.lastIndexOf("@");
  return at > 0 ? addr.slice(at + 1).trim().toLowerCase() : null;
}

/** Reduce a Resend domain to the report's tracking status. Pure. */
export function trackingStatusOf(d: ResendDomain): TrackingStatus {
  const rec = (d.records ?? []).find((r) => r.record === "Tracking");
  const status = rec?.status ?? (d.tracking_subdomain ? "pending" : "off");
  return {
    open: Boolean(d.open_tracking),
    click: Boolean(d.click_tracking),
    subdomain_status: status,
    dns: rec && rec.status !== "verified" ? { type: rec.type, name: rec.name, value: rec.value } : null,
  };
}

async function call<T>(key: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`resend ${init?.method ?? "GET"} ${path} ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

export async function readResendTracking(opts: { ensure: boolean }): Promise<{ ok: true; domain: string; tracking: TrackingStatus; changed: boolean } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { ok: false, error: "RESEND_API_KEY not set" };
  const name = sendingDomain();
  if (!name) return { ok: false, error: "sender address has no domain" };
  try {
    const list = await call<{ data?: ResendDomain[] }>(key, "/domains");
    // The sender may sit on the root or a subdomain registered in Resend.
    const match =
      (list.data ?? []).find((d) => d.name.toLowerCase() === name) ??
      (list.data ?? []).find((d) => name.endsWith(`.${d.name.toLowerCase()}`));
    if (!match) return { ok: false, error: `domain ${name} not found in Resend` };
    let d = await call<ResendDomain>(key, `/domains/${match.id}`);
    let changed = false;
    if (opts.ensure && (!d.open_tracking || !d.click_tracking || !d.tracking_subdomain)) {
      await call(key, `/domains/${match.id}`, {
        method: "PATCH",
        body: JSON.stringify({ open_tracking: true, click_tracking: true, tracking_subdomain: d.tracking_subdomain || TRACKING_SUBDOMAIN }),
      });
      changed = true;
      d = await call<ResendDomain>(key, `/domains/${match.id}`);
    }
    let tracking = trackingStatusOf(d);
    if (opts.ensure && tracking.subdomain_status !== "verified" && (d.records ?? []).some((r) => r.record === "Tracking")) {
      // Ask Resend to look for the CNAME again (cheap, idempotent).
      await call(key, `/domains/${match.id}/verify`, { method: "POST" }).catch((err) =>
        console.error("[ops:email-tracking:verify]", err instanceof Error ? err.message : String(err)),
      );
      tracking = trackingStatusOf(await call<ResendDomain>(key, `/domains/${match.id}`));
    }
    return { ok: true, domain: match.name, tracking, changed };
  } catch (err) {
    console.error("[ops:email-tracking]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
    return { ok: false, error: "resend read failed" };
  }
}
