/**
 * Where a visit stops before the signup form (2026-12-12, migration 0023).
 *
 *   npx tsx --tsconfig tsconfig.json evals/funnel-engagement.test.ts
 *
 * December paid traffic: about 1 form start in 140 visits, 0 accounts. The
 * funnel could not tell a two-second bounce from a visitor who read the page
 * and left, so nobody could say whether the fix was the audience or the
 * offer. Locks: the device class (user agent read, never stored), the two new
 * client events, the per-campaign "stayed / phone / in-app / no-email lookup"
 * counts in the daily report, and the rule that a database without migration
 * 0023 never breaks a write or the report.
 */
import { readFileSync } from "node:fs";
import {
  CLIENT_FUNNEL_EVENTS,
  ENGAGED_SECONDS,
  deviceOf,
  isSchemaBehindError,
  parseClientFunnelEvent,
  recordFunnelEvent,
  tallyFunnel,
  type FunnelRow,
} from "../src/lib/growth/funnel";
import { buildDailyFunnel, renderDailyMarkdown, type DailyFunnelInput } from "../src/lib/growth/daily-funnel";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

const IPHONE_FB =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.36.109;FBBV/1;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]";
const IPHONE_IG =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

async function main() {
  console.log("\n── device class ──");
  check("Facebook app on iPhone: phone, in-app", JSON.stringify(deviceOf(IPHONE_FB)) === JSON.stringify({ device: "phone", in_app: true }), deviceOf(IPHONE_FB));
  check("Instagram app on iPhone: phone, in-app", deviceOf(IPHONE_IG).device === "phone" && deviceOf(IPHONE_IG).in_app === true);
  check("Chrome on Android phone: phone, not in-app", deviceOf(ANDROID_CHROME).device === "phone" && deviceOf(ANDROID_CHROME).in_app === false);
  check("Android without Mobile: tablet", deviceOf(ANDROID_TABLET).device === "tablet");
  check("Mac Safari: desktop", deviceOf(MAC_SAFARI).device === "desktop" && deviceOf(MAC_SAFARI).in_app === false);
  check("no user agent: unknown, not desktop", deviceOf(null).device === null && deviceOf("").in_app === null);

  console.log("\n── client events ──");
  check("browser may send landing_engaged and lookup_click", CLIENT_FUNNEL_EVENTS.includes("landing_engaged") && CLIENT_FUNNEL_EVENTS.includes("lookup_click"));
  check("browser still may not send signup_result", !CLIENT_FUNNEL_EVENTS.includes("signup_result"));
  const row = parseClientFunnelEvent(
    { event: "landing_view", visit_id: "abcdefgh1234", source: { utm_campaign: "scout-test-1" } },
    IPHONE_FB,
  );
  check("landing_view row carries device + in_app", row?.device === "phone" && row?.in_app === true && row?.utm_campaign === "scout-test-1", row);
  check("row never stores the user agent", !JSON.stringify(row).includes("FBAN"));
  const eng = parseClientFunnelEvent({ event: "landing_engaged", visit_id: "abcdefgh1234" }, MAC_SAFARI);
  check("landing_engaged accepted", eng?.event === "landing_engaged" && eng.device === "desktop");
  check("automation still dropped on new events", parseClientFunnelEvent({ event: "landing_engaged", visit_id: "abcdefgh1234", automated: true }, MAC_SAFARI) === null);
  check("engaged line is 10 seconds", ENGAGED_SECONDS === 10);

  console.log("\n── tally ──");
  const t = tallyFunnel([
    { event: "landing_view", outcome: null, visit_id: "v1", device: "phone", in_app: true },
    { event: "landing_view", outcome: null, visit_id: "v1", device: "phone", in_app: true },
    { event: "landing_view", outcome: null, visit_id: "v2", device: "desktop", in_app: false },
    { event: "landing_view", outcome: null, visit_id: "v3" },
    { event: "landing_engaged", outcome: null, visit_id: "v2" },
    { event: "landing_engaged", outcome: null, visit_id: "v2" },
    { event: "lookup_click", outcome: null, visit_id: "v2" },
    { event: "signup_form_start", outcome: null, visit_id: "v2" },
  ]);
  check("visits distinct; phone + in-app counted per visit", t.visits === 3 && t.phone === 1 && t.in_app === 1, t);
  check("engaged + lookups counted once per visit", t.engaged === 1 && t.lookups === 1 && t.form_starts === 1, t);

  console.log("\n── database older than this code ──");
  check("missing column is schema-behind", isSchemaBehindError({ code: "PGRST204", message: "Could not find the 'device' column of 'funnel_events' in the schema cache" }));
  check("select of missing column is schema-behind", isSchemaBehindError(new Error("column funnel_events.device does not exist")));
  check("new event name vs old check is schema-behind", isSchemaBehindError({ code: "23514", message: 'new row for relation "funnel_events" violates check constraint "funnel_events_event_check"' }));
  check("a real error is not", !isSchemaBehindError({ code: "08006", message: "connection failure" }));

  const inserted: FunnelRow[] = [];
  const logs: unknown[] = [];
  const origErr = console.error;
  console.error = (...a: unknown[]) => void logs.push(a);
  const oldDb = () => ({
    from: () => ({
      insert: async (r: FunnelRow) => {
        if ("device" in r || "in_app" in r) return { error: { code: "PGRST204", message: "Could not find the 'device' column" } };
        if (r.event === "landing_engaged" || r.event === "lookup_click") return { error: { code: "23514", message: "violates check constraint" } };
        inserted.push(r);
        return { error: null };
      },
    }),
  });
  await recordFunnelEvent(row!, oldDb);
  await recordFunnelEvent(eng!, oldDb);
  console.error = origErr;
  check("old database: landing_view kept without the new columns", inserted.length === 1 && inserted[0].event === "landing_view" && !("device" in inserted[0]), inserted);
  check("old database: new event dropped silently (no incident)", logs.length === 0, logs);

  console.log("\n── daily report ──");
  const D = (hh: string) => `2026-12-04T${hh}:00.000Z`;
  const base: DailyFunnelInput = {
    nowMs: Date.parse("2026-12-05T15:00:00.000Z"),
    days: 3,
    excluded: new Set(),
    users: [],
    events: [],
    coach: [],
    sends: [],
    activeUsersByDay: null,
    resend: null,
    tracking: null,
    paid: null,
    checkouts: null,
    offerOpen: true,
    cleanSinceMs: 0,
  };
  const ev = (hh: string, event: FunnelRow["event"], visit_id: string, extra: { device?: string; in_app?: boolean } = {}) => ({
    created_at: D(hh),
    event,
    outcome: null,
    visit_id,
    utm_campaign: "scout-test-1",
    ...extra,
  });
  const withDetail = buildDailyFunnel({
    ...base,
    events: [
      ev("17:00", "landing_view", "a1", { device: "phone", in_app: true }),
      ev("17:00", "landing_view", "a2", { device: "phone", in_app: false }),
      ev("17:00", "landing_view", "a3", { device: "desktop", in_app: false }),
      ev("17:01", "landing_engaged", "a2"),
      ev("17:01", "landing_engaged", "a3"),
      ev("17:02", "lookup_click", "a3"),
      ev("17:02", "signup_form_start", "a2"),
    ],
  });
  const md = renderDailyMarkdown(withDetail);
  check("detail table header", md.includes("| Campaign | Visits | Stayed 10s or scrolled | On a phone | In an app's browser | Started form | Scouted a league | Saw the email ask | Typed a username with a dynasty league | Tapped sign up | Looked up, no email | Results |"), md);
  check("detail row: 3 visits, 2 stayed, 2 phone, 1 in-app, 1 start, 1 lookup", md.includes("| scout-test-1 | 3 | 2 | 2 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | none |"), md);
  const oldRows = renderDailyMarkdown(
    buildDailyFunnel({ ...base, events: [ev("17:00", "landing_view", "a1"), ev("17:01", "signup_form_start", "a1")] }),
  );
  check("before migration 0023: old table, no column of zeros", oldRows.includes("| Campaign | Visits | Started form | Tapped sign up | Results |") && !oldRows.includes("Stayed"), oldRows);
  check("no em dash", !md.includes("\u2014"));

  // #778: where the scout ad leaks, before the lookup or after the league rendered.
  const scoutMd = renderDailyMarkdown(
    buildDailyFunnel({
      ...base,
      events: [
        ev("17:00", "landing_view", "s1"),
        ev("17:00", "landing_view", "s2"),
        ev("17:00", "landing_view", "s3"),
        ev("17:01", "signup_form_start", "s1"),
        ev("17:01", "signup_form_start", "s2"),
        ev("17:02", "scout_submit", "s1"),
        ev("17:02", "scout_submit", "s2"),
        ev("17:02", "scout_submit", "s2"),
        ev("17:03", "scout_result_view", "s1"),
      ],
    }),
  );
  check("scout row: 3 visits, 2 starts, 2 scouted (one per visit), 1 saw the email ask, written before the dynasty tag", scoutMd.includes("| scout-test-1 | 3 | 0 | 0 | 0 | 2 | 2 | 1 | 0 (1 not tagged) | 0 | 0 | none |"), scoutMd);

  console.log("\n── wiring ──");
  const form = readFileSync("src/components/landing/brief-signup-form.tsx", "utf8");
  check("homepage form fires landing_engaged", /beacon\("landing_engaged"\)/.test(form));
  check("no-email link fires lookup_click", /onClick=\{\(\) => beacon\("lookup_click"\)\}/.test(form));
  check("form imports the client-safe constant, not the server module", form.includes('from "@/lib/growth/funnel-constants"') && !form.includes('from "@/lib/growth/funnel"'));
  const scout = readFileSync("src/components/scout/scout-username-form.tsx", "utf8");
  check("scout ad landing (/my-league) counts through watchLanding", /return watchLanding\(\)/.test(scout));
  check("homepage form counts through watchLanding", /return watchLanding\(\)/.test(form));
  // Facebook / Instagram preload ad pages before a tap (2026-12-15: 105 visits
  // vs Meta's 79 landing page views on scout-test-1). A visit counts only once
  // the page is visible and not prerendering.
  const body = form.slice(form.indexOf("export function watchLanding"), form.indexOf("export function watchEngagement"));
  check("landing_view sent only from watchLanding", (form.match(/beacon\("landing_view"\)/g) ?? []).length === 1 && body.includes('beacon("landing_view")') && !scout.includes('beacon("landing_view")'));
  check("watchLanding waits for a visible, non-prerendered page", body.includes('visibilityState === "visible"') && body.includes("prerendering") && body.includes('"visibilitychange"') && body.includes('"prerenderingchange"'));
  check("a link tap inside the form is not a form start", form.includes("e.target instanceof HTMLInputElement) onFormStart()"));
  check("scout form beacons scout_submit before it navigates", scout.indexOf('beacon("scout_submit")') > 0 && scout.indexOf('beacon("scout_submit")') < scout.indexOf("window.location.assign"));
  const resultPage = readFileSync("src/app/my-league/[username]/page.tsx", "utf8");
  const resultBeacon = readFileSync("src/components/scout/scout-result-beacon.tsx", "utf8");
  check("scouted league page counts the result view only when a league rendered", resultPage.includes("<ScoutResultBeacon dynasty=") && resultPage.indexOf("<ScoutResultBeacon dynasty=") > resultPage.indexOf("!scout ?") && resultBeacon.includes('beacon("scout_result_view", { dynasty })') && resultBeacon.includes("sessionStorage"));
  const mig25 = readFileSync("supabase/migrations/0025_funnel_scout.sql", "utf8");
  check("migration 0025 keeps every event and adds the two scout steps", ["landing_view", "landing_engaged", "lookup_click", "signup_form_start", "signup_submit", "signup_result", "scout_submit", "scout_result_view"].every((e) => mig25.includes(`'${e}'`)));
  const route = readFileSync("src/app/api/funnel/route.ts", "utf8");
  check("route passes the user agent for the device class", route.includes('req.headers.get("user-agent")'));
  const mig = readFileSync("supabase/migrations/0023_funnel_engagement.sql", "utf8");
  check("migration allows the two new events", mig.includes("'landing_engaged'") && mig.includes("'lookup_click'") && mig.includes("add column if not exists device"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
