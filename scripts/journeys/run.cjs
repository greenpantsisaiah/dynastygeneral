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
const { movePlayers, namesPlayer } = require("../lib/home-move-names.cjs");

const BASE = (process.env.BASE_URL || "https://www.dynastygeneral.app").replace(/\/$/, "");
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const OUT = process.env.JOURNEYS_OUT || "journeys-out";
// Real model calls (a paid Anthropic request through production's key) only
// when the workflow says so: the nightly run and a manual dispatch. Every
// deployment (preview or production, about 100 a day) stubs Coach's answer.
// Dec 15: a real Coach question on every deployment spent the whole $30
// daily budget by 10 AM CT and paused Coach and scout for real users.
const MODEL_CALLS = process.env.JOURNEY_MODEL_CALLS === "1";
// Real leagues from evals/fixtures/real-leagues/izzydabomb.json.
const FIXTURE_USER = "izzydabomb";
const FIXTURE_LEAGUES = ["1360709342365519872", "1392780792911888384"];
const USER = process.env.JOURNEY_USERNAME || FIXTURE_USER;
// Filled by resolveLeagues() before any journey runs.
let LEAGUES = [];

/**
 * The league ids the league-page journeys open, always leagues USER is in.
 * JOURNEY_LEAGUES wins when set. Otherwise the fixture's two for the fixture
 * user, or USER's first two leagues this season from Sleeper. Incident #433
 * (2026-12-05): a run dispatched as ladovina11 kept izzydabomb's default
 * leagues, opened 12 Man. (a league ladovina11 is not in) and filed a
 * production incident for a journey that could never pass.
 */
async function resolveLeagues() {
  const explicit = (process.env.JOURNEY_LEAGUES || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (explicit.length) return explicit;
  if (USER.toLowerCase() === FIXTURE_USER) return FIXTURE_LEAGUES;
  const get = async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(`${u} returned ${r.status}`);
    return r.json();
  };
  const user = await get(`https://api.sleeper.app/v1/user/${encodeURIComponent(USER)}`);
  if (!user || !user.user_id) throw new Error(`Sleeper has no user named ${USER}`);
  const state = await get("https://api.sleeper.app/v1/state/nfl");
  const leagues = await get(`https://api.sleeper.app/v1/user/${user.user_id}/leagues/nfl/${state.league_season || state.season}`);
  const ids = (leagues || []).map((l) => l.league_id).slice(0, 2);
  if (!ids.length) throw new Error(`${USER} has no Sleeper leagues this season`);
  return ids;
}

const WIDTHS = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: "desktop", viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false },
];

function url(path) {
  if (!BYPASS) return BASE + path;
  const sep = path.includes("?") ? "&" : "?";
  return `${BASE}${path}${sep}x-vercel-protection-bypass=${BYPASS}&x-vercel-set-bypass-cookie=true`;
}

const BASE_ORIGIN = new URL(BASE).origin;

/**
 * Every request to our own origin carries the bypass header, so client-side
 * navigations and data fetches after the first page load get through Vercel
 * Deployment Protection too (the query param only covers the first load).
 * Third-party origins never see it.
 */
async function sendBypassHeader(ctx) {
  if (!BYPASS) return;
  await ctx.route(
    (u) => u.origin === BASE_ORIGIN,
    (route) => route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": BYPASS } }),
  );
}

/**
 * The signup funnel beacon (/api/funnel) is answered here, never sent: a
 * journey is not a visitor. Before this, every preview build and the nightly
 * run stored the four message-test arm URLs as real visits with no form
 * start (2026-12-11: arm D 55 "visits" on 0 Meta deliveries, all arms 0
 * starts). Registered after sendBypassHeader so it wins. Each beacon's event
 * is kept on the page so a journey can check the form still reports.
 */
async function holdFunnelBeacons(ctx, page) {
  page.funnelEvents = [];
  await ctx.route(
    (u) => u.pathname === "/api/funnel",
    (route) => {
      try {
        const body = JSON.parse(route.request().postData() || "{}");
        if (body.event) page.funnelEvents.push(body.event);
      } catch {
        page.funnelEvents.push("unreadable");
      }
      return route.fulfill({ status: 204, body: "" });
    },
  );
}

/**
 * The signup form reports a visit and a form start (2026-12-11). Taps the
 * username field, types one letter, and checks both beacons left the page.
 * Without this, a form that stopped reporting reads exactly like visitors
 * who never tried it, and the message test is read on nothing.
 */
async function formReports(page, label) {
  const problems = [];
  const input = page.locator('input[name="sleeper_username"]').first();
  if ((await input.count()) === 0) return [`${label}: no Sleeper username field`];
  page.funnelEvents.length = 0;
  await input.click();
  await page.keyboard.type("x");
  await page.waitForTimeout(800);
  if (!page.funnelEvents.includes("signup_form_start")) {
    problems.push(`${label}: tapping the signup field sent no signup_form_start beacon (form starts would read 0)`);
  }
  await input.fill("");
  return problems;
}

/**
 * A journey that lands on Vercel's login or protection page, or anywhere off
 * our site, is a failure, never a pass. Without this, a protected preview
 * with no working bypass secret showed "Log in to Vercel" and a journey whose
 * checks found nothing to object to passed (2026-12-05).
 */
async function onOurSite(page) {
  const here = new URL(page.url());
  if (here.protocol === "about:") return null; // never loaded (a timeout is reported on its own)
  const title = await page.title().catch(() => "");
  const text = (await page.locator("body").innerText().catch(() => "")) || "";
  const wall = /log in to vercel|authentication required|vercel authentication|deployment protection|this deployment is protected/i;
  if (here.origin !== BASE_ORIGIN || /(^|\.)vercel\.com$/.test(here.hostname)) {
    return `left our site for ${here.origin}${here.pathname} (Vercel login or protection page; check VERCEL_AUTOMATION_BYPASS_SECRET)`;
  }
  if (wall.test(title) || wall.test(text.slice(0, 2000))) {
    return `landed on Vercel's login or protection page ("${(title.match(wall) || text.match(wall))[0]}"); check VERCEL_AUTOMATION_BYPASS_SECRET`;
  }
  return null;
}

/** Goes to a path on our site and throws if it lands anywhere else. */
async function open(page, path, opts) {
  if (page.funnelEvents) page.funnelEvents.length = 0;
  await page.goto(url(path), opts);
  const p = await onOurSite(page);
  if (p) throw new Error(p);
  const b = await built(page);
  if (b) throw new Error(b);
}

/**
 * Pages that build a league stream a "Building your league" screen first
 * (BuildingPage, main[aria-busy="true"]) inside a Suspense boundary. After a
 * client-side tap, waitForURL resolves when the URL changes and networkidle is
 * already reached, so a check that reads the page right away reads the
 * building screen, not the page (incident #470). Every read waits here first.
 * A page still building after BUILD_TIMEOUT_MS is a real fault and is named.
 */
