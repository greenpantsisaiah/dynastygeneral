/**
 * Rendered check: nothing fixed or sticky covers page content (Isaiah's
 * Dec 3 screenshots: the "NEW" and "FEEDBACK" pills sat over /home, the
 * league page and Coach at 390px). Mounts the real WhatsNewRibbon and
 * FeedbackWidget inside the real layout's pill row, under a page shaped
 * like ours (max-w-6xl column, headline, cards, the Coach input last), with
 * the app's compiled Tailwind CSS. Then, at 390, 820, 1280 and 1536px, it scrolls
 * the page top to bottom and, at every stop, asks the browser what is under
 * each fixed or sticky element. Any text, input or button underneath that
 * is not part of that element is a failure. Generic on purpose: a new
 * floating control fails here without anyone adding it to a list.
 *
 *   npx tsx scripts/check-floating-overlap.tsx [out-dir]
 *
 * Runs in CI (.github/workflows/ci.yml). Writes a screenshot per width.
 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { chromium } from "playwright";

const [outDir = "/tmp/floating-overlap"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const root = process.cwd();

async function main() {
  const cssIn = path.join(root, "src/app/globals.css");
  const css = (await postcss([tailwind({ base: root })]).process(readFileSync(cssIn, "utf8"), { from: cssIn })).css;

  const stubs = path.join(outDir, "stubs");
  mkdirSync(stubs, { recursive: true });
  writeFileSync(path.join(stubs, "navigation.ts"), `export const usePathname = () => "/home";`);
  writeFileSync(
    path.join(stubs, "link.tsx"),
    `export default function Link({ href, children, ...rest }: any) { return <a href={String(href)} {...rest}>{children}</a>; }`,
  );
  // The pill row exactly as layout.tsx writes it.
  const layout = readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
  const rowClass = layout.match(/<div data-pill-row="" className="([^"]+)"/)?.[1];
  if (!rowClass) throw new Error("layout.tsx has no data-pill-row");

  const entry = path.join(outDir, "entry.tsx");
  writeFileSync(
    entry,
    `import { createRoot } from "react-dom/client";
import { WhatsNewRibbon } from "${path.join(root, "src/components/whats-new-ribbon")}";
import { FeedbackWidget } from "${path.join(root, "src/components/feedback/feedback-widget")}";
const card = (i: number) => (
  <section key={i} className="rounded-xl border border-border-soft bg-surface p-4">
    <h2 className="text-lg font-semibold">League {i}: a 7-4 title threat</h2>
    <p className="mt-2 text-sm text-muted">Deep WR room (3rd of 10), weakest QB room in the league. Start LeQuint Allen Jr. over Tank Bigsby by Sun 12:00 PM CT.</p>
    <button className="mt-3 rounded-md border px-3 py-2 text-sm">Fix league {i}</button>
  </section>
);
function Page() {
  return (
    <>
      <main className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-7 sm:px-6">
        <h1 className="font-serif text-2xl font-semibold">2 lineup decisions today.</h1>
        {Array.from({ length: 8 }, (_, i) => card(i + 1))}
        <form className="mt-4 flex flex-col gap-2"><textarea rows={3} className="w-full rounded-md border p-3 text-base" defaultValue="Is that the right drop?" /><button className="self-end rounded-md border px-4 py-2">Send</button></form>
      </main>
      <div data-pill-row="" className="${rowClass}">
        <WhatsNewRibbon />
        <FeedbackWidget />
      </div>
      <footer className="mt-8 border-t border-border-soft px-4 py-8 text-sm">Footer · Privacy · Terms</footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Page />);`,
  );
  await build({
    entryPoints: [entry],
    bundle: true,
    outfile: path.join(outDir, "bundle.js"),
    jsx: "automatic",
    alias: { "@": path.join(root, "src"), "next/navigation": path.join(stubs, "navigation.ts"), "next/link": path.join(stubs, "link.tsx") },
    nodePaths: [path.join(root, "node_modules")],
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    logLevel: "error",
  });
  const bodyClass = layout.match(/<body className="([^"]+)"/)?.[1] ?? "";
  writeFileSync(
    path.join(outDir, "index.html"),
    `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body class="${bodyClass} bg-background text-foreground"><div id="root" class="contents"></div><script src="bundle.js"></script></body></html>`,
  );

  const browser = await chromium.launch();
  let failed = 0;
  for (const [w, h] of [[390, 844], [820, 1180], [1280, 800], [1536, 900]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.on("pageerror", (e) => {
      console.log("  page error:", e.message);
      failed++;
    });
    await page.goto(`file://${path.join(outDir, "index.html")}`);
    await page.waitForSelector("text=Feedback");
    const result = await page.evaluate(async () => {
      const hits: string[] = [];
      let fixedCount = 0;
      const total = document.documentElement.scrollHeight;
      for (let y = 0; y <= total; y += Math.round(window.innerHeight / 3)) {
        window.scrollTo(0, y);
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const floating = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => {
          const cs = getComputedStyle(el);
          if (cs.position !== "fixed" && cs.position !== "sticky") return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
        });
        fixedCount = Math.max(fixedCount, floating.length);
        for (const el of floating) {
          const r = el.getBoundingClientRect();
          for (const fx of [0.1, 0.5, 0.9]) {
            for (const fy of [0.2, 0.5, 0.8]) {
              const x = r.left + r.width * fx;
              const yy = r.top + r.height * fy;
              for (const under of document.elementsFromPoint(x, yy)) {
                if (el.contains(under) || under.contains(el)) continue;
                const isContent =
                  /^(INPUT|TEXTAREA|BUTTON|A|IMG|SELECT)$/.test(under.tagName) ||
                  Array.from(under.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0);
                if (isContent) {
                  hits.push(`${(el.textContent ?? el.tagName).trim().slice(0, 20)} over "${(under.textContent ?? under.tagName).trim().slice(0, 30)}" at scroll ${y}`);
                  break;
                }
              }
            }
          }
        }
      }
      return { hits: Array.from(new Set(hits)), fixedCount };
    });
    const ok = result.hits.length === 0;
    if (!ok) failed++;
    console.log(`  ${ok ? "✓" : "✗"} ${w}px: nothing fixed covers content (${result.fixedCount} floating element(s))${ok ? "" : `\n      ${result.hits.slice(0, 6).join("\n      ")}`}`);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.screenshot({ path: path.join(outDir, `pills-${w}-bottom.png`) });
    await page.close();
  }
  await browser.close();
  console.log(failed ? `${failed} failed` : "all passed");
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error("[check-floating-overlap]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
