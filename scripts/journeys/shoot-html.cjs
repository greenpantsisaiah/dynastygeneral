/**
 * Screenshots every .html file in a folder at phone (390px) and desktop
 * (1280px) widths, full page: <name>-390.png and <name>-1280.png.
 * Used by the journeys workflow's `shots` job, so cloud sessions (which
 * cannot download Actions artifacts) get renders committed to their branch.
 *
 *   node scripts/journeys/shoot-html.cjs <htmlDir> <outDir> [prefix]
 */
const { chromium } = require("playwright");
const { readdirSync, mkdirSync } = require("node:fs");
const { join, resolve } = require("node:path");

async function main() {
  const [src, out, prefix = ""] = process.argv.slice(2);
  if (!src || !out) throw new Error("usage: shoot-html.cjs <htmlDir> <outDir> [prefix]");
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const f of readdirSync(src).filter((n) => n.endsWith(".html"))) {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.goto("file://" + resolve(src, f));
      await page.screenshot({ path: join(out, `${prefix}${f.replace(/\.html$/, "")}-${width}.png`), fullPage: true });
      await page.close();
    }
  }
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
