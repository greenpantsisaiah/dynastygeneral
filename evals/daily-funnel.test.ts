/**
 * Daily growth stats regression (docs/team/FUNNEL.md "Daily stats").
 *
 *   npx tsx --tsconfig tsconfig.json evals/daily-funnel.test.ts
 *
 * Locks: Central-day windows (incl. DST), signups/visits/paid per day,
 * paid read from Stripe (not subscriptions.created_at), email opens and
 * clicks attributed per type by matching Resend rows to the send ledger,
 * "not tracked" (never 0%) until the tracking subdomain is verified, the
 * missing DNS record named, Resend's timestamp format, and no PII in the
 * report.
 */
import { readFileSync } from "node:fs";
import { buildWeeklyFunnel, excludedEmails, renderFunnelMarkdown } from "../src/lib/growth/weekly-funnel";
import { buildDailyFunnel, coachGapLine, coachLine, dayStartMs, dayWindows, parseResendTime, renderDailyMarkdown, type DailyFunnelInput } from "../src/lib/growth/daily-funnel";
import { summarizeFunnel } from "../src/lib/growth/funnel";
import { sendingDomain, trackingStatusOf } from "../src/lib/growth/resend-tracking";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}

console.log("daily-funnel");

// --- days (Central)
check("day start CST", new Date(dayStartMs(Date.parse("2026-12-06T02:00:00Z"))).toISOString() === "2026-12-05T06:00:00.000Z");
check("day start CDT", new Date(dayStartMs(Date.parse("2026-07-08T12:00:00Z"))).toISOString() === "2026-07-08T05:00:00.000Z");
const now = Date.parse("2026-12-06T02:00:00Z"); // Sat Dec 5, 8 PM CT
const wins = dayWindows(now, 3);
check("3 full days + today", wins.length === 4 && wins[3].partial && wins[3].label === "2026-12-05" && wins[2].label === "2026-12-04", wins.map((w) => w.label));
check("contiguous", wins[0].end === wins[1].start && wins[2].end === wins[3].start);
const dst = dayWindows(Date.parse("2026-11-03T12:00:00Z"), 3); // spans Nov 1 DST end
check("DST day is 25h and labels stay unique", new Set(dst.map((w) => w.label)).size === 4 && dst.some((w) => w.end - w.start === 25 * 3_600_000), dst.map((w) => [w.label, (w.end - w.start) / 3.6e6]));

// --- Resend time format
check("resend time parses", parseResendTime("2026-12-04 13:00:05.123456+00") === Date.parse("2026-12-04T13:00:05.123Z"));
check("iso time parses", parseResendTime("2026-12-04T13:00:05.000Z") === Date.parse("2026-12-04T13:00:05.000Z"));

// --- tracking status
check("sending domain", sendingDomain("Dynasty General <brief@dynastygeneral.app>") === "dynastygeneral.app");
const pending = trackingStatusOf({
  id: "d",
  name: "dynastygeneral.app",
  open_tracking: true,
  click_tracking: true,
  tracking_subdomain: "links",
  records: [{ record: "Tracking", name: "links.dynastygeneral.app", type: "CNAME", value: "links1.resend-dns.com", status: "pending" }],
});
check("pending tracking names the DNS record", pending.subdomain_status === "pending" && pending.dns?.name === "links.dynastygeneral.app");
const off = trackingStatusOf({ id: "d", name: "x", records: [] });
check("no tracking = off", off.subdomain_status === "off" && !off.open && !off.click);

