/**
 * One paid count for both growth reports (issue #505).
 *
 *   npx tsx --tsconfig tsconfig.json evals/funnel-paid.test.ts
 *
 * Bug class: on Dec 7 2026 the daily report said "Paying now: 2, $28 a
 * month" while the weekly report said "Paid: 0, 3 trialing" for the same
 * Founder Pro accounts. The daily report counted Stripe subscriptions in
 * the 14-day free trial as paying; the weekly read the `subscriptions`
 * table. Both now count through `src/lib/growth/paid.ts` from Stripe, and
 * a free trial is never paying and adds nothing to monthly revenue.
 *
 * Fixture mirrors the Dec 7 shape: two real accounts on a Founder Pro
 * trial (one monthly $10, one yearly $90), one trial on a team account,
 * one abandoned (incomplete) checkout.
 */
import { buildDailyFunnel, renderDailyMarkdown, type DailyFunnelInput } from "../src/lib/growth/daily-funnel";
import { customerPaidRows, payingNowLine, summarizePaid, type PaidRow } from "../src/lib/growth/paid";
import { buildWeeklyFunnel, isInternalAccount, renderFunnelMarkdown, type WeeklyFunnelInput } from "../src/lib/growth/weekly-funnel";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}

console.log("funnel-paid");

const now = Date.parse("2026-12-07T19:11:00Z"); // when the daily report printed "Paying now: 2"
const t = (iso: string) => Date.parse(iso);
const users = [
  { id: "u1", email: "fan1@gmail.com", created_at: "2026-11-27T18:00:00Z", has_sleeper: true, signup_source: "landing_brief" },
  { id: "u2", email: "fan2@gmail.com", created_at: "2026-12-05T18:00:00Z", has_sleeper: true, signup_source: "landing_brief" },
  { id: "u3", email: "fan3@gmail.com", created_at: "2026-12-06T18:00:00Z", has_sleeper: false, signup_source: "landing_brief" },
  { id: "tm", email: "dg-reviewer-test-1@example.com", created_at: "2026-12-05T18:00:00Z", has_sleeper: true, signup_source: "landing_brief" },
];
const trials: PaidRow[] = [
  { created_ms: t("2026-12-06T16:00:00Z"), status: "trialing", interval: "month", amount_cents: 1000, email: "fan1@gmail.com" },
  { created_ms: t("2026-12-06T20:00:00Z"), status: "trialing", interval: "year", amount_cents: 9000, email: "fan2@gmail.com" },
  { created_ms: t("2026-12-06T03:00:00Z"), status: "trialing", interval: "month", amount_cents: 1000, email: "dg-reviewer-test-1@example.com" },
  { created_ms: t("2026-12-06T21:00:00Z"), status: "incomplete", interval: "month", amount_cents: 1000, email: "fan3@gmail.com" },
];

function daily(paid: PaidRow[] | null) {
  const input: DailyFunnelInput = {
    nowMs: now,
    days: 7,
    excluded: new Set(),
    users,
    events: [],
    coach: [],
    sends: [],
    activeUsersByDay: null,
    resend: null,
    tracking: null,
    paid,
    checkouts: [],
    offerOpen: true,
    cleanSinceMs: 0,
  };
  return buildDailyFunnel(input);
}
function weekly(paid: PaidRow[] | null) {
  const input: WeeklyFunnelInput = {
    nowMs: now,
    weeks: 2,
    excluded: new Set(),
    users,
    events: [],
    coach: [],
    sends: [],
    paid,
    activeUsersByDay: new Map(),
    previewByDay: new Map(),
    resend: null,
    billingLive: true,
    cleanSinceMs: 0,
  };
  return buildWeeklyFunnel(input);
}

