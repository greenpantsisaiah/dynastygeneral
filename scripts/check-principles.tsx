/**
 * The measurable half of the principles score (docs/team/QUALITY_BAR.md,
 * part B), on the weekly email rendered from the real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/check-principles.tsx [out-dir]
 *
 * At 390x844 (one phone screen) it checks:
 *   P1  the first screen names a move (a verb) and when (a day and a CT time),
 *       or says plainly that nothing needs doing;
 *   the email is no longer than its tripwire in phone screens;
 *   P2  every league in the account is named (none silently missing);
 *   no more paragraphs over 30 words than the tripwire;
 *   and at 390px and 640px the visual layout lint (scripts/lib/layout-lint.cjs).
 * Tripwires live in docs/team/principles/budgets.json. They are not goals
 * (surfaces are graded on Value and Delight); they only stop silent growth,
 * and when a PR beats one it lowers it in the same PR (this prints the value).
 * Runs in CI (.github/workflows/ci.yml) and writes first-screen.png.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const { layoutLint } = createRequire(import.meta.url)("./lib/layout-lint.cjs") as {
  layoutLint: (opts?: { minFontPx?: number; max?: number }) => string[];
};

const [outDir = "/tmp/principles-check"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const root = process.cwd();

type Metric = { ceiling: number | null; words?: number };
const budgets = JSON.parse(readFileSync(path.join(root, "docs/team/principles/budgets.json"), "utf8")) as {
  phone_screen_px: number;
  surfaces: { email: { screens: Metric; long_paragraphs: Metric; first_screen_move?: { known_open?: string } } };
};

/** A move: something the user can do. A hold says nothing needs doing. */
const MOVE = /\b(start|bench|sit|offer|trade|sell|buy|add|drop|claim|swap|ask|keep|hold|accept|decline|counter)\b/i;
const HOLD = /\b(no (decisions?|changes?|moves?)|nothing (to do|needs))\b/i;
const WHEN = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b[^.]{0,20}\d{1,2}(:\d{2})?\s?(AM|PM) CT\b/;

const LINT_FIXTURE_BROKEN = `<!doctype html><html><body style="margin:0;font:16px sans-serif">
  <div style="position:relative;height:40px"><span style="position:absolute;left:0;top:0">Barkley vs Gordon</span><span style="position:absolute;left:10px;top:4px">Start Barkley</span></div>
  <div style="width:80px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">GrizzlyAdamsdidhaveaBeard</div>
  <div style="white-space:nowrap;margin-left:300px">This sentence runs well past the right edge of a phone</div>
  <p style="font-size:7px">fine print</p>
  <p>Value is undefined and the the drop is due Tue.</p>
  <img src="data:image/png;base64,AAAA" width="20" height="20" alt="">
</body></html>`;
const LINT_FIXTURE_CLEAN = `<!doctype html><html><body style="margin:0;font:16px sans-serif">
  <h1 style="font-size:22px">Start Barkley over Gordon</h1>
  <p>Barkley projects 10.8 points to Gordon's 8.4. Lock it by Sun 12:00 PM CT.</p>
  <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">screen reader text</span>
  <p>Lead manager: Sharknadoes (jeremy_sampley)</p>
  <div style="height:40px;overflow-y:auto"><p style="margin:-80px 0 0">A chat line scrolled up under the page, not drawn</p><p>Latest reply</p></div>
</body></html>`;

