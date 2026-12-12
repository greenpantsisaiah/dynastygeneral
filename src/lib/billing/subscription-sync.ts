/**
 * One write path from a Stripe subscription to public.subscriptions.
 *
 * The webhook (`/api/stripe/webhook`) and the reconcile job
 * (`/api/ops/stripe-webhook`, POST) both call `upsertSubscription`, so a
 * payment whose webhook never arrived lands on the same row, with the same
 * Pro rules, as one that did.
 */

import type Stripe from "stripe";
import { getAdminClient } from "@/lib/supabase/admin";
import { founderProPriceCheck } from "@/lib/billing/founder-pro-stripe";

// Statuses that grant Pro access. Everything else (incomplete,
// incomplete_expired, past_due, unpaid, paused) keeps the user on free
// until payment succeeds. Per security audit 2026-04-24: writing
// tier="pro" unconditionally let incomplete/unpaid users access Pro.
export const PRO_STATUSES = new Set(["trialing", "active"]);

export function tierForStatus(status: string): "pro" | "free" {
  return PRO_STATUSES.has(status) ? "pro" : "free";
}

// Known price IDs. Reject anything else so a compromised Stripe key
// can't insert rogue prices into our billing records.
// Founder Pro prices are also known by lookup key (checkout resolves or
// creates them by key, src/lib/billing/founder-pro-stripe.ts).
// A price under a Founder Pro key must also charge the decided amount, the
// same check checkout runs (founderProPriceCheck), or it is refused.
export function knownPriceId(price: Stripe.Price | null | undefined): string | null {
  if (!price?.id) return null;
  const founder = founderProPriceCheck(price);
  if (founder?.ok) return price.id;
  if (founder && !founder.ok) {
    console.error("[stripe-webhook:price-mismatch]", price.id, founder.reason);
    return null;
  }
  const known = new Set([
    process.env.STRIPE_PRICE_ID_PRO_MONTHLY,
    process.env.STRIPE_PRICE_ID_PRO_ANNUAL,
  ]);
  return known.has(price.id) ? price.id : null;
}

export async function upsertSubscription(
  userId: string,
  customerId: string,
  subscription: Stripe.Subscription,
): Promise<void> {
  const admin = getAdminClient();
  // The first item is the plan we're tracking. We only sell one item per
  // subscription in v1 so this is unambiguous.
  const item = subscription.items.data[0];
  const priceId = knownPriceId(item?.price);

  // The Stripe types are loose on these; cast through unknown.
  const sub = subscription as unknown as {
    status: string;
    trial_end: number | null;
    current_period_end: number | null;
    cancel_at_period_end: boolean;
  };
  // Newer API versions moved current_period_end onto the item.
  const periodEnd =
    sub.current_period_end ??
    ((item as unknown as { current_period_end?: number | null } | undefined)?.current_period_end ?? null);

  const { error } = await admin.from("subscriptions").upsert({
    user_id: userId,
    tier: tierForStatus(sub.status),
    status: sub.status,
    stripe_customer_id: customerId,
    stripe_subscription_id: subscription.id,
    stripe_price_id: priceId,
    trial_end: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: sub.cancel_at_period_end,
  }, { onConflict: "user_id" });
  // onConflict must name user_id. Production's subscriptions table has its own
  // primary key with user_id as a separate unique key, so the default upsert
  // conflicted on the primary key and the insert hit
  // "subscriptions_user_id_key": every update to an existing row failed, and
  // until 2026-12-11 the error was ignored (found by the reconcile job).
  if (error) throw new Error(`subscriptions upsert failed: ${error.message}`);
}
