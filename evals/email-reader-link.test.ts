/**
 * Welcome links open signed out (Dec 20, 24h read of the Dec 19 resend):
 * Resend counted 9 opens and 2 clicks on welcome emails, but our pages
 * counted 0 app views. A signed-out reader tapping "Open your home" or
 * "Ask Coach" hit the sign-in page, and signed-out visits were never counted.
 * The recipient's copy now carries an opaque reader token (`r=`). The proxy
 * moves it into an HttpOnly cookie and 303s to the address without it; /home
 * shows their own read without a session, the league page and Coach count the tap.
 */
import { readFileSync } from "node:fs";
import { EMAIL_READER_COOKIE, EMAIL_READER_TTL_MS, emailReaderToken, homePreviewToken, readEmailReader } from "../src/lib/auth/home-preview";
import { tagEmailLinks } from "../src/lib/email/link-source";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

const KEY = "test-key";
const now = Date.parse("2026-12-20T15:00:00Z");
const uid = "8ed8dbcc-2e21-4132-af4d-accac85bf1fc";

console.log("reader token");
const t = emailReaderToken(uid, "someone_9", now, KEY)!;
const back = readEmailReader(t, now, KEY);
check("round trip gives the account and username", back?.userId === uid && back?.username === "someone_9" && back?.expiresAt === now + 14 * 86_400_000);
check("still valid at 13 days", readEmailReader(t, now + 13 * 86_400_000, KEY) !== null);
check("expired after 14 days", readEmailReader(t, now + 15 * 86_400_000, KEY) === null);
check("wrong key rejected", readEmailReader(t, now, "other") === null);
const raw = Buffer.from(t, "base64url");
const flipped = Buffer.from(raw);
flipped[20] ^= 1;
check("edited token rejected", readEmailReader(flipped.toString("base64url"), now, KEY) === null);
check("garbage rejected without throwing", readEmailReader("not-a-token", now, KEY) === null && readEmailReader("a.b.c", now, KEY) === null);
const shown = `${t} ${Buffer.from(t, "base64url").toString("latin1")}`;
check("opaque: neither the account id nor the username can be read from the token", !shown.includes(uid) && !shown.includes("someone_9") && !shown.includes("8ed8dbcc"));
check("two tokens for the same account differ (fresh iv)", emailReaderToken(uid, "someone_9", now, KEY) !== t);
check("a home preview token is not a reader token", readEmailReader(homePreviewToken("someone_9", now, KEY), now, KEY) === null);
check("no token without a key", emailReaderToken(uid, "x", now, "") === null);

console.log("link tagging");
const app = "https://www.dynastygeneral.app";
const html = `<a href="${app}/home">h</a> <a href="${app}/leagues/1/coach?ask=x&amp;username=u">c</a> <a href="${app}/api/email/unsubscribe?u=1">u</a> <a href="https://fantasycalc.com">fc</a>`;
const tagged = tagEmailLinks(html, app, "email_welcome", { html: true, reader: t });
const enc = encodeURIComponent(t);
check("app links carry src and r", tagged.includes(`${app}/home?src=email_welcome&amp;r=${enc}`) && tagged.includes(`coach?ask=x&amp;username=u&amp;src=email_welcome&amp;r=${enc}`), tagged);
const other = tagEmailLinks(`<a href="${app}/connect">c</a> <a href="${app}/">root</a> <a href="${app}">bare</a> <a href="${app}/homepage">x</a>`, app, "email_welcome", { html: true, reader: t });
check("pages the proxy does not clean get src but no r", !other.includes("r=") && (other.match(/src=email_welcome/g) ?? []).length === 4, other);
check("api and outside links untouched", tagged.includes(`${app}/api/email/unsubscribe?u=1"`) && tagged.includes(`"https://fantasycalc.com"`));
check("no reader: links unchanged from before", tagEmailLinks(html, app, "email_welcome", { html: true }) === tagEmailLinks(html, app, "email_welcome", { html: true, reader: null }) && !tagEmailLinks(html, app, "email_welcome", { html: true }).includes("r="));

