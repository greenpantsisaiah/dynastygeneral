/**
 * The measurable half of the principles score (docs/team/QUALITY_BAR.md,
 * part B), on the weekly email rendered from the real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/check-principles.tsx [out-dir]
 *
 * At 390x844 (one phone screen) it checks:
 *   P1  the first screen names a move (a verb) and when (a day and a CT time),
 *       or says plainly that nothing needs doing;
 *   P1  the email is no longer than its ceiling in phone screens;
 *   P2  every league in the account is named (none silently missing);
 *   P7  no more paragraphs over 30 words than the ceiling.
 * Ceilings live in docs/team/principles/budgets.json and only go down: when a
 * PR beats one, it lowers the ceiling in the same PR (this prints the value).
 * Runs in CI (.github/workflows/ci.yml) and writes first-screen.png.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const [outDir = "/tmp/principles-check"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const root = process.cwd();

type Metric = { ceiling: number | null; target: number; words?: number };
const budgets = JSON.parse(readFileSync(path.join(root, "docs/team/principles/budgets.json"), "utf8")) as {
  phone_screen_px: number;
  surfaces: { email: { screens: Metric; long_paragraphs: Metric; first_screen_move?: { known_open?: string } } };
};

/** A move: something the user can do. A hold says nothing needs doing. */
const MOVE = /\b(start|bench|sit|offer|trade|sell|buy|add|drop|claim|swap|ask|keep|hold|accept|decline|counter)\b/i;
const HOLD = /\b(no (decisions?|changes?|moves?)|nothing (to do|needs))\b/i;
const WHEN = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b[^.]{0,20}\d{1,2}(:\d{2})?\s?(AM|PM) CT\b/;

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
  line(sb.ceiling === null || screens <= sb.ceiling, `P1 length ${screens} phone screens (ceiling ${sb.ceiling}, target ${sb.target})`);
  if (sb.ceiling !== null && screens < sb.ceiling - 0.2) notice(`beat the ceiling: set email.screens.ceiling to ${(screens + 0.1).toFixed(1)} in budgets.json`);

  const missing = leagues.filter((n) => !m.all.includes(n));
  line(missing.length === 0, `P2 every league is named (${leagues.length})`, missing.length ? `missing: ${missing.join(", ")}` : undefined);

  const lb = budgets.surfaces.email.long_paragraphs;
  line(lb.ceiling === null || m.long.length <= lb.ceiling, `P7 paragraphs over ${words} words: ${m.long.length} (ceiling ${lb.ceiling}, target ${lb.target})`, m.long.join("\n      "));
  if (lb.ceiling !== null && m.long.length < lb.ceiling) notice(`beat the ceiling: set email.long_paragraphs.ceiling to ${m.long.length} in budgets.json`);

  console.log(failed ? `${failed} failed` : "all passed");
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error("[check-principles]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