// --- the Dec 7 case: everyone is in the free trial
const d = daily(trials);
const w = weekly(trials);
const live = w.weeks[w.weeks.length - 1].paid!;
check("daily: a free trial is not paying", d.totals.paying === 0 && d.totals.monthly_revenue_cents === 0, d.totals);
check("daily: two real trials, team trial excluded", d.totals.paid?.trialing === 2, d.totals.paid);
check("daily: trial revenue reported apart ($10 + $90/12)", d.totals.paid?.trial_monthly_cents === 1750, d.totals.paid);
check("weekly live week: same paying count as daily", live.paying === d.totals.paying, { live, daily: d.totals });
check("weekly live week: same trialing count as daily", live.trialing === d.totals.paid?.trialing, { live, daily: d.totals });
check("weekly live week: same revenue as daily", live.monthly_revenue_cents === d.totals.monthly_revenue_cents && live.trial_monthly_cents === d.totals.paid?.trial_monthly_cents);

const now7 = payingNowLine(d.totals.paid!);
check("one sentence for paid now", now7 === "0 paying, $0 a month; 2 on a free trial ($17.50 a month more if they convert)", now7);
const dmd = renderDailyMarkdown(d);
const wmd = renderFunnelMarkdown(w);
check("daily report prints the shared sentence", dmd.includes(now7), dmd);
check("weekly report prints the same sentence", wmd.includes(now7), wmd);
check("daily report never says 'Paying now: 2'", !dmd.includes("Paying now: 2"));
check("who-is-paying lists the 2 real trials, labelled, never the team or incomplete row", d.paying_detail.length === 2 && d.paying_detail.every((p) => p.status === "trialing"), d.paying_detail);
check("who-is-paying says a trial is a trial", (dmd.match(/in free trial/g) ?? []).length === 2, dmd);
check("weekly Pro starts this week counts trials started Dec 6 (week of Nov 30)", w.weeks.find((x) => x.week === "2026-11-30")?.paid?.new_paid === 2, w.weeks.map((x) => [x.week, x.paid]));
check("daily Pro starts Dec 6 = 2 real (team, incomplete excluded)", d.days.find((x) => x.day === "2026-12-06")?.paid_new === 2, d.days.map((x) => [x.day, x.paid_new]));

// --- after a trial converts: paying, past_due still owed
const converted: PaidRow[] = [
  { ...trials[0], status: "active" },
  { ...trials[1], status: "past_due" },
  trials[2],
];
const dc = daily(converted);
const wc = weekly(converted);
const lc = wc.weeks[wc.weeks.length - 1].paid!;
check("converted: active + past_due are paying", dc.totals.paying === 2 && dc.totals.monthly_revenue_cents === 1750, dc.totals);
check("converted: past due is named, a paid-up plan adds nothing", /past due/.test(renderDailyMarkdown(dc)) && !/in free trial/.test(renderDailyMarkdown(dc)), renderDailyMarkdown(dc));
check("converted: weekly agrees", lc.paying === 2 && lc.monthly_revenue_cents === 1750, lc);

// --- the filter itself
const cust = customerPaidRows(trials, users.filter((u) => !isInternalAccount(u.email)), (e) => isInternalAccount(e));
check("customer rows: 3 real-account rows (incomplete kept as a row, never counted)", cust.rows.length === 3 && cust.internal === 1 && cust.unmatched === 0, cust);
check("summarizePaid ignores incomplete", summarizePaid(cust.rows).paying === 0 && summarizePaid(cust.rows).trialing === 2);
check("summarizePaid before a date", summarizePaid(cust.rows, t("2026-12-06T18:00:00Z")).trialing === 1);

// --- the weekly report no longer reads the subscriptions table
import { readFileSync } from "node:fs";
const route = readFileSync("src/app/api/ops/funnel/route.ts", "utf8");
check("weekly route reads Stripe (loadStripePaid)", route.includes("loadStripePaid()"));
check("weekly route does not read the subscriptions table", !/subscriptions/.test(route));
for (const f of ["src/lib/growth/daily-funnel.ts", "src/lib/growth/weekly-funnel.ts"]) {
  const src = readFileSync(f, "utf8");
  check(`${f} counts paid through paid.ts`, src.includes('from "./paid"') && !/status === "active"|"trialing", "past_due"/.test(src));
}

if (failed > 0) {
  console.error(`\n${failed} funnel-paid check(s) failed`);
  process.exit(1);
}
console.log("\nfunnel-paid: all checks passed");
