/**
 * Trend alarm (Isaiah, 2026-12-19: "being on the front foot ... being more than a reporter").
 *
 *   npx tsx --tsconfig tsconfig.json evals/trend-alarm.test.ts
 *
 * Locks: two full days running in the wrong direction fires (signups and app opens down, ready
 * issues up); one bad day, a flat day or an uncollected day does not; the issue carries an owner,
 * a deadline, the numbers and the `ready` + `trend-alarm` labels; an open alarm reports recovery;
 * the ready count per day is reconstructed from created/closed times; the engineer queue takes
 * trend-alarm issues first; and the workflow runs the job daily.
 */
import { readFileSync } from "node:fs";
import { alarmIssue, alarmUpdate, readTrend, readyCountByDay, TREND_SPECS, type TrendPoint } from "../src/lib/ops/trend-alarm";

let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`, detail ?? "");
  }
}
const pts = (...v: (number | null)[]): TrendPoint[] => v.map((value, i) => ({ day: `2026-12-${String(14 + i).padStart(2, "0")}`, value }));

console.log("trend-alarm");
console.log("\n1. Two days running fires; anything less does not");
check("signups 5, 3, 1 fires", readTrend("signups", pts(9, 5, 3, 1)).wrongWay);
check("signups 5, 3, 3 does not (flat last day)", !readTrend("signups", pts(5, 3, 3)).wrongWay);
check("signups 5, 6, 1 does not (one bad day)", !readTrend("signups", pts(5, 6, 1)).wrongWay);
check("signups with an uncollected day does not", !readTrend("signups", pts(5, null, 1)).wrongWay);
check("app opens 12, 10, 8 fires", readTrend("app_opens", pts(12, 10, 8)).wrongWay);
check("ready issues 21, 25, 30 fires (up is wrong for a backlog)", readTrend("ready_issues", pts(21, 25, 30)).wrongWay);
check("ready issues 30, 25, 21 does not", !readTrend("ready_issues", pts(30, 25, 21)).wrongWay);
check("fewer than three days does not", !readTrend("signups", pts(3, 1)).wrongWay);

console.log("\n2. The issue is a move: owner, deadline, numbers, labels");
const now = Date.parse("2026-12-20T00:15:00Z");
const issue = alarmIssue(readTrend("ready_issues", pts(17, 20, 23)), now);
check("title names the metric, the direction and both ends", issue.title === "Trend alarm: open issues labelled ready up 2 days running (17 on Dec 14 to 23 on Dec 16)", issue.title);
check("body names the owner seat", issue.body.includes(`**Owner:** ${TREND_SPECS.ready_issues.owner}`), issue.body);
check("deadline is 24 hours out, Central", issue.body.includes("**Deadline:** Sun, Dec 20, 6:15 PM CT"), issue.body);
check("every day's number is in the table", ["| 2026-12-14 | 17 |", "| 2026-12-15 | 20 |", "| 2026-12-16 | 23 |"].every((r) => issue.body.includes(r)), issue.body);
check("labels: ready, priority:1, trend-alarm, alarm:<metric>, a lane", ["ready", "priority:1", "trend-alarm", "alarm:ready_issues", "lane:engine"].every((l) => issue.labels.includes(l)), issue.labels);
check("no em dash in the issue", !/\u2014/.test(issue.title + issue.body));
const s = alarmIssue(readTrend("signups", pts(4, 2, 1)), now);
check("signups alarm: owner is the marketing lead, labelled for surfaces", s.body.includes("marketing-lead") && s.labels.includes("lane:surfaces"), [s.body.slice(0, 120), s.labels]);
check("signups title says down", s.title.startsWith("Trend alarm: real signups a day down 2 days running"), s.title);

console.log("\n3. An open alarm hears about recovery");
check("recovery comment when the last day turns", /^Recovered: real signups a day 3 on/.test(alarmUpdate(readTrend("signups", pts(4, 1, 3))) ?? ""), alarmUpdate(readTrend("signups", pts(4, 1, 3))));
check("still-sliding comment while it keeps going", /^Still sliding/.test(alarmUpdate(readTrend("signups", pts(4, 2, 1))) ?? ""));
check("nothing to say on a flat day", alarmUpdate(readTrend("signups", pts(4, 2, 2))) === null);

console.log("\n4. Ready count per day from created and closed times");
const counts = readyCountByDay(
  [
    { created_at: "2026-12-14T15:00:00Z", closed_at: null },
    { created_at: "2026-12-15T15:00:00Z", closed_at: "2026-12-16T15:00:00Z" },
    { created_at: "2026-12-16T15:00:00Z", closed_at: null },
  ],
  [
    { day: "2026-12-14", endMs: Date.parse("2026-12-15T06:00:00Z") },
    { day: "2026-12-15", endMs: Date.parse("2026-12-16T06:00:00Z") },
    { day: "2026-12-16", endMs: Date.parse("2026-12-17T06:00:00Z") },
  ],
);
check("1, 2, 2 (one created and closed in between)", counts.map((c) => c.value).join(",") === "1,2,2", counts);

console.log("\n5. Wired: the queue takes alarms first, the job runs daily");
const engineer = readFileSync(".claude/agents/engineer.md", "utf8");
check("engineer.md queue names trend-alarm issues ahead of the ready queue", /trend-alarm/.test(engineer.split("**The queue.**")[0] ?? ""));
const wf = readFileSync(".github/workflows/trend-alarm.yml", "utf8");
check("workflow runs on a schedule and runs the job", /schedule:/.test(wf) && /scripts\/ops\/trend-alarm\.ts/.test(wf) && /HEALTH_TOKEN/.test(wf), wf.slice(0, 200));

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall trend-alarm checks passed");
