/**
 * /how-it-works says only what the product does (issue #379, marketing lead
 * Thursday run 2026-12-10). The page described the May product for weeks:
 * "MyFantasyLeague next", the Decision Quadrant and Live Strategy Board
 * (both retired), "RB cliff at 27" (the engine's curve is smooth), and
 * nothing checked it.
 *   1. Every body line is its approved claims-register row, word for word.
 *   2. The intro is C-020 and the page metadata uses it.
 *   3. The page source carries none of the retired surfaces or promises.
 *   4. Both buttons land on the signup form (CTA promise rule): "/#start",
 *      and the form still renders with id="start".
 *   5. Every step with a visual uses the homepage's real sample component.
 * Run: npx tsx --tsconfig tsconfig.json evals/how-it-works.test.tsx
 */
import { readFileSync } from "node:fs";
import { HOW_IT_WORKS_INTRO, HOW_IT_WORKS_STEPS } from "../src/lib/landing/how-it-works";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const register = readFileSync("docs/team/claims-register.md", "utf8");
function row(id: string) {
  const cells = (register.split("\n").find((l) => l.split("|")[1]?.trim() === id) ?? "").split("|").map((c) => c.trim());
  return { text: cells[2] ?? "", status: cells[cells.length - 2] ?? "" };
}

console.log("\n1. Every line is an approved register row");
const lines = HOW_IT_WORKS_STEPS.flatMap((s) => s.lines);
check("page has at least 6 steps", HOW_IT_WORKS_STEPS.length >= 6, String(HOW_IT_WORKS_STEPS.length));
for (const l of lines) {
  const r = row(l.claim);
  check(`${l.claim} text is exact`, r.text === l.text, `register: ${r.text}`);
  check(`${l.claim} is approved`, /^approved/.test(r.status), r.status);
}

console.log("\n2. Intro is C-020");
check("intro is C-020 word for word", row("C-020").text === HOW_IT_WORKS_INTRO);
check("C-020 approved", /^approved/.test(row("C-020").status));
const page = readFileSync("src/app/how-it-works/page.tsx", "utf8");
check("metadata description is the intro", /description:\s*HOW_IT_WORKS_INTRO/.test(page));

console.log("\n3. No retired surface or promise in the page");
const code = page
  .split("\n")
  .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
  .join("\n");
const copy = readFileSync("src/lib/landing/how-it-works.ts", "utf8")
  .split("\n")
  .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
  .join("\n");
for (const [re, why] of [
  [/MyFantasyLeague|\bMFL\b/i, "MFL adapter is a stub; no date behind the promise"],
  [/Decision Quadrant/i, "parked, not rendered (REDESIGN_INTENTIONS)"],
  [/Strategy Board|PLAYS FROM HERE/i, "deprecated surfaces"],
  [/cliff at 2\d/i, "the age curve is smooth (ageRetention), never a cliff year"],
  [/trajectory five years|Five years of trajectory/i, "no five-year projection ships"],
  [/live app on real dynasty leagues/i, "the screenshots were not the live app"],
] as Array<[RegExp, string]>) {
  check(`no '${re.source}'`, !re.test(code) && !re.test(copy), why);
}

console.log("\n4. Buttons land on the signup form");
const hrefs = [...code.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
check("both primary buttons go to /#start", hrefs.filter((h) => h === "/#start").length >= 2, hrefs.join(", "));
check("buttons use the homepage form, not the older /connect flow", !hrefs.includes("/connect"));
check("the signup form keeps id=\"start\"", /id="start"/.test(readFileSync("src/components/landing/brief-signup-form.tsx", "utf8")));

console.log("\n5. Visuals are the homepage's real components");
for (const c of ["SampleTeams", "SampleTradeCard", "SampleGameDay", "PLAN_CARD_CAPTION"]) {
  check(`uses ${c}`, code.includes(`<${c}`) || code.includes(`{${c}}`));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
