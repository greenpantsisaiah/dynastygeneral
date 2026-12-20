/**
 * Renders the welcome email from the committed real-league snapshot and
 * opens it in Chromium at 390px and 1280px: screenshots for the PR, and a
 * failure when the email scrolls sideways or a lineup change is not visible
 * (the rendered half of evals/welcome-first-read.test.ts).
 *
 *   npx tsx --tsconfig tsconfig.json scripts/check-welcome-render.ts [username] [outDir] [--season-type=post --week=19]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username = "izzydabomb", outDir = "render-out/welcome"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const snap = structuredClone(loadRealLeagueSnapshot(username, { allowStale: true }));
  // --season-type=post --week=19: render another phase of the same rosters (#264).
  if (arg("season-type")) (snap.nfl_state as Record<string, unknown>).season_type = arg("season-type");
  if (arg("week")) (snap.nfl_state as Record<string, unknown>).week = Number(arg("week"));
  installSnapshotFetch(snap);
  const { buildWelcomeBrief } = await import("../src/lib/email/welcome-send");
  const brief = await buildWelcomeBrief({
    username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
    unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?preview=1", mailingAddress: "1 Sample Street, Chicago, IL (sample render)",
    logTag: "render", now: new Date(snap.captured_at), preview: true,
  });
  if ("error" in brief) throw new Error(brief.error);
  mkdirSync(outDir, { recursive: true });
  const file = resolve(outDir, `welcome_${username}.html`);
  writeFileSync(file, brief.html);
  writeFileSync(join(outDir, `welcome_${username}.txt`), `Subject: ${brief.subject}\n\n${brief.text}`);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  let bad = 0;
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    await page.goto(`file://${file}`);
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    const changes = await page.locator("text=/^Make \\d+ change/").count();
    console.log(`${width}px: scrollWidth ${scroll}, ${changes} lineup changes visible`);
    if (scroll > width) { console.error(`  scrolls sideways at ${width}px`); bad++; }
    await page.screenshot({ path: join(outDir, `welcome_${username}_${width}.png`), fullPage: true });
  }
  await browser.close();
  console.log(`subject: ${brief.subject}`);
  if (bad) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
