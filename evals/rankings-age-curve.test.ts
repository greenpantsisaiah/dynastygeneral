/**
 * /rankings reads the engine's one age curve (#782).
 *
 *   npx tsx --tsconfig tsconfig.json evals/rankings-age-curve.test.ts
 *
 * After #781 the /methodology chart drew `ageRetention` (peaks RB 23-26, WR
 * 25-29, TE 25-29, QB 27-33) while the rankings lab printed other bands
 * ("RB 23-26, WR 24-29, TE 26-30, QB 23-33"), a retired refit claim, and
 * scored its Youth dial on a sixth, stepwise age ladder. Checks that the
 * Youth dial score is `ageCurveSigned` and both rankings copy surfaces print
 * the canonical peak bands, with no retired claims.
 */
import { readFileSync } from "node:fs";
import { agePeakBand, ageCurveSigned } from "../src/lib/players/age-curve";
import { DIAL_METHODOLOGY } from "../src/lib/rankings/methodology";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const bands = (["RB", "WR", "TE", "QB"] as const).map((p) => `${p} ${agePeakBand(p).join("-")}`).join(", ");
const youth = DIAL_METHODOLOGY.youth_weight;
const text = [youth.definition, ...youth.why_it_exists, ...youth.statistical_model, ...youth.limitations].join(" ");
check("methodology prints the canonical peak bands", text.includes(bands), bands);
check("methodology has no retired refit claim or old bands", !/Recent refits|positionAgeMult|26-30|23-33|24-29|step transition/.test(text));

const build = readFileSync("src/lib/rankings/build.ts", "utf8");
const fn = build.slice(build.indexOf("function youthScore"), build.indexOf("function bellcowScore"));
check("the Youth dial score calls ageCurveSigned", /return ageCurveSigned\(position, age\)/.test(fn));
check("no stepwise age ladder left in the Youth dial", !/if \(age <=/.test(fn));
// What the copy says, across each peak window: positive at its start, at or below about 0.2 at its end, negative past it.
for (const p of ["RB", "WR", "TE", "QB"] as const) {
  const [lo, hi] = agePeakBand(p);
  const at = (a: number) => ageCurveSigned(p, a);
  check(`${p}: positive at peak start ${lo}, falling to <= 0.2 at peak end ${hi}, negative past it`, at(lo) > 0 && at(hi) <= 0.2 && at(hi + 1) < 0 && at(lo) > at(hi), `${at(lo).toFixed(2)} -> ${at(hi).toFixed(2)} -> ${at(hi + 1).toFixed(2)}`);
}
check("copy no longer says the curve is near 0 on the peak", !/near 0 on the peak/.test(readFileSync("src/components/rankings/algorithm-equation.tsx", "utf8")) && !/negative past the peak/.test(text));
check("the 24.0% drop is attributed to ageRetention", /retention curve \(ageRetention\)[^"]*24\.0%/.test(text));

const eq = readFileSync("src/components/rankings/algorithm-equation.tsx", "utf8");
check("algorithm card prints peaks from agePeakBand", /agePeakBand\(p\)/.test(eq) && /Peak windows \$\{YOUTH_PEAKS\}/.test(eq));
check("algorithm card has no hand-typed peak centers or refit claim", !/peak centers RB|Refit when validation/.test(eq));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
