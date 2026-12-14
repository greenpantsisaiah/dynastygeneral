/**
 * Stripe webhook delivery check for the hourly incident watch
 * (scripts/ops/incident-watch.mjs, docs/team/INCIDENTS.md). Rules in
 * src/lib/stripe/webhook-health.ts.
 *
 * Requires `Authorization: Bearer <HEALTH_TOKEN>`.
 * GET reports: our Stripe webhook endpoints and what is wrong with them, a
 *   live probe of each endpoint URL (an unsigned POST, as Stripe sends it),
 *   events from the last 3 days Stripe could not deliver, and paid Stripe
 *   subscriptions whose account is not Pro here.
 * POST does the same, then repairs: points our endpoints at the canonical
 *   www URL (Stripe keeps the signing secret), re-enables a disabled one, and
 *   writes every unsynced paid subscription through the webhook's own
 *   `upsertSubscription`, and resends every undelivered event of the last 30
 *   days to the fixed endpoint (the webhook dedups by event id) so the
 *   webhook's money alert still goes out. No one opens the Stripe dashboard.
 */

import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe/client";
import { getAdminClient } from "@/lib/supabase/admin";
import { upsertSubscription } from "@/lib/billing/subscription-sync";
import {
  canonicalWebhookUrl,
  endpointIssues,
  isOurEndpoint,
  judgeProbe,
  DELIVERY_GRACE_MS,
  undelivered,
  unsyncedSubscriptions,
  type ProbeResult,
  type SubLike,
} from "@/lib/stripe/webhook-health";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Undelivered events in this window are a live fault. */
const LOOKBACK_S = 24 * 3600;
/** Stripe keeps events 30 days; resend any undelivered one in that window. */
const RESEND_LOOKBACK_S = 30 * 24 * 3600;

function authorized(req: Request): boolean {
  const token = process.env.HEALTH_TOKEN?.trim();
  const auth = req.headers.get("authorization")?.trim();
  return Boolean(token) && auth === `Bearer ${token}`;
}

async function probe(url: string): Promise<ProbeResult> {
  try {
    const res = await fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/json", "user-agent": "dg-webhook-probe" },
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    });
    return judgeProbe(url, res.status, res.headers.get("location"));
  } catch (err) {
    return { url, status: 0, location: null, ok: false, detail: `unreachable: ${(err as Error).message}` };
  }
}

