/**
 * Nothing floats over content at rest: What's new and Feedback live in the
 * top bar (issue #260).
 *
 *   npx tsx --tsconfig tsconfig.json evals/floating-pills.test.ts
 *
 * History. The two controls were fixed pills at the bottom corners. On a
 * phone they sat on the Coach input (2026-11-30), then, after a step-aside
 * rule (floating-pills.ts), still on the first /home team tile, the league
 * page season card and /pricing in four council runs (#260). A rule that
 * hides a floater when it collides only patches the collisions somebody
 * measured. The class fix: the controls are in flow, in SiteNav's sticky
 * header, so they cannot cover content and stay one tap away while
 * scrolling. The browser half of this guard is the journeys'
 * no-floating-over-content check (scripts/journeys/run.cjs).
 *
 * The source guards below fail if a control goes back to floating, if
 * SiteNav stops carrying them, or if a page renders without SiteNav (it
 * would lose both controls).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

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

const root = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(root, p), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

console.log("\n── the controls live in the top bar ──");
const nav = read("src/components/site-nav.tsx");
check("SiteNav renders HeaderExtras", /<HeaderExtras\b/.test(nav));
check("SiteNav passes the signed-in email to Feedback", /<HeaderExtras signedInEmail=\{user\?\.email \?\? null\}/.test(nav));
const extras = read("src/components/nav/header-extras.tsx");
check("HeaderExtras renders What's new", /<WhatsNewRibbon\b/.test(extras));
check("HeaderExtras renders Feedback", /<FeedbackWidget\b/.test(extras));
const layout = read("src/app/layout.tsx");
check("the root layout renders no floating What's new", !/<WhatsNewRibbon\b/.test(layout));
check("the root layout renders no floating Feedback", !/<FeedbackWidget\b/.test(layout));

console.log("\n── no control floats at rest ──");
// A `fixed` class is allowed only on something the user opened (a modal or
// a dropped-down note) or that must cover the page by law (cookie banner).
// Anything else fixed in the viewport is a floater over content.
const FIXED_ALLOWED: Record<string, string> = {
  "src/components/cookie-banner.tsx": "consent banner, env-gated and dismissed once",
  "src/components/feedback/feedback-widget.tsx": "the modal a tap opens (inset-0)",
  "src/components/whats-new-ribbon.tsx": "the release note a tap opens, under the bar",
  "src/components/soundboard/argue-modal.tsx": "modal (inset-0)",
  "src/components/billing/paywall-modal.tsx": "modal (inset-0)",
};
const FIXED_CLASS = /className=[^\n]*?["`\s]fixed\s/;
for (const file of walk("src").filter((f) => f.endsWith(".tsx"))) {
  const src = read(file);
  if (!FIXED_CLASS.test(src)) continue;
  check(`${file}: fixed element is an opened overlay`, file in FIXED_ALLOWED, FIXED_ALLOWED[file] ?? "add it to the top bar or the page flow instead");
}
for (const f of ["src/components/feedback/feedback-widget.tsx", "src/components/whats-new-ribbon.tsx"]) {
  const src = read(f);
  // The button is the at-rest state; the only fixed class is inside the opened panel.
  const button = src.slice(src.lastIndexOf("<button", src.indexOf("data-header-extra")), src.indexOf("</button>", src.indexOf("data-header-extra")));
  check(`${f}: the at-rest button is not fixed`, button.length > 0 && !/\bfixed\b/.test(button));
  check(`${f}: the opened panel portals out of the bar (backdrop blur would trap it)`, /createPortal\(/.test(src));
}

console.log("\n── every page has the top bar ──");
// Pages that only redirect render nothing; admin tools are internal.
const pages = walk("src/app").filter((f) => f.endsWith("/page.tsx") && !f.includes("/admin/"));
const missing = pages.filter((p) => {
  const src = read(p);
  if (/<SiteNav\b/.test(src)) return false;
  const redirectOnly = /\bredirect\(/.test(src) && !/<main\b|<div\b/.test(src);
  return !redirectOnly;
});
check(`every non-admin page renders SiteNav (${pages.length} pages)`, missing.length === 0, missing.join(", "));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
