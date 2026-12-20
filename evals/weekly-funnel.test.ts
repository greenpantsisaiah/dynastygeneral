/**
 * Weekly growth funnel regression (docs/team/FUNNEL.md).
 *
 *   npx tsx --tsconfig tsconfig.json evals/weekly-funnel.test.ts
 *
 * Locks: test/agent/team account exclusion, Central-time week windows,
 * the five stage counts, week-2 return, the "not tracked" states (no
 * migration 0020, no activity set yet, no Resend tracking), and that the
 * report carries counts only (no email or id leaks).
 */
import {
  buildWeeklyFunnel,
  centralDay,
  emailKindOf,
  excludedEmailsFromEnv,
  isInternalAccount,
  renderFunnelMarkdown,
  weekStartMs,
  weekWindows,
  type WeeklyFunnelInput,
} from "../src/lib/growth/weekly-funnel";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}

console.log("weekly-funnel");

// --- exclusion
const excluded = excludedEmailsFromEnv({ ADMIN_EMAILS: "Founder@Real.com", FUNNEL_EXCLUDE_EMAILS: "alt@real.com" });
check("example.com is test", isInternalAccount("dg-reviewer-test-1@example.com"));
check("resend.dev is test", isInternalAccount("delivered+dgtest@resend.dev"));
check("agent-tagged plus address is test", isInternalAccount("someone+qa@gmail.com"));
check("dg-tagged plus address is test", isInternalAccount("someone+dgtest1@gmail.com"));
check("real customer plus address counts", !isInternalAccount("fan+fantasy@gmail.com", excluded));
check("real customer plus address with 'testing'-like word counts", !isInternalAccount("fan+testimonial@gmail.com", excluded));
check("team alias (base on list) excluded", isInternalAccount("founder+anything@real.com", excluded));
check("admin email excluded (case-insensitive)", isInternalAccount("founder@real.com", excluded));
check("FUNNEL_EXCLUDE_EMAILS excluded", isInternalAccount("alt@real.com", excluded));
check("null email excluded", isInternalAccount(null));
check("real customer counts", !isInternalAccount("fan@gmail.com", excluded));
check("dg-agent local excluded", isInternalAccount("dg-agent@gmail.com"));

// --- weeks: Monday 00:00 Central
const mon = weekStartMs(Date.parse("2026-11-30T03:00:00Z")); // Sun Nov 29, 9 PM CT
check("week start is Mon Nov 23 00:00 CST", new Date(mon).toISOString() === "2026-11-23T06:00:00.000Z", new Date(mon).toISOString());
check("central day rolls at CT midnight", centralDay(Date.parse("2026-11-30T05:59:00Z")) === "2026-11-29");
const summer = weekStartMs(Date.parse("2026-07-08T12:00:00Z"));
check("DST week start is 05:00Z", new Date(summer).toISOString() === "2026-07-06T05:00:00.000Z", new Date(summer).toISOString());
const wins = weekWindows(Date.parse("2026-11-30T15:00:00Z"), 2);
check("2 full weeks + partial", wins.length === 3 && wins[2].partial && wins[2].label === "2026-11-30", wins.map((w) => w.label));
check("windows are contiguous", wins[0].end === wins[1].start && wins[1].end === wins[2].start);

// --- email kind mapping (notifications.kind strings the crons write)
check("brief kind", emailKindOf("weekly_brief_2026_w12_2026-11-29.desk16") === "weekly_brief");
check("game-day kind", emailKindOf("game_day_2026_w13_2026-11-29.gameday13") === "game_day");
check("preview kind", emailKindOf("weekly_brief_2026_w12_preview_x") === "preview");
check("welcome kind", emailKindOf("welcome_brief") === "welcome");
check("optout kind", emailKindOf("weekly_brief_optout") === "optout");

