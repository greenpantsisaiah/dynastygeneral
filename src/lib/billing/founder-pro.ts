/**
 * Founder Pro: the one offer (Isaiah, decision card 2026-12-02).
 * $10 a month or $90 a year, price locked for as long as the account keeps
 * it, first 100 accounts, nothing gated.
 *
 * Every surface that prints or charges a Pro price reads it here: /account
 * buttons, /pricing (C-028 copy is checked against these numbers), and
 * /api/checkout, which refuses to start a checkout when the Stripe price
 * behind a plan charges anything else. Bug class: 2026-12-04 funnel audit,
 * /account offered "$99/yr" and "$14" while the decided offer was $90 / $10.
 *
 * Checkout opens only while flag `founder_pro_offer` is on (unit "pricing",
 * the same unit /pricing reads), so every surface flips together.
 */

export type ProPlan = "pro_monthly" | "pro_annual";

export const FOUNDER_PRO = {
  monthlyUsd: 10,
  annualUsd: 90,
  seats: 100,
  trialDays: 14,
} as const;

/**
 * The renewal terms printed next to the checkout buttons (auto-renewal rules:
 * FTC ROSCA, California; claims steward 2026-12-05). Checkout's trial length
 * reads FOUNDER_PRO.trialDays, so the words and the charge cannot drift.
 */
export function founderProRenewalTerms(where: "account" | "elsewhere" = "account"): string {
  const cancel = where === "account" ? "on this page" : "on your account page";
  return `${FOUNDER_PRO.trialDays}-day free trial, then $${FOUNDER_PRO.annualUsd} a year or $${FOUNDER_PRO.monthlyUsd} a month. Renews until you cancel. Cancel anytime from Manage billing ${cancel}.`;
}

/**
 * Why /api/checkout turned a form POST away, and the line /account prints
 * for it (/account?checkout=<reason>). Every refusal promises no charge.
 */
export const CHECKOUT_REFUSALS = {
  full: "All 100 Founder Pro seats are taken. No charge was made.",
  closed: "Founder Pro is not on sale right now. No charge was made.",
  already: "You already have Founder Pro. Manage billing below.",
  error: "Checkout could not start. No charge was made; try again in a minute.",
} as const;
export type CheckoutRefusal = keyof typeof CHECKOUT_REFUSALS;

export function checkoutRefusal(v: string | undefined): string | null {
  return v && Object.prototype.hasOwnProperty.call(CHECKOUT_REFUSALS, v)
    ? CHECKOUT_REFUSALS[v as CheckoutRefusal]
    : null;
}

/** The price-lock sentence of C-028, printed beside the checkout buttons on /account. */
export const FOUNDER_PRO_PRICE_LOCK = "Your price stays the same for as long as you keep it.";

/** /account note while the offer is open (claims steward 2026-12-05, replaces the beta note). */
/**
 * What paying adds today. Coach chats left this line on 2026-12-15: every
 * signed-in account reads and writes its Coach history server-side
 * (`/api/coach/[leagueId]/history`, opened to all accounts 2026-12-11), so "your Coach chats on every device" was no longer a Pro
 * difference. War Room pins still sync server-side for Pro only
 * (`/api/briefings/[leagueId]/pinned`). Claims register C-068.
 */
export const FOUNDER_PRO_ADDS =
  "Founder Pro pays for hosting and the AI engine, and syncs your War Room pins on every device.";
export const FOUNDER_PRO_ACCOUNT_NOTE = `Everything you use today stays free. ${FOUNDER_PRO_ADDS}`;

/** Printed in place of the checkout buttons once every seat is taken. */
export const FOUNDER_PRO_SOLD_OUT = `All ${FOUNDER_PRO.seats} Founder Pro seats are taken.`;

/** The flag unit every Founder Pro surface reads, so they flip together. */
export const FOUNDER_PRO_FLAG_UNIT = "pricing";

const EXPECTED: Record<ProPlan, { cents: number; interval: "month" | "year" }> = {
  pro_monthly: { cents: FOUNDER_PRO.monthlyUsd * 100, interval: "month" },
  pro_annual: { cents: FOUNDER_PRO.annualUsd * 100, interval: "year" },
};

export function isProPlan(plan: string): plan is ProPlan {
  return plan === "pro_monthly" || plan === "pro_annual";
}

/** "$10" / "$90", for buttons. */
export function founderProPrice(plan: ProPlan): string {
  return `$${plan === "pro_monthly" ? FOUNDER_PRO.monthlyUsd : FOUNDER_PRO.annualUsd}`;
}

/**
 * Whether a Stripe price charges exactly the Founder Pro amount for the plan.
 * Returns the reason when it does not, for the incident log.
 */
export function stripePriceMismatch(
  plan: ProPlan,
  price: {
    unit_amount: number | null;
    currency: string;
    recurring: { interval: string; interval_count?: number } | null;
  },
): string | null {
  const want = EXPECTED[plan];
  if (price.currency !== "usd") return `currency ${price.currency}, expected usd`;
  if (price.unit_amount !== want.cents) {
    return `unit_amount ${price.unit_amount}, expected ${want.cents}`;
  }
  if (!price.recurring) return "one-time price, expected recurring";
  if (price.recurring.interval !== want.interval || (price.recurring.interval_count ?? 1) !== 1) {
    return `interval ${price.recurring.interval_count ?? 1} ${price.recurring.interval}, expected 1 ${want.interval}`;
  }
  return null;
}

/** Whether the 100 Founder Pro seats are taken, given paying or trialing accounts. */
export function founderProFull(activeProAccounts: number): boolean {
  return activeProAccounts >= FOUNDER_PRO.seats;
}
