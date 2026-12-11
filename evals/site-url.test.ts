/**
 * One origin for every URL we build (Isaiah, 2026-12-11: "fix various
 * classic permutations of URL issues with www. vs. not having it").
 *
 *   npx tsx --tsconfig tsconfig.json evals/site-url.test.ts
 *
 * Vercel serves https://www.dynastygeneral.app and 307s the apex. Twice an
 * apex URL broke a server-to-server call (issue 169 HEALTH_TOKEN, the Dec 8
 * Stripe webhook), and on Dec 11 the live canonical tag, og:url, sitemap,
 * robots and every email link still named the apex.
 *
 * Locks: siteOrigin normalizes the apex and http to www and keeps previews;
 * no file builds an apex URL or reads the site env raw; the incident watch's
 * redirect check finds the Dec 11 live page's apex URLs.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SITE_ORIGIN, normalizeOrigin, siteOrigin, siteUrl } from "../src/lib/site-url";
// @ts-expect-error plain .mjs module, no types
import { advertisedUrls, redirectFault } from "../scripts/ops/redirect-check.mjs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

console.log("Normalizing a configured origin");
check("canonical is www", SITE_ORIGIN === "https://www.dynastygeneral.app");
for (const raw of ["https://dynastygeneral.app", "https://dynastygeneral.app/", "http://dynastygeneral.app", "dynastygeneral.app", "http://www.dynastygeneral.app", "https://www.dynastygeneral.app/", " https://dynastygeneral.app "]) {
  check(`${JSON.stringify(raw)} -> www`, normalizeOrigin(raw) === SITE_ORIGIN, normalizeOrigin(raw));
}
check("unset -> www", normalizeOrigin(undefined) === SITE_ORIGIN && normalizeOrigin("") === SITE_ORIGIN);
check("localhost kept", normalizeOrigin("http://localhost:3000") === "http://localhost:3000");
const preview = "https://dynastygeneral-git-x-green-pants-studio-69713c86.vercel.app";
check("Vercel preview kept", normalizeOrigin(preview) === preview);
check("garbage -> www", normalizeOrigin("not a url ::") === SITE_ORIGIN);
{
  const prevA = process.env.NEXT_PUBLIC_APP_URL;
  const prevS = process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_APP_URL = "https://dynastygeneral.app";
  check("an apex env value still links to www", siteOrigin() === SITE_ORIGIN && siteUrl("/home") === `${SITE_ORIGIN}/home`);
  delete process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_SITE_URL = "https://dynastygeneral.app";
  check("NEXT_PUBLIC_SITE_URL is read through the same rule", siteOrigin() === SITE_ORIGIN);
  if (prevA === undefined) delete process.env.NEXT_PUBLIC_APP_URL; else process.env.NEXT_PUBLIC_APP_URL = prevA;
  if (prevS === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = prevS;
}

console.log("No apex URL or raw site env read in code");
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    if (f === "node_modules" || f.startsWith(".next")) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js|txt|json|ya?ml)$/.test(f)) out.push(p);
  }
  return out;
}
const files = [...walk("src"), ...walk("scripts"), ...walk("public"), ...walk(".github")];
const APEX = /https?:\/\/dynastygeneral\.app/;
// Files that name the apex on purpose: the rule itself, the Stripe repair
// (it recognizes an apex endpoint to fix), the watch's redirect check, and
// the journeys workflow (it accepts either spelling of PROD_URL as prod).
const APEX_OK = new Set([
  "src/lib/site-url.ts",
  "src/lib/stripe/webhook-health.ts",
  "scripts/ops/redirect-check.mjs",
  ".github/workflows/journeys.yml",
]);
const apexHits = files.filter((f) => !APEX_OK.has(f) && APEX.test(readFileSync(f, "utf8")));
check("no file builds an apex URL", apexHits.length === 0, apexHits.join(", "));
const RAW_ENV = /process\.env\.NEXT_PUBLIC_(APP|SITE)_URL/;
const rawHits = files
  .filter((f) => f.startsWith("src/") && f !== "src/lib/site-url.ts" && RAW_ENV.test(readFileSync(f, "utf8")))
  .filter((f) => !readFileSync(f, "utf8").includes("normalizeOrigin("));
check("every site env read goes through siteOrigin / normalizeOrigin", rawHits.length === 0, rawHits.join(", "));

console.log("Watch catches an advertised redirect (the Dec 11 live page)");
const liveDec11 = {
  html: '<link rel="canonical" href="https://dynastygeneral.app"/><meta property="og:url" content="https://dynastygeneral.app"/><meta property="og:image" content="https://dynastygeneral.app/opengraph-image?c4fc&amp;x=1"/>',
  robots: "User-Agent: *\nSitemap: https://dynastygeneral.app/sitemap.xml\n",
  sitemap: "<urlset><url><loc>https://dynastygeneral.app</loc></url><url><loc>https://dynastygeneral.app/how-it-works</loc></url></urlset>",
};
const urls: string[] = advertisedUrls(liveDec11);
check("reads canonical, og, robots and sitemap URLs, deduped", urls.length === 4, urls.join(" "));
check("decodes &amp; in tags", urls.includes("https://dynastygeneral.app/opengraph-image?c4fc&x=1"));
check("a 307 is a fault", redirectFault("https://dynastygeneral.app", 307, "https://www.dynastygeneral.app/") !== null);
check("a 308 is a fault", redirectFault("https://dynastygeneral.app", 308, null) !== null);
check("a 200 is fine", redirectFault(`${SITE_ORIGIN}/`, 200, null) === null);
const watch = readFileSync("scripts/ops/incident-watch.mjs", "utf8");
check("incident watch runs the redirect check", watch.includes("advertisedUrls(") && watch.includes("site-url|redirects"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