// --- full build
const now = Date.parse("2026-12-01T15:00:00Z"); // Tue Dec 1
const last = "2026-11-25T18:00:00Z"; // inside week of Nov 23
const prev = "2026-11-18T18:00:00Z"; // inside week of Nov 16
const base: WeeklyFunnelInput = {
  nowMs: now,
  weeks: 2,
  excluded,
  users: [
    { id: "a", email: "a@gmail.com", created_at: prev, signup_source: "landing_brief", has_sleeper: true },
    { id: "b", email: "b@gmail.com", created_at: last, signup_source: "landing_brief", has_sleeper: true },
    { id: "c", email: "c@gmail.com", created_at: last, signup_source: null, has_sleeper: false },
    { id: "t", email: "dg-reviewer-test-9@example.com", created_at: last, signup_source: "landing_brief" },
    { id: "f", email: "founder@real.com", created_at: prev },
  ],
  events: [
    { created_at: last, event: "landing_view", outcome: null, visit_id: "v1" },
    { created_at: last, event: "landing_view", outcome: null, visit_id: "v1" },
    { created_at: last, event: "landing_view", outcome: null, visit_id: "v2" },
    { created_at: last, event: "signup_form_start", outcome: null, visit_id: "v1" },
    { created_at: last, event: "signup_submit", outcome: null, visit_id: "v1" },
    { created_at: last, event: "signup_result", outcome: "ok", visit_id: "v1" },
    { created_at: last, event: "signup_result", outcome: "bad_username", visit_id: "v2" },
  ],
  coach: [
    { user_id: "a", created_at: last },
    { user_id: "a", created_at: last },
    { user_id: "f", created_at: last },
  ],
  sends: [
    { user_id: "a", kind: "weekly_brief_2026_w12_desk16", status: "sent", sent_at: last },
    { user_id: "b", kind: "welcome_brief", status: "sent", sent_at: last },
    { user_id: "c", kind: "game_day_2026_w12_gameday6", status: "failed", sent_at: last },
    { user_id: "f", kind: "weekly_brief_2026_w12_preview_desk16", status: "sent", sent_at: last },
    { user_id: "t", kind: "welcome_brief", status: "sent", sent_at: last },
  ],
  paid: [{ created_ms: Date.parse(prev), status: "active", interval: "month", amount_cents: 1000, email: "founder@real.com" }],
  activeUsersByDay: new Map([
    ["2026-11-24", ["a", "f", "t"]],
    ["2026-11-26", ["b"]],
  ]),
  previewByDay: new Map([["2026-11-25", ["h1", "h2"]]]),
  resend: null,
  billingLive: false,
  cleanSinceMs: 0,
};
const f = buildWeeklyFunnel(base);
const wk = f.weeks.find((w) => w.week === "2026-11-23")!;
const wp = f.weeks.find((w) => w.week === "2026-11-16")!;
check("3 windows", f.weeks.length === 3, f.weeks.map((w) => w.week));
check("unique visits dedupe by visit id", wk.visits?.unique_visits === 2, wk.visits);
check("form starts / submits", wk.visits?.form_starts === 1 && wk.visits?.submits === 1);
check("signup ok and failed", wk.visits?.signup_ok === 1 && wk.visits?.signup_failed === 1);
check("real signups exclude test account", wk.signups.new_accounts === 2, wk.signups);
check("homepage signups", wk.signups.from_homepage === 1);
check("with sleeper", wk.signups.with_sleeper === 1);
check("internal excluded counted", wk.signups.internal_excluded === 1);
check("cumulative real accounts", wk.signups.total_accounts_end === 3 && wp.signups.total_accounts_end === 1);
check("active excludes test + founder", wk.usage.active_accounts === 2, wk.usage);
check("active share", wk.usage.active_share === 0.67, wk.usage.active_share);
check("week-2 return: a (signed up prior week) returned", wk.usage.week2_return?.cohort === 1 && wk.usage.week2_return?.returned === 1, wk.usage.week2_return);
check("prior week predates tracking: active null", wp.usage.active_accounts === null);
check("preview visitors", wk.usage.preview_visitors === 2);
check("coach excludes founder", wk.usage.coach_questions === 2 && wk.usage.coach_users === 1);
check("brief sent counts real only", wk.email.weekly_brief_sent === 1 && wk.email.welcome_sent === 1);
check("previews never count as sent", wk.email.recipients === 2, wk.email);
check("failed send counted", wk.email.failed === 1);
check("opens null without resend", wk.email.opened === null);
check("founder pro sub not counted as paying", wk.paid?.paying === 0, wk.paid);
check("team sub named in a note", f.notes.some((n) => n.startsWith("1 paying or trialing Stripe subscription is on team or test accounts")), f.notes);
const noStripe = buildWeeklyFunnel({ ...base, paid: null });
check("no Stripe -> paid null + note", noStripe.weeks.every((w) => w.paid === null) && noStripe.notes.some((n) => n.includes("Stripe could not be read")));
check("no Stripe -> report says so", renderFunnelMarkdown(noStripe).includes("not readable from Stripe"));

