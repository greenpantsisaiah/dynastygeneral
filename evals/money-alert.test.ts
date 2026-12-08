/**
 * Money alerts (Isaiah 2026-12-08: paying customers he never heard about).
 *
 *   npx tsx --tsconfig tsconfig.json evals/money-alert.test.ts
 *
 * Locks: which Stripe events alert (new paid plan, Day Pass, cancel set,
 * cancel taken back, failed payment, plan ended), which do not (routine
 * renewals), that the alert names who, plan, price and start date, and
 * that the webhook route actually sends it.
 */
import { readFileSync } from "node:fs";
import { moneyAlertRecipients, moneyEventFrom, renderMoneyAlert } from "../src/lib/billing/money-alert";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}

console.log("money-alert");

const sub = (over: Record<string, unknown> = {}) => ({
  id: "sub_1",
  customer: "cus_1",
  status: "active",
  start_date: Date.parse("2026-11-24T18:00:00Z") / 1000,
  created: Date.parse("2026-11-24T18:00:00Z") / 1000,
  current_period_end: Date.parse("2026-12-24T18:00:00Z") / 1000,
  cancel_at_period_end: false,
  cancel_at: null,
  metadata: { user_id: "u1" },
  items: { data: [{ price: { unit_amount: 1000, recurring: { interval: "month" } } }] },
  ...over,
});
const ev = (type: string, object: unknown, previous_attributes?: Record<string, unknown>) => ({ type, data: { object, previous_attributes } });

const checkout = moneyEventFrom(
  ev("checkout.session.completed", {
    mode: "subscription",
    amount_total: 1000,
    created: Date.parse("2026-12-08T15:00:00Z") / 1000,
    customer: "cus_1",
    client_reference_id: "u1",
    customer_details: { email: "fan@gmail.com" },
  }),
);
check("checkout for a plan alerts as a new paying customer", checkout?.kind === "new_paid" && checkout.email === "fan@gmail.com" && checkout.user_id === "u1", checkout);
check("Day Pass checkout alerts", moneyEventFrom(ev("checkout.session.completed", { mode: "payment", amount_total: 400 }))?.kind === "day_pass");

const scheduled = moneyEventFrom(ev("customer.subscription.updated", sub({ cancel_at_period_end: true }), { cancel_at_period_end: false }));
check("setting a cancel alerts, with the end date", scheduled?.kind === "cancel_scheduled" && scheduled.ends_ms === Date.parse("2026-12-24T18:00:00Z"), scheduled);
check(
  "taking a cancel back alerts",
  moneyEventFrom(ev("customer.subscription.updated", sub(), { cancel_at_period_end: true }))?.kind === "cancel_undone",
);
check(
  "a failed payment alerts",
  moneyEventFrom(ev("customer.subscription.updated", sub({ status: "past_due" }), { status: "active" }))?.kind === "payment_failed",
);
check("a plan ending alerts", moneyEventFrom(ev("customer.subscription.deleted", sub({ status: "canceled" })))?.kind === "ended");
check(
  "a routine renewal does not alert",
  moneyEventFrom(ev("customer.subscription.updated", sub(), { current_period_end: 1 })) === null,
);
check("subscription created does not double the checkout alert", moneyEventFrom(ev("customer.subscription.created", sub())) === null);
check("unrelated events do not alert", moneyEventFrom(ev("invoice.paid", {})) === null);

const r = renderMoneyAlert(checkout!, { email: "fan@gmail.com", sleeper: "fanboy", account_since: "2026-11-20T15:00:00Z", feedback: { count: 0, latest: null } }, "https://dynastygeneral.app");
check("subject leads with the change, who and the price", r.subject === "New paying customer: fan@gmail.com, $10", r.subject);
check("body names Sleeper, start and account age", /Sleeper fanboy/.test(r.text) && /Paying since: Tue, Dec 8/.test(r.text) && /Account since: Fri, Nov 20/.test(r.text), r.text);
check("body says where every customer is", r.text.includes("https://dynastygeneral.app/admin/growth"), r.text);
check("no em dashes", !/—/.test(r.text + r.subject));
const s = renderMoneyAlert(scheduled!, { email: "fan@gmail.com", sleeper: null, account_since: null, feedback: { count: 2, latest: "Love the brief" } }, "https://x");
check("cancel alert names the price, the end date and their note", /\$10 a month/.test(s.subject) && /Paid access ends: Thu, Dec 24/.test(s.text) && /2 notes\. Latest: "Love the brief"/.test(s.text), s);

check("recipients: MONEY_ALERT_TO wins", moneyAlertRecipients({ MONEY_ALERT_TO: "a@x.com, b@x.com", ADMIN_EMAILS: "c@x.com" } as unknown as NodeJS.ProcessEnv).join() === "a@x.com,b@x.com");
check("recipients: first admin email next", moneyAlertRecipients({ ADMIN_EMAILS: "c@x.com,d@x.com" } as unknown as NodeJS.ProcessEnv).join() === "c@x.com");
check("recipients: never empty", moneyAlertRecipients({} as unknown as NodeJS.ProcessEnv).length === 1);

const t = renderMoneyAlert(checkout!, { email: "minhaj@x.com", sleeper: null, account_since: null, feedback: { count: 0, latest: null }, team: true }, "https://x");
check("a team purchase still alerts, labeled as a test", t.subject.startsWith("Team test: New paying customer") && /not count it as a customer/.test(t.text), t);
check("a customer purchase is not labeled team", !r.subject.startsWith("Team test"), r.subject);

const route = readFileSync("src/app/api/stripe/webhook/route.ts", "utf8");
check("the Stripe webhook sends the money alert", /moneyEventFrom\(/.test(route) && /await sendMoneyAlert\(/.test(route), null);

if (failed) {
  console.error(`\n${failed} money-alert check(s) failed`);
  process.exit(1);
}
console.log("\nmoney-alert: all checks passed");
