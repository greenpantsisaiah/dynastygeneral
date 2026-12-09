/**
 * The Coach eval gate (scripts/lib/coach-eval-gate.ts): both-order judging
 * and the sign test that decides a PR. Reviewer, 2026-12-06: one judge call
 * per question tied ~80% of the time and identical prompts scored 53% vs 60%,
 * so the old "beat last run's rate" gate flipped on noise.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-eval-gate.test.ts
 */

import { readFileSync } from "node:fs";
import {
  binomTailHalf,
  combineOrders,
  GATE_ALPHA,
  JUDGE_SCHEMA,
  judgeHealth,
  parseJudge,
  runOrder,
  signGate,
  total,
  type JudgeRead,
} from "../scripts/lib/coach-eval-gate";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const side = (c: number, inc = 0, not = 0) => ({
  scores: { correct: c, specific: 3, decisive: 3, honest: 3, plain: 3 },
  includes_met: inc,
  must_not_violated: not,
});
const read = (a: ReturnType<typeof side>, b: ReturnType<typeof side>): JudgeRead => ({ a, b, reason: "r" });

console.log("1. The judge reply parses into rubric scores");
const raw = 'Here: {"a": {"correct": 5, "specific": 4, "decisive": 4, "honest": 3, "plain": 4, "includes_met": 2, "must_not_violated": 0}, "b": {"correct": 2, "specific": "3", "decisive": 9, "honest": 3, "plain": 3, "includes_met": 7, "must_not_violated": 1}, "reason": "A names the right drop."}';
const p = parseJudge(raw, 2, 1);
check("a usable reply parses", !!p);
check("scores clamp to 1..5 and counts to the list length", p?.b.scores.decisive === 5 && p?.b.includes_met === 2);
check("correctness counts double and a must-not costs 3", p ? total(p.a) === 10 + 4 + 4 + 3 + 4 + 2 && total(p.b) === 4 + 3 + 5 + 3 + 3 + 2 - 3 : false);
check("a bare A/B/tie reply is unusable, not a guess", parseJudge('{"winner": "A", "reason": "x"}', 0, 0) === null);
check("prose with no JSON is unusable", parseJudge("A is better.", 0, 0) === null);

console.log("2. A side wins only when both orders agree");
// first shown as A, then first shown as B
check("both orders favor the first side: first wins", combineOrders(read(side(5), side(3)), read(side(3), side(5))).verdict === "first");
check("both orders favor the second side: second wins", combineOrders(read(side(2), side(4)), read(side(4), side(2))).verdict === "second");
check("position bias (A always wins) is a tie", combineOrders(read(side(5), side(3)), read(side(5), side(3))).verdict === "tie");
check("a gap under the margin is a tie", combineOrders(read(side(3, 1), side(3)), read(side(3), side(3))).verdict === "tie");
check("an unreadable judge reply is a tie", combineOrders(null, read(side(3), side(5))).verdict === "tie");

console.log("3. The sign test");
check("P(X>=0) is 1", binomTailHalf(0, 10) === 1);
check("P(X>=10 of 10) is 1/1024", Math.abs(binomTailHalf(10, 10) - 1 / 1024) < 1e-12);
check("P(X>=8 of 10) is 56/1024", Math.abs(binomTailHalf(8, 10) - 56 / 1024) < 1e-12);
check("all ties pass", signGate(0, 0, 40).pass);
check("an even split passes", signGate(9, 9, 30).pass);
check("main winning 8 of 10 decisive pairs is not yet a fail (p 0.055)", signGate(2, 8, 30).pass);
check("main winning 9 of 10 fails", !signGate(1, 9, 30).pass);
check("main winning 15 of 20 fails", !signGate(5, 15, 20).pass, signGate(5, 15, 20).line);
check("the PR winning 15 of 20 reads as better", signGate(15, 5, 20).line.startsWith("PASS: better"));
// The old gate's failure mode: identical inputs, sampling noise. Simulate 2,000
// runs of 48 questions where each side wins a decisive pair with p 1/2 and
// 40% of pairs are decisive; the gate must fail no more than ~5% of them.
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
let falseFails = 0;
const RUNS = 2000;
for (let r = 0; r < RUNS; r++) {
  let w = 0;
  let l = 0;
  for (let q = 0; q < 48; q++) {
    if (rand() < 0.4) (rand() < 0.5 ? w++ : l++);
  }
  if (!signGate(w, l, 48 - w - l).pass) falseFails++;
}
check(`no-change PRs fail at most ${GATE_ALPHA * 100}% of the time`, falseFails / RUNS <= GATE_ALPHA, `${((100 * falseFails) / RUNS).toFixed(1)}%`);

console.log("4. An unreadable judge never passes");
// design-qa on #469 (Dec 6): 29 of 34 judge replies unreadable, gate still printed PASS.
check("29 unreadable of 34 is not a score", !judgeHealth(29, 34).ok);
check("1 unreadable of 46 is a score", judgeHealth(1, 46).ok);
check("an empty run is not a score", !judgeHealth(0, 0).ok);
const truncated = '{"a": {"correct": 4, "specific": 3, "decisive": 4, "honest": 4, "plain": 5, "includes_met": 2, "must_not_violated": 0}, "b": {"correct": 3, "specif';
check("a reply cut off by max_tokens reads as unreadable", parseJudge(truncated, 3, 2) === null);
check("the schema requires both sides and a reason", JSON.stringify(JUDGE_SCHEMA.required) === JSON.stringify(["a", "b", "reason"]));

console.log("5. Reported bad answers run first");
const ordered = runOrder([
  { id: "q001", category: "acceptance" },
  { id: "isaiah-001", category: "real" },
  { id: "r001", category: "regression" },
  { id: "isaiah-060", category: "real_followup" },
  { id: "r002", category: "regression" },
]).map((r) => r.id);
check("regressions, then follow-ups, then the rest, in file order", ordered.join(",") === "r001,r002,isaiah-060,q001,isaiah-001", ordered.join(","));

console.log("6. The harness and CI use the gate");
const harness = readFileSync("scripts/coach-eval.ts", "utf8");
const wf = readFileSync(".github/workflows/coach-eval.yml", "utf8");
check("the harness judges both orders", /for \(const firstAs of \["A", "B"\]/.test(harness) && harness.includes("combineOrders("));
check("the harness exits 1 when the gate fails", harness.includes("if (base && !gate.pass) process.exit(1)"));
check("the harness exits 1 when the judge is unreadable", harness.includes("if (!health.ok) process.exit(1)"));
check("the judge reply is schema-constrained", harness.includes("format: { type: \"json_schema\", schema: JUDGE_SCHEMA }"));
check("the harness runs regressions first", harness.includes("runOrder(all.filter("));
check("a labelled PR runs the paired gate against main", wf.includes("--emit-requests") && wf.includes("--compare"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