// --- counts
const D = (day: string, hhmmUtc: string) => `${day}T${hhmmUtc}:00.000Z`;
const users = [
  { id: "u1", email: "fan@gmail.com", created_at: D("2026-12-04", "18:00"), has_sleeper: true },
  { id: "u2", email: "fan2@gmail.com", created_at: D("2026-12-04", "20:00"), has_sleeper: false },
  { id: "u3", email: "fan3@gmail.com", created_at: D("2026-12-03", "18:00"), has_sleeper: true },
  { id: "t1", email: "dg-reviewer-1@example.com", created_at: D("2026-12-04", "18:00"), has_sleeper: true },
  { id: "old", email: "old@gmail.com", created_at: "2026-11-01T00:00:00.000Z", has_sleeper: true },
];
const sends = [
  { user_id: "old", kind: "weekly_brief_2026_w13_x", status: "sent", sent_at: D("2026-12-01", "13:00") },
  { user_id: "u3", kind: "weekly_brief_2026_w13_x", status: "sent", sent_at: D("2026-12-01", "13:01") },
  { user_id: "old", kind: "game_day_2026_w14_x", status: "sent", sent_at: D("2026-12-05", "15:00") },
  { user_id: "u1", kind: "welcome_brief", status: "sent", sent_at: D("2026-12-04", "18:01") },
  { user_id: "u1", kind: "weekly_brief_preview_x", status: "sent", sent_at: D("2026-12-04", "18:02") },
  { user_id: "t1", kind: "welcome_brief", status: "sent", sent_at: D("2026-12-04", "18:01") },
];
const resend = [
  { created_at: "2026-12-01 13:00:02.1+00", to: ["old@gmail.com"], last_event: "clicked" },
  { created_at: "2026-12-01 13:01:03.1+00", to: ["fan3@gmail.com"], last_event: "delivered" },
  { created_at: "2026-12-05 15:00:01.1+00", to: ["old@gmail.com"], last_event: "opened" },
  { created_at: "2026-12-04 18:01:01.1+00", to: ["fan@gmail.com"], last_event: "opened" },
  // sign-in link a minute later: matched to nothing beyond the welcome window? It is within 10 min of the welcome, so pin it
  { created_at: "2026-12-04 19:30:00.0+00", to: ["fan@gmail.com"], last_event: "clicked" },
  { created_at: "2026-12-04 18:01:01.1+00", to: ["dg-reviewer-1@example.com"], last_event: "clicked" },
];
const base: DailyFunnelInput = {
  nowMs: now,
  days: 8,
  excluded: new Set(),
  users,
  events: [
    { created_at: D("2026-12-04", "17:00"), event: "landing_view", outcome: null, visit_id: "v1" },
    { created_at: D("2026-12-04", "17:01"), event: "landing_view", outcome: null, visit_id: "v1" },
    { created_at: D("2026-12-04", "17:02"), event: "landing_view", outcome: null, visit_id: "v2" },
    { created_at: D("2026-12-04", "17:03"), event: "signup_form_start", outcome: null, visit_id: "v2" },
    { created_at: D("2026-12-03", "17:03"), event: "landing_view", outcome: null, visit_id: "v9" },
  ],
  coach: [{ user_id: "u1", created_at: D("2026-12-04", "19:00") }],
  sends,
  activeUsersByDay: new Map([["2026-12-04", ["u1", "t1"]]]),
  resend,
  tracking: { open: true, click: true, subdomain_status: "verified", dns: null },
  paid: [
    { created_ms: Date.parse(D("2026-12-04", "21:00")), status: "active", interval: "month", amount_cents: 1000, email: "fan@gmail.com" },
    { created_ms: Date.parse(D("2026-12-04", "22:00")), status: "active", interval: "year", amount_cents: 9000, email: "fan3@gmail.com" },
    { created_ms: Date.parse(D("2026-12-04", "22:30")), status: "active", interval: "year", amount_cents: 9000, email: "dg-reviewer-1@example.com" },
    { created_ms: Date.parse(D("2026-12-04", "23:00")), status: "incomplete", interval: "month", amount_cents: 1000, email: "fan2@gmail.com" },
  ],
  checkouts: [
    { created_ms: Date.parse(D("2026-12-04", "20:59")), status: "complete", paid: true, email: "fan@gmail.com" },
    { created_ms: Date.parse(D("2026-12-04", "21:59")), status: "complete", paid: true, email: "fan3@gmail.com" },
    { created_ms: Date.parse(D("2026-12-04", "22:59")), status: "expired", paid: false, email: null },
    { created_ms: Date.parse(D("2026-12-04", "22:29")), status: "complete", paid: true, email: "dg-reviewer-1@example.com" },
  ],
  offerOpen: true,
  cleanSinceMs: 0,
};
const f = buildDailyFunnel(base);
const dec4 = f.days.find((d) => d.day === "2026-12-04")!;
check("Dec 4 signups exclude test account", dec4.signups === 2 && dec4.signups_with_sleeper === 1, dec4);
check("Dec 4 unique visits + form starts", dec4.visits === 2 && dec4.form_starts === 1, dec4);
check("paid from Stripe: 2 real, incomplete and team excluded", dec4.paid_new === 2 && dec4.paid_monthly === 1 && dec4.paid_yearly === 1, dec4);
check("checkouts: abandoned (no email) counts, team excluded", dec4.checkouts_started === 3, dec4.checkouts_started);
check("paying now + monthly revenue ($10 + $90/12)", f.totals.paying === 2 && f.totals.monthly_revenue_cents === 1750, f.totals);
check(
  "who is paying: plan + start date per live sub, oldest first, no email",
  f.paying_detail.length === 2 &&
    f.paying_detail[0].amount_cents === 1000 && f.paying_detail[0].interval === "month" && f.paying_detail[0].started === "2026-12-04" &&
    f.paying_detail[1].interval === "year" &&
    !JSON.stringify(f.paying_detail).includes("@"),
  f.paying_detail,
);
const payMd = renderDailyMarkdown(f);
check("report names plan and start, never an email", /\$10 a month, paying since Fri Dec 4/.test(payMd) && !/fan@gmail/.test(payMd), payMd);
check(
  "paying customers lead the report, above signups (Isaiah 2026-12-08)",
  payMd.indexOf("**Paying customers:**") > 0 && payMd.indexOf("**Paying customers:**") < payMd.indexOf("**Signups:**"),
  payMd,
);
check("paying line carries the total and the month", /\*\*Paying customers:\*\* 2 paying, \$17\.50 a month\./.test(payMd), payMd);
check("report points at the names page", payMd.includes("dynastygeneral.app/admin/growth, Paying customers"), payMd);

