/**
 * New-account analytics signal regression.
 *
 *   npx tsx --tsconfig tsconfig.json evals/signup-event.test.ts
 *
 * Locks the GA4 `sign_up` wiring (Google Ads conversion, 2026-12-03): every
 * door that creates an account (homepage form, Google, emailed link) sends
 * one `sign_up`, an existing account signing in sends none, and a
 * measurement failure can never change where a sign-in redirects.
 */
import { readFileSync } from "node:fs";
import {
  NEW_ACCOUNT_WINDOW_MS,
  SIGNUP_FLAG_PARAM,
  isNewAccount,
  methodForProvider,
  readSignupFlag,
  withSignupFlag,
} from "../src/lib/growth/signup-event";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const now = Date.parse("2026-12-03T00:00:00Z");

console.log("\n── isNewAccount ──");
check("created 10 s ago = new", isNewAccount(new Date(now - 10_000).toISOString(), now));
check("created at the window edge = new", isNewAccount(new Date(now - NEW_ACCOUNT_WINDOW_MS).toISOString(), now));
check("created 1 day ago = not new (returning sign-in)", !isNewAccount(new Date(now - 86_400_000).toISOString(), now));
check("future timestamp = not new", !isNewAccount(new Date(now + 60_000).toISOString(), now));
check("missing / garbage = not new", !isNewAccount(undefined, now) && !isNewAccount("", now) && !isNewAccount("nope", now));

console.log("\n── methodForProvider ──");
check("google -> google", methodForProvider("google", "email_link") === "google");
check("email -> email_link", methodForProvider("email", "google") === "email_link");
check("unknown -> fallback", methodForProvider("github", "google") === "google" && methodForProvider(undefined, "email_link") === "email_link");

console.log("\n── withSignupFlag ──");
check("plain path", withSignupFlag("/home", "google") === `/home?${SIGNUP_FLAG_PARAM}=google`);
check("keeps query and hash", withSignupFlag("/leagues/1?tab=x#top", "email_link") === `/leagues/1?tab=x&${SIGNUP_FLAG_PARAM}=email_link#top`);
check("never turns a path into another origin", withSignupFlag("//evil.example/x", "google") === "//evil.example/x");

console.log("\n── readSignupFlag ──");
const r1 = readSignupFlag(`https://dynastygeneral.app/home?${SIGNUP_FLAG_PARAM}=google`);
check("reads method and strips flag", r1.method === "google" && r1.cleanHref === "https://dynastygeneral.app/home", JSON.stringify(r1));
const r2 = readSignupFlag(`https://dynastygeneral.app/home?a=1&${SIGNUP_FLAG_PARAM}=bogus#h`);
check("unknown method: no event, flag still stripped", r2.method === null && r2.cleanHref === "https://dynastygeneral.app/home?a=1#h", JSON.stringify(r2));
const r3 = readSignupFlag("https://dynastygeneral.app/home?a=1");
check("no flag: no event, URL untouched", r3.method === null && r3.cleanHref === "https://dynastygeneral.app/home?a=1");
check("unparseable href: no event, no throw", readSignupFlag("not a url").method === null);

console.log("\n── wiring (source lint) ──");
const callback = readFileSync("src/app/auth/callback/route.ts", "utf8");
const confirm = readFileSync("src/app/auth/confirm/route.ts", "utf8");
const form = readFileSync("src/components/landing/brief-signup-form.tsx", "utf8");
const layout = readFileSync("src/app/layout.tsx", "utf8");
check("callback flags new accounts", /isNewAccount\(/.test(callback) && /withSignupFlag\(/.test(callback));
check("callback flag logic is guarded (try/catch falls back to plain next)", /catch\s*\{\s*dest = next;/.test(callback));
check("confirm flags new accounts", /isNewAccount\(/.test(confirm) && /withSignupFlag\(next, "email_link"\)/.test(confirm));
check("confirm flag logic is guarded", /catch\s*\{\s*dest = next;/.test(confirm));
check("homepage form sends sign_up", /event: "sign_up", method: "homepage"/.test(form));
check("homepage redirect wait is capped at 300 ms", /setTimeout\(r, 300\)/.test(form));
check("SignupTracker mounted in root layout", /<SignupTracker \/>/.test(layout));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