console.log("wiring");
const home = readFileSync("src/app/home/page.tsx", "utf8");
const league = readFileSync("src/app/leagues/[leagueId]/page.tsx", "utf8");
const coach = readFileSync("src/app/leagues/[leagueId]/coach/page.tsx", "utf8");
const send = readFileSync("src/lib/email/welcome-send.ts", "utf8");
const resend = readFileSync("src/lib/email/welcome-resend.ts", "utf8");
const proxySrc = readFileSync("src/proxy.ts", "utf8");
check("/home opens a signed-out reader's own read from the cookie and counts it", /readEmailReader\(\(await cookies\(\)\)\.get\(EMAIL_READER_COOKIE\)/.test(home) && /reader\?\.username/.test(home) && /event: "home_view", userId: reader\.userId/.test(home));
check("league page counts a signed-out reader from the cookie", /get\(EMAIL_READER_COOKIE\)/.test(league) && /userId: reader\.userId/.test(league));
check("Coach counts the tap before the sign-in step", /get\(EMAIL_READER_COOKIE\)/.test(coach) && coach.indexOf("EMAIL_READER_COOKIE)?.value") < coach.indexOf("redirect(signInHref"));
check("no page reads the token from the address", ![home, league, coach].some((f) => /\br\?: string/.test(f)));
check("the proxy runs on /home and league pages", /"\/home"/.test(proxySrc) && /"\/leagues\/:path\*"/.test(proxySrc));
check("the signup send carries the recipient's token", /readerToken: emailReaderToken\(userId, username/.test(send));
check("the resend gives a token only on the real send, never the preview", /readerToken: args\.mode === "send" \? emailReaderToken/.test(resend));
// The privacy notice names the cookie this link sets (reviewer, #951): how
// long it lasts, that it grants no sign-in, and that email-link visits are
// counted to the account. Words collapse the page's line wrapping first.
const privacy = readFileSync("src/app/privacy/page.tsx", "utf8").replace(/\s+/g, " ");
const days = Math.round(EMAIL_READER_TTL_MS / 86_400_000);
check("privacy notice: the welcome cookie, its life in days, no sign-in", /Links in your welcome email set a similar preview cookie/.test(privacy) && privacy.includes(`up to ${days} days`) && /grant no sign-in/.test(privacy));
check("privacy notice: reader visits and forwards are counted to the account", /are counted to your account/.test(privacy) && /anyone you forward the email to/.test(privacy));
check("privacy notice: the usage bullet covers signed-out welcome-link visits", privacy.includes(`signed out in a browser that opened a link from your welcome email in the last ${days} days`));
// The read shown and the account counted are the same person (design-qa, #996).
check("/home: the reader cookie wins over a signup preview cookie", /reader\?\.username \?\? readHomePreview/.test(home));
check("/home: the preview hides the /leagues link (it redirects signed out)", /allLeagues: previewUsername \? null : "\/leagues"/.test(home));

void (async () => {
console.log("proxy moves the token out of the address");
  const prev = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  process.env.EMAIL_UNSUBSCRIBE_SECRET = KEY;
  const { NextRequest } = await import("next/server");
  const { proxy } = await import("../src/proxy");
  const live = emailReaderToken(uid, "someone_9", Date.now(), KEY)!;
  const res = await proxy(new NextRequest(`${app}/home?src=email_welcome&r=${encodeURIComponent(live)}`));
  const loc = res.headers.get("location") ?? "";
  const cookie = res.cookies.get(EMAIL_READER_COOKIE);
  check("valid r: 303 to the same address without r", res.status === 303 && loc === `${app}/home?src=email_welcome`, `${res.status} ${loc}`);
  check("valid r: HttpOnly reader cookie set for the token's life", cookie?.value === live && cookie?.httpOnly === true && (cookie?.maxAge ?? 0) > 13 * 86_400 && (cookie?.maxAge ?? 0) <= 14 * 86_400);
  const league = await proxy(new NextRequest(`${app}/leagues/123/coach?ask=x&src=email_welcome&r=${encodeURIComponent(live)}`));
  check("league and Coach links are cleaned too", league.status === 303 && league.headers.get("location") === `${app}/leagues/123/coach?ask=x&src=email_welcome`);
  const bad = await proxy(new NextRequest(`${app}/home?src=email_welcome&r=forged`));
  check("invalid r: dropped from the address, no cookie", bad.status === 303 && bad.headers.get("location") === `${app}/home?src=email_welcome` && !bad.cookies.get(EMAIL_READER_COOKIE));
  const plain = await proxy(new NextRequest(`${app}/home?src=email_welcome`));
  check("no r: page loads untouched", plain.status === 200 && !plain.headers.get("location"));
  process.env.EMAIL_UNSUBSCRIBE_SECRET = prev;

console.log(`email-reader-link: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
})();
