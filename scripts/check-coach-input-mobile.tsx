/**
 * Rendered phone check for the Coach box (Isaiah, 2026-12-03): mount the
 * real CoachChat in Chromium at 390px with a prefilled email prompt, then
 * check the whole prompt is visible, the text is 16px (no iOS zoom), the
 * box is editable at the end, and a long prompt scrolls inside a capped box.
 * Writes screenshots for the PR.
 *
 *   npx tsx scripts/check-coach-input-mobile.tsx <out-dir> <css-file>
 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const [outDir = "/tmp/coach-input", cssFile] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const root = process.cwd();
const SHORT = "The brief says add Anthony Richardson Sr., drop Deshaun Watson in Europa. Is that the right drop?";
const LONG = `${SHORT} Jalen McMillan is about to come back from IR and I want to keep him. ${"Walk me through the three analysts on this one. ".repeat(10)}`;

async function main() {
const entry = path.join(outDir, "entry.tsx");
writeFileSync(
  entry,
  `import { createRoot } from "react-dom/client";
import { CoachChat } from "${path.join(root, "src/components/league/coach-chat")}";
const prompt = new URLSearchParams(location.search).get("ask") ?? "";
createRoot(document.getElementById("root")!).render(<CoachChat leagueId="1392780792911888384" username="izzydabomb" displayName="Europa" initialPrompt={prompt} />);`,
);
await build({
  entryPoints: [entry],
  bundle: true,
  outfile: path.join(outDir, "bundle.js"),
  jsx: "automatic",
  alias: { "@": path.join(root, "src") },
  nodePaths: [path.join(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  logLevel: "error",
});
const css = cssFile ? readFileSync(cssFile, "utf8") : "";
writeFileSync(
  path.join(outDir, "index.html"),
  `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl px-4 py-6"><div id="root"></div></main><script src="bundle.js"></script></body></html>`,
);

const browser = await chromium.launch();
let failed = 0;
const check = (name: string, ok: boolean, detail?: string) => {
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
  if (!ok) failed++;
};
for (const [label, text] of [["short", SHORT], ["long", LONG]] as const) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on("pageerror", (e) => console.log("  page error:", e.message));
  await page.goto(`file://${path.join(outDir, "index.html")}?ask=${encodeURIComponent(text)}`);
  const box = page.locator("textarea");
  await box.waitFor();
  await page.waitForTimeout(200);
  const m = await box.evaluate((el: HTMLTextAreaElement) => ({
    value: el.value,
    font: parseFloat(getComputedStyle(el).fontSize),
    scrollH: el.scrollHeight,
    clientH: el.clientHeight,
    rowsH: (() => { const cs = getComputedStyle(el); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5; return lh * el.rows + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom); })(),
    overflowY: getComputedStyle(el).overflowY,
    width: el.getBoundingClientRect().width,
  }));
  console.log(`${label} prompt (${text.length} chars)`);
  check("the prompt is prefilled", m.value === text);
  check("16px text on a phone (iOS does not zoom)", m.font >= 16, String(m.font));
  check("the box uses the phone's width (Send sits below)", m.width >= 300, String(m.width));
  if (label === "short") check("the whole prompt is visible without scrolling", m.scrollH <= m.clientH + 2, `${m.scrollH} > ${m.clientH}`);
  else check("a long prompt grows the box past its 3-row height", m.clientH > m.rowsH + 40, `${m.clientH} vs ${Math.round(m.rowsH)}`);
  if (label === "long") check("a long prompt is capped and scrolls inside the box", m.clientH <= 844 * 0.45 + 2 && m.overflowY === "auto", `${m.clientH} ${m.overflowY}`);
  await box.scrollIntoViewIfNeeded();
  await box.screenshot({ path: path.join(outDir, `coach-input-${label}-box.png`) }).catch(() => {});
  await page.screenshot({ path: path.join(outDir, `coach-input-${label}.png`) });
  await box.click();
  await page.keyboard.press("End");
  await box.press("Control+End");
  await page.keyboard.type(" Keep McMillan?");
  const after = await box.inputValue();
  check("typing at the end edits the prompt", after.endsWith("Keep McMillan?"), after.slice(-30));
  await page.close();
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
if (failed) process.exit(1);
}
main().catch((e) => {
  console.error("[check-coach-input-mobile]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
