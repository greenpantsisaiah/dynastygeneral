/**
 * Daily Anthropic budget cap: what a person sees, and who hears about it.
 *
 *   npx tsx --tsconfig tsconfig.json evals/budget-paused.test.ts
 *
 * 2026-12-15: the $30 daily cap was reached at 10:14 AM CT. Our own browser
 * journeys had asked production Coach a real question on every deployment
 * (about 100 a day). Then: (1) Coach printed the raw code "budget_exceeded"
 * because the route put the code in `error` and the client prints `error`;
 * every other surface said "Try again tomorrow" although the cap resets at
 * 6 PM CT; (2) the owner got one email per warm server ("budget_cap_reached"
 * three times in ten minutes) instead of the team getting one incident.
 *
 * Locks: every LLM route answers a paused budget through budgetPausedBody
 * (a sentence naming the feature and the reopen time, never a code), the
 * cap writes a tagged log line that the incident log records as one
 * incident, and budget.ts never emails the owner.
 */
import { readFileSync } from "node:fs";
import { budgetPausedBody, budgetPausedMessage, budgetReopensAt, budgetReopensLabel } from "../src/lib/budget";
import { incidentFromConsoleArgs } from "../src/lib/ops/incidents";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}

console.log("budget-paused");

// 1. Reopen time: next UTC midnight, printed in Central time.
const alertTime = new Date("2026-12-15T16:14:52.382Z");
check("reopens at the next UTC midnight", budgetReopensAt(alertTime).toISOString() === "2026-12-16T00:00:00.000Z", budgetReopensAt(alertTime));
check("reopen label is 6:00 PM CT in winter", budgetReopensLabel(alertTime) === "6:00 PM CT", budgetReopensLabel(alertTime));
check("reopen label is 7:00 PM CT in summer", budgetReopensLabel(new Date("2026-07-01T15:00:00Z")) === "7:00 PM CT", budgetReopensLabel(new Date("2026-07-01T15:00:00Z")));

// 2. The sentence a person sees.
const msg = budgetPausedMessage("Coach", alertTime);
check("message names the feature and the reopen time", msg === "Coach is paused until 6:00 PM CT. Today's analysis budget is used up.", msg);
check("message has no code, no 'tomorrow', no em dash", !/budget_exceeded|tomorrow|\u2014/i.test(msg), msg);
const body = budgetPausedBody("Coach", alertTime);
check("body error is the readable sentence", body.error === msg, body);
check("body carries the machine code apart", body.code === "budget_exceeded", body);

// 3. Every route that checks the budget answers through budgetPausedBody.
const routes = [
  "src/app/api/coach/[leagueId]/route.ts",
  "src/app/api/briefings/run/[leagueId]/route.ts",
  "src/app/api/decisions/trade/route.ts",
  "src/app/api/decisions/strategy/route.ts",
  "src/app/api/decisions/pick/route.ts",
  "src/app/api/decisions/trade/screenshot/route.ts",
];
for (const r of routes) {
  const src = readFileSync(r, "utf8");
  check(`${r} answers a paused budget with budgetPausedBody`, /checkBudget\(\)/.test(src) && /budgetPausedBody\(/.test(src));
  check(`${r} has no hand-written capacity line`, !/capacity reached|Try again tomorrow|error: "budget_exceeded"/.test(src));
}
const scout = readFileSync("src/app/scout/[username]/page.tsx", "utf8");
check("scout page prints budgetPausedMessage", /budgetPausedMessage\("Scouting"\)/.test(scout));
const feed = readFileSync("src/components/league/briefing-feed.tsx", "utf8");
check("briefing feed shows the server's reason", /body\?\.error/.test(feed));

// 4. Who hears about it: one incident for the team, no owner email.
const budgetSrc = readFileSync("src/lib/budget.ts", "utf8");
check("budget.ts does not email the owner", !/alertOps/.test(budgetSrc));
const tag = budgetSrc.match(/console\.error\(\s*"(\[budget:cap-reached\])"/)?.[1];
check("cap writes a tagged log line", tag === "[budget:cap-reached]", tag);
const inc = incidentFromConsoleArgs([tag ?? "", "Daily Anthropic budget cap reached: $30.05 of $30.00."]);
check("the tagged line becomes an incident for the team", inc?.key === "budget:cap-reached" && inc.source === "logged_error", inc);

console.log(failed ? `\n${failed} failed` : "\nbudget-paused: all checks passed");
if (failed) process.exit(1);