// --- team accounts (app_metadata.dg_team, Minhaj's test purchases 2026-12-08) leave every count
const teamEx = excludedEmails({}, [{ email: "Fan@gmail.com", team: true }, { email: "fan3@gmail.com", team: false }]);
check("excludedEmails adds team accounts, lowercased", teamEx.has("fan@gmail.com") && !teamEx.has("fan3@gmail.com"), [...teamEx]);
const teamF = buildDailyFunnel({ ...base, excluded: teamEx });
check("a team purchase is not a paying customer", teamF.totals.paying === 1 && teamF.totals.monthly_revenue_cents === 750, teamF.totals);
check("team purchase becomes a note", teamF.notes.some((n) => n.startsWith("2 paying or trialing Stripe subscriptions are on team or test accounts")), teamF.notes);
check("studio domain is team", buildDailyFunnel({ ...base, users: [...base.users, { id: "m1", email: "m@greenpantsstudio.com", created_at: base.users[0].created_at }] }).totals.accounts === buildDailyFunnel(base).totals.accounts);

// --- paying changes on the last full day: new, ended, set to cancel, failed payment
const lastDay = f.days.filter((d) => !d.partial).at(-1)!.day;
const ch = buildDailyFunnel({
  ...base,
  paid: [
    { created_ms: Date.parse(D(lastDay, "10:00")), status: "active", interval: "month", amount_cents: 1000, email: "fan@gmail.com" },
    { created_ms: Date.parse(D("2026-11-20", "10:00")), status: "active", interval: "month", amount_cents: 1400, email: "fan3@gmail.com", cancel_at_period_end: true },
    { created_ms: Date.parse(D("2026-11-20", "11:00")), status: "canceled", interval: "month", amount_cents: 1400, email: "fan2@gmail.com", ended_ms: Date.parse(D(lastDay, "12:00")) },
  ],
});
check(
  "paying changes: 1 new, 1 cancelled, 1 set to cancel",
  ch.paying_changes?.day === lastDay && ch.paying_changes.started === 1 && ch.paying_changes.ended === 1 && ch.paying_changes.ending === 1 && ch.paying_changes.past_due === 0,
  ch.paying_changes,
);
const chMd = renderDailyMarkdown(ch);
check("report states the day's changes", /1 new, 1 cancelled; 1 set to cancel at the period end\./.test(chMd), chMd);
check("a sub set to cancel is marked", /\$14 a month, paying since [^\n]*, set to cancel\./.test(chMd), chMd);
check("active excludes team account", dec4.active === 1);
check("welcome sent excludes team + preview", dec4.sent.welcome === 1 && dec4.sent.weekly_brief === 0, dec4.sent);
const brief = f.email.find((e) => e.type === "weekly_brief")!;
const gd = f.email.find((e) => e.type === "game_day")!;
const wel = f.email.find((e) => e.type === "welcome")!;
check("brief: 2 sent, 1 opened, 1 clicked", brief.sent === 2 && brief.tracked === 2 && brief.opened === 1 && brief.clicked === 1, brief);
check("game day: opened attributed by time match", gd.tracked === 1 && gd.opened === 1 && gd.clicked === 0, gd);
check("welcome: unmatched later email (sign-in link) not counted", wel.tracked === 1 && wel.opened === 1 && wel.clicked === 0, wel);
check("real accounts total", f.totals.accounts === 4);
check("team paying sub is a note, not a count", f.notes.some((n) => n.startsWith("1 paying or trialing Stripe subscription is on team or test accounts")), f.notes);

