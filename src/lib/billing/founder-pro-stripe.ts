/**
 * Founder Pro prices in Stripe, resolved by lookup key. Server-only.
 *
 * The decided prices ($10 a month, $90 a year, src/lib/billing/founder-pro.ts)
 * live in Stripe under fixed lookup keys. Checkout resolves the price by key,
 * and creates it on the existing Pro product when it is missing, so nobody has
 * to make a price in the Stripe dashboard or set a price-id env var by hand.
 *
 * Order: an active price under the lookup key that charges the right amount
 * wins. Else the env price (STRIPE_PRICE_ID_PRO_*) if it charges the right
 * amount. Else a new price is created with the lookup key (transferring the
 * key off any wrong price). The webhook recognises a price by these keys, and
 * /api/ops/stripe-prices reports the result for the hourly incident watch.
 */

import type Stripe from "stripe";
import { FOUNDER_PRO, type ProPlan, stripePriceMismatch } from "@/lib/billing/founder-pro";

export const FOUNDER_PRO_LOOKUP_KEYS: Record<ProPlan, string> = {
  pro_monthly: "founder_pro_monthly_v1",
  pro_annual: "founder_pro_annual_v1",
};

const ENV_PRICE: Record<ProPlan, string> = {
  pro_monthly: "STRIPE_PRICE_ID_PRO_MONTHLY",
  pro_annual: "STRIPE_PRICE_ID_PRO_ANNUAL",
};

export function isFounderProLookupKey(key: string | null | undefined): boolean {
  return key != null && Object.values(FOUNDER_PRO_LOOKUP_KEYS).includes(key);
}

type PriceLike = Parameters<typeof stripePriceMismatch>[1] & { lookup_key?: string | null };

/**
 * Whether a Stripe price is a trusted Founder Pro price: it carries a Founder
 * Pro lookup key AND charges exactly the decided amount for that plan (the
 * same check checkout runs). A wrong-amount price under the key is refused.
 */
export function founderProPriceCheck(price: PriceLike): { ok: true; plan: ProPlan } | { ok: false; reason: string } | null {
  const plan = (Object.keys(FOUNDER_PRO_LOOKUP_KEYS) as ProPlan[]).find((p) => FOUNDER_PRO_LOOKUP_KEYS[p] === price.lookup_key);
  if (!plan) return null;
  const mismatch = stripePriceMismatch(plan, price);
  return mismatch ? { ok: false, reason: `${plan}: ${mismatch}` } : { ok: true, plan };
}

export type FounderProPriceSource = "lookup_key" | "env" | "created";

export interface FounderProPrice {
  plan: ProPlan;
  price_id: string;
  unit_amount: number | null;
  interval: string | null;
  livemode: boolean;
  source: FounderProPriceSource;
}

async function envPrice(stripe: Stripe, plan: ProPlan): Promise<Stripe.Price | null> {
  const id = process.env[ENV_PRICE[plan]];
  if (!id) return null;
  try {
    return await stripe.prices.retrieve(id);
  } catch (err) {
    const e = err as Error;
    console.error("[stripe-prices:env-lookup]", plan, e.message, e.stack);
    return null;
  }
}

function summary(plan: ProPlan, p: Stripe.Price, source: FounderProPriceSource): FounderProPrice {
  return {
    plan,
    price_id: p.id,
    unit_amount: p.unit_amount,
    interval: p.recurring?.interval ?? null,
    livemode: p.livemode,
    source,
  };
}

/**
 * The Stripe price that charges the Founder Pro amount for `plan`, or null
 * when none exists yet. Never creates anything.
 */
export async function findFounderProPrice(
  stripe: Stripe,
  plan: ProPlan,
): Promise<FounderProPrice | null> {
  const listed = await stripe.prices.list({
    lookup_keys: [FOUNDER_PRO_LOOKUP_KEYS[plan]],
    active: true,
    limit: 10,
  });
  const byKey = listed.data.find((p) => stripePriceMismatch(plan, p) === null);
  if (byKey) return summary(plan, byKey, "lookup_key");
  const env = await envPrice(stripe, plan);
  if (env && env.active && stripePriceMismatch(plan, env) === null) {
    return summary(plan, env, "env");
  }
  return null;
}

async function productIdFor(stripe: Stripe): Promise<string> {
  for (const plan of ["pro_monthly", "pro_annual"] as const) {
    const env = await envPrice(stripe, plan);
    if (env) return typeof env.product === "string" ? env.product : env.product.id;
  }
  const product = await stripe.products.create({
    name: "Dynasty General Founder Pro",
    description: `Founder Pro: $${FOUNDER_PRO.monthlyUsd} a month or $${FOUNDER_PRO.annualUsd} a year, price locked for the first ${FOUNDER_PRO.seats} accounts.`,
  });
  return product.id;
}

/**
 * The Founder Pro price for `plan`, created in Stripe when missing. The new
 * price takes the lookup key, so the next call finds it without creating.
 */
export async function ensureFounderProPrice(
  stripe: Stripe,
  plan: ProPlan,
): Promise<FounderProPrice> {
  const found = await findFounderProPrice(stripe, plan);
  if (found) return found;
  const product = await productIdFor(stripe);
  const created = await stripe.prices.create({
    product,
    currency: "usd",
    unit_amount: (plan === "pro_monthly" ? FOUNDER_PRO.monthlyUsd : FOUNDER_PRO.annualUsd) * 100,
    recurring: { interval: plan === "pro_monthly" ? "month" : "year" },
    lookup_key: FOUNDER_PRO_LOOKUP_KEYS[plan],
    transfer_lookup_key: true,
    nickname: plan === "pro_monthly" ? "Founder Pro monthly" : "Founder Pro annual",
  });
  const mismatch = stripePriceMismatch(plan, created);
  if (mismatch) throw new Error(`created Founder Pro price ${created.id} is wrong: ${mismatch}`);
  console.info("[stripe-prices:created]", plan, created.id, created.livemode ? "live" : "test");
  return summary(plan, created, "created");
}

/**
 * The Stripe customer portal ("Manage billing" on /account) must let a
 * subscriber cancel: the renewal terms next to the checkout buttons promise
 * it (auto-renewal rules, claims steward 2026-12-05). Finds the default
 * portal configuration, turns cancellation on when it is off, and creates
 * one when the account has none. Returns its id for the portal session.
 */
export async function ensurePortalCancellation(
  stripe: Stripe,
): Promise<{ configuration_id: string; changed: "none" | "enabled_cancel" | "created" }> {
  const list = await stripe.billingPortal.configurations.list({ is_default: true, active: true, limit: 1 });
  const current = list.data[0];
  if (current) {
    if (current.features.subscription_cancel.enabled) return { configuration_id: current.id, changed: "none" };
    const updated = await stripe.billingPortal.configurations.update(current.id, {
      features: { subscription_cancel: { enabled: true, mode: "at_period_end" } },
    });
    console.info("[stripe-portal:enabled-cancel]", updated.id);
    return { configuration_id: updated.id, changed: "enabled_cancel" };
  }
  const created = await stripe.billingPortal.configurations.create({
    business_profile: { headline: "Dynasty General billing" },
    features: {
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
    },
  });
  console.info("[stripe-portal:created]", created.id);
  return { configuration_id: created.id, changed: "created" };
}

/** Read-only: whether the default portal configuration lets subscribers cancel. */
export async function portalCancellationOn(stripe: Stripe): Promise<boolean> {
  const list = await stripe.billingPortal.configurations.list({ is_default: true, active: true, limit: 1 });
  return Boolean(list.data[0]?.features.subscription_cancel.enabled);
}
