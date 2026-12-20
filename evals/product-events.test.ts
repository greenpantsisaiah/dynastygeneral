/**
 * Product usage events (issue #365): activation and week-2 return.
 *
 *   npx tsx --tsconfig tsconfig.json evals/product-events.test.ts
 *
 * Locks: the event and source lists match migration 0022's check lists; a
 * row carries no email, username, IP or chat text; a failed insert never
 * throws (so a page render or a Coach reply cannot fail on it) and logs
 * [product-events]; the cohort math (24h activation window, days 8 to 14
 * return, per-source grouping, signed-out rows ignored); the silent check;
 * and that /home, the league page and Coach each write their event.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PRODUCT_EVENTS,
  PRODUCT_SOURCES,
  buildProductEventRow,
  parseEmailSource,
  productEventsSilent,
  purgeProductEvents,
  recordEmailClick,
  recordPageView,
  recordProductEvents,
  signInHref,
  summarizeProductEvents,
  type ProductEventRow,
} from "../src/lib/growth/product-events";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";

async function main() {
  console.log("\n── schema parity ──");
  const sql = read("supabase/migrations/0022_product_events.sql");
  const listIn = (col: string) => {
    const m = sql.match(new RegExp(`${col} in \\(([^)]*)\\)`));
    return m ? [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort() : [];
  };
  check("event list matches the migration", JSON.stringify(listIn("event")) === JSON.stringify([...PRODUCT_EVENTS].sort()), listIn("event").join());
  check("source list matches the migration", JSON.stringify(listIn("source")) === JSON.stringify([...PRODUCT_SOURCES].sort()), listIn("source").join());
  check("RLS on, no policies", /enable row level security/.test(sql) && !/create policy/i.test(sql));

  console.log("\n── row builder ──");
  const row = buildProductEventRow({ event: "league_view", userId: U1, leagueId: "1392780792911888384", source: "email_brief" });
  check("row keys are only the stored columns", JSON.stringify(Object.keys(row).sort()) === JSON.stringify(["anon_id", "event", "league_id", "source", "user_id"]));
  check("no email / username / ip / text field", !Object.keys(row).some((k) => /email|user_?name|ip|text|content|message/i.test(k)));
  const bad = buildProductEventRow({ event: "home_view", userId: "izzydabomb", leagueId: "x y;drop", source: "nope" as never });
  check("a bad user id, league id or source is dropped, the event kept", bad.user_id === null && bad.league_id === null && bad.source === null && bad.event === "home_view");
  check("email sources parse; anything else is not an email", parseEmailSource("email_game_day") === "email_game_day" && parseEmailSource(["email_brief"]) === "email_brief" && parseEmailSource("direct") === null && parseEmailSource(undefined) === null);

  console.log("\n── writes never fail the caller ──");
  const origErr = console.error;
  const logged: string[] = [];
  console.error = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  try {
    let threw = false;
    try {
      await recordProductEvents([row], () => {
        throw new Error("supabase down");
      });
    } catch {
      threw = true;
    }
    check("a throwing client does not throw", !threw);
    check("it logs [product-events] with the message", logged.some((l) => l.startsWith("[product-events]") && l.includes("supabase down")));
    logged.length = 0;
    await recordProductEvents([row], () => ({ from: () => ({ insert: async () => ({ error: { message: "insert failed" } }) }) }));
    check("an insert error logs [product-events]", logged.some((l) => l.includes("[product-events]") && l.includes("insert failed")));
    logged.length = 0;
    await recordProductEvents([row], () => ({ from: () => ({ insert: async () => ({ error: { message: "x", code: "PGRST205" } }) }) }));
    check("a missing table (0022 not applied) is silent", logged.length === 0, logged.join(" | "));
    let threwSync = false;
    try {
      recordPageView({ event: "home_view", userId: U1, getClient: () => Promise.reject(new Error("boom")) });
      await new Promise((r) => setTimeout(r, 10));
    } catch {
      threwSync = true;
    }
    check("recordPageView with a rejecting client never throws", !threwSync);
  } finally {
    console.error = origErr;
  }

  console.log("\n── what a page view writes ──");
  const captured: ProductEventRow[][] = [];
  const cap = () => ({ from: () => ({ insert: async (r: ProductEventRow[]) => (captured.push(r), { error: null }) }) });
  recordPageView({ event: "league_view", userId: U1, leagueId: "L123", src: "email_brief", getClient: cap });
  recordPageView({ event: "home_view", userId: U1, getClient: cap });
  recordPageView({ event: "home_view", userId: null, getClient: cap });
  recordPageView({ event: "home_view", userId: U1, enabled: false, getClient: cap });
  await new Promise((r) => setTimeout(r, 10));
  const flat = captured.flat();
  check("an email link writes the view plus email_open_click", captured[0]?.length === 2 && captured[0][0].event === "league_view" && captured[0][1].event === "email_open_click" && captured[0][1].source === "email_brief" && captured[0][1].league_id === "L123");
  check("a plain visit writes one direct view", captured[1]?.length === 1 && captured[1][0].source === "direct");
  check("signed out and flag off write nothing", captured.length === 2 && flat.length === 3);
  const clicks: ProductEventRow[][] = [];
  const capC = () => ({ from: () => ({ insert: async (r: ProductEventRow[]) => (clicks.push(r), { error: null }) }) });
  recordEmailClick({ userId: U1, leagueId: "L9", src: "email_game_day", getClient: capC });
  recordEmailClick({ userId: U1, leagueId: "L9", getClient: capC });
  recordEmailClick({ userId: U1, leagueId: "L9", src: "nope", getClient: capC });
  recordEmailClick({ userId: null, src: "email_game_day", getClient: capC });
  let clickThrew = false;
  try { recordEmailClick({ userId: U1, src: "email_brief", getClient: () => Promise.reject(new Error("boom")) }); } catch { clickThrew = true; }
  await new Promise((r) => setTimeout(r, 10));
  check("a lineup or Coach landing from an email writes only email_open_click", clicks.length === 1 && clicks[0].length === 1 && clicks[0][0].event === "email_open_click" && clicks[0][0].source === "email_game_day" && clicks[0][0].league_id === "L9");
  check("recordEmailClick with a rejecting client never throws", !clickThrew);

  console.log("\n── cohort math ──");
  const signup = Date.parse("2026-12-01T18:00:00Z"); // a Tuesday, Central
  const at = (h: number) => new Date(signup + h * 3_600_000).toISOString();
  const accounts = [
    { id: U1, created_at: new Date(signup).toISOString(), utm_source: "meta" },
    { id: U2, created_at: new Date(signup).toISOString(), utm_source: "meta" },
    { id: U3, created_at: new Date(signup).toISOString(), referrer_host: "reddit.com" },
  ];
  const events = [
    { created_at: at(2), user_id: U1, event: "home_view", source: "direct" },
    { created_at: at(3), user_id: U1, event: "email_open_click", source: "email_welcome" },
    { created_at: at(8 * 24), user_id: U1, event: "coach_turn", source: "direct" }, // day 9: returned
    { created_at: at(25), user_id: U2, event: "league_view", source: "direct" }, // 25h: not activated
    { created_at: at(14 * 24 + 1), user_id: U2, event: "home_view", source: "direct" }, // day 15: too late
    { created_at: at(6 * 24 + 23), user_id: U3, event: "home_view", source: "direct" }, // day 7: too early
    { created_at: at(1), user_id: null, event: "home_view", source: "direct" }, // signed out: ignored
  ];
  const now = signup + 20 * 86_400_000;
  const s = summarizeProductEvents(events, accounts, now);
  const all = s.weeks[0];
  check("one signup week", s.weeks.length === 1 && all.accounts === 3, JSON.stringify(s.weeks));
  check("activation is a view within 24h (1 of 3)", all.activated === 1);
  check("week-2 return is days 8 to 14 only (1 of 3)", all.week2_returned === 1);
  check("brief link counts a brief or welcome click", all.opened_brief === 1 && all.email_click_users === 1);
  check("coach users counted", all.coach_users === 1);
  check("a 20-day-old cohort is closed", all.week2_open === false);
  const meta = s.bySource.find((r) => r.source === "meta");
  const reddit = s.bySource.find((r) => r.source === "reddit.com");
  check("per source: meta 2 accounts, 1 activated, 1 returned", meta?.accounts === 2 && meta.activated === 1 && meta.week2_returned === 1);
  check("per source: referrer host when no utm", reddit?.accounts === 1 && reddit.activated === 0);
  check("a fresh cohort is open", summarizeProductEvents(events, accounts, signup + 3 * 86_400_000).weeks[0].week2_open === true);
  check("an account outside the list is ignored", summarizeProductEvents([{ created_at: at(1), user_id: "x", event: "home_view", source: null }], [], now).weeks.length === 0);

  console.log("\n── detection and retention ──");
  check("silent: active accounts, zero rows", productEventsSilent({ eventsLastDay: 0, activeLastDay: 3 }) === true);
  check("not silent when rows exist, nobody active, or the table is missing", !productEventsSilent({ eventsLastDay: 4, activeLastDay: 3 }) && !productEventsSilent({ eventsLastDay: 0, activeLastDay: 0 }) && !productEventsSilent({ eventsLastDay: null, activeLastDay: 3 }));
  let cutoff = "";
  await purgeProductEvents({ from: () => ({ delete: () => ({ lt: async (_c: string, v: string) => ((cutoff = v), { error: null }) }) }) }, Date.parse("2026-12-07T00:00:00Z"));
  check("purge deletes rows older than 400 days", cutoff.startsWith("2025-11-02"), cutoff);

  console.log("\n── wiring ──");
  const home = read("src/app/home/page.tsx");
  const league = read("src/app/leagues/[leagueId]/page.tsx");
  const coach = read("src/app/api/coach/[leagueId]/route.ts");
  const daily = read("src/app/api/ops/funnel/daily/route.ts");
  check("/home writes home_view", /recordPageView\(\{ event: "home_view"/.test(home));
  check("league page writes league_view with the league id", /recordPageView\(\{ event: "league_view", userId: authUser\.id, leagueId/.test(league));
  check("Coach writes coach_turn after the reply", /event: "coach_turn"/.test(coach) && coach.indexOf('event: "coach_turn"') < coach.lastIndexOf("return NextResponse.json({\n    reply"));
  check("Coach does not await the write", /void recordProductEvents\(/.test(coach));
  const lineup = read("src/app/lineup/[leagueId]/page.tsx");
  const coachPage = read("src/app/leagues/[leagueId]/coach/page.tsx");
  check("Game Day lineup page counts an email click", /recordEmailClick\(\{ userId: viewer\.id, leagueId, src/.test(lineup));
  check("Coach page counts an email click and keeps src through sign-in", /recordEmailClick\(\{ userId: authUser\.id, leagueId, src/.test(coachPage) && /signInHref\(next, src\)/.test(coachPage));

  // A signed-out email click keeps its source through sign-in (design-qa
  // round 2 on #493): the login next must carry src, or the page records a
  // view but no email_open_click for exactly the readers who had to sign in.
  const homeNext = decodeURIComponent(signInHref("/home?item=trade:abc", "email_brief").replace("/login?next=", ""));
  check("signed-out /home?item=x&src=email_brief: login next keeps src", homeNext === "/home?item=trade:abc&src=email_brief", homeNext);
  check("signInHref adds ? when the path has no query", decodeURIComponent(signInHref("/home", "email_game_day")) === "/login?next=/home?src=email_game_day");
  check("signInHref drops a source that is not an email", signInHref("/home", "evil<script>") === "/login?next=%2Fhome");
  check("signInHref does not double-tag", decodeURIComponent(signInHref("/home?src=email_brief", "email_brief")) === "/login?next=/home?src=email_brief");
  check("/home builds its sign-in link with signInHref and src", /const loginHref = signInHref\([^;]*, src\)/.test(home));
  const leaguePage = league;
  check("league page sign-in links keep src", !/\/login\?next=/.test(leaguePage) && (leaguePage.match(/signInHref\(/g) ?? []).length >= 2);
  for (const [f, body] of [["home", home], ["league", leaguePage], ["coach", coachPage], ["lineup", lineup]] as const) {
    check(`${f} page has no raw /login?next= link`, !/\/login\?next=/.test(body));
  }
  const tagged = ["src/lib/email/weekly-brief.ts", "src/lib/email/game-day/email.ts", "src/lib/email/welcome-brief.ts"].map((f) => [f, read(f)] as const);
  for (const [f, body] of tagged) check(`${f} tags its links (tagEmailLinks)`, /tagEmailLinks\(/.test(body));
  check("the daily report runs the silent check and the purge", /\[product-events:silent\]/.test(daily) && /purgeProductEvents\(/.test(daily));
  check("always on: the flag was promoted (#266), so no write is gated on it", !/product_events: \{/.test(read("src/lib/flags/registry.ts")) && !/flagOn\("product_events"/.test(daily));
  check("admin page shows the cohorts", /summarizeProductEvents\(/.test(read("src/app/admin/growth/page.tsx")));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
