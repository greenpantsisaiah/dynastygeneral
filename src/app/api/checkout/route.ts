/**
 * POST /api/checkout
 *
 * Body (form-encoded or JSON): { plan: "pro_monthly" | "pro_annual" }
 *
 * Creates a Stripe Checkout Session in subscription mode with a 14-day
 * free trial (no card required to start). Redirects the user to the
 * Stripe-hosted checkout. On success they return to /account.
 *
 * Auth required. A signed-out buyer goes to /login with next set to
 * GET /api/checkout?plan=<plan>, so sign-in lands them in Stripe.
 * A refusal answers a JSON caller with JSON and a form POST (the /pricing
 * and /account buttons) with a redirect to /account?checkout=<reason>,
 * which prints the reason in plain words (CHECKOUT_REFUSALS).
 */

import { NextResponse } from "next/server";
import { getOptionalUser } from "@/lib/auth/session";
import { getStripe, isOneShotPlan, isPlan, priceIdForPlan } from "@/lib/stripe/client";
import { createClient } from "@/lib/supabase/server";
import { founderProSeatsTaken } from "@/lib/billing/founder-pro-seats";
import { checkoutLoginPath } from "@/lib/billing/checkout-path";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { FOUNDER_PRO, founderProFull, isProPlan, type CheckoutRefusal } from "@/lib/billing/founder-pro";
import { ensureFounderProPrice } from "@/lib/billing/founder-pro-stripe";
import { SIGNUP_FLAG_PARAM, isSignupMethod, withSignupFlag } from "@/lib/growth/signup-event";
import { normalizeOrigin } from "@/lib/site-url";

export const runtime = "nodejs";

export async function POST(req: Request) {
  // Accept either form-encoded (from a <form> POST) or JSON.
  const contentType = req.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  let plan: unknown;
  if (isJson) {
    const body = await req.json().catch(() => ({}));
    plan = body.plan;
  } else {
    const form = await req.formData().catch(() => null);
    plan = form?.get("plan");
  }
  return startCheckout(req, plan, isJson);
}

/**
 * GET /api/checkout?plan=pro_annual: where sign-in sends a buyer who tapped
 * a checkout button signed out, so they land in Stripe without tapping
 * again (design-qa on #394). Same guards as the POST. Nothing is charged
 * until the buyer completes the Stripe page.
 */
export async function GET(req: Request) {
  const plan = new URL(req.url).searchParams.get("plan");
  return startCheckout(req, plan, false);
}

async function startCheckout(req: Request, plan: unknown, isJson: boolean) {
  const user = await getOptionalUser();
  if (!user) {
    return NextResponse.redirect(new URL(checkoutLoginPath(plan), req.url), { status: 303 });
  }

  // A form POST gets a page, never raw JSON (design-qa on #394).
  const refuse = (reason: CheckoutRefusal, error: string, status: number) =>
    isJson
      ? NextResponse.json({ error }, { status })
      : NextResponse.redirect(new URL(`/account?checkout=${reason}`, req.url), { status: 303 });

  if (!isPlan(plan)) {
    return refuse("error", "invalid plan", 400);
  }

  // Nothing is for sale while the offer is closed: every plan, the Day Pass
  // included, stops here, before Stripe is touched.
  if (!founderProOpen()) {
    return refuse("closed", "Nothing is on sale right now. No charge was made.", 403);
  }

  let stripe: ReturnType<typeof getStripe>;
  try {
    stripe = getStripe();
  } catch (err) {
    const e = err as Error;
    console.error("[checkout:stripe-config]", e.message, e.stack);
    return refuse("error", "Checkout is not available right now. No charge was made; retry shortly.", 503);
  }
  let proPriceId: string | null = null;

  // Founder Pro guards (src/lib/billing/founder-pro.ts): the offer must be
  // on sale, the Stripe price must charge exactly the decided amount, and
  // the 100 seats must not be taken. Each refusal is specific and logged.
  if (isProPlan(plan)) {
    // A second subscription would double-bill; the /pricing buttons are
    // on a static page that cannot hide them from a Pro user.
    if (user.tier === "pro") return refuse("already", "You already have Founder Pro.", 409);
    try {
      // Resolve (or create) the price by lookup key, so the charge is the
      // decided amount whatever the env price id says.
      proPriceId = (await ensureFounderProPrice(stripe, plan)).price_id;
    } catch (err) {
      const e = err as Error;
      console.error("[checkout:price-lookup]", plan, e.message, e.stack);
      return refuse("error", "Checkout could not confirm the plan price. No charge was made; retry shortly.", 503);
    }
    const count = await founderProSeatsTaken();
    if (count == null) {
      return refuse("error", "Checkout could not confirm a Founder Pro seat. No charge was made; retry shortly.", 503);
    }
    if (founderProFull(count)) {
      return refuse("full", "All 100 Founder Pro seats are taken.", 409);
    }
  }

  // A buyer whose account was just created on the way here (the sign-in
  // callback flagged it with dg_signup) goes straight to Stripe, so the
  // flag rides through Stripe's return URLs and <SignupTracker /> sends
  // GA4 sign_up on whichever page they come back to.
  const signupFlag = new URL(req.url).searchParams.get(SIGNUP_FLAG_PARAM);
  const returnPath = (path: string) =>
    isSignupMethod(signupFlag) ? withSignupFlag(path, signupFlag) : path;

  const envOrigin = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL;
  const origin = envOrigin ? normalizeOrigin(envOrigin) : new URL(req.url).origin;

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
    line_items: [{ price: proPriceId ?? priceIdForPlan(plan), quantity: 1 }],
    success_url: `${origin}${returnPath(`/account?checkout=success&plan=${plan}`)}`,
    cancel_url: `${origin}${returnPath("/pricing?checkout=canceled")}`,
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
            trial_period_days: FOUNDER_PRO.trialDays,
            metadata: { user_id: user.id },
          },
        }),
    allow_promotion_codes: true,
  });

  if (!session.url) {
    console.error("[checkout:no-url]", plan);
    return refuse("error", "checkout session missing URL", 502);
  }

  return NextResponse.redirect(session.url, { status: 303 });
}
