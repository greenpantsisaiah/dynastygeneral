/**
 * Browser journeys (docs/purpose/README.md, "Journeys").
 *
 * Opens the real site in Chromium at phone (390px) and desktop (1280px)
 * widths and walks named user journeys from evals/purpose/pillars.ts.
 * Saves a screenshot per journey per width to journeys-out/ and exits 1 if
 * any journey fails.
 *
 *   BASE_URL=https://www.dynastygeneral.app node scripts/journeys/run.cjs
 *
 * BASE_URL is a Vercel preview on pull requests and production nightly
 * (.github/workflows/journeys.yml). VERCEL_AUTOMATION_BYPASS_SECRET lets it
 * open protected previews. Real Sleeper data, signed out, the same path a
 * league-mate takes from an email link.
 */

const { chromium } = require("playwright");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const BASE = (process.env.BASE_URL || "https://www.dynastygeneral.app").replace(/\/$/, "");
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const OUT = process.env.JOURNEYS_OUT || "journeys-out";
// Real leagues from evals/fixtures/real-leagues/izzydabomb.json.
const USER = process.env.JOURNEY_USERNAME || "izzydabomb";
const LEAGUES = (process.env.JOURNEY_LEAGUES || "1360709342365519872,1392780792911888384").split(",");

const WIDTHS = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: "desktop", viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false },
];

function url(path) {
  if (!BYPASS) return BASE + path;
  const sep = path.includes("?") ? "&" : "?";
  return `${BASE}${path}${sep}x-vercel-protection-bypass=${BYPASS}&x-vercel-set-bypass-cookie=true`;
}

async function noHorizontalScroll(page) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  return w <= 1 ? null : `page scrolls sideways by ${w}px`;
}

async function noErrorBoundary(page) {
  const text = await page.locator("main, body").first().innerText();
  if (/something went wrong|application error|roster not found|engine integrity/i.test(text)) {
    return `error text on page: "${text.match(/something went wrong|application error|roster not found|engine integrity/i)[0]}"`;
  }
  if (text.trim().length < 200) return "page body is nearly empty";
  return null;
}

/** Fixed or sticky elements (pills, banners) must not cover the given box. */
async function uncovered(page, locator, label) {
  const box = await locator.boundingBox();
  if (!box) return `${label} not found`;
  const hit = await page.evaluate((b) => {
    const pts = [
      [b.x + 4, b.y + 4],
      [b.x + b.width - 4, b.y + 4],
      [b.x + 4, b.y + b.height - 4],
      [b.x + b.width - 4, b.y + b.height - 4],
      [b.x + b.width / 2, b.y + b.height / 2],
    ];
    for (const [x, y] of pts) {
      if (y < 0 || y > window.innerHeight) continue;
      let el = document.elementFromPoint(x, y);
      while (el) {
        const pos = getComputedStyle(el).position;
        if (pos === "fixed" || pos === "sticky") {
          if (el.tagName === "HEADER" || el.tagName === "NAV") break;
          return (el.innerText || el.tagName).slice(0, 40);
        }
        el = el.parentElement;
      }
    }
    return null;
  }, box);
  return hit ? `${label} is covered by a floating element ("${hit}")` : null;
}

