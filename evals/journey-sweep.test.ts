/**
 * Every page a user can reach is in the visual sweep.
 *
 *   npx tsx --tsconfig tsconfig.json evals/journey-sweep.test.ts
 *
 * Isaiah (2026-12-14): "Shouldn't we be automatically visually checking on
 * both mobile and desktop every time we ship something?" The browser
 * journeys (scripts/journeys/run.cjs) sweep every listed page at 390px and
 * 1280px with the layout check on each PR preview and nightly on production.
 * This fails when a page route exists under src/app but is in none of
 * SWEEP_PUBLIC, SWEEP_SIGNED_IN or SWEEP_SKIP, so a new page cannot ship
 * without being looked at.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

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

function routes(dir: string, base = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "api" || name.startsWith("_") || name.startsWith("(")) continue;
      out.push(...routes(full, `${base}/${name}`));
    } else if (name === "page.tsx") {
      out.push(base || "/");
    }
  }
  return out;
}

const src = readFileSync("scripts/journeys/run.cjs", "utf8");
function list(name: string): string[] {
  const m = src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
}
const skipBlock = src.match(/const SWEEP_SKIP = \{([\s\S]*?)\};/)?.[1] ?? "";
const skip = [...skipBlock.matchAll(/^\s*"([^"]+)":/gm)].map((x) => x[1]);

// "/leagues/:league" in the sweep stands for the route "/leagues/[leagueId]".
const norm = (r: string) => r.replace(/\[[^\]]+\]/g, ":p").replace(/:[a-z]+/g, ":p");
const swept = new Set([...list("SWEEP_PUBLIC"), ...list("SWEEP_SIGNED_IN")].map(norm));
const skipped = new Set(skip.map(norm));
const all = routes("src/app");

console.log("\n── Visual sweep covers every page ──");
check("the sweep lists are found in run.cjs", swept.size > 10 && skipped.size > 0, `${swept.size} swept, ${skipped.size} skipped`);
const missing = all.filter((r) => !swept.has(norm(r)) && !skipped.has(norm(r)));
check("every page route is swept or skipped with a reason", missing.length === 0, missing.join(", "));
const stale = [...swept, ...skipped].filter((r) => r !== "/library/:p" && !all.some((a) => norm(a) === r));
check("no sweep entry names a page that no longer exists", stale.length === 0, stale.join(", "));
check("both widths are checked", /width: 390/.test(src) && /width: 1280/.test(src));
check("each swept page runs the layout check", /async function sweep\([\s\S]*?layoutLint/.test(src));

console.log(`\n${passed} passed · ${failed} failed`);
if (failed) process.exit(1);