const BUILD_TIMEOUT_MS = 60_000;
// A navigation awaited only to "commit" has no HTML yet, so "nothing is busy" is not enough: the document must have finished streaming.
async function built(page) {
  const t0 = Date.now();
  try {
    await page.waitForFunction(() => document.readyState !== "loading" && !document.querySelector('[aria-busy="true"]'), null, { timeout: BUILD_TIMEOUT_MS });
  } catch {
    return `page still building after ${Math.round((Date.now() - t0) / 1000)} s`;
  }
  return null;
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

/**
 * Nothing fixed in the viewport sits on page text at rest (issue #260: the
 * What's new and Feedback pills covered the first decision on phones in
 * four council runs). Every visible element with position: fixed (not the
 * top bar, not an overlay the user opened) is measured against every text
 * box in the first screen; any intersection fails. Class guard: a new
 * floater on any page fails here, not in a council run.
 */
async function nothingFloatsOverContent(page) {
  const hits = await page.evaluate(() => {
    const vis = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
    const floaters = [];
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" || cs.visibility === "hidden" || cs.display === "none") continue;
      if (el.closest("header") || el.getAttribute("role") === "dialog" || el.closest("[role=dialog]")) continue;
      const r = el.getBoundingClientRect();
      if (vis(r)) floaters.push({ el, r });
    }
    const out = [];
    if (!floaters.length) return out;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.textContent.trim()) continue;
      const host = n.parentElement;
      if (!host || host.closest("header")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const tr of range.getClientRects()) {
        if (!vis(tr)) continue;
        for (const f of floaters) {
          if (f.el.contains(host)) continue;
          const x = Math.min(tr.right, f.r.right) - Math.max(tr.left, f.r.left);
          const y = Math.min(tr.bottom, f.r.bottom) - Math.max(tr.top, f.r.top);
          if (x > 1 && y > 1) {
            out.push(`"${(f.el.innerText || f.el.tagName).trim().slice(0, 24)}" covers "${n.textContent.trim().slice(0, 40)}"`);
            if (out.length >= 3) return out;
          }
        }
      }
    }
    return out;
  });
  return hits.length ? `a floating element covers page text: ${hits.join("; ")}` : null;
}

// Signed-in journeys (launch gate, 2026-12-04). With HEALTH_TOKEN set, the
// runner signs in as the fixed test account through /api/ops/journey-signin
// (src/lib/auth/journey-signin.ts) and walks /home, every league page and
// Coach the way a new user does. Without it they are skipped with a notice.
// On a PR preview the workflow passes the protection bypass secret as
// JOURNEY_SIGNIN_TOKEN instead (#593); the preview's route accepts it.
const HEALTH_TOKEN = process.env.HEALTH_TOKEN || process.env.JOURNEY_SIGNIN_TOKEN || "";
// Local runs can reuse a saved signed-in browser state instead.
const STORAGE_STATE = process.env.JOURNEY_STORAGE_STATE || "";
const CAN_SIGN_IN = Boolean(HEALTH_TOKEN || STORAGE_STATE);
// A one-time link another run spent (see signIn). Matches the /auth/confirm
// error text "That sign-in link expired or was already used."
const SPENT_LINK = /expired or was already used/i;
const SIGNIN_TRIES = 4;

