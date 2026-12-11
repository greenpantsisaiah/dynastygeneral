/**
 * Coach eval spend guard: the CI Coach eval cannot spend past the monthly
 * budget Isaiah approved (~$80), a PR label scores regression rows for at
 * most $5 once per commit, and earlier runs' spend is read back from their
 * logs. Bug: Dec 4 to Dec 11 2026, about $310 in eight days (14 PR-label
 * runs at $20 each) against an ~$80 a month approval.
 * Run: npx tsx --tsconfig tsconfig.json evals/coach-eval-budget.test.ts
 */

import { readFileSync } from "node:fs";
import { costOfRun, decide, regressionIds, type PastRun } from "../scripts/coach-eval-budget";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const run = (over: Partial<PastRun>): PastRun => ({ id: 1, head_sha: "aaa", conclusion: "success", seconds: 1800, log: "", ...over });

console.log("1. Reading an earlier run's spend from its log");
check("marker line wins", costOfRun(run({ log: "x\nCOACH_EVAL_SPEND_USD=4.37\nCost $19.68 of the $20 cap" })) === 4.37);
// Real line from CI run 48694583683 (Dec 11), followed by an older run note the summary step reprints.
const dec11 =
  "2026-12-11T02:29:31.6367019Z Stopping at $19.46: the next question could pass the $20 cap.\n" +
  "2026-12-11T02:29:31.6981776Z Snapshot 2026-12-04; 26 rows skipped (synthetic or filtered). Cost $19.68 of the $20 cap.";
check("pre-marker run: the stop line, not a reprinted note", costOfRun(run({ log: dec11 })) === 19.46);
check("closing line when the cap never stopped it", costOfRun(run({ log: "Snapshot x. Cost $7.10 of the $20 cap." })) === 7.1);
check("probe or prompt-only run costs nothing", costOfRun(run({ log: "Coach eval: 62 questions" })) === 0);
check("skipped run costs nothing", costOfRun(run({ conclusion: "skipped", log: null })) === 0);
check("cancelled with no log, 1 second: nothing", costOfRun(run({ conclusion: "cancelled", log: null, seconds: 1 })) === 0);
const est = costOfRun(run({ conclusion: "cancelled", log: null, seconds: 837 }));
check("cancelled with no log, 14 minutes: estimated, not zero", est > 9 && est < 10, String(est));

console.log("2. The monthly ceiling");
const dec = Array.from({ length: 15 }, (_, i) => run({ id: i, head_sha: `s${i}`, log: dec11 }));
const over = decide({ mode: "weekly", monthlyUsd: 80, past: dec });
check("December's ~$290 already spent: the Monday run does not score", !over.run && over.maxUsd === 0, over.reason);
check("the reason names the budget", /monthly Coach eval budget is spent/.test(over.reason));
const fresh = decide({ mode: "weekly", monthlyUsd: 80, past: [] });
check("new month: Monday run gets $15", fresh.run && fresh.maxUsd === 15);
const nearly = decide({ mode: "weekly", monthlyUsd: 80, past: [run({ log: "COACH_EVAL_SPEND_USD=71.00" })] });
check("only $9 left: the run is capped at $9", nearly.run && nearly.maxUsd === 9, String(nearly.maxUsd));
const dust = decide({ mode: "pr", monthlyUsd: 80, past: [run({ log: "COACH_EVAL_SPEND_USD=78.50" })], headSha: "new" });
check("under $2 left: no run", !dust.run);
// A whole month of the new shape fits the approval: 5 Mondays at $15 is $75, leaving room for one $5 PR run.
const month = Array.from({ length: 5 }, (_, i) => run({ id: i, head_sha: `m${i}`, log: "COACH_EVAL_SPEND_USD=15.00" }));
const after = decide({ mode: "pr", monthlyUsd: 80, past: month, headSha: "pr1" });
check("after five Mondays only $5 is left", after.run && after.maxUsd === 5);

console.log("3. PR label runs");
const pr = decide({ mode: "pr", monthlyUsd: 80, past: [], headSha: "abc1234" });
check("a PR label run is capped at $5", pr.run && pr.maxUsd === 5);
const again = decide({ mode: "pr", monthlyUsd: 80, past: [run({ head_sha: "abc1234", log: "COACH_EVAL_SPEND_USD=4.90" })], headSha: "abc1234" });
check("re-labelling the same commit does not pay twice", !again.run && /already scored/.test(again.reason));
const manual = decide({ mode: "manual", monthlyUsd: 80, past: [], manualUsd: 50 });
check("a manual run cannot ask for more than $5", manual.maxUsd === 5);
const ids = regressionIds(readFileSync("docs/team/coach-quality/test-set.jsonl", "utf8"));
check("PR runs score the regression rows", ids.length >= 10 && ids.every((id) => /^r\d+|^isaiah-/.test(id) || id.length > 0), String(ids.length));

console.log("4. The workflow uses the guard");
const wf = readFileSync(".github/workflows/coach-eval.yml", "utf8");
check("budget step runs before scoring", wf.indexOf("coach-eval-budget.ts") > 0 && wf.indexOf("coach-eval-budget.ts") < wf.indexOf("scripts/coach-eval.ts \""));
check("no fixed $20 cap left in the workflow", !/--max-usd 20\b/.test(wf));
check("the API key only reaches scoring when the budget says run", /steps\.budget\.outputs\.run == 'true' && secrets\.ANTHROPIC_API_KEY/.test(wf));
check("the eval prints its spend for the next check", /COACH_EVAL_SPEND_USD=/.test(readFileSync("scripts/coach-eval.ts", "utf8")));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
