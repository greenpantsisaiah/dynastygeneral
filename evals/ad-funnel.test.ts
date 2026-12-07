/**
 * Ad funnel audit (2026-12-05). Three personas walked the live Meta ads to
 * signup, /home, the league page, Coach and the welcome email. This locks the
 * first-visit fixes so the class cannot come back:
 *   1. The ad landing hero is owned by PR #413 (marketing seat), not here.
 *   2. /home and league pages show what they are building while they render
 *      (a 14 to 21 second blank wait for multi-league signups).
 *   3. The sign-in page greets a homepage signup as a new account and fills
 *      its email ("Welcome back." to a 1-minute-old account).
 *   4. The /home lineup count says "today" only when the first move locks
 *      today, from the same clock as the email headline (#310 class).
 *   5. No prototype or engine jargon on league-page default views.
 *   6. The scouting reads Ad 3 promises are named for what they are.
 * Run: npm run test:ad-funnel
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOME_BUILD_STEPS, LEAGUE_BUILD_STEPS, STEP_MS, stepAt } from "../src/components/home/building-page";
import { existsSync } from "node:fs";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}
const read = (p: string) => readFileSync(p, "utf8");

console.log("\n2. /home and league pages show progress while they render");
check("/home has a loading screen", read("src/app/home/loading.tsx").includes("HOME_BUILD_STEPS"));
const hub = read("src/app/leagues/[leagueId]/page.tsx");
check("league page shows its own building screen", /<Suspense fallback=\{<BuildingPage[^>]*steps=\{LEAGUE_BUILD_STEPS\}/.test(hub));
// design-qa on #412: a segment loading.tsx also wrapped /coach, /pick, /trade and /aar.
// design-qa #412 follow-up: notFound() inside the streamed boundary answered HTTP 200.
const defaultExport = hub.slice(hub.indexOf("export default async function LeagueHubPage"), hub.indexOf("async function LeagueHub("));
check("a bad league id 404s before the building screen streams", /notFound\(\)/.test(defaultExport) && defaultExport.indexOf("notFound()") < defaultExport.indexOf("<Suspense"));
check("/home note matches the measured 14 to 21 seconds", read("src/app/home/loading.tsx").includes("15 to 20"));
check("no league-segment loading.tsx wrapping the league subpages", !existsSync("src/app/leagues/[leagueId]/loading.tsx"));
check("league copy is about one league", !/Several leagues/.test(hub) && /Building your league/.test(hub) && LEAGUE_BUILD_STEPS.every((s) => !/each league|your leagues/.test(s)));
for (const [name, steps] of [["home", HOME_BUILD_STEPS], ["league", LEAGUE_BUILD_STEPS]] as const) {
  check(`${name}: steps start at Sleeper`, stepAt(0, steps.length) === 0 && /Sleeper/.test(steps[0]));
  check(`${name}: steps advance on the clock`, stepAt(STEP_MS + 1, steps.length) === 1);
  check(`${name}: the last step holds, never past the end`, stepAt(10 * 60_000, steps.length) === steps.length - 1);
  // C-007: the simulator declines before week 2 and in the playoffs, so no step claims it runs every load.
  check(`${name}: no always-on simulation claim`, steps.every((s) => !/simulat|5,000|seasons/i.test(s)));
}

console.log("\n2b. posture lens is trade-free once trades close");
{
  const banner = read("src/components/league/posture-banner.tsx");
  const closed = banner.slice(banner.indexOf("export const LENS_CLOSED"), banner.indexOf("export function PostureBanner"));
  const lines = [...closed.matchAll(/: "([^"]+)"/g)].map((m) => m[1]);
  check("every lens has closed-window copy", lines.length === 6, String(lines.length));
  for (const l of lines) {
    const rest = l.replace(/^Trades are closed for the season\. /, "").replace(/until trading reopens|before trading reopens/g, "");
    check(`closed lens names no trade action: ${l.slice(0, 40)}`, l.startsWith("Trades are closed for the season.") && !/\b(trade|sell|buy|offer|target|acquire|convert)\b/i.test(rest.replace(/selling aging starters waits/, "")), l);
  }
  const uses = [...hub.matchAll(/<PostureBanner[^>]*>/g)].map((m) => m[0]);
  check("every league-page posture banner gets the trade window", uses.length > 0 && uses.every((u) => u.includes("tradesOpen={postureTradesOpen}")), uses.join(" | "));
}

console.log("\n3. sign-in page greets a new account");
const login = read("src/app/login/page.tsx");
check("reads the signed signup-email cookie", /readSignupEmail\(/.test(login) && login.includes("SIGNUP_EMAIL_COOKIE"));
check("new accounts are not welcomed back", /signupEmail \? "Your account is ready\." : "Welcome back\."/.test(login));
check("fills the email field", /initialEmail=\{signupEmail/.test(login));
check("form accepts the email", /useState\(initialEmail\)/.test(read("src/components/auth/email-sign-in.tsx")));

console.log("\n4. /home lineup count says today only when it is");
const feed = read("src/components/home/decision-feed.tsx");
check("no hardcoded 'decisions today'", !/decisions"\} today/.test(feed) && !/"decisions"\}\s*today\./.test(feed));
check("uses the desk's countWhen", feed.includes("lineups!.countWhen"));
check("desk derives countWhen from movesWhen", /countWhen: moves\[0\] \? \(movesWhen\(/.test(read("src/lib/email/game-day/panel.ts")));

console.log("\n5. no prototype or engine jargon on default views");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(n) ? [p] : [];
  });
}
for (const f of [...files("src/components/league"), ...files("src/components/home"), "src/app/leagues/[leagueId]/page.tsx", "src/app/home/page.tsx"]) {
  const src = read(f).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  check(`${f}: no "v1 prototype"`, !/v1 prototype/i.test(src));
  check(`${f}: no "archetype fit"`, !/archetype fit/i.test(src));
  check(`${f}: no "data missing" badge`, !/"data missing"/i.test(src));
}

console.log("\n6. Ad 3's scouting reads are named");
const league = read("src/app/leagues/[leagueId]/page.tsx");
check("scout panel has an anchor", league.includes('<details id="scout"'));
check("scout panel says what it is", league.includes("Scout every team: how each one is building"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