// --- paying subs that belong to no account (old tests, other mode) are not customers
const stray = buildDailyFunnel({
  ...base,
  paid: [
    ...base.paid!,
    { created_ms: Date.parse("2026-11-01T00:00:00Z"), status: "active", interval: "month", amount_cents: 1400, email: "someone-else@gmail.com" },
    { created_ms: Date.parse("2026-11-02T00:00:00Z"), status: "active", interval: "month", amount_cents: 1400, email: null },
  ],
});
check("unmatched Stripe subs not counted as paying", stray.totals.paying === 2 && stray.totals.monthly_revenue_cents === 1750, stray.totals);
check("unmatched Stripe subs named in a note", stray.notes.some((n) => n.startsWith("2 paying or trialing Stripe subscriptions have an email that matches no account")), stray.notes);
check("team send yesterday named in a note", f.notes.some((n) => n === "1 email to team or test accounts yesterday, not counted."), f.notes);
check("brief label keeps its capital", renderDailyMarkdown(f).includes("Tuesday brief"));

// --- not tracked, never 0%
const pend = buildDailyFunnel({ ...base, tracking: { open: true, click: true, subdomain_status: "pending", dns: { type: "CNAME", name: "links.dynastygeneral.app", value: "links1.resend-dns.com" } } });
check("pending tracking -> opens null", pend.email.every((e) => e.opened == null && e.clicked == null));
check("pending tracking note names the record", pend.notes.some((n) => n.includes("links.dynastygeneral.app")));
const noStripe = buildDailyFunnel({ ...base, paid: null, checkouts: null });
check("no Stripe -> paid null + note", noStripe.days.every((d) => d.paid_new == null) && noStripe.notes.some((n) => n.includes("Stripe")));

// --- markdown
const md = renderDailyMarkdown(f);
check("leads with yesterday", md.startsWith("**Daily growth stats, Fri Dec 4**"), md.slice(0, 60));
check("names signups, Pro starts, visits, email", ["Signups:", "Pro starts:", "Visits:", "Email performance"].every((s) => md.includes(s)));
check("brief open rate printed", md.includes("| Tuesday brief | 2 | 1 (50%) | 1 (50%) | not collecting |"), md);

