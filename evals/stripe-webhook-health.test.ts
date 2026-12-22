/**
 * Stripe webhook delivery (2026-12-11). The live endpoint "Dynasty Copilot
 * Production" pointed at https://dynastygeneral.app, which 307-redirects to
 * www; Stripe does not follow redirects, so every event since Dec 8 failed
 * and Stripe threatened to disable the endpoint on Dec 17.
 *
 *   npx tsx --tsconfig tsconfig.json evals/stripe-webhook-health.test.ts
 *
 * Locks: Isaiah's exact endpoint is flagged and repaired to the www URL; a
 * redirect or an auth gate on the inbound route fails the probe; a paid
 * subscription the webhook missed is found; a failed handler releases its
 * dedup row so Stripe's retry runs again; the homepage proxy never touches
 * /api; and the hourly incident watch runs the repair.
 */
import { readFileSync } from "node:fs";
import {
  CANONICAL_ORIGIN,
  canonicalWebhookUrl,
  endpointIssues,
  isOurEndpoint,
  judgeProbe,
  undelivered,
  unsyncedSubscriptions,
} from "../src/lib/stripe/webhook-health";
import { tierForStatus } from "../src/lib/billing/subscription-sync";
import { config as proxyConfig } from "../src/proxy";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const WANT = "https://www.dynastygeneral.app/api/stripe/webhook";

console.log("Canonical URL");
check("canonical is www + webhook path", canonicalWebhookUrl() === WANT, canonicalWebhookUrl());
check("canonical origin has no redirect hop (www)", CANONICAL_ORIGIN === "https://www.dynastygeneral.app");

console.log("Isaiah's endpoint (Dec 2026)");
const apex = { id: "we_live", url: "https://dynastygeneral.app/api/stripe/webhook", status: "enabled", description: "Dynasty Copilot Production" };
const [i1] = endpointIssues([apex]);
check("apex endpoint is flagged", i1?.problem === "redirecting_host");
check("repair points it at www", i1?.fix?.url === WANT);
const bare = endpointIssues([{ ...apex, url: "https://dynastygeneral.app" }])[0];
check("bare apex URL is repaired to the full webhook path", bare?.fix?.url === WANT);
const disabledApex = endpointIssues([{ ...apex, status: "disabled" }])[0];
check("a disabled apex endpoint is also re-enabled", disabledApex?.fix?.disabled === false && disabledApex.fix.url === WANT);
check("the canonical endpoint has no issue", endpointIssues([{ ...apex, url: WANT }]).length === 0);
check("a disabled canonical endpoint is re-enabled", endpointIssues([{ ...apex, url: WANT, status: "disabled" }])[0]?.fix?.disabled === false);
check("another app's endpoint is left alone", endpointIssues([{ ...apex, url: "https://other.example/hook" }]).length === 0 && !isOurEndpoint({ url: "https://other.example/hook" }));

console.log("Probe of the inbound route");
check("307 fails", !judgeProbe(apex.url, 307, WANT).ok);
check("308 fails", !judgeProbe(apex.url, 308, WANT).ok);
check("401 (auth / deployment protection) fails", !judgeProbe(WANT, 401, null).ok);
check("403 fails", !judgeProbe(WANT, 403, null).ok);
check("404 fails", !judgeProbe(WANT, 404, null).ok);
check("500 fails", !judgeProbe(WANT, 500, null).ok);
check("400 from the handler (unsigned) passes", judgeProbe(WANT, 400, null).ok);

console.log("Undelivered events");
const now = Date.parse("2026-12-11T16:00:00Z");
const ev = (id: string, minsAgo: number, pending: number) => ({ id, type: "invoice.paid", created: Math.floor((now - minsAgo * 60_000) / 1000), pending_webhooks: pending });
const und = undelivered([ev("old_pending", 60, 1), ev("fresh_pending", 2, 1), ev("delivered", 60, 0)], now);
check("only a pending event past the grace counts", und.length === 1 && und[0].id === "old_pending");

console.log("Paid subscriptions the webhook missed");
const subs = [
  { id: "sub_a", status: "active", customer: "cus_a", user_id: "u_a" },
  { id: "sub_b", status: "trialing", customer: "cus_b", user_id: "u_b" },
  { id: "sub_c", status: "canceled", customer: "cus_c", user_id: "u_c" },
  { id: "sub_d", status: "active", customer: "cus_d", user_id: null },
  { id: "sub_e", status: "active", customer: "cus_e", user_id: "u_e" },
];
const rows = [
  { user_id: "u_a", tier: "pro", status: "active", stripe_subscription_id: "sub_a" },
  { user_id: "u_b", tier: "free", status: null, stripe_subscription_id: null },
];
const miss = unsyncedSubscriptions(subs, rows).map((s) => s.id).sort();
check("missing row and free row are found; synced, canceled and unlinked are not", JSON.stringify(miss) === JSON.stringify(["sub_b", "sub_e"]), miss.join(","));
check("trialing and active are Pro, past_due is not", tierForStatus("trialing") === "pro" && tierForStatus("active") === "pro" && tierForStatus("past_due") === "free");

console.log("Webhook route");
const route = readFileSync("src/app/api/stripe/webhook/route.ts", "utf8");
check("a failed handler releases its dedup row before the 500", /delete\(\)\.eq\("event_id", event\.id\)/.test(route));
check("the route writes subscriptions through the shared sync", route.includes('from "@/lib/billing/subscription-sync"') && !/function upsertSubscription/.test(route));

const sync = readFileSync("src/lib/billing/subscription-sync.ts", "utf8");
check("subscription upsert conflicts on user_id (prod's unique key), not the primary key", /onConflict:\s*"user_id"/.test(sync));
check("a failed upsert throws instead of returning OK to Stripe", /if \(error\) throw/.test(sync));

console.log("No redirect or gate in front of inbound webhooks");
const matchers = ([] as string[]).concat(proxyConfig.matcher as string | string[]);
// The proxy also runs on /home and /leagues/* (email reader links, #951); what matters is that no matcher can reach /api.
check("proxy runs on named page paths only, never /api", matchers.length > 0 && matchers.every((m) => m === "/" || /^\/(home|leagues)(\/|$)/.test(m)), matchers.join(","));
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { redirects?: { source: string }[]; rewrites?: { source: string }[] };
check("vercel.json redirects nothing under /api", !(vercel.redirects ?? []).some((r) => r.source.startsWith("/api") || r.source === "/(.*)"));

console.log("Hourly watch runs the repair");
const watch = readFileSync("scripts/ops/incident-watch.mjs", "utf8");
check("incident watch POSTs /api/ops/stripe-webhook", /\/api\/ops\/stripe-webhook/.test(watch) && /stripe-webhook\|unhealthy/.test(watch));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
