/**
 * A homepage signup has a way back (issue #231).
 *
 *   npx tsx --tsconfig tsconfig.json evals/signin-link.test.ts
 *
 * The account has no password and no session, so the signup must email a
 * cross-device sign-in link (generateLink + /auth/confirm verifyOtp), the
 * /home preview must offer a fresh one, and /login must lead with it.
 */
import { readFileSync } from "node:fs";
import {
  HOME_PREVIEW_TTL_MS,
  homePreviewToken,
  readHomePreview,
  readSignupEmail,
  signupEmailToken,
} from "../src/lib/auth/home-preview";
import { buildConfirmUrl, composeSignInEmail } from "../src/lib/auth/signin-link";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failed++;
    console.log(`  ✗ ${name} ${detail}`);
  }
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

console.log("\n── signup email cookie ──");
const key = "test-secret";
const now = 1_800_000_000_000;
const t = signupEmailToken("fan@example.com", now, key)!;
check("round-trips", readSignupEmail(t, now + 1000, key) === "fan@example.com");
check("expires after the TTL", readSignupEmail(t, now + HOME_PREVIEW_TTL_MS + 1, key) === null);
check("wrong key refused", readSignupEmail(t, now, "other") === null);
const [, exp, mac] = t.split(".");
const forged = `${Buffer.from("victim@example.com").toString("base64url")}.${exp}.${mac}`;
check("edited address refused", readSignupEmail(forged, now, key) === null);
check("missing token is null", readSignupEmail(undefined, now, key) === null);
const preview = homePreviewToken("izzy", now, key)!;
check("a preview token is not an email token", readSignupEmail(preview, now, key) === null);
check("an email token is not a preview token", readHomePreview(t, now, key) === null);

console.log("\n── link + email ──");
const url = buildConfirmUrl("https://dynastygeneral.app/", "abc123", "https://evil.example");
const u = new URL(url);
check("points at /auth/confirm", u.pathname === "/auth/confirm" && u.origin === "https://dynastygeneral.app");
check("carries token_hash + magiclink type", u.searchParams.get("token_hash") === "abc123" && u.searchParams.get("type") === "magiclink");
check("hostile next falls back to /home", u.searchParams.get("next") === "/home");
check("same-origin next is kept", new URL(buildConfirmUrl("https://x.app", "t", "/home?item=1")).searchParams.get("next") === "/home?item=1");
const mail = composeSignInEmail(url);
check("email carries the link in text and html", mail.text.includes(url) && mail.html.includes(url));
check("email copy has no em dash", !/—/.test(mail.subject + mail.text + mail.html));
check("email copy never says 'we'", !/\bwe\b/i.test(mail.text));

console.log("\n── wiring ──");
const signup = read("src/app/api/brief-signup/route.ts");
const sendAt = signup.indexOf("sendSignInLink(email)");
const existsReturn = signup.indexOf("if (exists)");
const existsEnd = signup.indexOf("console.error(\"[brief-signup:create]\"");
check("signup sends the link", sendAt > 0);
check("send runs only after the new-account path (never for an existing address)", sendAt > existsEnd && existsEnd > existsReturn);
check("send is inside after() so signup never waits or fails on it", /after\(async \(\) => \{\s*const link = await sendSignInLink/.test(signup));
check("signup keeps the rate limit", signup.includes('checkRateLimit("waitlist"'));
const lib = read("src/lib/auth/signin-link.ts");
check("link is minted with generateLink magiclink", /generateLink\(\{ type: "magiclink"/.test(lib));
check("link is not the implicit-flow /otp endpoint", !/\/auth\/v1\/otp/.test(lib));
check("sent from login@dynastygeneral.app via Resend", lib.includes("login@dynastygeneral.app") && lib.includes("Resend"));
const confirm = read("src/app/auth/confirm/route.ts");
check("/auth/confirm verifies the token hash", /verifyOtp\(\{ token_hash: tokenHash, type: "magiclink" \}\)/.test(confirm));
check("/auth/confirm gates next", confirm.includes("safeNextPath"));
const resend = read("src/app/api/auth/signin-link/route.ts");
check("resend reads the address from the signed cookie, not the body", resend.includes("readSignupEmail") && !/req\.json\(\)/.test(resend));
check("resend is rate limited per IP and per address", /checkRateLimit\("signin-link", clientIpFrom/.test(resend) && resend.includes("email:${email}"));

console.log("\n── copy ──");
const banner = read("src/components/home/preview-sign-in-link.tsx");
check("preview line says check your inbox or email a new one", banner.includes("Check your inbox for a sign-in link, or") && banner.includes("email me a new one"));
check("preview line never prints the address", !/\bemail\}/.test(banner) && !banner.includes("readSignupEmail"));
const home = read("src/app/home/page.tsx");
check("home banner renders the way-back line", home.includes("<PreviewSignInLink />"));
const form = read("src/components/auth/email-sign-in.tsx");
check("login defaults to the link, password is opt-in", form.includes("useState(false)") && form.includes("Email me a sign-in link") && form.includes("Use a password instead"));
check("password field only renders on opt-in", /\{usePassword && \(\s*<label/.test(form));
const login = read("src/app/login/page.tsx");
check("login keeps Google", login.includes("<GoogleSignInButton"));
check("login no longer promises first-sign-in account creation", !login.includes("We'll create your account"));
for (const [n, s] of [["login", login], ["form", form], ["banner", banner]] as const) {
  check(`${n} copy has no em dash`, !/—/.test(s));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
