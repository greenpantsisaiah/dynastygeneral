/**
 * First-party funnel regression (issue #231).
 *
 *   npx tsx --tsconfig tsconfig.json evals/funnel.test.ts
 *
 * Locks the outcome mapping, per-field salvage of client events, the
 * "an event write failure never fails a signup" rule, and the daily
 * per-channel summary the admin page renders.
 */
import { readFileSync } from "node:fs";
import {
  FUNNEL_OUTCOMES,
  buildFunnelRow,
  outcomeForBranch,
  parseClientFunnelEvent,
  isAutomatedVisit,
  isMissingTableError,
  recordFunnelEvent,
  scoutSilentDays,
  summarizeFunnel,
  tallyFunnel,
  type SignupBranch,
} from "../src/lib/growth/funnel";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("\n── outcome mapping ──");
  const expected: Record<SignupBranch, string> = {
    created: "ok",
    existing: "existing",
    rate_limited: "rate_limited",
    unreadable_body: "invalid",
    invalid_email: "invalid",
    invalid_username: "invalid",
    username_not_found: "bad_username",
    sleeper_down: "sleeper_down",
    offline: "server_error",
    create_failed: "server_error",
  };
  for (const [branch, outcome] of Object.entries(expected)) {
    check(`${branch} -> ${outcome}`, outcomeForBranch(branch as SignupBranch) === outcome);
  }
  check(
    "every outcome is reachable from some branch",
    FUNNEL_OUTCOMES.every((o) => Object.values(expected).includes(o)),
  );

  console.log("\n── client event parsing (salvage per field) ──");
  check("unknown event rejected", parseClientFunnelEvent({ event: "x" }) === null);
  check(
    "signup_result is server-only",
    parseClientFunnelEvent({ event: "signup_result", outcome: "ok" }) === null,
  );
  check("non-object rejected", parseClientFunnelEvent("landing_view") === null);
  const bad = parseClientFunnelEvent({
    event: "landing_view",
    visit_id: "../../etc",
    source: { utm_source: "Reddit", utm_medium: "<script>" },
  });
  check("bad visit id dropped, event kept", bad?.event === "landing_view" && bad.visit_id === null);
  check(
    "good source field kept, bad one dropped",
    bad?.utm_source === "reddit" && bad.utm_medium === null,
  );
  const good = parseClientFunnelEvent({ event: "signup_submit", visit_id: "abcdef1234567890" });
  check("valid visit id kept", good?.visit_id === "abcdef1234567890");
  console.log("\n── automation is never a visit (2026-12-11) ──");
  const phone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.0]";
  check("a person on the Facebook app is a visit", parseClientFunnelEvent({ event: "landing_view", visit_id: "abcdef1234567890" }, phone) !== null);
  check("navigator.webdriver beacon is dropped", parseClientFunnelEvent({ event: "landing_view", automated: true }, phone) === null);
  check("automated:false keeps the event", parseClientFunnelEvent({ event: "signup_form_start", automated: false }, phone) !== null);
  check("a truthy non-boolean is not trusted as a flag", !isAutomatedVisit({ automated: "yes", userAgent: phone }));
  for (const ua of [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "meta-externalagent/1.1",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  ]) {
    check(`dropped: ${ua.slice(0, 40)}`, parseClientFunnelEvent({ event: "landing_view" }, ua) === null);
  }
  check("no user agent at all is still counted", parseClientFunnelEvent({ event: "landing_view" }, null) !== null);
  check(
    "the homepage beacon sends the webdriver flag",
    /automated:\s*navigator\.webdriver === true/.test(readFileSync("src/components/landing/brief-signup-form.tsx", "utf8")),
  );
  check(
    "the route passes the user agent",
    /parseClientFunnelEvent\(json, req\.headers\.get\("user-agent"\)\)/.test(readFileSync("src/app/api/funnel/route.ts", "utf8")),
  );

  check(
    "row carries no email, ip, or username field",
    Object.keys(buildFunnelRow({ event: "landing_view" })).every(
      (k) => !/email|ip|username/i.test(k),
    ),
  );

  console.log("\n── write failure never fails a signup ──");
  const origErr = console.error;
  console.error = () => {};
  let threw = false;
  try {
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => {
      throw new Error("no service role key");
    });
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => ({
      from: () => ({ insert: () => Promise.reject(new Error("network down")) }),
    }));
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => ({
      from: () => ({
        insert: async () => ({ error: { message: 'relation "funnel_events" does not exist' } }),
      }),
    }));
  } catch {
    threw = true;
  }
  console.error = origErr;
  check("recordFunnelEvent swallows throw, reject, and DB error", !threw);

  console.log("\n── missing funnel_events table (migration 0020 not applied) stays silent ──");
  {
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void logged.push(a);
    let t = false;
    const dbErr = (error: { message: string; code?: string }) => () => ({
      from: () => ({ insert: async () => ({ error }) }),
    });
    try {
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "x", code: "42P01" }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "x", code: "PGRST205" }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "Could not find the table 'public.funnel_events' in the schema cache" }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: 'relation "funnel_events" does not exist' }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => ({
        from: () => ({ insert: () => Promise.reject({ code: "42P01", message: "undefined table" }) }),
      }));
    } catch {
      t = true;
    }
    const quiet = logged.length;
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "permission denied", code: "42501" }));
    console.error = orig;
    check("missing-table errors (42P01, PGRST205, message forms, thrown) neither throw nor console.error", !t && quiet === 0, `logged ${quiet}`);
    check("a different DB error is still logged", logged.length === 1);
    check("isMissingTableError rejects unrelated errors", !isMissingTableError({ code: "23505", message: "duplicate key" }) && !isMissingTableError(null) && !isMissingTableError("x"));
    const admin = readFileSync("src/app/admin/growth/page.tsx", "utf8");
    check("/admin/growth treats a missing table as a plain note, not an error box", /isMissingTableError\(error\)/.test(admin) && /error && !tableMissing/.test(admin));
    check("/admin/growth never console.errors on the events query", !/console\.error\([^)]*funnel_events/.test(admin) && !/if \(error\) console/.test(admin));
  }

  const route = readFileSync("src/app/api/brief-signup/route.ts", "utf8");
  check("brief-signup writes results after the response", /after\(write\)/.test(route));
  check(
    "brief-signup has no un-wrapped Response.json return",
    !/^\s*return Response\.json/m.test(route),
  );
  const funnelRoute = readFileSync("src/app/api/funnel/route.ts", "utf8");
  check("/api/funnel always answers 204", !/status: (4|5)\d\d/.test(funnelRoute));

  console.log("\n── summary ──");
  const ev = (
    t: string,
    event: "landing_view" | "signup_form_start" | "signup_submit" | "signup_result",
    visit_id: string | null,
    utm_source: string | null,
    referrer_host: string | null,
    outcome: "ok" | "bad_username" | null = null,
  ) => ({ created_at: `2026-11-29T${t}Z`, event, outcome, visit_id, utm_source, referrer_host });
  const rows = summarizeFunnel(
    [
      ev("10:00:00", "landing_view", "v1", "reddit", null),
      ev("10:01:00", "landing_view", "v1", "reddit", null),
      ev("10:02:00", "landing_view", "v2", null, "google.com"),
      ev("10:03:00", "signup_form_start", "v1", "reddit", null),
      ev("10:04:00", "signup_submit", "v1", "reddit", null),
      ev("10:04:05", "signup_result", "v1", "reddit", null, "ok"),
      ev("10:05:00", "signup_result", null, null, null, "bad_username"),
    ],
    [{ created_at: "2026-11-29T10:04:05Z", utm_source: "reddit" }],
  );
  const reddit = rows.find((r) => r.channel === "reddit");
  check("repeat views by one visit count once", reddit?.visits === 1);
  check(
    "reddit funnel row",
    reddit?.form_starts === 1 &&
      reddit.submits === 1 &&
      reddit.results.ok === 1 &&
      reddit.accounts === 1,
  );
  check(
    "referrer host is the channel when no utm",
    rows.some((r) => r.channel === "google.com" && r.visits === 1),
  );
  check(
    "no source is direct",
    rows.find((r) => r.channel === "direct")?.results.bad_username === 1,
  );

  console.log("\n── submit to account counts real accounts only (#535) ──");
  {
    const { submitToAccount } = await import("../src/lib/growth/funnel");
    const { buildWeeklyFunnel, renderFunnelMarkdown, isInternalAccount } = await import("../src/lib/growth/weekly-funnel");
    const { buildDailyFunnel, renderDailyMarkdown } = await import("../src/lib/growth/daily-funnel");
    // Week of 2026-11-30 (Central). One real homepage signup and six team or test
    // ones (journey tests, reviewer plus-address logins): 7 ok results, 1 real account.
    const at = (d: string, h: string) => `${d}T${h}:00.000Z`;
    const users = [
      { id: "r1", email: "fan@gmail.com", created_at: at("2026-12-02", "18:00"), signup_source: "landing_brief", has_sleeper: true },
      { id: "i1", email: "dg-reviewer-1@example.com", created_at: at("2026-12-02", "18:10"), signup_source: "landing_brief", has_sleeper: true },
      { id: "i2", email: "isaiah+qa1@gmail.com", created_at: at("2026-12-02", "18:20"), signup_source: "landing_brief", has_sleeper: true },
      { id: "i3", email: "isaiah+e2e2@gmail.com", created_at: at("2026-12-02", "18:30"), signup_source: "landing_brief", has_sleeper: true },
      { id: "i4", email: "journey-1@test.dynastygeneral.app.test", created_at: at("2026-12-02", "18:40"), signup_source: "landing_brief", has_sleeper: true },
      { id: "i5", email: "dg-agent-5@resend.dev", created_at: at("2026-12-02", "18:50"), signup_source: "landing_brief", has_sleeper: true },
      { id: "i6", email: "dgtest6@example.org", created_at: at("2026-12-02", "19:00"), signup_source: "landing_brief", has_sleeper: true },
      // A real account that did not come through the form is not a form conversion.
      { id: "r2", email: "other@gmail.com", created_at: at("2026-12-02", "20:00"), signup_source: null, has_sleeper: true },
    ];
    const ids = ["r1", "i1", "i2", "i3", "i4", "i5", "i6"];
    const events = ids.flatMap((v, k) => [
      { created_at: at("2026-12-02", `17:${10 + k}`), event: "landing_view" as const, outcome: null, visit_id: v },
      { created_at: at("2026-12-02", `17:${20 + k}`), event: "signup_form_start" as const, outcome: null, visit_id: v },
      { created_at: at("2026-12-02", `17:${30 + k}`), event: "signup_submit" as const, outcome: null, visit_id: v },
      { created_at: at("2026-12-02", `17:${40 + k}`), event: "signup_result" as const, outcome: "ok", visit_id: v },
    ]);
    // One real visitor who submitted and failed (bad username): a real submit with no account.
    events.push(
      { created_at: at("2026-12-02", "21:00"), event: "signup_submit", outcome: null, visit_id: "r3" },
      { created_at: at("2026-12-02", "21:01"), event: "signup_result", outcome: "bad_username", visit_id: "r3" },
    );
    const excluded = new Set(["isaiah@gmail.com"]);
    check("fixture: the six team or test emails are internal, the two fans are not", users.filter((u) => isInternalAccount(u.email, excluded)).length === 6);

    const sta = submitToAccount({ submits: 8, users, inWindow: () => true, isInternal: (e) => isInternalAccount(e, excluded) });
    check("submitToAccount: 1 real account of 2 real submits, 6 excluded", sta.accounts === 1 && sta.submits === 2 && sta.internal_excluded === 6, JSON.stringify(sta));
    check("submitToAccount never reads more accounts than submits", submitToAccount({ submits: 0, users, inWindow: () => true, isInternal: () => false }).submits === 7);

    const nowMs = Date.parse("2026-12-08T15:00:00.000Z");
    const weekly = buildWeeklyFunnel({
      nowMs, weeks: 3, excluded, users, events, coach: [], sends: [], subscriptions: [],
      activeUsersByDay: new Map(), previewByDay: new Map(), resend: null, billingLive: true, cleanSinceMs: 0,
    });
    const wk = weekly.weeks.find((w) => w.week === "2026-11-30")!;
    check("weekly 2026-11-30: raw ok results still 7", wk.visits?.signup_ok === 7, `${wk.visits?.signup_ok}`);
    check("weekly 2026-11-30: submit to account reads 1 real account of 2 submits", wk.visits?.submit_to_account.accounts === 1 && wk.visits?.submit_to_account.submits === 2, JSON.stringify(wk.visits?.submit_to_account));
    check("weekly 2026-11-30: numerator matches the accounts row", wk.visits?.submit_to_account.accounts === wk.signups.from_homepage);
    const wmd = renderFunnelMarkdown(weekly);
    check("weekly report prints 50% and names the 6 excluded", wmd.includes("submit to account 50% (1 real accounts from 2 submits; 6 team or test signups excluded)"), wmd.match(/submit to account[^.]*/)?.[0]);
    check("weekly report no longer prints the inflated 88%", !wmd.includes("submit to account 88%"));

    const daily = buildDailyFunnel({
      nowMs: Date.parse("2026-12-03T15:00:00.000Z"), days: 3, excluded, users, events, coach: [], sends: [],
      activeUsersByDay: null, resend: null, tracking: null, paid: null, checkouts: null, offerOpen: true, cleanSinceMs: 0,
    });
    const d2 = daily.days.find((d) => d.day === "2026-12-02")!;
    check("daily Dec 2: 1 real form account of 2 submits, 6 excluded", d2.form_accounts?.accounts === 1 && d2.form_accounts?.submits === 2 && d2.form_accounts?.internal_excluded === 6, JSON.stringify(d2.form_accounts));
    const dmd = renderDailyMarkdown(daily);
    check("daily report prints the real rate", dmd.includes("submit to account 50% (1 real of 2, 6 team or test signups excluded)"), dmd.match(/submit to account[^.]*/)?.[0]);
    check("reports leak no email and no em dash", !/@/.test(wmd + dmd) && !(wmd + dmd).includes("\u2014"));
  }

  console.log("\n── league scout steps (#778) ──");
  {
    const t = tallyFunnel([
      { event: "landing_view", outcome: null, visit_id: "v1" },
      { event: "scout_submit", outcome: null, visit_id: "v1" },
      { event: "scout_submit", outcome: null, visit_id: "v1" },
      { event: "scout_result_view", outcome: null, visit_id: "v1" },
      { event: "scout_submit", outcome: null, visit_id: "v2" },
    ]);
    check("tally: scouted counts distinct visits (2), result views (1)", t.scouted === 2 && t.scout_results === 1 && t.submits === 0, JSON.stringify(t));
    check("scout_submit is a client event", parseClientFunnelEvent({ event: "scout_submit", visit_id: "abcdefgh1234" })?.event === "scout_submit");
    check("scout_result_view is a client event", parseClientFunnelEvent({ event: "scout_result_view", visit_id: "abcdefgh1234" })?.event === "scout_result_view");
    const row = parseClientFunnelEvent({ event: "scout_submit", visit_id: "abcdefgh1234", username: "izzydabomb", source: { utm_campaign: "scout-test-1" } });
    check("no username on the row", row != null && !JSON.stringify(row).includes("izzydabomb") && row.utm_campaign === "scout-test-1", JSON.stringify(row));

    const day = (iso: string) => iso.slice(0, 10);
    const ev = (d: string, event: string, utm_campaign = "scout-test-1") => ({ created_at: `${d}T18:00:00.000Z`, event, utm_campaign });
    check("silent check waits until the event has ever been seen", scoutSilentDays([ev("2026-12-15", "signup_form_start")], day).length === 0);
    const silent = scoutSilentDays(
      [
        ev("2026-12-17", "scout_submit"),
        ev("2026-12-18", "signup_form_start"),
        ev("2026-12-18", "scout_submit"),
        ev("2026-12-19", "signup_form_start"),
        ev("2026-12-19", "signup_form_start", "dg_search_t1"),
        ev("2026-12-20", "signup_form_start", "dg_search_t1"),
      ],
      day,
    );
    check("silent: only the scout-campaign day with starts and no scout_submit", silent.join(",") === "2026-12-19", silent.join(","));
    const daily = readFileSync("src/app/api/ops/funnel/daily/route.ts", "utf8");
    check("daily route logs [funnel:scout-silent]", daily.includes('"[funnel:scout-silent]"') && daily.includes("scoutSilentDays("));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
