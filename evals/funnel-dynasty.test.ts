/**
 * The scout ad read counts real dynasty players (Isaiah, 2026-12-20: "use it
 * to qualify if they even do dynasty fantasy").
 *
 *   npx tsx --tsconfig tsconfig.json evals/funnel-dynasty.test.ts
 *
 * scout_result_view carries one yes/no (`dynasty`, migration 0026): the
 * scouted username has a dynasty or keeper league. The daily report prints
 * "Typed a username with a dynasty league" per campaign and per ad
 * (utm_content: the team-type ads nine, plan and card, Dec 21 to 27). A
 * database without the column keeps the row and drops only the tag.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildDailyFunnel, dynastyCell, renderDailyMarkdown, type DailyFunnelInput } from "../src/lib/growth/daily-funnel";
import { buildFunnelRow, parseClientFunnelEvent, recordFunnelEvent, tallyFunnel, type FunnelRow } from "../src/lib/growth/funnel";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}

async function main() {
  console.log("funnel-dynasty");
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 [FBAN/FBIOS]";
  const src = { utm_source: "facebook", utm_campaign: "launch-test-2", utm_content: "nine" };

  // --- parse: the tag rides only on scout_result_view, only as a boolean
  const yes = parseClientFunnelEvent({ event: "scout_result_view", visit_id: "visit-0001", source: src, dynasty: true }, ua);
  check("result view keeps dynasty: true", yes?.dynasty === true, yes);
  const no = parseClientFunnelEvent({ event: "scout_result_view", visit_id: "visit-0002", source: src, dynasty: false }, ua);
  check("result view keeps dynasty: false", no?.dynasty === false, no);
  const junk = parseClientFunnelEvent({ event: "scout_result_view", visit_id: "visit-0003", source: src, dynasty: "yes" }, ua);
  check("a non-boolean tag is dropped, the event kept", junk != null && !("dynasty" in junk), junk);
  const other = parseClientFunnelEvent({ event: "landing_view", visit_id: "visit-0004", source: src, dynasty: true }, ua);
  check("other events never carry the tag", other != null && !("dynasty" in other), other);
  check("no username or league field on the row", yes != null && Object.keys(yes).every((k) => !/user|league|name|email/i.test(k)), yes && Object.keys(yes));

  // --- write: a database older than migration 0026 keeps the row, drops the tag
  const inserted: FunnelRow[] = [];
  const old = {
    from: () => ({
      insert: async (row: FunnelRow) => {
        if ("dynasty" in row) return { error: { message: "Could not find the 'dynasty' column of 'funnel_events' in the schema cache", code: "PGRST204" } };
        inserted.push(row);
        return { error: null };
      },
    }),
  };
  const errs: unknown[] = [];
  const origErr = console.error;
  console.error = (...a: unknown[]) => void errs.push(a);
  await recordFunnelEvent(buildFunnelRow({ event: "scout_result_view", visitId: "visit-0005", source: src, userAgent: ua, dynasty: true }), () => old);
  console.error = origErr;
  check("old database: row written without the tag", inserted.length === 1 && !("dynasty" in inserted[0]) && inserted[0].device === "phone", inserted);
  check("old database: nothing logged (no false incident)", errs.length === 0, errs);
  const fresh: FunnelRow[] = [];
  await recordFunnelEvent(buildFunnelRow({ event: "scout_result_view", visitId: "visit-0006", source: src, userAgent: ua, dynasty: false }), () => ({
    from: () => ({ insert: async (row: FunnelRow) => (fresh.push(row), { error: null }) }),
  }));
  check("new database: tag written", fresh.length === 1 && fresh[0].dynasty === false, fresh);

  // --- tally: once per visit, untagged counted apart
  const t = tallyFunnel([
    { event: "scout_result_view", outcome: null, visit_id: "a", dynasty: true },
    { event: "scout_result_view", outcome: null, visit_id: "a", dynasty: true },
    { event: "scout_result_view", outcome: null, visit_id: "b", dynasty: false },
    { event: "scout_result_view", outcome: null, visit_id: "c" },
    { event: "scout_result_view", outcome: null, visit_id: "d", dynasty: true },
  ]);
  check("tally: 4 result visits, 2 dynasty, 1 untagged", t.scout_results === 4 && t.dynasty_results === 2 && t.scout_untagged === 1, t);
  check("cell names untagged rows", dynastyCell(t) === "2 (1 not tagged)" && dynastyCell({ dynasty_results: 3, scout_untagged: 0 }) === "3", dynastyCell(t));

  // --- daily report: per ad
  const now = Date.parse("2026-12-06T02:00:00Z"); // Sat Dec 5, 8 PM CT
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
  const ev = (day: string, hh: string, event: string, visit: string, content: string, dynasty?: boolean) => ({
    created_at: D(day, hh),
    event,
    outcome: null,
    visit_id: visit,
    utm_campaign: "launch-test-2",
    utm_content: content,
    ...(dynasty === undefined ? {} : { dynasty }),
  });
  const adEvents = [
    ev("2026-12-04", "17:00", "landing_view", "n1", "nine"),
    ev("2026-12-04", "17:01", "scout_submit", "n1", "nine"),
    ev("2026-12-04", "17:02", "scout_result_view", "n1", "nine", true),
    ev("2026-12-04", "17:10", "landing_view", "n2", "nine"),
    ev("2026-12-04", "17:11", "scout_submit", "n2", "nine"),
    ev("2026-12-04", "17:12", "scout_result_view", "n2", "nine", false),
    ev("2026-12-04", "18:00", "landing_view", "p1", "plan"),
    ev("2026-12-04", "18:01", "scout_submit", "p1", "plan"),
    ev("2026-12-04", "18:02", "scout_result_view", "p1", "plan", true),
    ev("2026-12-04", "19:00", "landing_view", "c1", "card"),
    ev("2026-12-04", "19:01", "scout_submit", "c1", "card"),
    ev("2026-12-04", "20:00", "landing_view", "x1", "arm-a"),
  ];
  const input: DailyFunnelInput = { ...base, events: [...base.events!, ...adEvents] as DailyFunnelInput["events"] };
  const f = buildDailyFunnel(input);
  const ad = (c: string) => f.ads?.find((a) => a.content === c);
  check("by ad: nine 2 scouted, 2 results, 1 dynasty", ad("nine")?.scouted === 2 && ad("nine")?.scout_results === 2 && ad("nine")?.dynasty_results === 1, ad("nine"));
  check("by ad: plan 1 dynasty", ad("plan")?.dynasty_results === 1, ad("plan"));
  check("by ad: card scouted 1, no result", ad("card")?.scouted === 1 && ad("card")?.scout_results === 0, ad("card"));
  check("by ad: an ad that never reached the scout is not listed", !ad("arm-a"), f.ads);
  const md = renderDailyMarkdown(f);
  check("report prints the by-ad table", md.includes("**League scout by ad") && /\| launch-test-2 \| nine \| 2 \| 2 \| 2 \| 1 \|/.test(md), md.split("\n").filter((l) => l.includes("nine")));
  check("campaign table carries the dynasty column", md.includes("| Typed a username with a dynasty league |") && md.split("\n").some((l) => l.startsWith("| launch-test-2 | 5 |") && l.includes("| 4 | 3 | 2 |")), md.split("\n").filter((l) => l.startsWith("| launch-test-2")));

  // --- wiring: the result page sends the tag from the scouted leagues
  const page = readFileSync(join(__dirname, "..", "src", "app", "my-league", "[username]", "page.tsx"), "utf8");
  check("result page tags dynasty from the league kinds", /ScoutResultBeacon dynasty=\{res\.leagues\.some\(\(l\) => l\.kind === "dynasty" \|\| l\.kind === "keeper"\)\}/.test(page));
  // The column lands in its own PR (a production migration needs Isaiah's yes); until then the tag is dropped on write.
  const migPath = join(__dirname, "..", "supabase", "migrations", "0026_funnel_dynasty.sql");
  let mig: string | null = null;
  try {
    mig = readFileSync(migPath, "utf8");
  } catch {
    mig = null;
  }
  if (mig != null) check("migration adds one nullable boolean", /add column if not exists dynasty boolean;/.test(mig) && !/not null/i.test(mig.replace(/^--.*$/gm, "")));

  console.log(failed ? `\n${failed} failed` : "\nall passed");
  if (failed) process.exit(1);
}
main();
