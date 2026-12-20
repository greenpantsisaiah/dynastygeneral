/**
 * FantasyCalc monthly-active-user line (#583). FantasyCalc's values are free
 * only under 1,000 monthly active users; the daily report prints the count
 * and logs `[fantasycalc:mau]` from 500, once a day. Internal accounts never
 * count; the line carries counts only.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/fantasycalc-mau.test.ts
 */
import { readFileSync } from "node:fs";
import {
  alertMau,
  countMau,
  FANTASYCALC_MAU_ALERT_AT,
  FANTASYCALC_MAU_LIMIT,
  mauLine,
} from "../src/lib/growth/fantasycalc-mau";
import { dayWindows } from "../src/lib/growth/daily-funnel";

let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? `\n       ${detail}` : ""}`);
  }
}

const NOW = Date.UTC(2027, 1, 20, 14);
const days = dayWindows(NOW, 29).map((w) => w.label);
const ids = (n: number, p = "u") => Array.from({ length: n }, (_, i) => `${p}${i}`);
const spread = (all: string[]) => {
  // Each account active on a few days: distinct accounts must count once.
  const m = new Map<string, string[]>();
  all.forEach((id, i) => {
    for (const d of [days[i % days.length], days[(i + 7) % days.length]]) m.set(d, [...(m.get(d) ?? []), id]);
  });
  return m;
};

console.log("\n1. Threshold");
check("limit is 1,000, alarm at 500", FANTASYCALC_MAU_LIMIT === 1000 && FANTASYCALC_MAU_ALERT_AT === 500);
check("30 Central days in the window", days.length === 30, String(days.length));
const r499 = ids(499);
const m499 = countMau({ activeByDay: spread(r499), days, realIds: new Set(r499) });
const logs: string[] = [];
const log = (t: string, msg: string) => logs.push(`${t} ${msg}`);
check("499 counts 499 (each account once)", m499.count === 499, String(m499.count));
check("499 does not log", !alertMau(m499, NOW, log) && logs.length === 0);
const r500 = ids(500);
const m500 = countMau({ activeByDay: spread(r500), days, realIds: new Set(r500) });
check("500 logs [fantasycalc:mau]", alertMau(m500, NOW, log) && logs[0]?.startsWith("[fantasycalc:mau]"), logs.join(" | "));
check("once per day, not per request", !alertMau(m500, NOW + 3_600_000, log) && logs.length === 1);
check("next day logs again", alertMau(m500, NOW + 86_400_000, log));
check("the alarm line names the next step", /Past the 500 alarm: start the move off FantasyCalc/.test(mauLine(m500)), mauLine(m500));

console.log("\n2. Internal accounts never count");
const real = ids(10);
const team = ids(600, "team");
const mixed = countMau({ activeByDay: spread([...real, ...team]), days, realIds: new Set(real) });
check("600 team accounts add nothing", mixed.count === 10 && !mixed.alert, String(mixed.count));
check("line reads N of 1,000", mauLine(mixed).includes("10 of 1,000 FantasyCalc limit"), mauLine(mixed));
check("line holds no id", !/team\d|u\d/.test(mauLine(mixed)));

console.log("\n3. Unreadable and partial");
const none = countMau({ activeByDay: null, days, realIds: new Set(real) });
check("unreadable sets print not read, never 0", none.count === null && /not read today/.test(mauLine(none)) && !/\b0 of/.test(mauLine(none)), mauLine(none));
const decDays = dayWindows(Date.UTC(2026, 11, 20, 14), 29).map((w) => w.label);
const dec = countMau({ activeByDay: new Map(), days: decDays, realIds: new Set() });
check("a window before tracking began says since when", /counted since Dec 5 when tracking started/.test(mauLine(dec)), mauLine(dec));
check("a full window prints no since note", !/since/.test(mauLine(mixed)));

console.log("\n4. Wiring");
const route = readFileSync("src/app/api/ops/funnel/daily/route.ts", "utf8");
check("route counts with countMau and alarms with alertMau", route.includes("countMau(") && route.includes("alertMau("));
check("route removes internal accounts", /isInternalAccount\(u\.email, excluded\)/.test(route));
check("report prints the line", readFileSync("src/lib/growth/daily-funnel.ts", "utf8").includes("extra.mau"));

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
