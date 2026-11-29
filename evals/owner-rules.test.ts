/**
 * Owner rules that a machine can check (docs/team/OWNER_RULES.md).
 *
 * OR4: no bare verdicts, no invented confidence. A "% confidence" (or
 * "% confident") render in user-facing code is banned unless the number
 * comes from a registered prediction type. The files below rendered one
 * before the rule existed (2026-11-28); they are known debt, tracked in the
 * OR4 owner-feedback issue (#207). The list only shrinks: a new file fails, and a
 * listed file that no longer renders one fails until it is removed here.
 * Run: npm run test:owner-rules
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const ROOT = join(__dirname, "..");
// User-facing code: pages, components, email renderers, share cards.
const SCAN = ["src/app", "src/components", "src/lib/email", "src/lib/share", "src/lib/decisions", "src/lib/home"];

// Known debt at 2026-11-28 (#207). Shrink only.
const KNOWN_DEBT = new Set([
  "src/app/account/shared-verdicts/shared-verdict-row.tsx",
  "src/app/t/[code]/opengraph-image.tsx",
  "src/app/t/[code]/page.tsx",
  "src/components/decision/result-card.tsx",
  "src/components/league/league-spectrum.tsx",
  "src/components/league/posture-banner.tsx",
]);

const CONFIDENCE_RENDER = /%\s*confiden(ce|t)\b/i;

function walk(dir: string, out: string[]) {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e)) out.push(p);
  }
}

/** Code lines only: drop // and block-comment lines so a comment never trips the rule. */
function codeLines(src: string): string[] {
  const noBlocks = src.replace(/\/\*[\s\S]*?\*\//g, "");
  return noBlocks.split("\n").filter((l) => !/^\s*\/\//.test(l));
}

console.log("OR4: no invented confidence numbers in user-facing code");
const files: string[] = [];
for (const d of SCAN) walk(join(ROOT, d), files);
const offenders = new Set<string>();
for (const f of files) {
  if (codeLines(readFileSync(f, "utf8")).some((l) => CONFIDENCE_RENDER.test(l))) {
    offenders.add(relative(ROOT, f));
  }
}
const fresh = [...offenders].filter((f) => !KNOWN_DEBT.has(f));
check(
  "no new file renders a \"% confidence\" number",
  fresh.length === 0,
  `${fresh.join(", ")}: show the analysts' reasoning instead, or source the number from a registered prediction type (docs/team/OWNER_RULES.md OR4)`,
);
const cleared = [...KNOWN_DEBT].filter((f) => !offenders.has(f));
check(
  "known-debt list only holds files that still render one",
  cleared.length === 0,
  `${cleared.join(", ")} no longer render a confidence number; remove them from KNOWN_DEBT`,
);

console.log(failed === 0 ? "\nowner rules: all checks passed" : `\nowner rules: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
