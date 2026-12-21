/**
 * /rankings dial copy (QA sweep 2026-12-20). The hero said "Eight dials ...
 * The first three move the table on this page in real time. The other five
 * shape Coach", while the lab below it printed seven dials tagged "Affects
 * this table" and one locked Coach dial. The unlock note said "no payment
 * until calibration ships" on a page whose nav leads to a live $10 Founder
 * Pro. Every count sentence now comes from RANKINGS_DIAL_COPY, built from
 * the same id lists the lab renders.
 *   1. Each of the 8 dials is in exactly one list, and the copy's counts
 *      are those lists' lengths.
 *   2. No /rankings source file types a dial count or the retired
 *      "calibration ships" line.
 * Run: npx tsx --tsconfig tsconfig.json evals/rankings-dial-copy.test.ts
 */
import { readFileSync } from "node:fs";
import { DIAL_SPECS, ENGINE_DIAL_IDS, RANKING_DIAL_IDS, RANKINGS_DIAL_COPY } from "../src/lib/lab/dial-types";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("\n1. The copy counts the dials the lab renders");
const all = [...RANKING_DIAL_IDS, ...ENGINE_DIAL_IDS];
for (const spec of DIAL_SPECS) {
  check(`${spec.id} is in exactly one list`, all.filter((id) => id === spec.id).length === 1);
}
check("no list holds an unknown dial", all.length === DIAL_SPECS.length, `${all.length} of ${DIAL_SPECS.length}`);
check("hero: seven move the table", /\bSeven move the table\b/.test(RANKINGS_DIAL_COPY.hero) && RANKING_DIAL_IDS.length === 7, RANKINGS_DIAL_COPY.hero);
check("hero: names the Coach-only dial", RANKINGS_DIAL_COPY.hero.includes("Trade aggression shapes when Coach proposes deals"), RANKINGS_DIAL_COPY.hero);
check("hero: eight dials in all", RANKINGS_DIAL_COPY.hero.startsWith("Eight dials"), RANKINGS_DIAL_COPY.hero);
check("sign-in link names the one locked dial", RANKINGS_DIAL_COPY.signIn === "Sign in to unlock trade aggression →", RANKINGS_DIAL_COPY.signIn);
for (const [k, v] of Object.entries(RANKINGS_DIAL_COPY)) {
  check(`${k} has no em dash`, !v.includes("\u2014"));
}

console.log("\n2. No typed dial count or retired claim on /rankings");
const FILES = ["src/app/rankings/page.tsx", "src/components/rankings/rankings-lab.tsx"];
const TYPED: Array<[RegExp, string]> = [
  [/first three move|other five|Five more shape|Three change the visible/i, "count typed instead of read from RANKINGS_DIAL_COPY"],
  [/\b(Seven|other seven) (move|dials are open)/i, "count typed instead of read from RANKINGS_DIAL_COPY"],
  [/calibration ships/i, "retired: Founder Pro is live (C-013 era copy)"],
  [/unlock the engine dials/i, "only one dial is locked"],
];
for (const f of FILES) {
  const code = readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join("\n");
  for (const [re, why] of TYPED) {
    const m = code.match(re);
    check(`${f} has no '${re.source}'`, !m, `${why}: "${m?.[0]}"`);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