const JOURNEYS = [
  {
    id: "league-page-first-move",
    pillar: "league-page",
    knownOpen: [],
    story: "A league-mate taps a league link from the email, signed out.",
    async run(page, width) {
      const problems = [];
      for (const id of LEAGUES) {
        await page.goto(url(`/leagues/${id}?username=${USER}`), { waitUntil: "networkidle", timeout: 90_000 });
        for (const check of [noHorizontalScroll, noErrorBoundary]) {
          const p = await check(page);
          if (p) problems.push(`${id}: ${p}`);
        }
        // The lead decision card opens with "WEEK N · YOUR SEASON"; its headline is the next element.
        const label = page.getByText(/week \d+ \u00b7 your season/i).first();
        const lead = label.locator("xpath=following-sibling::*[1]");
        // Actionable intelligence AI1: the lead says a move, or a hold with
        // what would change it. "Nothing to trade" alone is neither.
        const leadText = ((await lead.innerText().catch(() => "")) || "").trim();
        if (/^nothing to (trade|do|change)/i.test(leadText)) {
          const card = await lead.locator("xpath=ancestor::*[self::section or self::article or self::div][1]").innerText().catch(() => "");
          if (!/\b(start|sit|add|drop|claim|offer|bench|swap)\b/i.test(card)) {
            problems.push(`${id}: leads with "${leadText}" and names no move (issue #298)`);
          }
        }
        if (width === "phone") {
          await page.evaluate(() => window.scrollTo(0, 400));
          const p = await uncovered(page, lead, "first decision headline");
          if (p) problems.push(`${id}: ${p}`);
          await page.evaluate(() => window.scrollTo(0, 0));
        }
      }
      return problems;
    },
  },
  {
    id: "site-visit-to-signup",
    pillar: "marketing-site",
    story: "A visitor from an ad reads the homepage and finds the signup.",
    async run(page, width) {
      const problems = [];
      await page.goto(url("/"), { waitUntil: "networkidle", timeout: 60_000 });
      for (const check of [noHorizontalScroll, noErrorBoundary]) {
        const p = await check(page);
        if (p) problems.push(p);
      }
      const input = page.locator("input:not([type=hidden]), textarea").first();
      if ((await input.count()) === 0) problems.push("no signup field on the homepage");
      else {
        const box = await input.boundingBox();
        const vh = page.viewportSize().height;
        if (!box || box.y > vh * 2) problems.push(`signup field is ${Math.round((box?.y ?? 0) / vh)} screens down`);
      }
      // Ad funnel audit 2026-12-05: the three Meta ads sell odds for every
      // league on one page. The headline must say the same thing, and on a
      // phone the whole form (button included) sits in the first screen of an
      // in-app browser, whose toolbars leave about 640px of the 844px window.
      const h1 = ((await page.locator("h1").first().innerText().catch(() => "")) || "").trim();
      if (!/odds/i.test(h1) || !/every league/i.test(h1)) problems.push(`headline "${h1}" does not match the ads (odds, every league)`);
      if (width === "phone") {
        const btn = page.locator("form#start button[type=submit]");
        const b = await btn.boundingBox();
        if (!b) problems.push("signup button not found");
        else if (b.y + b.height > 640) problems.push(`signup button ends at ${Math.round(b.y + b.height)}px, below a 640px phone fold`);
      }
      return problems;
    },
  },
];

(async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  let failed = 0;
  const only = process.env.JOURNEY_IDS ? process.env.JOURNEY_IDS.split(",") : null;
  for (const j of JOURNEYS.filter((j) => !only || only.includes(j.id))) {
    for (const w of WIDTHS) {
      const ctx = await browser.newContext({ viewport: w.viewport, isMobile: w.isMobile, hasTouch: w.hasTouch });
      const page = await ctx.newPage();
      const consoleErrors = [];
      page.on("pageerror", (e) => consoleErrors.push(e.message));
      let problems;
      try {
        problems = await j.run(page, w.name);
      } catch (err) {
        problems = [`journey crashed: ${err.message}`];
      }
      // Known-open failures (tracked issues) are reported but do not fail the
      // run; a known-open entry that stops appearing fails it, so the list
      // shrinks as fixes land (same ratchet as evals/scenario-matrix.test.ts).
      const known = problems.filter((p) => p.includes("KNOWN_OPEN#"));
      problems = problems.filter((p) => !p.includes("KNOWN_OPEN#"));
      for (const k of known) console.log(`  known open (${w.name}): ${k}`);
      for (const issue of j.knownOpen ?? []) {
        if (!known.some((k) => k.includes(`KNOWN_OPEN#${issue}`))) {
          problems.push(`issue #${issue} no longer reproduces: remove it from knownOpen on ${j.id}`);
        }
      }
      if (consoleErrors.length) problems.push(`browser errors: ${consoleErrors.slice(0, 3).join(" | ")}`);
      const shot = join(OUT, `${j.id}-${w.name}.png`);
      await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
      await ctx.close();
      const ok = problems.length === 0;
      if (!ok) failed++;
      report.push({ journey: j.id, pillar: j.pillar, width: w.name, ok, problems, screenshot: shot });
      console.log(`${ok ? "ok  " : "FAIL"} ${j.id} @ ${w.name}${ok ? "" : `\n     - ${problems.join("\n     - ")}`}`);
    }
  }
  await browser.close();
  writeFileSync(join(OUT, "report.json"), JSON.stringify({ base: BASE, at: new Date().toISOString(), report }, null, 2));
  if (failed) {
    console.error(`[journeys] ${failed} journey run(s) failed against ${BASE}`);
    process.exit(1);
  }
  console.log(`[journeys] all passed against ${BASE}`);
})();
