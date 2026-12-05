/**
 * Ad funnel audit (2026-12-05). Three personas walked the live Meta ads to
 * signup, /home, the league page, Coach and the welcome email. This locks the
 * first-visit fixes so the class cannot come back:
 *   1. The homepage headline matches the ads (odds, every league, one page)
 *      and names redraft as well as dynasty; phones get the one-line subhead.
 *   2. /home and league pages show what they are building while they render
 *      (a 14 to 21 second blank wait for multi-league signups).
 *   3. The sign-in page greets a homepage signup as a new account and fills
 *      its email ("Welcome back." to a 1-minute-old account).
 *   4. The /home lineup count says "today" only when the first move locks
 *      today, from the same clock as the email headline (#310 class).
 *   5. No prototype or engine jargon on league-page default views.
 *   6. The scouting reads Ad 3 promises are named for what they are.
 * Browser half: scripts/journeys/run.cjs "site-visit-to-signup" checks the
 * headline and that the button sits inside a 640px phone fold.
 * Run: npm run test:ad-funnel
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BUILD_STEPS, STEP_MS, stepAt } from "../src/components/home/building-page";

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

console.log("\n1. homepage headline matches the ads");
const hero = read("src/components/landing/hero.tsx");
const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(hero)?.[1].replace(/\s+/g, " ").trim() ?? "";
check("h1 says odds", /odds/i.test(h1), h1);
check("h1 says every league", /every league/i.test(h1), h1);
check("hero never limits itself to dynasty leagues", !/every dynasty league/i.test(hero));
check("hero names redraft", /Redraft or dynasty/.test(hero));
check("phone subhead is one line and phone-only", /sm:hidden">\s*Redraft or dynasty\. Type your Sleeper username to see yours\./.test(hero));
check("the retired EXP-M1 flag is gone", !read("src/lib/flags/registry.ts").includes("landing_hero_short_sub"));
check("signup button matches the ads", read("src/components/landing/brief-signup-form.tsx").includes('"Show my odds"'));
check("page metadata matches the hero", /title odds in every league/i.test(read("src/app/page.tsx")));

console.log("\n2. /home and league pages show progress while they render");
check("/home has a loading screen", read("src/app/home/loading.tsx").includes("BuildingPage"));
check("league page has a loading screen", read("src/app/leagues/[leagueId]/loading.tsx").includes("BuildingPage"));
check("steps start at Sleeper", stepAt(0) === 0 && /Sleeper/.test(BUILD_STEPS[0]));
check("steps advance on the clock", stepAt(STEP_MS + 1) === 1);
check("the last step holds, never past the end", stepAt(10 * 60_000) === BUILD_STEPS.length - 1);
check("the sim step cites the C-007 count", BUILD_STEPS.some((s) => s.includes("5,000 seasons")));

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