async function main() {
  const renderDir = path.join(outDir, "render");
  execFileSync("npx", ["tsx", "--tsconfig", "tsconfig.json", "scripts/render-brief-from-snapshot.ts", "izzydabomb", renderDir], {
    stdio: "pipe", // the render logs snapshot gaps to stderr; it throws with them on failure
  });
  const leagues = (JSON.parse(readFileSync(path.join(renderDir, "leagues.json"), "utf8")) as Array<{ leagueName: string }>).map(
    (l) => l.leagueName.replace(/[^\p{L}\p{N}\s.'-]/gu, "").trim(),
  );

  const screen = budgets.phone_screen_px;
  const words = budgets.surfaces.email.long_paragraphs.words ?? 30;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: screen } });
  await page.goto(`file://${path.join(renderDir, "brief_pro.html")}`);
  const m = await page.evaluate(
    ({ screen, words }) => {
      const firstScreen: string[] = [];
      const long: string[] = [];
      for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
        const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
        if (!own) continue;
        const r = el.getBoundingClientRect();
        const text = el.innerText.replace(/\s+/g, " ").trim();
        if (r.top < screen && r.bottom > 0) firstScreen.push(text);
        const leaf = /^(P|TD|LI|DIV)$/.test(el.tagName) && !el.querySelector("p,td,div,li,table");
        const n = text.split(" ").length;
        if (leaf && n > words) long.push(`${n} words: "${text.slice(0, 90)}..."`);
      }
      return {
        height: document.documentElement.scrollHeight,
        firstScreen: Array.from(new Set(firstScreen)).join(" | "),
        long: Array.from(new Set(long)),
        all: document.body.innerText,
      };
    },
    { screen, words },
  );
  await page.screenshot({ path: path.join(outDir, "first-screen.png") });
  // The lint proves it still sees what it is for before it judges the email:
  // a page with one of each defect must trip every kind, a clean page none.
  await page.setContent(LINT_FIXTURE_BROKEN);
  const caught = await page.evaluate(layoutLint, { max: 50 });
  await page.setContent(LINT_FIXTURE_CLEAN);
  const clean = await page.evaluate(layoutLint, {});
  await page.goto(`file://${path.join(renderDir, "brief_pro.html")}`);
  const kinds = ["overlap", "clipped", "offscreen", "tiny", "broken-text", "broken-image"];
  const missed = kinds.filter((k) => !caught.some((c) => c.startsWith(`${k}:`)));

  // Visual check at a phone and at a desktop mail pane (Gmail's reading
  // column is about 640px): nothing overlapping, cut off, off the screen,
  // unreadably small, or code in the copy (scripts/lib/layout-lint.cjs).
  const layout: string[] = [];
  for (const width of [390, 640]) {
    await page.setViewportSize({ width, height: screen });
    for (const l of await page.evaluate(layoutLint, {})) layout.push(`${width}px ${l}`);
  }
  await page.setViewportSize({ width: 390, height: screen });
  await page.screenshot({ path: path.join(outDir, "full-390.png"), fullPage: true });
  await browser.close();

  let failed = 0;
  const line = (ok: boolean, msg: string, detail?: string) => {
    if (!ok) failed++;
    console.log(`  ${ok ? "✓" : "✗"} ${msg}${detail ? `\n      ${detail}` : ""}`);
  };
  const notice = (msg: string) => console.log(`    note: ${msg}`);

  console.log("weekly email, 390px, real-league snapshot");
  const moveOk = (MOVE.test(m.firstScreen) && WHEN.test(m.firstScreen)) || HOLD.test(m.firstScreen);
  // Known-open ratchet: while the budget names the open issue, a fail is
  // reported, not counted; once it passes, delete known_open in the same PR.
  const moveOpen = budgets.surfaces.email.first_screen_move?.known_open;
  if (!moveOk && moveOpen) console.log(`  ! P1 first screen names a move and when (KNOWN OPEN: ${moveOpen})\n      ${m.firstScreen.slice(0, 300)}`);
  else line(moveOk, "P1 first screen names a move and when, or says nothing needs doing", moveOk ? undefined : m.firstScreen.slice(0, 300));
  if (moveOk && moveOpen) line(false, "P1 first screen now passes: delete email.first_screen_move.known_open in budgets.json");

  const screens = Math.round((m.height / screen) * 10) / 10;
  const sb = budgets.surfaces.email.screens;
  line(sb.ceiling === null || screens <= sb.ceiling, `No silent growth: ${screens} phone screens (tripwire ${sb.ceiling})`);
  if (sb.ceiling !== null && screens < sb.ceiling - 0.2) notice(`beat the ceiling: set email.screens.ceiling to ${(screens + 0.1).toFixed(1)} in budgets.json`);

  const missing = leagues.filter((n) => !m.all.includes(n));
  line(missing.length === 0, `P2 every league is named (${leagues.length})`, missing.length ? `missing: ${missing.join(", ")}` : undefined);

  const lb = budgets.surfaces.email.long_paragraphs;
  line(lb.ceiling === null || m.long.length <= lb.ceiling, `No silent growth: ${m.long.length} paragraphs over ${words} words (tripwire ${lb.ceiling})`, m.long.join("\n      "));
  if (lb.ceiling !== null && m.long.length < lb.ceiling) notice(`beat the ceiling: set email.long_paragraphs.ceiling to ${m.long.length} in budgets.json`);

  line(missed.length === 0 && clean.length === 0, "Layout lint self-test: catches every planted defect, flags nothing on a clean page", [...missed.map((k) => `missed ${k}`), ...clean].join("\n      "));
  line(layout.length === 0, "Layout: no overlapping, cut-off, off-screen or broken text, no broken images", layout.join("\n      "));

  console.log(failed ? `${failed} failed` : "all passed");
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error("[check-principles]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
