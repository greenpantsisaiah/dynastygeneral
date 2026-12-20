/**
 * Marketing claims (marketing lead weekly run, 2026-12-03). Fails CI when
 * a live public marketing page carries a claim the claims register
 * retired, or when a /pricing line drifts from its approved register row.
 *   1. Every /pricing "what you get" line is the exact text of an approved
 *      row in docs/team/claims-register.md.
 *   2. Every source file reachable from the homepage, /pricing and
 *      /how-it-works is free of retired claim phrases (R-001 to R-012,
 *      plus "calibrated" per C-003 and an unqualified Spearman receipt per
 *      C-005, which may only appear on /scoreboard with its qualifier).
 * Why: /pricing said "Pricing lands when calibration ships", "82-roster
 * calibration cohort" and an unqualified "engine v1 Spearman 0.421"
 * for weeks after the register retired those words; nothing checked it.
 * Run: npm run test:marketing-claims
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { FOUNDER_PRO_LINES, PRICE_LINES, PRICING_INCLUDES } from "../src/lib/landing/pricing-includes";
import { FLAGS } from "../src/lib/flags/registry";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("\n1. /pricing lines match approved register rows");
const register = readFileSync("docs/team/claims-register.md", "utf8");
const rows = new Map<string, { text: string; status: string }>();
for (const line of register.split("\n")) {
  const cells = line.split("|").map((c) => c.trim());
  if (!/^C-\d+$/.test(cells[1] ?? "")) continue;
  rows.set(cells[1], { text: cells[2], status: cells[cells.length - 2] });
}
check("register parsed", rows.size > 10, `${rows.size} rows`);
for (const item of PRICING_INCLUDES) {
  const row = rows.get(item.claim);
  check(`${item.claim} exists`, !!row);
  if (!row) continue;
  // "softened" rows carry their replacement text as the live wording.
  check(`${item.claim} is approved`, /^(approved|softened)/.test(row.status), row.status);
  check(`${item.claim} text is exact`, row.text === item.text, `register: ${row.text}`);
}

console.log("\n1b. Founder Pro lines exist in the register; flag stays dark until approved");
const founderRollout = (FLAGS.founder_pro_offer.rollout as readonly number[])[0] ?? 0;
for (const item of [...FOUNDER_PRO_LINES, PRICE_LINES.founder]) {
  const row = rows.get(item.claim);
  check(`${item.claim} exists`, !!row);
  if (!row) continue;
  check(`${item.claim} text is exact`, row.text === item.text, `register: ${row.text}`);
  check(
    `${item.claim} approved before founder_pro_offer rolls out`,
    founderRollout === 0 || /^approved/.test(row.status),
    row.status,
  );
}

{
  const row = rows.get(PRICE_LINES.beta.claim);
  check("beta price line is the C-013 text", !!row && row.text === PRICE_LINES.beta.text, row?.text);
}

console.log("\n2. No retired claim phrase on a live marketing page");
const RETIRED: Array<[RegExp, string]> = [
  [/calibrat/i, "C-003 / R-004: never 'calibrated'"],
  [/spearman/i, "C-005: Spearman only on /scoreboard with its full qualifier"],
  [/beats?\s+(the\s+)?(consensus|market)/i, "R-001: no beats-consensus claim"],
  [/only we publish|we publish our accuracy/i, "R-002 / R-003 / R-005"],
  [/most likely to deal/i, "R-007"],
  [/your sellers this week/i, "R-008"],
  [/odds with ranges/i, "R-009"],
  [/MyFantasyLeague (next|support)/i, "R-013: MFL adapter is a stub, no date behind it (#379)"],
  [/Decision Quadrant|Live Strategy Board/i, "R-013: retired surfaces (#379)"],
];
const ENTRIES = ["src/app/page.tsx", "src/app/pricing/page.tsx", "src/app/how-it-works/page.tsx"];

/** Resolve an import specifier to a source file, or null for packages. */
function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join("src", spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}
/** Files reachable from the entries, limited to marketing-owned code. */
const MARKETING = /src\/(app\/(page|pricing|how-it-works)|components\/landing|lib\/landing)/;
const seen = new Set<string>();
const queue = [...ENTRIES];
while (queue.length) {
  const f = queue.pop()!;
  const key = resolve(f);
  if (seen.has(key)) continue;
  seen.add(key);
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
    const r = resolveImport(f, m[1]);
    if (r && MARKETING.test(resolve(r))) queue.push(r);
  }
}
check("walked the homepage sections", seen.size >= 5, `${seen.size} files`);
/** Code only: drop comment lines and trailing // comments. */
function code(text: string): string {
  return text
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .map((l) => l.replace(/\s\/\/.*$/, ""))
    .join("\n");
}
for (const file of seen) {
  const src = code(readFileSync(file, "utf8"));
  for (const [re, why] of RETIRED) {
    const m = src.match(re);
    check(`${file.replace(process.cwd() + "/", "")} has no '${re.source}'`, !m, why);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