async function signIn(page) {
  if (STORAGE_STATE) {
    await open(page, "/home", { waitUntil: "networkidle", timeout: 90_000 });
    return;
  }
  // Every journey run signs in the same test account, and minting a new
  // one-time link spends the one before it. Runs overlap (main merges land
  // three deployments inside a minute, PR previews build in parallel), so a
  // run can click a link another run just spent and land on /login with
  // "expired or was already used" (main 2f47261 and 967d58a, 2026-12-14).
  // That is not a product fault: mint a fresh link and try again. Any other
  // /login error still fails the journey.
  for (let attempt = 1; ; attempt++) {
    const res = await page.request.post(url("/api/ops/journey-signin?next=/home"), {
      headers: { authorization: `Bearer ${HEALTH_TOKEN}` },
    });
    if (!res.ok()) throw new Error(`journey sign-in returned ${res.status()}`);
    const { confirm_url } = await res.json();
    await page.goto(BYPASS ? url(new URL(confirm_url).pathname + new URL(confirm_url).search) : confirm_url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator("button, input[type=submit]").first().click();
    await page.waitForURL((u) => /^\/(home|login)\b/.test(u.pathname), { timeout: 60_000 });
    const landed = new URL(page.url());
    if (landed.pathname.startsWith("/home")) break;
    const reason = landed.searchParams.get("error") || "no reason given";
    if (attempt >= SIGNIN_TRIES || !SPENT_LINK.test(reason)) {
      throw new Error(`journey sign-in landed on /login after ${attempt} link(s): ${reason}`);
    }
    console.log(`[journeys] sign-in link spent by a parallel run (try ${attempt} of ${SIGNIN_TRIES}); minting a new one`);
    await page.waitForTimeout(1500 + Math.floor(Math.random() * 3500));
  }
  await page.waitForLoadState("networkidle", { timeout: 90_000 }).catch(() => {});
  const b = await built(page);
  if (b) throw new Error(`/home: ${b}`);
}

/**
 * /home lineup moves: each "Make N change: start X for Y" line with the
 * "Fix <league>" link under it (/lineup/<leagueId>?u=<username>). Returns the
 * league page href the same user would open.
 */
async function homeMoves(page) {
  return page.evaluate(() => {
    const text = document.body.innerText;
    const fixes = [...document.querySelectorAll("a[href*='/lineup/']")]
      .map((a) => ({ label: a.innerText.replace(/^fix\s+/i, "").replace(/\s*\u2192\s*$/, "").trim(), href: a.getAttribute("href") }))
      .filter((f) => /^\/lineup\/\d+/.test(f.href));
    const out = [];
    for (const f of fixes) {
      const at = text.indexOf(`Fix ${f.label}`);
      if (at < 0) continue;
      const before = text.slice(0, at);
      const m = [...before.matchAll(/Make \d+ changes?: ([^\n]+)/g)].pop();
      const u = new URL(f.href, location.origin);
      const leagueId = u.pathname.split("/")[2];
      const username = u.searchParams.get("u") || "";
      out.push({
        league: f.label,
        leagueId,
        move: m ? m[1].trim() : null,
        href: `/leagues/${leagueId}${username ? `?username=${encodeURIComponent(username)}` : ""}`,
      });
    }
    return out;
  });
}

/** /home renders at least one league tile. */
async function homeTileCount(page) {
  return page.locator("a[href*='/leagues/']").count();
}

/** Top of the first /home team tile, in px from the viewport top (null when none). */
async function firstTileTop(page) {
  return page.evaluate(() => {
    const a = [...document.querySelectorAll("a[href*='/leagues/']")].find((el) => !el.closest("header"));
    return a ? Math.round(a.getBoundingClientRect().top) : null;
  });
}

/** The first /home team tile starts below the top bar, never under it (#260). */
async function firstTileUnderBar(page) {
  const r = await page.evaluate(() => {
    const header = document.querySelector("header");
    const a = [...document.querySelectorAll("a[href*='/leagues/']")].find((el) => !el.closest("header"));
    if (!header || !a) return null;
    return { bar: Math.round(header.getBoundingClientRect().bottom), tile: Math.round(a.getBoundingClientRect().top) };
  });
  if (!r) return null;
  return r.tile < r.bar - 1 ? `the first team tile (${r.tile}px) starts under the top bar (${r.bar}px)` : null;
}

/**
 * The lineup page an email or /home lineup button opens (/lineup/{id}). Live
 * data decides the state, so the checks follow it:
 * - A change to make ("Fix"): the page is the fix step. The changes are listed
 *   as steps, the league-name check sits above the Sleeper button, Sleeper is
 *   the first and only filled button, and the long call paragraph is gone
 *   (Isaiah, 2026-12-05: "email says to fix as CTA, so I expect next screen to
 *   be a spot I fix it").
 * - Nothing to change: our league page is the main button (Isaiah, 2026-12-04),
 *   Sleeper is a plain secondary link, and the tap lands on the league page.
 * Either way no Sleeper label names a league and nothing scrolls sideways.
 */
async function lineupPageJourney(page, width, id, nameRe) {
  const problems = [];
  await open(page, `/lineup/${id}?u=${USER}`, { waitUntil: "networkidle", timeout: 90_000 });
  for (const check of [noHorizontalScroll, noErrorBoundary, nothingFloatsOverContent]) {
    const p = await check(page);
    if (p) problems.push(`${width}: ${p}`);
  }
  const links = await page.locator("main a").evaluateAll((as) => as.map((a) => ({ href: a.getAttribute("href") || "", text: (a.innerText || "").trim(), action: a.getAttribute("data-action"), cls: a.className || "" })));
  const body = await page.locator("main").innerText();
  for (const l of links.filter((l) => /sleeper\.(com|app)/.test(l.href))) {
    if (l.action !== "sleeper") problems.push(`a Sleeper link is not the marked one: "${l.text}"`);
    if ((nameRe && nameRe.test(l.text)) || /^open .* in sleeper/i.test(l.text)) problems.push(`Sleeper link promises a league: "${l.text}"`);
  }
  const promise = body.match(/open [^.\n]{0,40} in Sleeper/i);
  if (promise) problems.push(`copy promises to open a league in Sleeper: "${promise[0]}"`);
  const firstMain = links.find((l) => l.action);
  const vh = page.viewportSize().height;
  const fix = (await page.locator('main [data-section="steps"] li').count()) > 0;
  if (fix) {
    const steps = await page.locator('main [data-section="steps"] li').allInnerTexts();
    if (!steps.every((s) => /^(Start|Put|Fill|Replace) /.test(s.trim()))) problems.push(`a step does not open with the move: ${steps.join(" | ")}`);
    if (!firstMain || firstMain.action !== "sleeper") problems.push(`first action on the fix page is "${firstMain?.text}", not the Sleeper button`);
    const filled = links.filter((l) => /\bbg-accent\b/.test(l.cls));
    if (filled.length !== 1 || filled[0].action !== "sleeper") problems.push(`filled buttons on the fix page: ${filled.map((l) => l.text).join(", ") || "none"}`);
    const check = body.search(/check that the top of Sleeper says/i);
    const btnAt = body.search(/Make (the change|these changes) in Sleeper/);
    if (check < 0) problems.push("no league-name check on the fix page");
    if (btnAt < 0) problems.push("the Sleeper button does not say to make the change");
    if (check >= 0 && btnAt >= 0 && check > btnAt) problems.push("the league-name check sits below the Sleeper button");
    if (/Make \d+ changes?:/.test(body)) problems.push("the fix page repeats the long call paragraph");
    const btn = page.locator('main a[data-action="sleeper"]');
    const box = await btn.boundingBox();
    if (!box || box.y + box.height > vh * 1.5) problems.push(`Sleeper button is ${box ? Math.round(box.y) : "?"}px down (viewport ${vh})`);
    await btn.scrollIntoViewIfNeeded();
    const p = await uncovered(page, btn, "Sleeper button");
    if (p) problems.push(p);
    const league = links.find((l) => l.action === "league");
    if (!league || !league.href.startsWith(`/leagues/${id}`)) problems.push(`no secondary link to our league page (${league?.href})`);
    return problems;
  }
  const primary = links.find((l) => l.action === "primary");
  if (!primary) problems.push("no main action on the lineup page");
  else {
    if (!primary.href.startsWith(`/leagues/${id}`)) problems.push(`main action opens ${primary.href}, not our league page`);
    if (/sleeper/i.test(primary.text) || /sleeper\.(com|app)/.test(primary.href)) problems.push(`main action sends to Sleeper: "${primary.text}"`);
  }
  if (firstMain && firstMain.action !== "primary") problems.push(`first action on the page is "${firstMain.text}", not our league page`);
  if (/make the change|before you change/i.test(body)) problems.push("a page with nothing to change says to change something");
  if (primary) {
    const btn = page.locator('main a[data-action="primary"]');
    const box = await btn.boundingBox();
    if (!box || box.y + box.height > vh * 1.5) problems.push(`main action is ${box ? Math.round(box.y) : "?"}px down (viewport ${vh})`);
    await btn.scrollIntoViewIfNeeded();
    const p = await uncovered(page, btn, "main action");
    if (p) problems.push(p);
    await Promise.all([page.waitForURL(new RegExp(`/leagues/${id}`), { timeout: 90_000 }), btn.click()]);
    await page.waitForLoadState("networkidle", { timeout: 90_000 }).catch(() => {});
    const still = await built(page);
    if (still) problems.push(`after tapping the main action: ${still}`);
    const err = await noErrorBoundary(page);
    if (err) problems.push(`after tapping the main action: ${err}`);
    if (nameRe && !nameRe.test(await page.locator("main, body").first().innerText())) problems.push(`league page after the tap does not name ${nameRe.source}`);
  }
  return problems;
}

const JOURNEYS = [
  {
    id: "signed-in-home",
    pillar: "home",
    signedIn: true,
    story: "A new user signs in from the email link and lands on /home.",
    async run(page, width) {
      const problems = [];
      const t0 = Date.now();
      await signIn(page);
      const secs = (Date.now() - t0) / 1000;
      if (secs > 20) problems.push(`sign-in to a loaded /home took ${secs.toFixed(1)} s`);
      for (const check of [noHorizontalScroll, noErrorBoundary, nothingFloatsOverContent]) {
        const p = await check(page);
        if (p) problems.push(p);
      }
      if ((await homeTileCount(page)) === 0) problems.push("/home shows no league tiles");
      // /account is the other signed-in page the pills sat on (#260).
      await open(page, "/account", { waitUntil: "networkidle", timeout: 60_000 });
      const acct = await nothingFloatsOverContent(page);
      if (acct) problems.push(`/account: ${acct}`);
      await open(page, "/home", { waitUntil: "networkidle", timeout: 90_000 });
      // The first team tile sits directly under the top bar on the first
      // screen, nothing over it (#260, design-qa on #579).
      const fold = await firstTileUnderBar(page);
      if (fold) problems.push(fold);
      // What's new opens over /home and Close puts the page back as it was.
      const whatsNew = page.locator("[data-header-extra=whats-new]");
      if (await whatsNew.count()) {
        const before = await firstTileTop(page);
        await whatsNew.first().click();
        const note = page.getByRole("dialog", { name: "What's new" });
        if (!(await note.isVisible().catch(() => false))) problems.push("What's new did not open on /home");
        await page.screenshot({ path: join(OUT, `signed-in-home-whatsnew-${width}.png`) }).catch(() => {});
        await note.getByRole("button", { name: "Close" }).click().catch(() => {});
        if (await note.isVisible().catch(() => false)) problems.push("What's new Close left the note open on /home");
        const after = await firstTileTop(page);
        if (before != null && after != null && Math.abs(after - before) > 1) problems.push(`What's new moved the first team tile (${before}px to ${after}px)`);
      }
      return problems;
    },
  },
  {
    id: "checkout-closed",
    pillar: "billing",
    signedIn: true,
    story: "Nothing is for sale (Isaiah, 2026-12-22: turn off checkout, make it all free for now). A signed-in user who still reaches checkout is refused for every plan.",
    async run(page, width) {
      const problems = [];
      await signIn(page);
      await open(page, "/account", { waitUntil: "networkidle", timeout: 90_000 });
      if (new URL(page.url()).pathname !== "/account") problems.push(`signed-in /account ended on ${new URL(page.url()).pathname}`);
      const body = await page.locator("body").innerText();
      const offer = body.match(/\$\d+[^\n]*|start (the|your)[^\n]*trial|day pass/i);
      if (offer) problems.push(`/account still offers something for sale: "${offer[0]}"`);
      for (const plan of ["pro_monthly", "pro_annual", "day_pass"]) {
        // From the page, so it carries the signed-in cookies a real buyer's tap would.
        const r = await page.evaluate(async (p) => {
          const res = await fetch("/api/checkout", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ plan: p }),
            redirect: "manual",
          });
          return { status: res.status, type: res.type, text: res.type === "opaqueredirect" ? "" : (await res.text()).slice(0, 200) };
        }, plan);
        console.log(`    checkout-closed ${width} ${plan}: ${r.status} ${r.type} ${r.text}`);
        if (r.status !== 403 || !/nothing is on sale/i.test(r.text)) problems.push(`checkout did not refuse ${plan}: ${r.status} ${r.type} ${r.text}`);
      }
      return problems;
    },
  },
  {
    id: "signed-in-skips-homepage",
    pillar: "signup-onboarding",
    signedIn: true,
    story: "Isaiah, signed in, types dynastygeneral.app and expects his own teams, not the signup page (2026-12-08).",
    async run(page) {
      const problems = [];
      await signIn(page);
      // The bare homepage, with ad tags: a signed-in visitor lands on /home and keeps the tags.
      await open(page, "/?utm_source=journey&utm_campaign=signed-in-check", { waitUntil: "networkidle", timeout: 90_000 });
      const here = new URL(page.url());
      if (here.pathname !== "/home") problems.push(`signed-in visit to / ended on ${here.pathname}, not /home`);
      if (here.searchParams.get("utm_campaign") !== "signed-in-check") problems.push(`utm tags dropped on the way to /home (${here.search})`);
      const body = (await page.locator("body").innerText().catch(() => "")) || "";
      for (const bad of [/show me what i built/i, /made-up leagues/i, /no login/i, /your sleeper username/i]) {
        if (bad.test(body)) problems.push(`signed-in user still sees signed-out copy "${bad.source}"`);
      }
      for (const check of [noHorizontalScroll, noErrorBoundary]) {
        const p = await check(page);
        if (p) problems.push(p);
      }
      // /pricing's "See your teams" opens /home for a signed-in user.
      await open(page, "/pricing", { waitUntil: "networkidle", timeout: 60_000 });
      const teams = page.getByRole("link", { name: /see your teams/i }).first();
      if (await teams.count()) {
        await Promise.all([page.waitForURL(/\/(home|leagues)(\?|$)/, { timeout: 90_000 }).catch(() => {}), teams.click()]);
        const p = new URL(page.url()).pathname;
        if (p !== "/home" && p !== "/leagues") problems.push(`/pricing "See your teams" opened ${p} for a signed-in user`);
      }
      // The team can still review the public homepage while signed in.
      await open(page, "/?view=public", { waitUntil: "networkidle", timeout: 60_000 });
      if (new URL(page.url()).pathname !== "/") problems.push("/?view=public did not keep the public homepage");
      // Leave the shot on /home, the page this journey is about.
      await open(page, "/", { waitUntil: "networkidle", timeout: 90_000 });
      return problems;
    },
  },
  {
    id: "league-page-matches-home",
    pillar: "league-page",
    signedIn: true,
    knownOpen: [],
    story: "A signed-in user sees a lineup move on /home, opens that league, and sees the same move.",
    async run(page, width) {
      const problems = [];
      await signIn(page);
      const tiles = (await homeMoves(page)).filter((t) => t.move);
      if (tiles.length === 0) return []; // no lineup move on /home this week: nothing to compare
      for (const t of tiles) {
        await open(page, t.href, { waitUntil: "networkidle", timeout: 90_000 });
        for (const check of [noHorizontalScroll, noErrorBoundary]) {
          const p = await check(page);
          if (p) problems.push(`${t.league}: ${p}`);
        }
        const body = await page.locator("main, body").first().innerText();
        const names = movePlayers(t.move);
        const missing = names.filter((n) => !namesPlayer(body, n));
        if (names.length && missing.length === names.length) {
          problems.push(`${t.league}: KNOWN_OPEN#298 /home says "${t.move}" but the league page names none of ${names.join(", ")}`);
        }
        const leadWindow = body.slice(0, 1500);
        if (/nothing to trade this week/i.test(leadWindow) && !names.some((n) => namesPlayer(leadWindow, n))) {
          problems.push(`${t.league}: KNOWN_OPEN#298 leads with "Nothing to trade this week" while /home has "${t.move}"`);
        }
        if (width === "phone") break; // phone checks the first league only; desktop walks every one
      }
      return problems;
    },
  },
  {
    id: "coach-knows-home-move",
    pillar: "coach",
    signedIn: true,
    phoneOnly: true,
    story: "On a phone, a signed-in user asks Coach about the move /home gave them.",
    async run(page) {
      const problems = [];
      await signIn(page);
      const t = (await homeMoves(page)).find((x) => x.move && movePlayers(x.move).length);
      if (!t) return []; // no lineup move on /home this week
      const u = new URL(t.href, BASE);
      const coachPath = `${u.pathname.replace(/\/$/, "")}/coach${u.search}`;
      await open(page, coachPath, { waitUntil: "networkidle", timeout: 90_000 });
      const box = page.locator("textarea").first();
      if ((await box.count()) === 0) return [`${t.league}: no Coach box on ${coachPath}`];
      await box.waitFor({ state: "visible", timeout: 60_000 });
      await page.waitForFunction(() => { const el = document.querySelector("textarea"); return el && !el.disabled; }, null, { timeout: 90_000 });
      await box.scrollIntoViewIfNeeded();
      const cover = await uncovered(page, box, "Coach box");
      if (cover) problems.push(cover);
      const font = await box.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      if (font < 16) problems.push(`Coach box font is ${font}px, so iOS zooms on tap`);
      const q = "What lineup change should I make this week?";
      const names = movePlayers(t.move);
      if (!MODEL_CALLS) {
        // No paid model call here: the box, typing and the reply render are
        // checked against a stubbed answer. The nightly run asks the real
        // Coach and checks it names the move.
        await page.route(/\/api\/coach\/\d+(\?|$)/, async (route) => {
          if (route.request().method() !== "POST") return route.continue();
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ reply: `Stubbed answer for the journey check, no model call: ${t.move}` }),
          });
        });
      }
      await box.tap();
      await box.fill("");
      await page.keyboard.type(q);
      if ((await box.inputValue()) !== q) problems.push("typing into the Coach box on a phone did not land");
      const t0 = Date.now();
      await page.getByRole("button", { name: /^send$/i }).first().click();
      await page.waitForFunction(() => { const el = document.querySelector("textarea"); return el && !el.disabled; }, null, { timeout: 60_000 }).catch(() => problems.push("Coach did not answer within 60 s"));
      const secs = (Date.now() - t0) / 1000;
      const body = await page.locator("body").innerText();
      const reply = body.slice(Math.max(0, body.lastIndexOf(q) + q.length));
      if (body.lastIndexOf(q) < 0 || reply.trim().length < 40) problems.push("no Coach reply appeared under the question");
      if (secs > 30) problems.push(`Coach took ${secs.toFixed(1)} s to answer`);
      if (!MODEL_CALLS) return problems;
      if (/(not|aren't|isn't) in my context|don't have (your|the) (lineup|matchup)/i.test(reply)) {
        problems.push(`${t.league}: KNOWN_OPEN#393 Coach says lineup data is not in its context`);
      } else if (names.length && !names.some((n) => namesPlayer(reply, n))) {
        problems.push(`${t.league}: KNOWN_OPEN#393 /home says "${t.move}" but Coach names none of ${names.join(", ")}`);
      }
      return problems;
    },
  },
  {
    id: "coach-connection-drops",
    pillar: "coach",
    signedIn: true,
    story: "Isaiah sends Coach a trade question and the connection drops before the answer comes back (Dec 11, Dynasty Disasters: a red \"Failed to fetch\").",
    async run(page) {
      const problems = [];
      await signIn(page);
      const q = "Chris is offering to buy Stroud to protect the 1st he owns. What should I ask for?";
      const saved = "Ask for Loveland plus his 2027 2nd. He is paying for the 1st, not for Stroud.";
      // Two cases, no model call: (1) nothing reached the server; (2) the
      // server finished and saved the reply, but the browser never got it.
      for (const savedOnServer of [false, true]) {
        let posted = false;
        await page.route(/\/api\/coach\/\d+(\?|$)/, async (route) => {
          if (route.request().method() !== "POST") return route.continue();
          posted = true;
          await route.abort("connectionreset");
        });
        await page.route(/\/api\/coach\/\d+\/history/, async (route) => {
          if (route.request().method() !== "GET") return route.continue();
          const now = Date.now();
          const messages = posted && savedOnServer
            ? [{ role: "user", content: q, ts: now - 1000 }, { role: "assistant", content: saved, ts: now - 1000 }]
            : [];
          await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ messages }) });
        });
        await open(page, `/leagues/${LEAGUES[0]}/coach?username=${USER}`, { waitUntil: "networkidle", timeout: 90_000 });
        await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/coach/i.test(k)) localStorage.removeItem(k); });
        await page.reload({ waitUntil: "networkidle", timeout: 90_000 });
        const box = page.locator("textarea").first();
        await box.waitFor({ state: "visible", timeout: 60_000 });
        await page.waitForFunction(() => { const el = document.querySelector("textarea"); return el && !el.disabled; }, null, { timeout: 90_000 });
        await box.fill(q);
        await page.getByRole("button", { name: /^send$/i }).first().click();
        await page.waitForFunction(() => { const el = document.querySelector("textarea"); return el && !el.disabled; }, null, { timeout: 30_000 })
          .catch(() => problems.push("Coach stayed busy after the connection dropped"));
        const body = await page.locator("body").innerText();
        const label = savedOnServer ? "reply saved on the server" : "nothing saved";
        if (/failed to fetch|load failed|networkerror/i.test(body)) problems.push(`${label}: the page shows the browser's raw error`);
        if (savedOnServer) {
          if (!body.includes(saved)) problems.push(`${label}: the saved reply was not recovered`);
        } else {
          if (!/connection dropped/i.test(body)) problems.push(`${label}: no plain sentence saying the connection dropped`);
          if ((await box.inputValue()) !== q) problems.push(`${label}: the question is not back in the box`);
          const err = page.getByText(/connection dropped/i).first();
          if (await err.count()) {
            const cover = await uncovered(page, err, "Coach error");
            if (cover) problems.push(cover);
          }
        }
        await page.unrouteAll({ behavior: "ignoreErrors" });
      }
      return problems;
    },
  },
  {
    id: "coach-budget-paused",
    pillar: "coach",
    signedIn: true,
    story: "Isaiah asks Coach a question after the day's model budget ran out (Dec 15: the route answered the raw code \"budget_exceeded\").",
    async run(page) {
      const problems = [];
      await signIn(page);
      const q = "Should I start Kincaid or Kraft this week?";
      // No model call: the route's 503 is stubbed in the shape budgetPausedBody
      // returns (evals/budget-paused.test.ts locks the server side).
      const sentence = "Coach is paused until 6:00 PM CT. Today's analysis budget is used up.";
      await page.route(/\/api\/coach\/\d+(\?|$)/, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: sentence, message: sentence, code: "budget_exceeded", reopens_at: new Date().toISOString() }),
        });
      });
      await open(page, `/leagues/${LEAGUES[0]}/coach?username=${USER}`, { waitUntil: "networkidle", timeout: 90_000 });
      await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/coach/i.test(k)) localStorage.removeItem(k); });
      await page.reload({ waitUntil: "networkidle", timeout: 90_000 });
      const box = page.locator("textarea").first();
      await box.waitFor({ state: "visible", timeout: 60_000 });
      await page.waitForFunction(() => { const el = document.querySelector("textarea"); return el && !el.disabled; }, null, { timeout: 90_000 });
      await box.fill(q);
      await page.getByRole("button", { name: /^send$/i }).first().click();
      await page.waitForFunction(() => { const el = document.querySelector("textarea"); return el && !el.disabled; }, null, { timeout: 30_000 })
        .catch(() => problems.push("Coach stayed busy after the budget pause"));
      const body = await page.locator("body").innerText();
      if (/budget_exceeded/.test(body)) problems.push("the page shows the raw code budget_exceeded");
      if (!body.includes("paused until")) problems.push("no plain sentence saying Coach is paused and when it reopens");
      if ((await box.inputValue()) !== q) problems.push("the question is not back in the box");
      const err = page.getByText(/paused until/i).first();
      if (await err.count()) {
        const cover = await uncovered(page, err, "Coach budget message");
        if (cover) problems.push(cover);
      }
      await page.unrouteAll({ behavior: "ignoreErrors" });
      return problems;
    },
  },
  {
    id: "league-page-first-move",
    pillar: "league-page",
    knownOpen: [],
    story: "A league-mate taps a league link from the email, signed out.",
    async run(page, width) {
      const problems = [];
      for (const id of LEAGUES) {
        await open(page, `/leagues/${id}?username=${USER}`, { waitUntil: "networkidle", timeout: 90_000 });
        for (const check of [noHorizontalScroll, noErrorBoundary, nothingFloatsOverContent]) {
          const p = await check(page);
          if (p) problems.push(`${id}: ${p}`);
        }
        // The journey is about a manager's own league. A name that is not in
        // the league is a journey setup error, said plainly, not a 30s crash.
        if (await page.getByText(new RegExp(`no team for ${USER}`, "i")).count()) {
          problems.push(`${id}: ${USER} has no team in this league, so the journey cannot check it (set the leagues input to ${USER}'s leagues)`);
          continue;
        }
        // The lead decision card opens with "WEEK N · YOUR SEASON"; its headline is the next element.
        const label = page.getByText(/week \d+ \u00b7 your season/i).first();
        // A missing lead card is a failure at every width. Before 2026-12-05
        // the desktop run read an empty headline and passed.
        if (!(await label.count())) {
          problems.push(`${id}: no "Week N · Your season" lead card on the page`);
          continue;
        }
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
        // One fold screenshot per league, so a PR can show each real league it touches.
        await page.screenshot({ path: join(OUT, `league-${id}-${USER}-${width}.png`) }).catch(() => {});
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
    id: "lineup-page-stays-in-app",
    pillar: "lineup-waivers",
    story: "Isaiah taps \"Check 12 Man.\" on /home, reads the lineup call, and wants more (2026-12-04).",
    async run(page, width) {
      // 12 Man. for the fixture user; another user's first league otherwise.
      const id = process.env.JOURNEY_LINEUP_LEAGUE || LEAGUES[0];
      return lineupPageJourney(page, width, id, id === FIXTURE_LEAGUES[0] ? /12 Man/ : null);
    },
  },
  {
    id: "fix-lands-on-fix",
    pillar: "lineup-waivers",
    story: "Isaiah taps \"Fix Finders Keepers lineup\" in the Game Day email and expects to land where he makes the change (2026-12-05).",
    async run(page, width) {
      // Finders Keepers for the fixture user; another user's second league otherwise.
      const fixture = USER.toLowerCase() === FIXTURE_USER;
      const id = process.env.JOURNEY_FIX_LEAGUE || (fixture ? "1344495382889000960" : LEAGUES[1] || LEAGUES[0]);
      return lineupPageJourney(page, width, id, id === "1344495382889000960" ? /Finders Keepers/ : null);
    },
  },
  {
    id: "site-visit-to-signup",
    pillar: "marketing-site",
    story: "A visitor from an ad reads the homepage and finds the signup.",
    async run(page) {
      const problems = [];
      await open(page, "/", { waitUntil: "networkidle", timeout: 60_000 });
      for (const check of [noHorizontalScroll, noErrorBoundary, nothingFloatsOverContent]) {
        const p = await check(page);
        if (p) problems.push(p);
      }
      // /pricing is where the paid funnel lands; the pills sat on it (#260).
      await open(page, "/pricing", { waitUntil: "networkidle", timeout: 60_000 });
      const pricing = await nothingFloatsOverContent(page);
      if (pricing) problems.push(`/pricing: ${pricing}`);
      await open(page, "/", { waitUntil: "networkidle", timeout: 60_000 });
      const input = page.locator("input:not([type=hidden]), textarea").first();
      if ((await input.count()) === 0) problems.push("no signup field on the homepage");
      else {
        const box = await input.boundingBox();
        const vh = page.viewportSize().height;
        if (!box || box.y > vh * 2) problems.push(`signup field is ${Math.round((box?.y ?? 0) / vh)} screens down`);
      }
      if (!page.funnelEvents.includes("landing_view")) problems.push("homepage sent no landing_view beacon (visits would read 0)");
      problems.push(...(await formReports(page, "homepage")));
      return problems;
    },
  },
  {
    id: "signup-survives-lost-file",
    pillar: "marketing-site",
    phoneOnly: true,
    story: "A visitor on a weak phone connection opens the homepage and one of its script files drops a second in; the signup form is still there (incident #1092, Dec 22).",
    async run(page) {
      const problems = [];
      const ctx = page.context();
      // The crash report is answered here: a file this journey dropped is not a production fault.
      let reports = 0;
      await ctx.route((u) => u.pathname === "/api/ops/client-error", (route) => {
        reports++;
        return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
      });
      const files = new Set();
      const seen = (r) => { if (/\/_next\/static\/chunks\/[^?]+\.js/.test(r.url())) files.add(new URL(r.url()).pathname); };
      page.on("request", seen);
      await open(page, "/", { waitUntil: "networkidle", timeout: 60_000 });
      page.off("request", seen);
      if (files.size === 0) problems.push("the homepage asked for no script files, so nothing was tested");
      // `drops` failures of one file, each a second after it is asked for, on a fresh tab.
      const visit = async (file, drops) => {
        const tab = await ctx.newPage();
        let left = drops;
        let loads = 0;
        tab.on("load", () => loads++);
        await tab.route((u) => u.pathname === file, async (route) => {
          if (left <= 0) return route.fallback();
          left--;
          await new Promise((r) => setTimeout(r, 1000));
          return route.abort().catch(() => {});
        });
        await tab.goto(url("/"), { waitUntil: "load", timeout: 60_000 });
        await tab.waitForTimeout(2500);
        await tab.waitForLoadState("load");
        const form = await tab.locator('input[name="sleeper_username"]').first().isVisible().catch(() => false);
        const text = await tab.locator("body").innerText().catch(() => "");
        const result = { form, errorPage: /something went wrong/i.test(text), loads };
        await tab.close();
        return result;
      };
      const each = async (drops) => {
        const out = [];
        const todo = [...files];
        await Promise.all([0, 1, 2, 3].map(async () => {
          for (let f = todo.pop(); f; f = todo.pop()) out.push({ file: f.split("/").pop(), ...(await visit(f, drops)) });
        }));
        return out;
      };
      const once = await each(1);
      for (const r of once) {
        if (r.errorPage || !r.form) problems.push(`${r.file} dropped once: ${r.errorPage ? "error page" : "no signup form"}`);
      }
      const recovered = once.filter((r) => r.loads > 1).length;
      if (recovered && !reports) problems.push(`${recovered} dropped file(s) crashed the page and none was reported`);
      // A file that never loads must end on the error page, not reload forever.
      for (const r of await each(Infinity)) {
        if (r.loads > 2) problems.push(`${r.file} never loads: the page loaded ${r.loads} times`);
      }
      console.log(`  signup-survives-lost-file: ${files.size} files, ${recovered} needed a reload`);
      return problems;
    },
  },
  {
    id: "ad-arm-lands",
    pillar: "marketing-site",
    story: "A manager taps one of the homepage message-test ads (bet 1, arms A to D) and lands on that arm with the signup button in view; arm D is the founder-story page.",
    async run(page) {
      // Headlines: src/lib/landing/message-test.ts (MESSAGE_ARMS).
      const ARMS = {
        "arm-a": "Don't let one lineup call end your season.",
        "arm-b": "See where every one of your teams really stands.",
        "arm-c": "Out of the playoffs? Your next season starts now.",
        "arm-d": "I wanted an analyst for my fantasy teams. So I built one.",
      };
      const problems = [];
      for (const [arm, headline] of Object.entries(ARMS)) {
        await open(page, `/?utm_source=meta&utm_medium=paid&utm_campaign=msg-test-1&utm_content=${arm}`, { waitUntil: "networkidle", timeout: 60_000 });
        for (const check of [noHorizontalScroll, noErrorBoundary]) {
          const p = await check(page);
          if (p) problems.push(`${arm}: ${p}`);
        }
        const h1 = ((await page.locator("h1").first().textContent().catch(() => "")) || "").trim();
        if (h1 !== headline) problems.push(`${arm}: headline reads "${h1}", expected "${headline}"`);
        const button = page.locator("form button[type=submit]").first();
        const box = await button.boundingBox().catch(() => null);
        const vh = page.viewportSize().height;
        if (!box || box.y + box.height > vh) problems.push(`${arm}: signup button bottom at ${Math.round((box?.y ?? 0) + (box?.height ?? 0))}px, below the ${vh}px screen`);
        if (!page.funnelEvents.includes("landing_view")) problems.push(`${arm}: sent no landing_view beacon`);
        problems.push(...(await formReports(page, arm)));
        if (arm === "arm-d") {
          // The four questions each show their visual, and the plan card image loads.
          const shown = await page.locator("[data-question]").count();
          if (shown !== 4) problems.push(`arm-d: ${shown} of 4 questions render`);
          const imgOk = await page.locator('[data-question="plan"] img').evaluate((el) => el.complete && el.naturalWidth > 0).catch(() => false);
          if (!imgOk) problems.push("arm-d: the plan card image did not load");
        }
      }
      return problems;
    },
  },
  {
    id: "scout-ad-lands",
    pillar: "marketing-site",
    story: "A manager taps the 'Scout every team' ad in Meta's in-app browser, types a Sleeper username, and sees an answer right away, then every team in the league (#591, #758).",
    async run(page) {
      const problems = [];
      // The scout ad's visitors arrive in Facebook's in-app browser (99 of 105 on Dec 15).
      await page.setExtraHTTPHeaders({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0.0;FBBV/0;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBLC/en_US]" });
      // Load, not networkidle: networkidle never came on the preview in CI (run 49675226265), and the tap below only needs a hydrated form.
      await open(page, "/my-league?utm_source=journey&utm_campaign=scout-check", { waitUntil: "load", timeout: 60_000 });
      // Tap only once React owns the form, as a person on a slow phone would after the button responds.
      await page.waitForFunction(() => { const f = document.querySelector("form"); return !!f && Object.keys(f).some((k) => k.startsWith("__reactProps")); }, null, { timeout: 30_000 });
      const form = page.locator("form").first();
      await form.locator("input[name=username]").fill(USER);
      const button = form.locator("button[type=submit]");
      await Promise.all([page.waitForURL(/\/my-league\/[^/?]+/, { waitUntil: "commit", timeout: 30_000 }).catch(() => {}), button.click()]);
      // Within a second of the tap the visitor sees the scouting line or the scouted league, never the frozen form.
      const shown = await page
        .waitForFunction(
          () => /^Scouting .+'s leagues$/.test(document.querySelector('[data-testid="scouting-line"]')?.textContent?.trim() || "") || /, scouted\.$/.test(document.querySelector("h1")?.textContent?.trim() || ""),
          null,
          { timeout: 1_500 },
        )
        .then(() => true)
        .catch(() => false);
      if (!shown) problems.push("1.5 s after the tap there is no scouting line and no scouted league on screen");
      const b = await built(page);
      if (b) problems.push(`/my-league/${USER}: ${b}`);
      const h1 = ((await page.locator("h1").first().textContent().catch(() => "")) || "").trim();
      if (!/, scouted\.$/.test(h1)) problems.push(`scouted page headline reads "${h1}"`);
      if (new URL(page.url()).searchParams.get("utm_campaign") !== "scout-check") problems.push("utm tags dropped on the way to the scouted league");
      for (const check of [noHorizontalScroll, noErrorBoundary]) {
        const p = await check(page);
        if (p) problems.push(p);
      }
      return problems;
    },
  },
  {
    id: "team-type-ad-lands",
    pillar: "marketing-site",
    story: "A dynasty manager taps a 'What kind of dynasty team do you have?' ad, types a Sleeper username on /team-type, and lands on their own team's card with what its build means (2026-12-19).",
    async run(page) {
      const problems = [];
      // Team-type ads run on Meta too: walk it in Facebook's in-app browser (Dec 20: 338 of 349 scout-ad visits).
      await page.setExtraHTTPHeaders({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.38.109;FBBV/668164390;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBLC/en_US]" });
      await open(page, "/team-type?utm_source=journey&utm_campaign=team-type-check&utm_content=nine", { waitUntil: "load", timeout: 60_000 });
      const b0 = await built(page);
      if (b0) problems.push(`/team-type: ${b0}`);
      const h1 = ((await page.locator("h1").first().textContent().catch(() => "")) || "").trim();
      if (!/What kind of dynasty team/.test(h1)) problems.push(`/team-type headline reads "${h1}"`);
      const builds = await page.locator('[data-testid="nine-builds"] [data-build]').count();
      if (builds !== 9) problems.push(`/team-type shows ${builds} builds, not 9`);
      const p0 = await noHorizontalScroll(page);
      if (p0) problems.push(`/team-type: ${p0}`);
      await page.waitForFunction(() => { const f = document.querySelector("form"); return !!f && Object.keys(f).some((k) => k.startsWith("__reactProps")); }, null, { timeout: 30_000 });
      const form = page.locator("form").first();
      const button = form.locator("button[type=submit]");
      // The button sits inside the first screen: an ad visitor never scrolls to find it.
      const box = await button.boundingBox();
      const vh = page.viewportSize().height;
      if (!box || box.y + box.height > vh) problems.push(`the button is not inside the first screen (bottom ${box ? Math.round(box.y + box.height) : "none"} of ${vh})`);
      await form.locator("input[name=username]").fill(USER);
      await Promise.all([page.waitForURL(/\/my-league\/[^/?]+/, { waitUntil: "commit", timeout: 30_000 }).catch(() => {}), button.click()]);
      await page.waitForSelector('[data-testid="build-meaning"]', { timeout: 45_000 }).catch(() => {});
      const b = await built(page);
      if (b) problems.push(`/my-league/${USER}: ${b}`);
      const means = await page.locator('[data-testid="build-meaning"]').count();
      if (means !== 1) problems.push(`the scouted league shows ${means} "What it means" blocks, not 1 on your own card`);
      const url = new URL(page.url());
      if (url.hash !== "#you") problems.push(`the result opened at "${url.hash}", not at your own team`);
      if (!(await page.locator("#you").count())) problems.push("no #you anchor on the scouted league");
      if (url.searchParams.get("utm_campaign") !== "team-type-check") problems.push("utm tags dropped on the way to the scouted league");
      for (const check of [noHorizontalScroll, noErrorBoundary]) {
        const p = await check(page);
        if (p) problems.push(p);
      }
      return problems;
    },
  },
  {
    id: "scout-form-before-script",
    pillar: "marketing-site",
    phoneOnly: true,
    story: "A manager on a slow phone in Instagram's in-app browser types a Sleeper username on /team-type and taps before the page's script has loaded (about 2 s on Slow 4G), and still lands on their own team with the ad's tags (Dec 20).",
    async run(page) {
      const problems = [];
      await page.setExtraHTTPHeaders({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 360.0.0.30.109 (iPhone15,3; iOS 18_1; en_US; en; scale=3.00; 1290x2796)" });
      // Hold the page's script back, so the form is the bare HTML a visitor taps before hydration.
      const block = (route) => route.abort();
      await page.route("**/_next/static/chunks/**", block);
      await page.goto(url("/team-type?utm_source=journey&utm_campaign=before-script"), { waitUntil: "load", timeout: 60_000 });
      const form = page.locator("form").first();
      await form.locator("input[name=username]").fill(USER);
      await page.unroute("**/_next/static/chunks/**", block);
      await Promise.all([page.waitForURL(/\/my-league\/[^/?#]+/, { waitUntil: "commit", timeout: 30_000 }).catch(() => {}), form.locator("button[type=submit]").click()]);
      const u = new URL(page.url());
      if (u.pathname !== `/my-league/${encodeURIComponent(USER)}`) problems.push(`a tap before the script landed on ${u.pathname}${u.search}, not the scouted league`);
      if (u.searchParams.get("utm_campaign") !== "before-script") problems.push("utm tags dropped on a tap before the script");
      if (u.hash !== "#you") problems.push(`a tap before the script opened at "${u.hash}", not at your own team`);
      const b = await built(page);
      if (b) problems.push(`/my-league/${USER}: ${b}`);
      const h1 = ((await page.locator("h1").first().textContent().catch(() => "")) || "").trim();
      if (!/, scouted\.$/.test(h1)) problems.push(`scouted page headline reads "${h1}"`);
      return problems;
    },
  },
];

(async () => {
  mkdirSync(OUT, { recursive: true });
  LEAGUES = await resolveLeagues();
  console.log(`[journeys] ${USER} on leagues ${LEAGUES.join(", ")}`);
  const browser = await chromium.launch();
  const report = [];
  let failed = 0;
  const only = process.env.JOURNEY_IDS ? process.env.JOURNEY_IDS.split(",") : null;
  if (!CAN_SIGN_IN) console.log("::notice::HEALTH_TOKEN is not set, so the signed-in journeys are skipped.");
  for (const j of JOURNEYS.filter((j) => (!only || only.includes(j.id)) && (!j.signedIn || CAN_SIGN_IN))) {
    for (const w of WIDTHS.filter((w) => !j.phoneOnly || w.name === "phone")) {
      const ctx = await browser.newContext({ viewport: w.viewport, isMobile: w.isMobile, hasTouch: w.hasTouch, ...(j.signedIn && STORAGE_STATE ? { storageState: STORAGE_STATE } : {}) });
      await sendBypassHeader(ctx);
      const page = await ctx.newPage();
      await holdFunnelBeacons(ctx, page);
      const consoleErrors = [];
      page.on("pageerror", (e) => consoleErrors.push(e.message));
      let problems;
      try {
        problems = await j.run(page, w.name);
      } catch (err) {
        problems = [`journey crashed: ${err.message}`];
      }
      // Wherever the journey ended, it must still be on our site.
      const wall = await onOurSite(page);
      if (wall && !problems.some((p) => p.includes(wall))) problems.unshift(wall);
      // Known-open failures (tracked issues) are reported but do not fail the
      // run; a known-open entry that stops appearing fails it, so the list
      // shrinks as fixes land (same ratchet as evals/scenario-matrix.test.ts).
      // Only a tag listed in this journey's knownOpen is excused; a tagged
      // failure whose issue is not listed fails like any other (#411).
      const listed = (p) => (j.knownOpen ?? []).some((issue) => p.includes(`KNOWN_OPEN#${issue}`));
      const known = problems.filter(listed);
      problems = problems.filter((p) => !listed(p));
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
