/**
 * Founder Pro price: one source for every surface (2026-12-04 funnel
 * audit: /account offered "$99/yr" and "$14" while Isaiah's decided
 * offer was $90 a year or $10 a month).
 *
 *   npx tsx --tsconfig tsconfig.json evals/founder-pro-price.test.ts
 *
 * Locks: the /pricing claim text (C-028) prints the constants; /account
 * carries no literal Pro price and gates its buttons on the shared flag;
 * /api/checkout refuses a Stripe price that charges anything else, a
 * closed offer, and a full set of seats.
 */
import { readFileSync } from "node:fs";
import {
  FOUNDER_PRO,
  FOUNDER_PRO_FLAG_UNIT,
  founderProFull,
  founderProPrice,
  isProPlan,
  stripePriceMismatch,
} from "../src/lib/billing/founder-pro";
import { FOUNDER_PRO_LINES } from "../src/lib/landing/pricing-includes";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const monthly = { unit_amount: 1000, currency: "usd", recurring: { interval: "month" } };
const annual = {
  unit_amount: 9000,
  currency: "usd",
  recurring: { interval: "year", interval_count: 1 },
};

console.log("Founder Pro constants");
check("monthly $10", FOUNDER_PRO.monthlyUsd === 10);
check("annual $90", FOUNDER_PRO.annualUsd === 90);
check("100 seats", FOUNDER_PRO.seats === 100);
check(
  "button prices",
  founderProPrice("pro_monthly") === "$10" && founderProPrice("pro_annual") === "$90",
);
check("day pass is not a Pro plan", !isProPlan("day_pass") && isProPlan("pro_annual"));

console.log("Stripe price guard");
check("$10 monthly passes", stripePriceMismatch("pro_monthly", monthly) === null);
check("$90 annual passes", stripePriceMismatch("pro_annual", annual) === null);
check(
  "old $14 monthly refused",
  stripePriceMismatch("pro_monthly", { ...monthly, unit_amount: 1400 }) !== null,
);
check(
  "old $99 annual refused",
  stripePriceMismatch("pro_annual", { ...annual, unit_amount: 9900 }) !== null,
);
check("swapped plans refused", stripePriceMismatch("pro_monthly", annual) !== null);
check(
  "one-time price refused",
  stripePriceMismatch("pro_monthly", { ...monthly, recurring: null }) !== null,
);
check(
  "non-usd refused",
  stripePriceMismatch("pro_monthly", { ...monthly, currency: "eur" }) !== null,
);
check(
  "every 3 months refused",
  stripePriceMismatch("pro_monthly", {
    ...monthly,
    recurring: { interval: "month", interval_count: 3 },
  }) !== null,
);

console.log("Seat cap");
check("99 taken is open", !founderProFull(99));
check("100 taken is full", founderProFull(100));

console.log("Surfaces read the constants");
const c028 = FOUNDER_PRO_LINES.find((l) => l.claim === "C-028")?.text ?? "";
check(
  "C-028 prints the decided prices and seats",
  c028.includes(`$${FOUNDER_PRO.monthlyUsd} a month`) &&
    c028.includes(`$${FOUNDER_PRO.annualUsd} a year`) &&
    c028.includes(`first ${FOUNDER_PRO.seats} accounts`),
  c028,
);
const account = readFileSync("src/app/account/page.tsx", "utf8");
check(
  "/account has no literal Pro price",
  !/\$\d/.test(account),
  "use founderProPrice",
);
check(
  "/account tracks Pro revenue from the constants",
  !/plan: "pro_(monthly|annual)", value: \d/.test(account),
);
check(
  "/account gates checkout on the shared flag",
  account.includes(`flagOn("founder_pro_offer", FOUNDER_PRO_FLAG_UNIT)`) &&
    account.includes("founderProOpen &&"),
);
const pricing = readFileSync("src/app/pricing/page.tsx", "utf8");
check(
  "/pricing reads the same flag unit",
  pricing.includes(`flagOn("founder_pro_offer", "${FOUNDER_PRO_FLAG_UNIT}")`) ||
    pricing.includes(`flagOn("founder_pro_offer", FOUNDER_PRO_FLAG_UNIT)`),
);
const route = readFileSync("src/app/api/checkout/route.ts", "utf8");
check(
  "checkout refuses when the offer is off",
  route.includes(`flagOn("founder_pro_offer", FOUNDER_PRO_FLAG_UNIT)`),
);
check(
  "checkout verifies the Stripe price",
  route.includes("stripePriceMismatch(") && route.includes("[checkout:price-mismatch]"),
);
check("checkout enforces the seat cap", route.includes("founderProFull("));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