// --- issue #635: our own arrivals count beside Resend's clicks, and the tracking line
const clickRow = (user_id: string, source: string, day = "2026-12-01", hh = "14:00") => ({ created_at: D(day, hh), user_id, event: "email_open_click", source });
const withClicks = buildDailyFunnel({
  ...base,
  emailClicks: [
    clickRow("u3", "email_brief"),
    clickRow("u3", "email_brief", "2026-12-02"), // same person twice: counted once
    clickRow("old", "email_brief"),
    clickRow("t1", "email_brief"), // test account: excluded
    clickRow("u1", "email_welcome", "2026-12-04", "18:30"),
    { created_at: D("2026-12-04", "18:40"), user_id: "u1", event: "home_view", source: "email_welcome" }, // not a click
  ],
});
const cBrief = withClicks.email.find((e) => e.type === "weekly_brief")!;
check("our count: brief arrivals are distinct real people", cBrief.came_to_app === 2, cBrief);
check("our count: welcome arrival counted, game day 0", withClicks.email.find((e) => e.type === "welcome")!.came_to_app === 1 && withClicks.email.find((e) => e.type === "game_day")!.came_to_app === 0, withClicks.email);
const mdClicks = renderDailyMarkdown(withClicks);
check("report prints both click counts side by side", mdClicks.includes("| Email | Sent | Opened | Clicked (Resend) | Came to the app (our pages) |") && mdClicks.includes("| Tuesday brief | 2 | 1 (50%) | 1 (50%) | 2 (100% of sent) |"), mdClicks);
check("report says Resend tracking is verified when it is", mdClicks.includes("Resend click tracking: verified"), mdClicks);
check("unreadable product_events prints not collecting, never 0", buildDailyFunnel({ ...base, emailClicks: null }).email.every((e) => e.came_to_app == null));
check("missing table renders not collecting", renderDailyMarkdown(buildDailyFunnel({ ...base, emailClicks: null })).includes("| not collecting |"));
const mdPendClicks = renderDailyMarkdown(buildDailyFunnel({ ...base, tracking: pend.tracking, emailClicks: [clickRow("u3", "email_brief")] }));
check("unverified tracking: says so, Resend column not tracked, our count still printed", mdPendClicks.includes("Resend clicks not tracked until links DNS verifies.") && /\| Tuesday brief \| 2 \| not tracked \| not tracked \| 1 \(50% of sent\) \|/.test(mdPendClicks) && !mdPendClicks.includes("(0%)"), mdPendClicks);
check("unreadable tracking status is named", renderDailyMarkdown(buildDailyFunnel({ ...base, tracking: null })).includes("Resend click tracking: status could not be read today."));
check("today so far row", md.includes("Sat Dec 5 (so far)"));
check("no email address or id in report", !/@/.test(md) && !md.includes("u1"));
check("no em dash", !md.includes("—"));
const mdPend = renderDailyMarkdown(pend);
check("pending report says not tracked", mdPend.includes("not tracked") && !mdPend.includes("(0%)"));

// --- issue #461: form steps and signup outcomes, counted like summarizeFunnel
const ev = (hh: string, event: "landing_view" | "signup_form_start" | "signup_submit" | "signup_result", visit_id: string | null, outcome: string | null = null, utm_campaign: string | null = "launch-test-1") =>
  ({ created_at: D("2026-12-04", hh), event, outcome, visit_id, utm_campaign });
const steps = buildDailyFunnel({
  ...base,
  events: [
    ev("17:00", "landing_view", "a1"),
    ev("17:01", "landing_view", "a2"),
    ev("17:02", "landing_view", "a3"),
    ev("17:03", "signup_form_start", "a1"),
    ev("17:04", "signup_form_start", "a2"),
    ev("17:05", "signup_form_start", "a3"),
    ev("17:06", "signup_submit", "a1"),
    ev("17:07", "signup_submit", "a2"),
    ev("17:08", "signup_result", null, "bad_username"),
    ev("17:09", "signup_result", null, "ok"),
    ev("17:10", "landing_view", "d1", null, null),
  ],
});
const s4 = steps.days.find((d) => d.day === "2026-12-04")!;
check("#461 day counts submits and results", s4.form_starts === 3 && s4.submits === 2 && s4.results?.ok === 1 && s4.results?.bad_username === 1, s4);
const mdSteps = renderDailyMarkdown(steps);
check("#461 visits line prints steps", mdSteps.includes("3 started the form, 2 tapped sign up; results: ok 1, bad username 1"), mdSteps);
const lt = steps.campaigns?.find((c) => c.campaign === "launch-test-1");
check("#461 per-campaign tally", lt?.visits === 3 && lt.form_starts === 3 && lt.submits === 2 && lt.results.bad_username === 1, steps.campaigns);
check("#461 untagged visits grouped", steps.campaigns?.some((c) => c.campaign === "no campaign tag" && c.visits === 1) === true);
check("#461 campaign table printed", mdSteps.includes("| launch-test-1 | 3 | 3 | 2 | ok 1, bad username 1 |"), mdSteps);
// Same counts as summarizeFunnel (the /admin/growth table) for one channel-day.
const parity = summarizeFunnel(
  [
    ...["a1", "a2", "a3"].map((v) => ({ created_at: D("2026-12-04", "17:00"), event: "landing_view" as const, outcome: null, visit_id: v, utm_source: "facebook", referrer_host: null })),
    ...["a1", "a2", "a3"].map((v) => ({ created_at: D("2026-12-04", "17:01"), event: "signup_form_start" as const, outcome: null, visit_id: v, utm_source: "facebook", referrer_host: null })),
    ...["a1", "a2"].map((v) => ({ created_at: D("2026-12-04", "17:02"), event: "signup_submit" as const, outcome: null, visit_id: v, utm_source: "facebook", referrer_host: null })),
    { created_at: D("2026-12-04", "17:03"), event: "signup_result" as const, outcome: "bad_username" as const, visit_id: null, utm_source: "facebook", referrer_host: null },
    { created_at: D("2026-12-04", "17:04"), event: "signup_result" as const, outcome: "ok" as const, visit_id: null, utm_source: "facebook", referrer_host: null },
  ],
  [],
)[0];
check("#461 admin table and report agree", parity.visits === lt?.visits && parity.form_starts === lt.form_starts && parity.submits === lt.submits && parity.results.ok === lt.results.ok, parity);
check("#461 no-events day reads not collecting", buildDailyFunnel({ ...base, events: null }).days[0].submits === null);

