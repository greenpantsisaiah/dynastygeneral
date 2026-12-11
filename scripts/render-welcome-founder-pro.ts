/**
 * Render the welcome email from a real-league snapshot with the Founder Pro
 * offer on, to HTML + phone and desktop screenshots (design-qa evidence).
 *   FLAG_OVERRIDES=founder_pro_offer=on npx tsx --tsconfig tsconfig.json scripts/render-welcome-founder-pro.ts <outDir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot, listRealLeagueSnapshots } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const out = process.argv[2] ?? "out/welcome-founder-pro";
  mkdirSync(out, { recursive: true });
  const { buildWelcomeBrief } = await import("../src/lib/email/welcome-send");
  const { WELCOME_BRIEF_TEMPLATE_VERSION } = await import("../src/lib/email/welcome-brief");
  const username = listRealLeagueSnapshots()[0];
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const b = await buildWelcomeBrief({
    username, displayName: snap.user.display_name, tier: "free", appUrl: "https://www.dynastygeneral.app",
    unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?u=x", mailingAddress: "1 Sample Street, Chicago, IL",
    logTag: "render", now: new Date(snap.captured_at),
  });
  if ("error" in b) throw new Error(b.error);
  writeFileSync(join(out, "welcome.html"), b.html);
  writeFileSync(join(out, "welcome.txt"), b.text);
  console.log(JSON.stringify({ username, version: WELCOME_BRIEF_TEMPLATE_VERSION, lint: b.lint, founderLine: b.text.includes("Founder Pro") }));
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  for (const [name, width] of [["phone-390", 390], ["desktop-1280", 1280]] as const) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    await page.setContent(b.html);
    await page.screenshot({ path: join(out, `welcome-${name}.png`), fullPage: true });
    await page.close();
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
