/**
 * The /methodology age-curve chart draws the engine's own curve (#765).
 *
 *   npx tsx --tsconfig tsconfig.json evals/age-curve-chart.test.tsx
 *
 * The chart used to plot hand-typed steps from a retired lane curve
 * while its caption called them "the engine's age multiplier". Every
 * plotted point must equal ageRetention(position, age), the peak shelf
 * must be agePeakBand, and the source file must hold no typed curve.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AgeCurveChart, ageCurves, AGE_MIN, AGE_MAX } from "../src/components/methodology/age-curve-chart";
import { ageRetention, agePeakBand } from "../src/lib/players/age-curve";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${String(detail)}` : ""}`);
    return;
  }
  console.log(`  ✓ ${name}`);
}

console.log("Methodology age-curve chart (#765)");
const curves = ageCurves();
check("four panels: QB, RB, WR, TE", ["QB", "RB", "TE", "WR"].every((p) => curves.some((c) => c.position === p)) && curves.length === 4);
for (const c of curves) {
  const ages = c.points.map((p) => p.age);
  check(`${c.position}: one point per age ${AGE_MIN} to ${AGE_MAX}`, ages.length === AGE_MAX - AGE_MIN + 1 && ages[0] === AGE_MIN && ages.at(-1) === AGE_MAX);
  const off = c.points.find((p) => p.mult !== ageRetention(c.position, p.age));
  check(`${c.position}: every point is ageRetention`, !off, off && `${off.age}: ${off.mult} vs ${ageRetention(c.position, off.age)}`);
  const [lo, hi] = agePeakBand(c.position);
  check(`${c.position}: shaded peak is agePeakBand (${lo} to ${hi})`, c.peak[0] === lo && c.peak[1] === hi);
}
const rb28 = ageRetention("RB", 28);
const rb29 = ageRetention("RB", 29);
const drop = (rb28 - rb29) / rb28;
check("RB 28 to 29 drops about a quarter (Northwestern 2020, 25.2%)", drop > 0.2 && drop < 0.3, drop.toFixed(3));

const html = renderToStaticMarkup(<AgeCurveChart />);
check("caption prints the RB 28 and 29 reads from the canonical", html.includes(`RB at 28: ${Math.round(rb28 * 100)}% of peak production`) && html.includes(`RB at 29: ${Math.round(rb29 * 100)}% of peak production`));
check("no em dash in the render", !html.includes("—"));
check("no refit note for a retired curve", !/Narrowed 2026-05-12|Widened lower bound/.test(html));

const src = readFileSync("src/components/methodology/age-curve-chart.tsx", "utf8");
check("no typed curve values in the chart source", !/return 0\.\d+;|age === \d+/.test(src));

console.log(`\nage-curve chart: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
