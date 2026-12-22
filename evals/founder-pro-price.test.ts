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
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  FOUNDER_PRO,
  FOUNDER_PRO_FLAG_UNIT,
  FOUNDER_PRO_PRICE_LOCK,
  FOUNDER_PRO_ADDS,
  FOUNDER_PRO_ACCOUNT_NOTE,
  FOUNDER_PRO_SOLD_OUT,
  CHECKOUT_REFUSALS,
  checkoutRefusal,
  founderProFull,
  founderProPrice,
  founderProRenewalTerms,
  isProPlan,
  stripePriceMismatch,
} from "../src/lib/billing/founder-pro";
import { FLAGS } from "../src/lib/flags/registry";
import { composeWelcomeBrief } from "../src/lib/email/welcome-brief";
import { FOUNDER_PRO_LINES, PRICE_LINES, priceLine, priceShort } from "../src/lib/landing/pricing-includes";
import type Stripe from "stripe";
import { checkoutLoginPath } from "../src/lib/billing/checkout-path";
import { safeNextPath } from "../src/lib/auth/safe-next";
import {
  FOUNDER_PRO_LOOKUP_KEYS,
  ensureFounderProPrice,
  findFounderProPrice,
  founderProPriceCheck,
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
check("/account gates checkout on the shared reader", account.includes("founderProOpenNow &&") && account.includes("founderProOpen()"));
const pricing = readFileSync("src/app/pricing/page.tsx", "utf8");
check("/pricing reads the shared reader", pricing.includes("founderProOpen()"));
const route = readFileSync("src/app/api/checkout/route.ts", "utf8");
check("checkout refuses when the offer is off", route.includes("if (!founderProOpen())"));
// Isaiah, 2026-12-22: "turn off checkout, make it all free for now". The refusal must
// cover every plan (the Day Pass skipped it before) and run before Stripe is touched.
{
  const closed = route.indexOf("if (!founderProOpen())");
  check("a closed offer refuses every plan before Stripe is touched", closed > 0 && closed < route.indexOf("stripe = getStripe()") && closed < route.indexOf("if (isProPlan(plan))"));
  const client = readFileSync("src/lib/stripe/client.ts", "utf8");
  check("a closed offer hides the Day Pass button too", /function isPlanAvailable[\s\S]*?if \(!founderProOpen\(\)\) return false;/.test(client));
  check("checkout is closed until Isaiah reopens it (Sleeper permission first)", FLAGS.founder_pro_offer.rollout[0] === 0);
  const pricingClosed = readFileSync("src/app/pricing/page.tsx", "utf8");
  check("a closed /pricing names no paid plan", !/Paid plan|Coming/.test(pricingClosed));
}
const reader = readFileSync("src/lib/billing/founder-pro-open.ts", "utf8");
check("the reader uses the one flag unit", reader.includes(`flagOn("founder_pro_offer", FOUNDER_PRO_FLAG_UNIT)`));

const welcomeArgs = { ownerName: "Sam", leagues: [], items: [], appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Main St" };
const wOn = composeWelcomeBrief({ ...welcomeArgs, founderPro: true });
const wOff = composeWelcomeBrief({ ...welcomeArgs, founderPro: false });
check("welcome email carries the C-028 price lock and a checkout link when the offer is on", wOn.text.includes("Your price stays the same for as long as you keep it. First 100 accounts only.") && wOn.html.includes("/api/checkout?plan=pro_monthly") && wOn.text.includes("/api/checkout?plan=pro_monthly"));
check("welcome email has no offer while it is off", !wOff.text.includes("Founder Pro") && !wOff.html.includes("Founder Pro"));
const home = readFileSync("src/app/home/page.tsx", "utf8");
check("/home shows the offer only when open and not Pro", home.includes(`founderProOpen() && user?.tier !== "pro"`) && home.includes("{showFounderPro && !founderProSoldOutNow ? <FounderProStrip leagueCount={leagues.length} /> : null}"));

console.log("One price line on every surface");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}
const sources = walk("src");
const betaLiteral = sources.filter((f) => f !== join("src", "lib", "landing", "pricing-includes.ts") && /during the beta/i.test(readFileSync(f, "utf8")));
check("no 'during the beta' literal outside PRICE_LINES", betaLiteral.length === 0, betaLiteral.join(", "));
const flagReads = sources.filter((f) => f !== join("src", "lib", "billing", "founder-pro-open.ts") && /flagOn\(\s*"founder_pro_offer"/.test(readFileSync(f, "utf8")));
check("founder_pro_offer is read only through founderProOpen()", flagReads.length === 0, flagReads.join(", "));
check("beta line is C-013", PRICE_LINES.beta.claim === "C-013" && priceLine(false) === "Free during the beta.");
check(
  "Founder Pro line prints the decided prices and seats",
  priceLine(true).includes(`$${FOUNDER_PRO.monthlyUsd} a month`) && priceLine(true).includes(`$${FOUNDER_PRO.annualUsd} a year`) && priceLine(true).includes(`first ${FOUNDER_PRO.seats} accounts`),
);
check("short form follows the flag", priceShort(false) === "Free during the beta" && priceShort(true) === "Free to use");
check(
  "checkout charges the resolved Founder Pro price",
  route.includes("ensureFounderProPrice(stripe, plan)") && route.includes("proPriceId ?? priceIdForPlan(plan)"),
);
check("checkout enforces the seat cap", route.includes("founderProFull("));

// The webhook and the reconcile job share one write path (subscription-sync.ts).
const webhook = readFileSync("src/lib/billing/subscription-sync.ts", "utf8");
check("webhook checks Founder Pro prices by key and amount", webhook.includes("founderProPriceCheck(price)"));
{
  const good = { lookup_key: "founder_pro_monthly_v1", unit_amount: FOUNDER_PRO.monthlyUsd * 100, currency: "usd", recurring: { interval: "month" } };
  const goodYear = { lookup_key: "founder_pro_annual_v1", unit_amount: FOUNDER_PRO.annualUsd * 100, currency: "usd", recurring: { interval: "year" } };
  check("webhook trusts a right-amount Founder Pro price", founderProPriceCheck(good)?.ok === true && founderProPriceCheck(goodYear)?.ok === true);
  check("webhook refuses a wrong-amount price under the key", founderProPriceCheck({ ...good, unit_amount: 1400 })?.ok === false);
  check("webhook refuses a monthly key on a yearly price", founderProPriceCheck({ ...good, recurring: { interval: "year" } })?.ok === false);
  check("a price with no Founder key is left to the env list", founderProPriceCheck({ ...good, lookup_key: null }) === null);
}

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

console.log("Renewal terms and cancel path on /account (claims steward 2026-12-05)");
{
  const acct = readFileSync("src/app/account/page.tsx", "utf8");
  const co = readFileSync("src/app/api/checkout/route.ts", "utf8");
  const portal = readFileSync("src/app/api/billing-portal/route.ts", "utf8");
  check("/account prints the renewal terms", acct.includes('<FounderProCheckout where="account" priceLock soldOut={soldOut} />'));
  check(
    "renewal terms are built from FOUNDER_PRO",
    founderProRenewalTerms() ===
      `${FOUNDER_PRO.trialDays}-day free trial, then $${FOUNDER_PRO.annualUsd} a year or $${FOUNDER_PRO.monthlyUsd} a month. Renews until you cancel. Cancel anytime from Manage billing on this page.`,
  );
  check("checkout trial reads FOUNDER_PRO.trialDays", co.includes("trial_period_days: FOUNDER_PRO.trialDays"));
  check("billing portal turns cancellation on", portal.includes("ensurePortalCancellation(stripe)"));
  check("/account names no retired feature", !/Multi-pick/i.test(acct));
  check("/account Founder Pro note is the approved text", acct.includes("FOUNDER_PRO_ACCOUNT_NOTE"));
}

console.log("One tap to Stripe, the price once per page (design-qa on #394, 2026-12-05)");
{
  const pricing = readFileSync("src/app/pricing/page.tsx", "utf8");
  const body = pricing.slice(pricing.search(/export default (async )?function/));
  const btns = readFileSync("src/components/billing/founder-pro-checkout.tsx", "utf8");
  const strip = readFileSync("src/components/home/founder-pro-strip.tsx", "utf8");
  check("checkout buttons post both Founder Pro plans", /name="plan" value="pro_annual"/.test(btns) && /name="plan" value="pro_monthly"/.test(btns) && btns.includes('action="/api/checkout"'));
  check("checkout buttons print the renewal terms", btns.includes("founderProRenewalTerms(where)"));
  check("/pricing carries the checkout buttons", body.includes('<FounderProCheckout where="elsewhere" />') && body.includes('<FounderProCheckout where="elsewhere" soldOut />'));
  check("/home strip carries one checkout button, the monthly trial its headline asks about (one tap to Stripe, design-qa on #749)", strip.includes('<FounderProCheckout where="elsewhere" single={{ plan: pitch.plan, label: pitch.cta }} />') && btns.includes("value={single.plan}"));
  check("renewal terms off /account do not say 'this page'", founderProRenewalTerms("elsewhere").endsWith("on your account page.") && founderProRenewalTerms("account").endsWith("on this page."));
  check("/pricing card says what Founder Pro adds", body.includes("FOUNDER_PRO_ADDS"));
  check("/pricing says free stays free once (C-029 only)", !body.includes("FOUNDER_PRO_ACCOUNT_NOTE"));
  check("account note is 'stays free' plus what Pro adds", FOUNDER_PRO_ACCOUNT_NOTE === `Everything you use today stays free. ${FOUNDER_PRO_ADDS}`);
  check("/pricing headline is the short line, not C-030", !/priceLine\((founderPro|true)\)/.test(body));
  check("/pricing ticker does not repeat 'first 100'", !/Ticker[^>]*first 100/.test(body));
  check("/pricing drops the stale 'not purchasable' note", !/not purchasable/i.test(pricing));

  // C-030 (priceLine with the offer open) at most once per rendered page.
  const calls = (files: string[]) =>
    files.map((f) => readFileSync(f, "utf8")).map((src) => {
      const b = src.includes("export const metadata") || src.includes("generateMetadata")
        ? src.slice(src.search(/export default (async )?function/))
        : src;
      return (b.match(/priceLine\(/g) ?? []).length;
    }).reduce((a, n) => a + n, 0);
  const home = calls([
    "src/app/page.tsx",
    "src/components/landing/hero.tsx",
    "src/components/landing/brief-sections.tsx",
    "src/components/landing/brief-signup-form.tsx",
  ]);
  check(`homepage prints C-030 at most once (found ${home})`, home <= 1);
  const how = calls(["src/app/how-it-works/page.tsx"]);
  check(`/how-it-works prints C-030 at most once (found ${how})`, how <= 1);

  const acct = readFileSync("src/app/account/page.tsx", "utf8");
  check("C-028 ends with the price-lock sentence", FOUNDER_PRO_LINES.find((l) => l.claim === "C-028")!.text.endsWith(FOUNDER_PRO_PRICE_LOCK));
  check("/account states the price lock beside the buttons", acct.includes("priceLock") && btns.includes("FOUNDER_PRO_PRICE_LOCK"));
  check("/account banner names Founder Pro", acct.includes("on Founder Pro. Your subscription is active") && !/on Pro!/.test(acct));

  const co = readFileSync("src/app/api/checkout/route.ts", "utf8");
  check("checkout answers JSON in one place only (the refuse helper)", (co.match(/NextResponse\.json\(/g) ?? []).length === 1);
  check("a form POST refusal redirects to /account", co.includes("/account?checkout=${reason}"));
  check("checkout refuses a second subscription for a Pro user", co.includes('user.tier === "pro"'));
  check("every refusal line is plain words", Object.values(CHECKOUT_REFUSALS).every((l) => !/[{}"]/.test(l)));
  check("failed checkout refusals say no charge was made", ["full", "closed", "error"].every((k) => /No charge was made/.test(CHECKOUT_REFUSALS[k as keyof typeof CHECKOUT_REFUSALS])));
  check("unknown checkout reasons print nothing", checkoutRefusal("success") === null && checkoutRefusal(undefined) === null && checkoutRefusal("full") !== null);
}

console.log("Sold out and signed-out buyers (design-qa follow-ups on #394)");
{
  const btns = readFileSync("src/components/billing/founder-pro-checkout.tsx", "utf8");
  const co = readFileSync("src/app/api/checkout/route.ts", "utf8");
  const seats = readFileSync("src/lib/billing/founder-pro-seats.ts", "utf8");
  const acct = readFileSync("src/app/account/page.tsx", "utf8");
  const pricingSrc = readFileSync("src/app/pricing/page.tsx", "utf8");
  const homeSrc = readFileSync("src/app/home/page.tsx", "utf8");
  const strip = readFileSync("src/components/home/founder-pro-strip.tsx", "utf8");
  check("sold out prints the seats line instead of buttons", /if \(soldOut\)[\s\S]*FOUNDER_PRO_SOLD_OUT[\s\S]*return \(/.test(btns));
  check("sold-out line names the seat count", FOUNDER_PRO_SOLD_OUT === `All ${FOUNDER_PRO.seats} Founder Pro seats are taken.`);
  check("checkout and every button surface read one seat count", co.includes("founderProSeatsTaken()") && !co.includes("getAdminClient") && seats.includes('.eq("tier", "pro")') && [acct, pricingSrc, homeSrc].every((s) => s.includes("founderProSoldOut()")));
  check("/pricing re-reads the seat count (revalidate)", /export const revalidate = \d+/.test(pricingSrc));
  check("signed-out buyer signs in straight into checkout", checkoutLoginPath("pro_annual") === "/login?next=%2Fapi%2Fcheckout%3Fplan%3Dpro_annual" && checkoutLoginPath("nope") === "/login?next=%2Fpricing");
  check("the next path passes the open-redirect guard", safeNextPath("/api/checkout?plan=pro_monthly") === "/api/checkout?plan=pro_monthly");
  check("checkout accepts the sign-in GET", co.includes("export async function GET(") && co.includes("checkoutLoginPath(plan)"));
  const signIn = readFileSync("src/components/auth/email-sign-in.tsx", "utf8");
  check("password sign-in loads an /api/ next as a full page (one checkout session)", /next\.startsWith\("\/api\/"\)[\s\S]*window\.location\.assign\(next\)/.test(signIn));
  check("/home hides the whole strip when sold out (no pitch for a seat nobody can buy)", !strip.includes("soldOut") && homeSrc.includes("!founderProSoldOutNow ? <FounderProStrip leagueCount={leagues.length} />"));
  check("/pricing ticker says sold out when sold out", pricingSrc.includes('"Pricing · Founder Pro sold out"'));
  check("/pricing leads the card with the sold-out line", /soldOut \? \([\s\S]*soldOut \/>[\s\S]*\) : null\}\s*<ul/.test(pricingSrc));
  check("checkout refuses (no raw 500) when Stripe is not configured", co.includes('"[checkout:stripe-config]"') && /try \{\s*stripe = getStripe\(\);/.test(co));
  check("a new account's signup flag rides through Stripe's return URLs", co.includes("SIGNUP_FLAG_PARAM") && co.includes("returnPath(`/account?checkout=success") && co.includes('returnPath("/pricing?checkout=canceled")'));
  const og = readFileSync("src/app/opengraph-image.tsx", "utf8");
  check("share image prints the short price line (per request, so the kill switch flips it) and never 'Private beta'", og.includes("priceShort(founderProOpen())") && og.includes('export const dynamic = "force-dynamic"') && !/>\s*Private beta\s*</.test(og));
  const meter = readFileSync("src/components/billing/usage-meter.tsx", "utf8");
  const usageRoute = readFileSync("src/app/api/account/usage/route.ts", "utf8");
  const detailUnenforced = (() => {
    const start = meter.indexOf("if (!enforced) {", meter.indexOf("export function UsageDetail"));
    const end = meter.indexOf("\n  return (", start + 20);
    return start >= 0 && end > start ? meter.slice(start, end) : "";
  })();
  const chipUnenforced = (() => {
    const start = meter.indexOf("if (!enforced) {");
    const end = meter.indexOf("const tone", start);
    return start >= 0 && end > start ? meter.slice(start, end) : "";
  })();
  check("usage API says whether caps are enforced (from isBetaOpenMode)", /enforced:\s*!isBetaOpenMode\(\)/.test(usageRoute));
  check("usage meter never mentions Pro or 'left' while caps are not enforced (design-qa #435)", detailUnenforced.length > 0 && chipUnenforced.length > 0 && !/\bPro\b|left|f\.cap|remaining|near_cap|resetShort/.test(detailUnenforced.replace(/tier: \{data\.tier\}/, "")) && !/\bPro\b|left/.test(chipUnenforced) && meter.includes("data.enforced === true"));
  const pricingSoldOut = readFileSync("src/app/pricing/page.tsx", "utf8");
  check("sold-out /pricing card keeps only C-029, no sales line", pricingSoldOut.includes('!soldOut || item.claim === "C-029"') && pricingSoldOut.includes("{soldOut ? null : <li>{FOUNDER_PRO_ADDS}</li>}"));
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
