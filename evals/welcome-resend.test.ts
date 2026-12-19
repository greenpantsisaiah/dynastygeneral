/**
 * The welcome resend (src/lib/email/welcome-resend.ts): who is in the cohort,
 * who already has the version, and how engagement is counted. Isaiah
 * 2026-12-18: send the characterize-first welcome to the search-ad signups and
 * report how they engage. The send itself is gated in the route (version
 * cleared its Hold, cohort == expect); this locks the pure parts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { engagementRow, hasVersion, resendCohort, resendKind } from "../src/lib/email/welcome-resend";
import { WELCOME_KIND } from "../src/lib/email/welcome-send";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

const now = Date.parse("2026-12-19T12:00:00Z");
const day = 86_400_000;
const u = (id: string, over: Partial<{ email: string; daysAgo: number; source: string; campaign: string | null; team: boolean }> = {}) => ({
  id,
  email: over.email ?? `${id}@gmail.com`,
  created_at: new Date(now - (over.daysAgo ?? 3) * day).toISOString(),
  user_metadata: { signup_source: over.source ?? "landing_brief", signup_utm: over.campaign === null ? undefined : { utm_source: "google", utm_campaign: over.campaign ?? "dg_search_t1" } },
  app_metadata: over.team ? { dg_team: true } : {},
});

console.log("cohort");
const users = [
  u("b", { daysAgo: 2 }),
  u("a", { daysAgo: 9 }),
  u("old", { daysAgo: 20 }),
  u("meta", { campaign: "scout_meta" }),
  u("direct", { campaign: null }),
  u("other-source", { source: "pricing" }),
  u("team", { team: true }),
  u("studio", { email: "minhaj@greenpantsstudio.com" }),
  u("admin", { email: "boss@x.com" }),
  u("agent", { email: "dg-test1@gmail.com" }),
];
const ids = resendCohort(users, { campaign: "dg_search_t1", sinceMs: now - 14 * day, untilMs: now, excluded: new Set(["boss@x.com"]) });
check("only this campaign's landing signups in the window, oldest first", JSON.stringify(ids) === JSON.stringify(["a", "b"]), JSON.stringify(ids));

console.log("already has this version");
const notice = new Date("2026-12-19T03:00:00Z");
const v = "2026-12-19.welcome12";
check("a resend row for the version counts", hasVersion([{ kind: resendKind(v), status: "sent", sent_at: "2026-12-19T05:00:00Z" }], v, notice));
check("a failed resend does not", !hasVersion([{ kind: resendKind(v), status: "failed", sent_at: "2026-12-19T05:00:00Z" }], v, notice));
check("a first welcome sent after the notice counts", hasVersion([{ kind: WELCOME_KIND, status: "sent", sent_at: "2026-12-19T16:00:00Z" }], v, notice));
check("a first welcome sent before the notice does not", !hasVersion([{ kind: WELCOME_KIND, status: "sent", sent_at: "2026-12-15T16:00:00Z" }], v, notice));
check("an older version's resend does not", !hasVersion([{ kind: resendKind("2026-12-18.welcome11"), status: "sent", sent_at: "2026-12-19T05:00:00Z" }], v, notice));

console.log("engagement");
const at = "2026-12-19T15:00:00Z";
const row = engagementRow(
  "dg_search_t1 resend",
  [{ welcomeAt: at }, { welcomeAt: at }, { welcomeAt: null }],
  [
    [
      { event: "home_view", source: null, created_at: "2026-12-18T15:00:00Z" },
      { event: "email_open_click", source: "email_welcome", created_at: "2026-12-19T16:00:00Z" },
      { event: "home_view", source: "email_welcome", created_at: "2026-12-19T16:00:01Z" },
      { event: "coach_turn", source: null, created_at: "2026-12-19T16:05:00Z" },
      { event: "league_view", source: null, created_at: "2026-12-21T16:00:00Z" },
    ],
    [{ event: "email_open_click", source: "email_brief", created_at: "2026-12-20T16:00:00Z" }],
    [{ event: "home_view", source: null, created_at: "2026-12-20T16:00:00Z" }],
  ],
);
check("counts accounts and who got it", row.accounts === 3 && row.got_welcome === 2, JSON.stringify(row));
check("a welcome click counts, a brief click does not", row.clicked_email === 1, JSON.stringify(row));
check("only activity after the welcome counts", row.opened_app === 1 && row.asked_coach === 1, JSON.stringify(row));
check("came back = app activity on two Central days after the welcome", row.came_back === 1, JSON.stringify(row));
check("no welcome, no engagement counted", row.opened_app <= row.got_welcome);

console.log("route gates");
const route = readFileSync(join(process.cwd(), "src/app/api/ops/welcome-resend/route.ts"), "utf8");
const lib = readFileSync(join(process.cwd(), "src/lib/email/welcome-resend.ts"), "utf8");
check("send needs expect", /mode === "send" && \(expect == null/.test(route));
check("send refuses until the version clears its Hold", /guard\.mode !== "broadcast"/.test(lib) && /version_not_cleared/.test(lib));
check("preview goes to the owner only", /to: OWNER_PREVIEW_EMAIL/.test(lib));
check("route is Bearer HEALTH_TOKEN", /HEALTH_TOKEN/.test(route));
check("responses carry no email", !/email:/.test(route));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
