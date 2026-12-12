/**
 * Meta pixel stays inside what /privacy promises (Isaiah decision card
 * 2026-12-11, "Add the Meta pixel to the public site now?" Yes).
 *
 *   npx tsx --tsconfig tsconfig.json evals/meta-pixel.test.ts
 *
 * Locks: public pages only (never a page whose URL can carry a Sleeper
 * username, never /home, league pages, Coach, /account, /admin); opt-out
 * cookie and Global Privacy Control both stop it; events carry no
 * parameters and automatic configuration is off; /privacy discloses the
 * pixel and no longer says "not used for advertising"; the footer links
 * the opt-out on every page.
 */
import { readFileSync } from "node:fs";
import {
  AD_OPT_OUT_COOKIE,
  AD_TRACKED_PATHS,
  adShareAllowed,
  isAdTrackedPath,
} from "../src/lib/ads/meta-pixel";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

// 1. Paths
for (const p of ["/", "/pricing", "/my-league", "/my-league/", "/how-it-works"]) {
  check(`tracked ${p}`, isAdTrackedPath(p));
}
for (const p of [
  "/home",
  "/leagues/123",
  "/lineup/123",
  "/account",
  "/admin/growth",
  "/my-league/izzydabomb",
  "/scout/izzydabomb",
  "/scout",
  "/privacy",
  "/api/funnel",
  "",
  null,
]) {
  check(`not tracked ${String(p)}`, !isAdTrackedPath(p));
}
for (const p of AD_TRACKED_PATHS) {
  check(`no dynamic segment in tracked path ${p}`, !/[[\]:]/.test(p));
}

// 2. Consent
check("allowed by default on /", adShareAllowed({ pathname: "/", cookie: "a=1", globalPrivacyControl: undefined }));
check(
  "opt-out cookie stops it",
  !adShareAllowed({ pathname: "/", cookie: `x=1; ${AD_OPT_OUT_COOKIE}=1`, globalPrivacyControl: false }),
);
check("GPC stops it", !adShareAllowed({ pathname: "/", cookie: "", globalPrivacyControl: true }));
check(
  "a cookie named like the opt-out but set to 0 does not opt out",
  adShareAllowed({ pathname: "/", cookie: `${AD_OPT_OUT_COOKIE}=0`, globalPrivacyControl: false }),
);

// 3. Loader: no parameters, autoConfig off, only two events
const loader = readFileSync("src/components/meta-pixel.tsx", "utf8");
check("autoConfig off before init", /"set",\s*"autoConfig",\s*false/.test(loader) && loader.indexOf("autoConfig") < loader.indexOf('"init"'));
check("track sends no parameters", /fbq\?\.\("track",\s*event\)/.test(loader));
check("no advanced matching object passed to init", /n\("init",\s*META_PIXEL_ID\)/.test(loader));
const lib = readFileSync("src/lib/ads/meta-pixel.ts", "utf8");
check("only PageView and CompleteRegistration", /MetaPixelEvent = "PageView" \| "CompleteRegistration";/.test(lib));

// 4. Privacy page tells the truth
const norm = (s: string) => s.replace(/\s+/g, " ").toLowerCase();
const privacy = norm(readFileSync("src/app/privacy/page.tsx", "utf8"));
check("privacy names the Meta pixel", privacy.includes("the meta pixel, on public pages only"));
check("privacy has the opt-out anchor", privacy.includes('id="dont-share"') && privacy.includes("<adshareoptout />"));
check("privacy mentions Global Privacy Control", privacy.includes("global privacy control"));
check("privacy no longer says not used for advertising", !privacy.includes("not used for advertising"));
check("privacy no longer says no advertising cookies", !privacy.includes("we do not set advertising cookies"));
check("privacy says email, leagues and username are never sent", privacy.includes("we never send meta your email address, your leagues or your sleeper username"));

// 5. Footer links the opt-out on every page
const footer = readFileSync("src/components/landing/footer.tsx", "utf8");
check("footer links Don't share my data", footer.includes('href="/privacy#dont-share"'));

console.log(`meta-pixel: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
