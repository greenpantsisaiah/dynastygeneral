/**
 * "Who signed up" read (Isaiah 2026-12-18: what did they search, how many
 * dynasty teams do they have, are they bots?).
 *
 *   npx tsx --tsconfig tsconfig.json evals/signup-cohort.test.ts
 *
 * Locks: accounts group by campaign; league and dynasty counts come from
 * the Sleeper read; a failed Sleeper read prints "not read", never 0; the
 * bot check counts accounts with no league; keywords print when the ad
 * link carried utm_term and the report says how to add it when none did;
 * no email or username reaches the markdown; the daily route wires it.
 */
import { readFileSync } from "node:fs";
import { buildSignupCohort, renderCohortMarkdown, type CohortAccount } from "../src/lib/growth/signup-cohort";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const search = { utm_source: "google", utm_campaign: "dg_search_t1" };
const accounts: CohortAccount[] = [
  // Two dynasty players from search; one came back the next Central day and asked Coach.
  { created_at: "2026-12-14T18:00:00Z", signup_utm: { ...search, utm_term: "dynasty trade analyzer" }, leagues: ["dynasty", "dynasty", "redraft"], events: [{ created_at: "2026-12-14T18:01:00Z", event: "home_view" }, { created_at: "2026-12-15T20:00:00Z", event: "coach_turn" }] },
  { created_at: "2026-12-15T02:00:00Z", signup_utm: { ...search, utm_term: "dynasty trade analyzer" }, leagues: ["keeper"], events: [{ created_at: "2026-12-16T13:00:00Z", event: "email_open_click" }] },
  // A redraft-only player and a username with no leagues (the bot check).
  { created_at: "2026-12-16T15:00:00Z", signup_utm: search, leagues: ["redraft", "best_ball"], events: [] },
  { created_at: "2026-12-16T16:00:00Z", signup_utm: search, leagues: [], events: [] },
  // Sleeper failed for this one: not read, never counted as 0 leagues.
  { created_at: "2026-12-17T16:00:00Z", signup_utm: null, leagues: null, events: [] },
];

const c = buildSignupCohort(accounts, 14);
const s = c.groups.find((g) => g.channel === "dg_search_t1")!;
check("grouped by campaign, untagged reads direct", c.groups.length === 2 && s.accounts === 4 && c.groups.some((g) => g.channel === "direct"));
check("has a league: 3 of 4 read", s.leagues_read === 4 && s.with_any_league === 3);
check("leagues each: median 1.5, most 3", s.leagues_median === 1.5 && s.leagues_max === 3, `${s.leagues_median}/${s.leagues_max}`);
check("dynasty or keeper: 2 accounts, median 1.5", s.with_dynasty === 2 && s.dynasty_median === 1.5);
check("opened the app counts home or league views only", s.opened_app === 1);
check("came back a later Central day: 2 (Coach next day, email click next day)", s.came_back === 2);
check("clicked an email 1, asked Coach 1", s.clicked_email === 1 && s.asked_coach === 1);
check("keyword counted", s.terms.length === 1 && s.terms[0].term === "dynasty trade analyzer" && s.terms[0].accounts === 2);

const md = renderCohortMarkdown(c);
check("failed Sleeper read prints not read", /\| direct \| 1 \| n\/a \| Sleeper not read \|/.test(md), md.split("\n").find((l) => l.startsWith("| direct")));
check("bot check names accounts with no league", md.includes("Bot check: 1 of 4 accounts have no Sleeper league"));
check("keyword line prints", md.includes('"dynasty trade analyzer" 2 (dg_search_t1)'));
const noTerms = renderCohortMarkdown(buildSignupCohort(accounts.map((a) => ({ ...a, signup_utm: a.signup_utm ? { ...a.signup_utm, utm_term: undefined } : null })), 14));
check("no keyword: says how to add utm_term", noTerms.includes("utm_term={keyword}"));
check("empty window prints nothing", renderCohortMarkdown(buildSignupCohort([], 14)) === "");
check("no email or @ in the markdown", !/@/.test(md));
check("no em dash", !md.includes("\u2014"));

console.log("\n── wiring ──");
const route = readFileSync("src/app/api/ops/funnel/daily/route.ts", "utf8");
check("daily route loads and renders the cohort", /loadSignupCohort\(/.test(route) && /renderCohortMarkdown\(/.test(route));
const load = readFileSync("src/lib/growth/funnel-load.ts", "utf8");
check("cohort loader drops internal and team accounts", /isInternalAccount\(u\.email, args\.excluded\)/.test(load) && /dg_team/.test(load));
check("league kinds come from the canonical leagueKind", /leagueKind/.test(load));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