// --- missing data states
const dark = buildWeeklyFunnel({ ...base, events: null, activeUsersByDay: new Map(), previewByDay: new Map() });
const dk = dark.weeks.find((w) => w.week === "2026-11-23")!;
check("visits null when migration missing", dk.visits === null);
check("active null before tracking", dk.usage.active_accounts === null && dk.usage.week2_return === null);
check("notes name both gaps", dark.notes.some((n) => n.includes("0020")) && dark.notes.some((n) => n.includes("activity tracker")));

// --- resend opens
const withResend = buildWeeklyFunnel({
  ...base,
  resend: [
    { created_at: last, to: ["a@gmail.com"], last_event: "opened" },
    { created_at: last, to: ["b@gmail.com"], last_event: "clicked" },
    { created_at: last, to: ["c@gmail.com"], last_event: "delivered" },
    { created_at: last, to: ["dg-reviewer-test-9@example.com"], last_event: "opened" },
    { created_at: last, to: ["founder@real.com"], last_event: "opened" },
  ],
});
const wr = withResend.weeks.find((w) => w.week === "2026-11-23")!;
check("resend sent excludes test/team", wr.email.resend_sent === 3, wr.email);
check("opened includes clicked", wr.email.opened === 2 && wr.email.clicked === 1);

// --- markdown: counts only, voice
const md = renderFunnelMarkdown(withResend);
check("report has five stages", ["1. Visits", "2. Signups", "3. Usage", "4. Email", "5. Paid"].every((s) => md.includes(s)));
check("report leaks no email", !/@/.test(md), md.match(/\S*@\S*/));
check("report has no em dash", !md.includes("—"));
check("report names last full week", md.includes("week of 2026-11-23"));
check("opens shown as a rate", md.includes("opened 67%"), md);

// --- activity tracker is fail-safe: a misconfigured Redis never throws into a page
async function activityFailSafe() {
  process.env.UPSTASH_REDIS_REST_URL = "not a url";
  process.env.UPSTASH_REDIS_REST_TOKEN = "x";
  const origErr = console.error;
  const logged: string[] = [];
  console.error = (...a: unknown[]) => void logged.push(String(a[0]));
  try {
    const { recordActiveUser, recordActivePreview, readActiveDays } = await import("../src/lib/growth/activity");
    let threw = false;
    try {
      recordActiveUser("u1");
      recordActivePreview("someone");
      await readActiveDays("u", ["2026-11-30"]);
      await new Promise((r) => setTimeout(r, 50));
    } catch {
      threw = true;
    }
    check("misconfigured Redis: tracking never throws", !threw);
    check("misconfigured Redis: failure is logged with a tag", logged.every((l) => l === "[growth:activity]"), logged);
  } finally {
    console.error = origErr;
  }
}

void activityFailSafe().then(() => {

if (failed > 0) {
  console.error(`\n${failed} weekly-funnel check(s) failed`);
  process.exit(1);
}
console.log("\nweekly-funnel: all checks passed");
});