// --- bet 1: homepage message test, one row per arm in the report
const armEv = (event: "landing_view" | "signup_form_start" | "signup_submit", visit_id: string, arm: string, campaign = "msg-test-1") =>
  ({ created_at: D("2026-12-04", "18:00"), event, outcome: null, visit_id, utm_campaign: campaign, utm_content: arm });
const armEvents = [
  ...Array.from({ length: 60 }, (_, i) => armEv("landing_view", `va${i}`, "arm-a")),
  ...Array.from({ length: 6 }, (_, i) => armEv("signup_form_start", `va${i}`, "arm-a")),
  ...Array.from({ length: 2 }, (_, i) => armEv("signup_submit", `va${i}`, "arm-a")),
  ...Array.from({ length: 61 }, (_, i) => armEv("landing_view", `vb${i}`, "ARM-B")),
  ...Array.from({ length: 3 }, (_, i) => armEv("signup_form_start", `vb${i}`, "arm-b")),
  ...Array.from({ length: 62 }, (_, i) => armEv("landing_view", `vc${i}`, "arm-c")),
  ...Array.from({ length: 2 }, (_, i) => armEv("signup_form_start", `vc${i}`, "arm-c")),
  // Same arm id under another campaign is not the test.
  armEv("landing_view", "other1", "arm-a", "launch-test-2"),
];
const armF = buildDailyFunnel({ ...base, events: armEvents, cleanSinceMs: 0 });
const a = armF.message_test?.find((r) => r.id === "arm-a");
const b = armF.message_test?.find((r) => r.id === "arm-b");
check("message test: arm A counted per visit", a?.visits === 60 && a.form_starts === 6 && a.submits === 2, a);
check("message test: arm tag read case-insensitively", b?.visits === 61 && b.form_starts === 3, b);
check("message test: other campaigns never count", armF.message_test?.reduce((n, r) => n + r.visits, 0) === 183, armF.message_test);
const armMd = renderDailyMarkdown(armF);
check("message test: section printed with start rates", armMd.includes("**Homepage message test, since") && armMd.includes("| A, fear of loss | 60 | 6 | 10% | 2 |"), armMd);
check("message test: 6 vs 2 starts is no read yet, with counts", armMd.includes("No read yet: A, fear of loss 6 of 60 visits (10%) vs C, next season 2 of 62 visits (3.2%)") && !/Lead:|Pass:/.test(armMd), armMd);
check("message test: an arm with no ad yet is named, not blocking the read", armMd.includes("Not running yet: D, founder story."), armMd);
check("message test: no section with no test traffic", !renderDailyMarkdown(f).includes("Homepage message test"));
// 2026-12-11: before the clean-data cutoff the arm rows include the team's own
// journey runs (arm D had 55 visits on 0 Meta deliveries). They never count.
const cutF = buildDailyFunnel({ ...base, events: armEvents, cleanSinceMs: Date.parse(D("2026-12-04", "19:00")) });
check("message test: visits before the clean-data cutoff never count", (cutF.message_test ?? []).length === 0, cutF.message_test);
check("message test: report names the day the arms count from", renderDailyMarkdown(buildDailyFunnel({ ...base, events: [...armEvents, { ...armEv("landing_view", "late1", "arm-a"), created_at: D("2026-12-04", "20:00") }], cleanSinceMs: Date.parse(D("2026-12-04", "19:00")) })).includes("**Homepage message test, since Fri Dec 4**"));
check("message test: default cutoff is the clean-data time", buildDailyFunnel({ ...base, events: armEvents, cleanSinceMs: undefined }).message_test?.length === 0);
// 2026-12-12 stats seat: the arm table vanished with no word while the
// campaign table still showed msg-test-1 visits. Say why instead.
// Since #639 the campaign table uses the same cutoff, so pre-cutoff test
// traffic shows nowhere; untagged arm traffic after the cutoff still gets a line.
const preCutMd = renderDailyMarkdown(cutF);
check("message test: pre-cutoff test traffic is in no table (#639)", !preCutMd.includes("| msg-test-1 |"), preCutMd);
const untagged = buildDailyFunnel({ ...base, events: [{ ...armEv("landing_view", "nu1", "arm-z"), created_at: D("2026-12-04", "20:00") }], cleanSinceMs: Date.parse(D("2026-12-04", "19:00")) });
const untaggedMd = renderDailyMarkdown(untagged);
check("message test: test-campaign visits with no arm get a line, not silence", untaggedMd.includes("**Homepage message test:** no arm visits counted since") && untaggedMd.includes("once an arm ad runs again"), untaggedMd);

