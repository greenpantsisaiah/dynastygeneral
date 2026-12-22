/**
 * Homepage routing (Isaiah, 2026-12-08): signed in at dynastygeneral.app he
 * saw the signed-out marketing page (signup form, "Show me what I built",
 * made-up sample leagues, "no login"). A signed-in visitor to "/" lands on
 * their own /home; signed-out visitors (ads, the homepage message test) keep
 * the homepage. The browser half is the `signed-in-skips-homepage` journey in
 * scripts/journeys/run.cjs (390px and 1280px).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasSupabaseAuthCookie, landingRedirect } from "../src/lib/auth/landing-route";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name} ${detail}`);
  }
}

const out = { signedIn: false, hasPreview: false };
const signedIn = { signedIn: true, hasPreview: false };
const preview = { signedIn: false, hasPreview: true };

console.log("who sees the homepage");
check("signed-out visitor keeps the homepage", landingRedirect(out, "") === null);
check(
  "signed-out ad visitor keeps the homepage and its utm tags",
  landingRedirect(out, "?utm_source=meta&utm_campaign=launch-test-2") === null,
);
check("signed-in visitor goes to /home", landingRedirect(signedIn, "") === "/home");
check("signed-in with a bare '?' goes to /home", landingRedirect(signedIn, "?") === "/home");
check("fresh signup (preview cookie) goes to /home", landingRedirect(preview, "") === "/home");
{
  const r = landingRedirect(signedIn, "?utm_source=meta&utm_campaign=launch-test-2&fbclid=abc");
  check(
    "a signed-in ad click keeps its query on /home",
    r === "/home?utm_source=meta&utm_campaign=launch-test-2&fbclid=abc",
    String(r),
  );
}
check("?view=public keeps the homepage for a signed-in visitor", landingRedirect(signedIn, "?view=public") === null);
check("?view=public keeps the homepage for a preview visitor", landingRedirect(preview, "view=public&utm_source=x") === null);
check("another view value still redirects", landingRedirect(signedIn, "?view=x") === "/home?view=x");

console.log("auth cookie gate");
check("no cookies: no session check", !hasSupabaseAuthCookie([]));
check("unrelated cookies: no session check", !hasSupabaseAuthCookie(["dg_visit", "_ga", "dg_home_preview"]));
check("Supabase auth cookie counts", hasSupabaseAuthCookie(["sb-abcd1234-auth-token"]));
check("chunked Supabase auth cookie counts", hasSupabaseAuthCookie(["sb-abcd1234-auth-token.0", "sb-abcd1234-auth-token.1"]));
check("code-verifier cookie alone does not count", !hasSupabaseAuthCookie(["sb-abcd1234-auth-token-code-verifier"]));

console.log("the proxy uses the rule");
const proxy = readFileSync(join(__dirname, "..", "src", "proxy.ts"), "utf8");
check("src/proxy.ts calls landingRedirect", /landingRedirect\(/.test(proxy));
check("src/proxy.ts reads the preview cookie through readHomePreview", /readHomePreview\(/.test(proxy));
check("src/proxy.ts runs on the homepage", /matcher:\s*(?:"\/"|\[\s*"\/")/.test(proxy));
check("src/proxy.ts exports proxy (Next 16 file convention)", /export async function proxy\(/.test(proxy));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
