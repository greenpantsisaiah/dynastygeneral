/**
 * Nothing floats over page content on a phone.
 *
 *   npx tsx --tsconfig tsconfig.json evals/floating-pills.test.ts
 *
 * Bug class (2026-11-29 to 2026-12-03): the fixed "What's new" and
 * "Feedback" pills sat on top of whatever scrolled under them at 390px:
 * tile headers (#227), the /home headline (#310), the Coach input, and on
 * Dec 3 the league page's season card and Coach's answer. Each fix added
 * one element to an avoid list; the next surface was covered again.
 *
 * Rule: no control is position: fixed at any width. Phones and tablets have
 * no gutter, and the rendered check found the pills over the max-w-6xl
 * column at 1280px and 1536px too. The pills sit in the page flow in the
 * row above the footer (layout.tsx, data-pill-row). The only allowed unprefixed `fixed`
 * elements are full-screen overlays (`inset-0`, a modal the user opened)
 * and the allowlist below. The rendered check that measures overlap at
 * 390 / 820 / 1280 / 1536px is scripts/check-floating-overlap.tsx (runs in CI).
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

/**
 * Fixed elements allowed at phone width, with the reason. A new entry needs
 * a reason a reviewer accepts: it must not sit over content the user reads.
 */
const ALLOWED_FIXED: Record<string, string> = {
  "src/components/cookie-banner.tsx": "consent banner, env-gated off, dismissed once, must be seen before use",
};

console.log("no control floats over content");
const files = execSync("git ls-files 'src/**/*.tsx' 'src/*.tsx'", { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
const offenders: string[] = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  // Every class string that positions with an UNPREFIXED `fixed` (not
  // a breakpoint-prefixed fixed, not table-fixed).
  const re = /(?:^|[\s"'`{])fixed(?=[\s"'`}])/g;
  for (const m of src.matchAll(re)) {
    const lineStart = src.lastIndexOf("\n", m.index ?? 0) + 1;
    const lineEnd = src.indexOf("\n", m.index ?? 0);
    const line = src.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
    if (!/className|class=/.test(line)) continue;
    if (/\binset-0\b/.test(line)) continue; // full-screen overlay the user opened
    if (ALLOWED_FIXED[f]) continue;
    offenders.push(`${f}: ${line.trim().slice(0, 120)}`);
  }
}
check(
  "no unprefixed `fixed` control outside overlays and the allowlist",
  offenders.length === 0,
  offenders.join(" | "),
);

console.log("the pill row");
const layout = readFileSync("src/app/layout.tsx", "utf8");
const row = layout.match(/<div data-pill-row=""[^>]*>([\s\S]*?)<\/div>/);
check("layout has a data-pill-row", !!row);
check("the row never dissolves into floating pills", !!row && !/contents/.test(row[0]));
check("What's new and Feedback live in the row", !!row && /<WhatsNewRibbon/.test(row[1]) && /<FeedbackWidget/.test(row[1]));
check("the row sits above the footer", layout.indexOf("data-pill-row") < layout.indexOf("<Footer"));
check("the body no longer reserves a floating row", !/<body[^>]*pb-16/.test(layout));

for (const [name, file] of [
  ["What's new", "src/components/whats-new-ribbon.tsx"],
  ["Feedback", "src/components/feedback/feedback-widget.tsx"],
] as const) {
  const src = readFileSync(file, "utf8");
  check(`${name} has no fixed positioning outside its opened modal`, !src.split("\n").some((ln) => /className/.test(ln) && /(^|[\s"'`:])fixed(?=[\s"'`])/.test(ln) && !/inset-0/.test(ln)));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