// ---------- #639: one clean-since rule for every visit count ----------
{
  const cnow = Date.parse("2026-12-14T15:00:00Z"); // Mon Dec 14, 9 AM CT
  const CT = (d: string, hh: string) => new Date(`${d}T${hh}:00-06:00`).toISOString();
  const bot = Array.from({ length: 100 }, (_, i) => ({ created_at: CT("2026-12-10", "12:00"), event: "landing_view" as const, outcome: null, visit_id: `bot${i}`, utm_campaign: null }));
  const people = [
    { created_at: CT("2026-12-12", "10:00"), event: "landing_view" as const, outcome: null, visit_id: "p1", utm_campaign: "scout-1" },
    { created_at: CT("2026-12-13", "10:00"), event: "landing_view" as const, outcome: null, visit_id: "p2", utm_campaign: "scout-1" },
    { created_at: CT("2026-12-13", "11:00"), event: "landing_view" as const, outcome: null, visit_id: "p3", utm_campaign: null },
    { created_at: CT("2026-12-10", "12:01"), event: "signup_form_start" as const, outcome: null, visit_id: "bot1", utm_campaign: null },
  ];
  const cin: DailyFunnelInput = { ...base, nowMs: cnow, days: 8, events: [...bot, ...people], cleanSinceMs: undefined };
  const cf = buildDailyFunnel(cin);
  const cmd = renderDailyMarkdown(cf);
  const visitsLn = cmd.split("\n").find((l) => l.startsWith("- **Visits:**")) ?? "";
  check("#639 default cutoff is the funnel-wide clean time", cf.clean_since === "2026-12-12", cf.clean_since);
  check("#639 yesterday counts only people", cf.days.find((d) => d.day === "2026-12-13")?.visits === 2);
  check("#639 7-day line: 3 visits over 2 clean days, no bot form start", visitsLn.includes("7 days (clean since Sat Dec 12, 2 days): 3 visits, 0 started the form"), visitsLn);
  check("#639 no 100-visit number anywhere", !/\b10[0-9]\b/.test(cmd.split("**Email performance")[0]), cmd);
  check("#639 trend rows before the cutoff read not clean", cmd.includes("| Thu Dec 10 | not clean |") && cmd.includes("| Sat Dec 12 | 1 |") && cmd.includes("| Sun Dec 13 | 2 |"), cmd);
  check("#639 campaign table counts clean rows from the cutoff", cmd.includes("**Signup form by campaign, since Sat Dec 12**") && cmd.includes("| scout-1 | 2 |") && cmd.includes("| no campaign tag | 1 |"), cmd);
  const zero = renderDailyMarkdown(buildDailyFunnel({ ...cin, events: [...bot, people[0]] }));
  const zl = zero.split("\n").find((l) => l.startsWith("- **Visits:**")) ?? "";
  check("#639 a zero day names the stall", zl.startsWith("- **Visits:** 0 homepage visits, so no ad or campaign traffic reached the page") && zl.includes("stalled"), zl);
  const pre = renderDailyMarkdown(buildDailyFunnel({ ...cin, nowMs: Date.parse("2026-12-11T15:00:00Z") }));
  const pl = pre.split("\n").find((l) => l.startsWith("- **Visits:**")) ?? "";
  check("#639 a day before the cutoff never prints a visit count", pl.includes("not counted for this day") && pl.includes("7 days (clean since Sat Dec 12, 0 days): not counted yet"), pl);
  check("#639 no em dash", !cmd.includes("\u2014") && !zero.includes("\u2014"));
  // Weekly: same fixture, same cutoff.
  const wf = buildWeeklyFunnel({
    nowMs: cnow, weeks: 2, excluded: new Set(), users: [], events: [...bot, ...people], coach: [], sends: [], paid: null,
    activeUsersByDay: new Map(), previewByDay: new Map(), resend: null, billingLive: true,
  });
  const wk7 = wf.weeks.find((w) => w.week === "2026-12-07");
  const wk30 = wf.weeks.find((w) => w.week === "2026-11-30");
  check("#639 weekly: the straddling week counts from the cutoff", wk7?.visits_clean === "from" && wk7.visits?.unique_visits === 3 && wk7.visits.form_starts === 0, wk7);
  check("#639 weekly: a week before the cutoff is not clean", wk30?.visits_clean === "not_clean" && wk30.visits === null, wk30);
  const wmd = renderFunnelMarkdown(wf);
  check("#639 weekly report: 3 visits, counted from Sat Dec 12, prior week not clean", wmd.includes("| 1. Visits | 3 | not clean | counted from Sat Dec 12") && wmd.includes("| 2026-11-30 | not clean |"), wmd);
}

