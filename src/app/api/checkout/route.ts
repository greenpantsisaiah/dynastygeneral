/**
 * POST /api/checkout
 *
 * Body (form-encoded or JSON): { plan: "pro_monthly" | "pro_annual" }
 *
 * Creates a Stripe Checkout Session in subscription mode with a 14-day
 * free trial (no card required to start). Redirects the user to the
 * Stripe-hosted checkout. On success they return to /account.
 *
 * Auth required. Anonymous users get bounced to /login?next=/pricing.
 */

import { NextResponse } from "next/server";
import { getOptionalUser } from "@/lib/auth/session";
import { getStripe, isOneShotPlan, isPlan, priceIdForPlan } from "@/lib/stripe/client";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { flagOn } from "@/lib/flags/server";
import {
  FOUNDER_PRO_FLAG_UNIT,
  founderProFull,
  isProPlan,
  stripePriceMismatch,
} from "@/lib/billing/founder-pro";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await getOptionalUser();
  if (!user) {
    return NextResponse.redirect(
      new URL(`/login?next=${encodeURIComponent("/pricing")}`, req.url),
      { status: 303 },
    );
  }

  // Accept either form-encoded (from a <form> POST) or JSON.
  let plan: unknown;
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => ({}));
    plan = body.plan;
  } else {
    const form = await req.formData();
    plan = form.get("plan");
  }

  if (!isPlan(plan)) {
    return NextResponse.json(
      { error: "invalid plan" },
      { status: 400 },
    );
  }

  const stripe = getStripe();

  // Founder Pro guards (src/lib/billing/founder-pro.ts): the offer must be
  // on sale, the Stripe price must charge exactly the decided amount, and
  // the 100 seats must not be taken. Each refusal is specific and logged.
  if (isProPlan(plan)) {
    if (!flagOn("founder_pro_offer", FOUNDER_PRO_FLAG_UNIT)) {
      return NextResponse.json(
        { error: "Founder Pro is not on sale yet." },
        { status: 403 },
      );
    }
    try {
      const price = await stripe.prices.retrieve(priceIdForPlan(plan));
      const mismatch = stripePriceMismatch(plan, price);
      if (mismatch) {
        console.error("[checkout:price-mismatch]", plan, price.id, mismatch);
        return NextResponse.json(
          { error: "Checkout is paused while the plan price is corrected. No charge was made." },
          { status: 503 },
        );
      }
    } catch (err) {
      const e = err as Error;
      console.error("[checkout:price-lookup]", plan, e.message, e.stack);
      return NextResponse.json(
        { error: "Checkout could not confirm the plan price. No charge was made; retry shortly." },
        { status: 503 },
      );
    }
    const { count, error: countErr } = await getAdminClient()
      .from("subscriptions")
      .select("user_id", { count: "exact", head: true })
      .eq("tier", "pro")
      .in("status", ["active", "trialing"]);
    if (countErr) {
      console.error("[checkout:seat-count]", countErr.message);
      return NextResponse.json(
        { error: "Checkout could not confirm a Founder Pro seat. No charge was made; retry shortly." },
        { status: 503 },
      );
    }
    if (founderProFull(count ?? 0)) {
      return NextResponse.json(
        { error: "All 100 Founder Pro seats are taken." },
        { status: 409 },
      );
    }
  }

  const origin =
    process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;

  // Reuse existing Stripe customer if we have one; else let Checkout
  // create one and the webhook will write it to subscriptions.
  const supabase = await createClient();
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();

  // Day Pass = one-shot purchase (Stripe payment mode, no
  // subscription, no trial). Pro plans = recurring subscription
  // with 14-day trial. Webhook handler differentiates by event type.
  const oneShot = isOneShotPlan(plan);
  const session = await stripe.checkout.sessions.create({
    mode: oneShot ? "payment" : "subscription",
    line_items: [{ price: priceIdForPlan(plan), quantity: 1 }],
    success_url: `${origin}/account?checkout=success&plan=${plan}`,
    cancel_url: `${origin}/pricing?checkout=canceled`,
    customer: sub?.stripe_customer_id ?? undefined,
    customer_email: sub?.stripe_customer_id ? undefined : user.email ?? undefined,
    client_reference_id: user.id,
    ...(oneShot
      ? {
          // One-shot purchases attach metadata directly to the
          // payment intent (no subscription record exists). Webhook
          // reads payment_intent.metadata to credit the day pass.
          payment_intent_data: {
            metadata: { user_id: user.id, plan },
          },
        }
      : {
          subscription_data: {
            trial_period_days: 14,
            metadata: { user_id: user.id },
          },
        }),
    allow_promotion_codes: true,
  });

  if (!session.url) {
    return NextResponse.json(
      { error: "checkout session missing URL" },
      { status: 502 },
    );
  }

  return NextResponse.redirect(session.url, { status: 303 });
}
