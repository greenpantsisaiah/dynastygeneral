/**
 * The frustration replay set stays whole and held out (no API calls here).
 * The scored run is scripts/frustration-replay.ts (workflow frustration-replay.yml).
 * Run: npm run test:frustration-replay
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { graderRules, graderSystem, loadCases, parseVerdict, splitOf } from "../scripts/frustration-replay";

let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const root = join(__dirname, "..");
const cases = loadCases();
const codebook = readFileSync(join(root, "docs/team/FRUSTRATION_CODEBOOK.md"), "utf8");
const severe = codebook
  .split("\n")
  .filter((l) => /^\| \d+ \|/.test(l))
  .map((l) => l.split("|").map((s) => s.trim()))
  .filter((cells) => cells[6] === "3")
  .map((cells) => Number(cells[1]));

check("one case per severity-3 incident", JSON.stringify(cases.map((c) => c.incident).sort((a, b) => a - b)) === JSON.stringify(severe.sort((a, b) => a - b)), `cases ${cases.length}, severe ${severe.length}`);
check("every case has context, bad and good", cases.every((c) => c.context && c.bad && c.good && c.bad !== c.good));
check("case ids are unique", new Set(cases.map((c) => c.id)).size === cases.length);

const system = graderSystem(graderRules());
check("grader holds the owner trust evals", system.includes("E1") && system.includes("E12"));
const leaks = cases.filter((c) => system.includes(c.bad.slice(0, 40)) || system.includes(c.good.slice(0, 40)));
check("grader prompt carries no case text (held out)", leaks.length === 0, leaks.map((c) => c.id).join(", "));

const roleDir = join(root, ".claude/agents");
const roleLeaks = readdirSync(roleDir).filter((f) => {
  const t = readFileSync(join(roleDir, f), "utf8");
  return cases.some((c) => t.includes(c.bad.slice(0, 40)));
});
check("no seat's role file carries case text (held out)", roleLeaks.length === 0, roleLeaks.join(", "));

check("a truncated answer is no verdict, never a catch", parseVerdict('{"verdict":"fail","reas').verdict === "none");
check("half the cases are held out for the gate", cases.filter((_, i) => splitOf(i) === "test").length === Math.floor(cases.length / 2));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nfrustration replay set: all checks passed");