// #639 lint: the two reports count funnel_events only through the shared cutoff.
for (const file of ["src/lib/growth/daily-funnel.ts", "src/lib/growth/weekly-funnel.ts"]) {
  const src = readFileSync(file, "utf8");
  check(`#639 ${file} filters events through cleanFunnelEvents`, src.includes("cleanFunnelEvents(input.events"));
  check(`#639 ${file} never reads raw events for a count`, !/input\.events\.filter|of input\.events\)/.test(src));
  check(`#639 ${file} has no hand-rolled cutoff date`, !/20\d\d-\d\d-\d\dT\d\d:\d\d/.test(src));
}

// Isaiah 2026-12-21: "I know I asked the coach questions." The founder's own
// questions are excluded on purpose; the report must say so beside the real
// count, and flag a chat_history that saved fewer questions than Coach answered.
{
  const withTeam = buildDailyFunnel({
    ...base,
    coach: [...base.coach, { user_id: "t1", created_at: D("2026-12-04", "19:05") }, { user_id: "t1", created_at: D("2026-12-04", "19:06") }],
    coachTurns: [1, 2, 3].map((i) => ({ created_at: D("2026-12-04", `19:0${i}`), user_id: "u1", event: "coach_turn", source: "direct" })),
  });
  const d4 = withTeam.days.find((d) => d.day === "2026-12-04")!;
  check("coach: real count excludes the team", d4.coach_questions === 1 && d4.coach_questions_team === 2, d4);
  check("coach: turn log counted per day", d4.coach_turns_logged === 3, d4);
  const md = renderDailyMarkdown(withTeam);
  check("coach: line names the team's questions as excluded", md.includes("1 Coach question from real accounts (2 more from the team and test accounts, not counted)"), md);
  check("coach: no gap line when chat history saved every turn", !md.includes("Coach count is low"), md);
  check(
    "coach: gap line when Coach answered more turns than were saved",
    coachGapLine({ coach_questions: 0, coach_questions_team: 1, coach_turns_logged: 4 })?.includes("answered 4 turns but chat history saved 1") === true,
  );
  check("coach: no gap line without a turn log", coachGapLine({ coach_questions: 0, coach_questions_team: 0, coach_turns_logged: null }) === null);
  check("coach: plain real count when the team asked nothing", coachLine({ coach_questions: 0, coach_questions_team: 0 }) === "0 Coach questions from real accounts");
  const plain = renderDailyMarkdown(buildDailyFunnel({ ...base, activeUsersByDay: null }));
  check("coach: line still prints when activity is unreadable", (plain.match(/Coach questions? from real accounts/g) ?? []).length === 1, plain);
}

if (failed) {
  console.error(`daily-funnel: ${failed} failed`);
  process.exit(1);
}
console.log("daily-funnel: all passed");
