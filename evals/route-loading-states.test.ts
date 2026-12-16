/**
 * A page that waits on Sleeper before it paints shows something first
 * (issue #758).
 *
 *   npx tsx --tsconfig tsconfig.json evals/route-loading-states.test.ts
 *
 * History. The scout ad's one action is typing a Sleeper username. The page
 * it opens (/my-league/{username}) ran Sleeper, the value pool and the season
 * sim before its first byte: 4.3 s cold on Dec 15, with the old page frozen
 * in Meta's in-app browser and no sign the tap did anything. The class: a
 * server page that awaits Sleeper with no loading.tsx and no Suspense
 * boundary of its own. This walks every page under src/app and fails on any
 * such page that is not covered by a loading.tsx (same folder or a parent)
 * and not listed below with the reason it does not need one. The list only
 * shrinks; a new Sleeper page gets a loading state or a reason.
 *
 * The browser half is the journey scout-ad-lands (scripts/journeys/run.cjs):
 * the scouting line within 1.5 s of the tap, at 390px and desktop, with
 * Facebook's in-app user agent.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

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

const root = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(root, p), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (name === "page.tsx") out.push(rel);
  }
  return out;
}

/**
 * Pages that await Sleeper with no loading.tsx, and why that is fine.
 * `ownSuspense`: the slow part already streams inside the page's own
 * Suspense boundary (checked below).
 */
const ALLOW: Record<string, { reason: string; ownSuspense?: boolean }> = {
  "src/app/leagues/[leagueId]/page.tsx": { reason: "streams its own BuildingPage inside a Suspense boundary", ownSuspense: true },
  "src/app/scout/[username]/page.tsx": { reason: "the verdict (the slow part) streams inside its own Suspense boundary; before it, one Sleeper user read", ownSuspense: true },
  "src/app/admin/evaluate/page.tsx": { reason: "admin-only debug page, no visitor reaches it" },
  "src/app/leagues/page.tsx": { reason: "signed-in league list; a signed-out visitor is redirected before any Sleeper read, and a streamed shell would flash before that redirect" },
  "src/app/leagues/[leagueId]/coach/page.tsx": { reason: "a signed-out visitor is redirected to sign in before any Sleeper read; a streamed shell would flash before that redirect" },
  "src/app/account/page.tsx": { reason: "signed-in settings; redirects signed-out visitors and after checkout, which a streamed shell would break" },
  "src/app/connect/page.tsx": { reason: "renders the form instantly with no username; with one it reads one Sleeper user and their leagues, no value pool or sim" },
  "src/app/leagues/[leagueId]/aar/page.tsx": { reason: "post-draft deep link, not reached from an ad or an email this season" },
  "src/app/leagues/[leagueId]/trade/page.tsx": { reason: "deep link from the league page, not reached from an ad or an email" },
  "src/app/leagues/[leagueId]/pick/page.tsx": { reason: "draft-time deep link, not reached from an ad or an email this season" },
};

const SLEEPER_IMPORT = /from\s+"@\/lib\/sleeper(?:\/[^"]*)?"/;

function coveredByLoading(page: string): string | null {
  let dir = dirname(page);
  while (dir.startsWith("src/app")) {
    const l = join(dir, "loading.tsx");
    if (existsSync(join(root, l))) return l;
    if (dir === "src/app") break;
    dir = dirname(dir);
  }
  return null;
}

console.log("Pages that await Sleeper show something before the data arrives");
const pages = walk("src/app").map((p) => relative(".", p));
const sleeperPages = pages.filter((p) => {
  const src = read(p);
  return SLEEPER_IMPORT.test(src) && /\bawait\b/.test(src);
});
check("found the Sleeper pages", sleeperPages.length >= 5, `${sleeperPages.length} pages`);
for (const p of sleeperPages) {
  const loading = coveredByLoading(p);
  const allow = ALLOW[p];
  if (loading) {
    check(`${p} has a loading state`, true, loading);
  } else if (allow) {
    const okSuspense = !allow.ownSuspense || /<Suspense\b/.test(read(p));
    check(`${p} is listed: ${allow.reason}`, okSuspense, okSuspense ? undefined : "listed as streaming its own Suspense, but has none");
  } else {
    check(`${p} awaits Sleeper with no loading.tsx and no listed reason`, false, "add a loading.tsx or list it in ALLOW with the reason");
  }
}
for (const p of Object.keys(ALLOW)) {
  const stale = !sleeperPages.includes(p) || coveredByLoading(p) != null;
  check(`allow-list entry ${p} is still needed`, !stale, stale ? "remove it: the page is covered or no longer awaits Sleeper" : undefined);
}

console.log("The scout ad's path (#758)");
check("/my-league/{username} has its own loading state", existsSync(join(root, "src/app/my-league/[username]/loading.tsx")));
const loadingView = read("src/components/scout/scout-loading.tsx");
const form = read("src/components/scout/scout-username-form.tsx");
check("loading screen prints scoutingLine with the username from the URL", /scoutingLine\(/.test(loadingView) && /useParams/.test(loadingView));
check("loading screen marks itself busy (journeys wait on aria-busy)", /aria-busy="true"/.test(loadingView));
check("loading screen has the room grid's shape (QB, RB, WR, TE columns)", /BUILD_POSITIONS/.test(loadingView));
check("loading screen does not await the auth read SiteNav does", !/<SiteNav|from "@\/components\/.*site-nav"/.test(loadingView));
check("form button prints the same scoutingLine and stays disabled", /scoutingLine\(going\)/.test(form) && /disabled=\{going != null\}/.test(form));
check("form ignores a second submit", /if \(going\) return;/.test(form));
const scoutPage = read("src/app/my-league/[username]/page.tsx");
check("a slow scout logs [my-league:slow] (opens an incident)", /console\.error\("\[my-league:slow\]"/.test(scoutPage) && /SCOUT_SLOW_MS/.test(scoutPage));
check("/lineup/{league} (the Game Day link) has a loading state", existsSync(join(root, "src/app/lineup/[leagueId]/loading.tsx")));

// The words, rendered: React escapes the username, the line reads naturally.
async function main() {
const { scoutingLine } = await import("../src/lib/landing/league-scout-copy");
const { cleanScoutUsername } = await import("../src/components/scout/scout-loading");
check("scoutingLine reads 'Scouting izzydabomb's leagues'", scoutingLine("izzydabomb") === "Scouting izzydabomb's leagues");
check("no username reads 'Scouting your leagues', never 'your's'", scoutingLine("  ") === "Scouting your leagues");
  check("URL username is decoded, trimmed and loses a leading @", cleanScoutUsername("%40izzy%20") === "izzy");
check("a malformed escape does not throw", cleanScoutUsername("%E0%A4%A") === "%E0%A4%A");
check("a long username is capped at 40 characters", cleanScoutUsername("a".repeat(60)).length === 40);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
}

void main();
