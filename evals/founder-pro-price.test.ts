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
import type Stripe from "stripe";
import {
  FOUNDER_PRO_LOOKUP_KEYS,
  ensureFounderProPrice,
  findFounderProPrice,
  isFounderProLookupKey,
} from "../src/lib/billing/founder-pro-stripe";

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
  "checkout charges the resolved Founder Pro price",
  route.includes("ensureFounderProPrice(stripe, plan)") && route.includes("proPriceId ?? priceIdForPlan(plan)"),
);
check("checkout enforces the seat cap", route.includes("founderProFull("));

const webhook = readFileSync("src/app/api/stripe/webhook/route.ts", "utf8");
check("webhook knows Founder Pro prices by lookup key", webhook.includes("isFounderProLookupKey(price.lookup_key)"));

// Resolve-or-create against a fake Stripe (no network).
type FakePrice = {
  id: string; active: boolean; livemode: boolean; product: string; lookup_key: string | null;
  unit_amount: number | null; currency: string; recurring: { interval: string; interval_count?: number } | null;
};
function fakeStripe(prices: FakePrice[]) {
  let n = 0;
  const created: FakePrice[] = [];
  const stripe = {
    prices: {
      list: async (q: { lookup_keys: string[] }) => ({
        data: prices.filter((p) => p.active && p.lookup_key != null && q.lookup_keys.includes(p.lookup_key)),
      }),
      retrieve: async (id: string) => {
        const p = prices.find((x) => x.id === id);
        if (!p) throw new Error(`no price ${id}`);
        return p;
      },
      create: async (a: { product: string; unit_amount: number; currency: string; recurring: { interval: string }; lookup_key: string; transfer_lookup_key: boolean }) => {
        for (const p of prices) if (a.transfer_lookup_key && p.lookup_key === a.lookup_key) p.lookup_key = null;
        const p: FakePrice = { id: `price_new_${++n}`, active: true, livemode: true, product: a.product, lookup_key: a.lookup_key, unit_amount: a.unit_amount, currency: a.currency, recurring: a.recurring };
        prices.push(p);
        created.push(p);
        return p;
      },
    },
    products: { create: async () => ({ id: "prod_new" }) },
  };
  return { stripe: stripe as unknown as Stripe, created };
}
const oldMonthly: FakePrice = { id: "price_old_m", active: true, livemode: true, product: "prod_pro", lookup_key: null, unit_amount: 1400, currency: "usd", recurring: { interval: "month" } };
const oldAnnual: FakePrice = { id: "price_old_a", active: true, livemode: true, product: "prod_pro", lookup_key: null, unit_amount: 9900, currency: "usd", recurring: { interval: "year" } };
process.env.STRIPE_PRICE_ID_PRO_MONTHLY = "price_old_m";
process.env.STRIPE_PRICE_ID_PRO_ANNUAL = "price_old_a";

async function stripeChecks() {
  {
    const { stripe, created } = fakeStripe([{ ...oldMonthly }, { ...oldAnnual }]);
    check("missing price is not found before ensure", (await findFounderProPrice(stripe, "pro_monthly")) === null);
    const m = await ensureFounderProPrice(stripe, "pro_monthly");
    const a = await ensureFounderProPrice(stripe, "pro_annual");
    check("ensure creates $10 a month on the Pro product", m.source === "created" && m.unit_amount === 1000 && m.interval === "month" && created[0]?.product === "prod_pro");
    check("ensure creates $90 a year", a.source === "created" && a.unit_amount === 9000 && a.interval === "year");
    const again = await ensureFounderProPrice(stripe, "pro_monthly");
    check("second ensure finds by lookup key, creates nothing", again.source === "lookup_key" && again.price_id === m.price_id && created.length === 2);
  }
  {
    const right: FakePrice = { ...oldMonthly, id: "price_env_ok", unit_amount: 1000 };
    process.env.STRIPE_PRICE_ID_PRO_MONTHLY = "price_env_ok";
    const { stripe, created } = fakeStripe([right]);
    const m = await ensureFounderProPrice(stripe, "pro_monthly");
    check("a correct env price is used, nothing created", m.source === "env" && m.price_id === "price_env_ok" && created.length === 0);
    process.env.STRIPE_PRICE_ID_PRO_MONTHLY = "price_old_m";
  }
  {
    const wrongKeyed: FakePrice = { ...oldMonthly, id: "price_keyed_wrong", lookup_key: FOUNDER_PRO_LOOKUP_KEYS.pro_monthly };
    const { stripe } = fakeStripe([wrongKeyed, { ...oldMonthly }]);
    const m = await ensureFounderProPrice(stripe, "pro_monthly");
    check("a wrong price under the key is replaced and loses the key", m.unit_amount === 1000 && wrongKeyed.lookup_key === null);
  }
  check("lookup keys are recognised", isFounderProLookupKey("founder_pro_annual_v1") && !isFounderProLookupKey("pro") && !isFounderProLookupKey(null));
}

stripeChecks().then(
  () => {
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  },
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
