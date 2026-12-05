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
} as const;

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