async function run(repair: boolean) {
  let stripe: Stripe;
  try {
    stripe = getStripe();
  } catch (err) {
    const e = err as Error;
    console.error("[stripe-webhook-health:config]", e.message);
    return { ok: false, error: e.message };
  }
  const canonical = canonicalWebhookUrl();
  const now = Date.now();
  const errors: string[] = [];

  // 1. Endpoints.
  const endpoints = (await stripe.webhookEndpoints.list({ limit: 100 })).data;
  const issues = endpointIssues(endpoints, canonical);
  const repaired: string[] = [];
  if (repair) {
    for (const i of issues) {
      if (!i.fix) continue;
      try {
        await stripe.webhookEndpoints.update(i.id, i.fix);
        repaired.push(`${i.id}: ${i.url} -> ${i.fix.url ?? i.url}${i.fix.disabled === false ? " (re-enabled)" : ""}`);
        console.warn("[stripe-webhook-health:repaired]", i.id, i.url, "->", i.fix.url ?? i.url);
      } catch (err) {
        const e = err as Error;
        console.error("[stripe-webhook-health:repair]", i.id, e.message, e.stack);
        errors.push(`repair ${i.id}: ${e.message}`);
      }
    }
  }
  const after = repair && repaired.length ? (await stripe.webhookEndpoints.list({ limit: 100 })).data : endpoints;
  const ours = after.filter(isOurEndpoint);
  const remaining = endpointIssues(after, canonical);

  // 2. Probe what Stripe would hit, plus the canonical URL itself.
  const urls = [...new Set([canonical, ...ours.map((e) => e.url)])];
  const probes = await Promise.all(urls.map(probe));

  // 3. Events Stripe has not delivered. Once the endpoint is fixed and the
  // probe passes, resend every one from the last 30 days to it, so the
  // webhook itself fulfills the purchase and sends the money alert. The
  // webhook dedups by event id, so a resend of a delivered event is a no-op.
  const failedRecent = (await stripe.events.list({ created: { gte: Math.floor(now / 1000) - LOOKBACK_S }, delivery_success: false, limit: 100 })).data;
  const resent: string[] = [];
  const canonicalEp = ours.find((e) => e.url === canonical && e.status === "enabled");
  if (repair && canonicalEp && probes.find((p) => p.url === canonical)?.ok) {
    const failed30: Stripe.Event[] = [];
    for await (const ev of stripe.events.list({ created: { gte: Math.floor(now / 1000) - RESEND_LOOKBACK_S }, delivery_success: false, limit: 100 })) {
      if (now - ev.created * 1000 < DELIVERY_GRACE_MS) continue;
      failed30.push(ev);
      if (failed30.length >= 200) break;
    }
    for (const ev of failed30) {
      try {
        await stripe.rawRequest("POST", `/v1/events/${ev.id}/retry`, { webhook_endpoint: canonicalEp.id });
        resent.push(`${ev.id} ${ev.type}`);
      } catch (err) {
        const e = err as Error;
        console.error("[stripe-webhook-health:resend]", ev.id, e.message);
        errors.push(`resend ${ev.id}: ${e.message}`);
      }
    }
    if (resent.length) console.warn("[stripe-webhook-health:resent]", resent.length);
  }
  const failedEvents = undelivered(failedRecent, now).filter((e) => !resent.some((r) => r.startsWith(e.id)));

  // 4. Paid subscriptions not reflected here.
  const subs: Array<SubLike & { raw: Stripe.Subscription }> = [];
  for await (const s of stripe.subscriptions.list({ status: "all", limit: 100 })) {
    const customer = typeof s.customer === "string" ? s.customer : s.customer.id;
    subs.push({ id: s.id, status: s.status, customer, user_id: s.metadata?.user_id ?? null, raw: s });
    if (subs.length >= 1000) break;
  }
  const admin = getAdminClient();
  const ids = [...new Set(subs.map((s) => s.user_id).filter((x): x is string => !!x))];
  const { data: rows, error: rowsErr } = ids.length
    ? await admin.from("subscriptions").select("user_id, tier, status, stripe_subscription_id").in("user_id", ids)
    : { data: [], error: null };
  if (rowsErr) errors.push(`subscriptions read: ${rowsErr.message}`);
  let unsynced = rowsErr ? [] : unsyncedSubscriptions(subs, rows ?? []);
  const fulfilled: string[] = [];
  if (repair) {
    for (const s of unsynced) {
      const full = subs.find((x) => x.id === s.id)!;
      try {
        await upsertSubscription(s.user_id!, s.customer, full.raw);
        fulfilled.push(`${s.id} (user ${s.user_id}, ${s.status})`);
        console.warn("[stripe-webhook-health:fulfilled]", s.id, s.user_id, s.status);
      } catch (err) {
        const e = err as Error;
        console.error("[stripe-webhook-health:fulfill]", s.id, e.message, e.stack);
        errors.push(`fulfill ${s.id}: ${e.message}`);
      }
    }
    unsynced = unsynced.filter((s) => !fulfilled.some((f) => f.startsWith(s.id)));
  }

  const probesOk = probes.every((p) => p.ok);
  const healthy = remaining.length === 0 && probesOk && unsynced.length === 0 && failedEvents.length === 0 && errors.length === 0 && ours.some((e) => e.url === canonical && e.status === "enabled");
  if (!healthy) console.error("[stripe-webhook-health:unhealthy]", JSON.stringify({ remaining, probes: probes.filter((p) => !p.ok), unsynced: unsynced.map((s) => s.id), errors }));

  return {
    ok: true,
    healthy,
    canonical,
    endpoints: ours.map((e) => ({ id: e.id, url: e.url, status: e.status, description: e.description ?? null, livemode: e.livemode })),
    issues: remaining,
    repaired,
    probes,
    undelivered_events: failedEvents.map((e) => ({ id: e.id, type: e.type, created: new Date(e.created * 1000).toISOString(), pending_webhooks: e.pending_webhooks })),
    resent,
    unsynced_subscriptions: unsynced.map((s) => ({ id: s.id, status: s.status, user_id: s.user_id })),
    fulfilled,
    paid_subscriptions: subs.filter((s) => s.status === "active" || s.status === "trialing").length,
    errors,
  };
}

async function handle(req: Request, repair: boolean) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await run(repair), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const e = err as Error;
    console.error("[stripe-webhook-health]", e.message, e.stack);
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}

export const GET = (req: Request) => handle(req, false);
export const POST = (req: Request) => handle(req, true);
