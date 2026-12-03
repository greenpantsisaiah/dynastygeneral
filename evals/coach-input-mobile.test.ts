/**
 * Text boxes work on a phone (Isaiah, 2026-12-03): the Coach box an email
 * prefills showed half the prompt in a fixed three-row box on iOS, and he
 * could not scroll, resize or edit it. Two rules, checked on every
 * <textarea> in the app, plus the Coach box's own behavior:
 *   1. Phone font is 16px or larger (text-base), so iOS does not zoom the
 *      page on focus and push the box off screen. sm: can shrink it on desktop.
 *   2. No drag-to-resize as the only way to see more: iOS has no handle.
 *      A box that holds prefilled text grows with its text instead.
 * The rendered check (390px Playwright, prefilled long prompt, fully visible
 * and editable) runs in scripts/check-coach-input-mobile.ts for the PR.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-input-mobile.test.ts
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

const files = execSync("grep -rl '<textarea' src", { encoding: "utf8" }).trim().split("\n").filter(Boolean);
console.log(`every <textarea> (${files.length} files)`);
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const blocks = src.split("<textarea").slice(1).map((b) => b.slice(0, b.indexOf("/>") + 2));
  blocks.forEach((b, i) => {
    const cls = b.match(/className=\{?[\s\S]*?(?=\n\s+[a-zA-Z]+=|\/>)/)?.[0] ?? "";
    const phoneSmall = /(^|[\s"'`])text-(xs|sm|\[1[0-5]px\])\b/.test(cls);
    check(`${f} #${i + 1}: 16px text on phones`, !phoneSmall, cls.replace(/\s+/g, " ").slice(0, 120));
  });
}

console.log("the Coach box (coach-chat.tsx)");
const coach = readFileSync("src/components/league/coach-chat.tsx", "utf8");
check("grows with its text up to a cap, then scrolls", /el\.style\.height = `\$\{Math\.min\(el\.scrollHeight/.test(coach) && /COACH_INPUT_MAX_VH/.test(coach));
check("no drag handle as the way to see more", !/resize-y/.test(coach));
check("Send sits under the box on phones, beside it from sm up", /flex flex-col gap-2 sm:flex-row/.test(coach));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
