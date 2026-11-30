/**
 * Floating pills never cover the Coach input on a phone.
 *
 *   npx tsx --tsconfig tsconfig.json evals/floating-pills.test.ts
 *
 * Bug (2026-11-30, Chief of Staff): at 390px the fixed "What's new"
 * (bottom-left) and "Feedback" (bottom-right) pills sat on top of the
 * Coach input. Feedback covered the right edge of the box, What's new
 * covered the left, and both rode over the field with the keyboard up.
 * Rule: shouldHideFloatingPills in src/components/floating-pills.ts, read
 * by BOTH pills; any input the pills must not cover carries
 * data-floating-avoid. The source guards below keep a new pill or a
 * refactored Coach form from dropping out of the rule.
 */
import { readFileSync } from "node:fs";
import {
  FLOATING_BAND_PX,
  FLOATING_PHONE_MAX_WIDTH,
  FLOATING_STACKED_MAX_WIDTH,
  shouldHideFloatingPills,
} from "../src/components/floating-pills";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const phone = { viewportWidth: 390, viewportHeight: 844 };

console.log("\n── shouldHideFloatingPills ──");
// The measured repro: Coach form spans 650-840 on a 390x844 viewport.
check(
  "phone, Coach input in the pill band: hidden",
  shouldHideFloatingPills({ ...phone, textFieldFocused: false, avoidRects: [{ top: 650, bottom: 840 }] }),
);
check(
  "phone, text field focused (keyboard up): hidden",
  shouldHideFloatingPills({ ...phone, textFieldFocused: true, avoidRects: [] }),
);
check(
  "phone, Coach input above the band: shown",
  !shouldHideFloatingPills({
    ...phone,
    textFieldFocused: false,
    avoidRects: [{ top: 300, bottom: 844 - FLOATING_BAND_PX - 1 }],
  }),
);
check(
  "phone, Coach input scrolled below the fold: shown",
  !shouldHideFloatingPills({ ...phone, textFieldFocused: false, avoidRects: [{ top: 900, bottom: 1090 }] }),
);
check(
  "phone, nothing to avoid: shown",
  !shouldHideFloatingPills({ ...phone, textFieldFocused: false, avoidRects: [] }),
);
// design-qa on #276: below lg the Coach panel is still stacked inline, so
// Send landed under Feedback on tablets (820x1180, 1023x768).
check(
  "tablet 820x1180, Coach input in the pill band: hidden",
  shouldHideFloatingPills({ viewportWidth: 820, viewportHeight: 1180, textFieldFocused: false, avoidRects: [{ top: 990, bottom: 1180 }] }),
);
check(
  "tablet 1023x768, Coach input in the pill band: hidden",
  shouldHideFloatingPills({ viewportWidth: 1023, viewportHeight: 768, textFieldFocused: false, avoidRects: [{ top: 600, bottom: 760 }] }),
);
check(
  "tablet 820x1180, focused but the input is clear of the band: shown (focus rule is phone-only)",
  !shouldHideFloatingPills({ viewportWidth: 820, viewportHeight: 1180, textFieldFocused: true, avoidRects: [{ top: 500, bottom: 700 }] }),
);
check(
  "desktop width, even while typing over the band: shown",
  !shouldHideFloatingPills({
    viewportWidth: FLOATING_STACKED_MAX_WIDTH,
    viewportHeight: 900,
    textFieldFocused: true,
    avoidRects: [{ top: 800, bottom: 900 }],
  }),
);

console.log("\n── every floating pill and the Coach input follow the rule ──");
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
for (const pill of ["src/components/whats-new-ribbon.tsx", "src/components/feedback/feedback-widget.tsx"]) {
  const src = read(pill);
  check(`${pill} reads useFloatingPillsHidden`, /useFloatingPillsHidden\(\)/.test(src));
  check(`${pill} acts on it`, /pillsHidden/.test(src.replace(/const pillsHidden = /, "")));
}
const coach = read("src/components/league/coach-chat.tsx");
const form = coach.slice(coach.indexOf("<textarea") - 1200, coach.indexOf("<textarea"));
check("Coach input form carries data-floating-avoid", /<form[\s\S]*data-floating-avoid/.test(form));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
