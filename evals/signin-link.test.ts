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
import { safeNextPath } from "../src/lib/auth/safe-next";
import { csrfMatches, renderConfirmHtml, sameOriginPost } from "../src/lib/auth/confirm-page";
import { buildConfirmUrl, composeSignInEmail } from "../src/lib/auth/signin-link";
import {
  bearerMatches,
  confirmFailure,
  journeyAccount,
  journeyAuth,
  journeyLinkSecret,
  journeyLinkTag,
  JOURNEY_TEST_ACCOUNTS,
} from "../src/lib/auth/journey-signin";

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
const getBody = confirm.slice(confirm.indexOf("export async function GET"), confirm.indexOf("export async function POST"));
check("GET never consumes the token (scanner prefetch)", !getBody.includes("verifyOtp") && !getBody.includes("createClient"));
check("GET renders the confirm page", getBody.includes("renderConfirmHtml"));
check("POST verifies after origin + csrf checks", /sameOriginPost[\s\S]*csrfMatches[\s\S]*verifyOtp/.test(confirm));
check("/auth/confirm gates next", confirm.includes("safeNextPath"));
const resend = read("src/app/api/auth/signin-link/route.ts");
check("resend reads the address from the signed cookie, not the body", resend.includes("readSignupEmail") && !/req\.json\(\)/.test(resend));
check("resend is rate limited per IP and per address", /checkRateLimit\("signin-link", clientIpFrom/.test(resend) && resend.includes("emailKey") && resend.includes('"signin-link-daily"'));
check("resend keys the limiter on a hash, not the raw address", resend.includes('createHash("sha256")') && !resend.includes("email:${email}"));
check("every cap returns the same 429 body", (resend.match(/status: 429/g) ?? []).length === 1);

console.log("\n── safeNextPath ──");
for (const bad of ["/\\evil.com", "/\\/evil.com", "//evil.com", "/%5Cevil.com", "/%2F/evil.com", "%2F%2Fevil.com", "/%255Cevil.com", "/%252F%252Fevil.com", "https://evil.com", "javascript:alert(1)", "/\tfoo", "/%09/evil.com", "/%0d%0a", "evil.com", "/%E0%A4%A"]) {
  check(`rejects ${JSON.stringify(bad)}`, safeNextPath(bad) === "/home");
}
for (const good of ["/home", "/home?item=1", "/leagues/123?tab=a%20b", "/home#x"]) {
  check(`keeps ${good}`, safeNextPath(good) === good);
}
check("custom fallback honoured", safeNextPath("//x", "/login") === "/login");

console.log("\n── confirm page + CSRF ──");
const page = renderConfirmHtml({ tokenHash: 'a"b<c', type: "magiclink", next: "/home", csrf: "tok" });
check("page has one button, text per brief", (page.match(/<button/g) ?? []).length === 1 && page.includes("Sign in to Dynasty General</button>"));
check("page posts to /auth/confirm with csrf field", page.includes('method="post" action="/auth/confirm"') && page.includes('name="csrf" value="tok"'));
check("page escapes the token", !page.includes('a"b<c') && page.includes("a&quot;b&lt;c"));
check("page is mobile-ready, no em dash or exclamation", page.includes("width=device-width") && !/—|!</.test(page.replace("<!doctype html>", "")) );
const mk = (h: Record<string, string>) => new Request("https://dynastygeneral.app/auth/confirm", { method: "POST", headers: h });
check("same-origin Origin accepted", sameOriginPost(mk({ origin: "https://dynastygeneral.app" })));
check("same-origin Referer accepted", sameOriginPost(mk({ referer: "https://dynastygeneral.app/auth/confirm?x=1" })));
check("third-party Origin refused", !sameOriginPost(mk({ origin: "https://evil.example" })));
check("third-party Referer refused", !sameOriginPost(mk({ referer: "https://evil.example/p" })));
check("Origin null with no Referer refused", !sameOriginPost(mk({ origin: "null" })));
check("no Origin or Referer refused", !sameOriginPost(mk({})));
check("lookalike host refused", !sameOriginPost(mk({ origin: "https://dynastygeneral.app.evil.example" })));
check("csrf match required", csrfMatches("a".repeat(24), "a".repeat(24)) && !csrfMatches("a".repeat(24), "b".repeat(24)) && !csrfMatches(undefined, "a".repeat(24)) && !csrfMatches("a".repeat(24), ""));

console.log("\n── copy ──");
const banner = read("src/components/home/preview-sign-in-link.tsx");
check("banner copy and a real 44px button", banner.includes("Sign in by email. New accounts already have a link in the inbox.") && banner.includes("Email me a sign-in link") && banner.includes("min-h-11") && !banner.includes("Go to"));
check("no unverified expiry promise anywhere", ![read("src/lib/auth/signin-link.ts"), read("src/lib/auth/confirm-page.ts")].some((x) => /one hour|60 minutes/i.test(x)));
check("email has a 44px button, plain URL fallback and wordmark", mail.html.includes("padding:14px 20px") && mail.html.includes("Paste this link") && mail.html.includes("DYNASTY GENERAL") && mail.html.includes("#F59E0B"));
check("preview line never prints the address", !/\bemail\}/.test(banner) && !banner.includes("readSignupEmail"));
const home = read("src/app/home/page.tsx");
check("home banner renders the way-back line", home.includes("<PreviewSignInLink />"));
const form = read("src/components/auth/email-sign-in.tsx");
check("login does not reveal whether an account exists", !form.includes("No account uses that email") && form.includes("If that email has an account, a sign-in link is on its way. Open it in this browser."));
check("login has Voice A loading copy and 44px password toggle", !form.includes("Loading...") && form.includes("Sending link.") && form.includes("min-h-11"));
check("login defaults to the link, password is opt-in", form.includes("useState(false)") && form.includes("Email me a sign-in link") && form.includes("Use a password instead"));
check("password field only renders on opt-in", /\{usePassword && \(\s*<label/.test(form));
const login = read("src/app/login/page.tsx");
check("login keeps Google", login.includes("<GoogleSignInButton"));
check("login no longer promises first-sign-in account creation", !login.includes("We'll create your account"));
for (const [n, s] of [["login", login], ["form", form], ["banner", banner]] as const) {
  check(`${n} copy has no em dash`, !/—/.test(s));
}

// Signed-in journeys (launch gate 2026-12-04): the ops route mints a link
// only for the fixed test account and only with the health token.
check("journey sign-in defaults to the test account", journeyAccount(null) === JOURNEY_TEST_ACCOUNTS[0]);
check("journey sign-in refuses any other address", journeyAccount("someone@example.com") === null && journeyAccount("isaiah@nextupleader.com") === null);
check("journey sign-in needs the bearer token", bearerMatches("Bearer abc", "abc") && !bearerMatches("Bearer abc", "") && !bearerMatches(null, "abc") && !bearerMatches("Bearer abd", "abc"));
const journeyRoute = read("src/app/api/ops/journey-signin/route.ts");
check("journey route checks the token before minting", journeyRoute.indexOf("journeyAuth(") > 0 && journeyRoute.indexOf("journeyAuth(") < journeyRoute.indexOf("generateLink("));

// #593: a preview also accepts the protection bypass secret, production never.
const env = { HEALTH_TOKEN: "health", VERCEL_AUTOMATION_BYPASS_SECRET: "bypass" };
const pv = journeyAuth("Bearer bypass", { ...env, VERCEL_ENV: "preview" });
check("preview accepts the bypass secret", pv.ok && pv.via === "preview_bypass");
const ph = journeyAuth("Bearer health", { ...env, VERCEL_ENV: "preview" });
check("preview still accepts HEALTH_TOKEN", ph.ok && ph.via === "health_token");
check("production rejects the bypass secret", !journeyAuth("Bearer bypass", { ...env, VERCEL_ENV: "production" }).ok);
check("local (no VERCEL_ENV) rejects the bypass secret", !journeyAuth("Bearer bypass", env).ok);
const prodH = journeyAuth("Bearer health", { ...env, VERCEL_ENV: "production" });
check("production accepts HEALTH_TOKEN", prodH.ok && prodH.via === "health_token");
const wrong = journeyAuth("Bearer nope", { ...env, VERCEL_ENV: "preview" });
check("a wrong token is rejected on preview", !wrong.ok && wrong.reason === "bad_bearer");
const none = journeyAuth("Bearer x", { VERCEL_ENV: "preview" });
check("a preview with neither secret says so", !none.ok && none.reason === "no_secret_configured");
check("an empty bypass never matches an empty bearer", !journeyAuth("Bearer ", { VERCEL_ENV: "preview", VERCEL_AUTOMATION_BYPASS_SECRET: "" }).ok);
check("non-journey email is refused whichever secret signed in", journeyRoute.indexOf("journeyAccount(") > journeyRoute.indexOf("journeyAuth(") && journeyRoute.includes("not_a_journey_account"));
check("journey route never sends mail", !/resend|emails\.send/i.test(journeyRoute));

// #653: three journey runs overlapped after a merge; each minted a link for
// the one test account, so two clicked links a newer mint had spent and the
// confirm route logged `[auth:confirm]`, which opened an incident with no
// user involved. A journey link carries a tag only its own deployment can
// sign; its spent-link failure is a warning (the runner retries, and fails
// red itself if every retry does), while a real user's failure still opens
// an incident.
console.log("\n── journey spent links are not incidents (#653) ──");
const secret = "health";
const tag = journeyLinkTag("hash123", secret)!;
check("journey link tag is stable for a hash", tag === journeyLinkTag("hash123", secret) && tag.length >= 16);
check("journey link tag needs a secret", journeyLinkTag("hash123", null) === null && journeyLinkTag("hash123", "") === null);
check("journey spent link is a warning", confirmFailure({ tokenHash: "hash123", tag, secret }) === "journey");
check("a user's spent link is still an incident", confirmFailure({ tokenHash: "hash123", tag: null, secret }) === "user");
check("a tag for another hash is refused", confirmFailure({ tokenHash: "other", tag, secret }) === "user");
check("a forged tag is refused", confirmFailure({ tokenHash: "hash123", tag: "x".repeat(tag.length), secret }) === "user");
check("no secret means every failure is a user's", confirmFailure({ tokenHash: "hash123", tag, secret: null }) === "user");
check("link secret prefers HEALTH_TOKEN, then the bypass secret", journeyLinkSecret({ HEALTH_TOKEN: " h ", VERCEL_AUTOMATION_BYPASS_SECRET: "b" }) === "h" && journeyLinkSecret({ VERCEL_AUTOMATION_BYPASS_SECRET: "b" }) === "b" && journeyLinkSecret({}) === null);
const tagged = new URL(buildConfirmUrl("https://x.app", "hash123", "/home", tag));
check("confirm URL carries the journey tag", tagged.searchParams.get("j") === tag);
check("a user's confirm URL carries no tag", !new URL(buildConfirmUrl("https://x.app", "hash123", "/home")).searchParams.has("j"));
const tpage = renderConfirmHtml({ tokenHash: "hash123", type: "magiclink", next: "/home", csrf: "tok", journeyTag: tag });
check("confirm page posts the tag back", tpage.includes(`name="j" value="${tag}"`));
check("a user's confirm page has no tag field", !page.includes('name="j"'));
const confirmRoute = read("src/app/auth/confirm/route.ts");
check("confirm route classifies the failure before logging", confirmRoute.includes("confirmFailure(") && /console\.warn\("\[auth:confirm\]/.test(confirmRoute) && confirmRoute.includes('console.error("[auth:confirm]"'));
check("journey route tags the link it mints", journeyRoute.includes("journeyLinkTag("));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
