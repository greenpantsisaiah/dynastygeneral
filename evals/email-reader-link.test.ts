/**
 * Welcome links open signed out (Dec 20, 24h read of the Dec 19 resend):
 * Resend counted 9 opens and 2 clicks on welcome emails, but our pages
 * counted 0 app views. A signed-out reader tapping "Open your home" or
 * "Ask Coach" hit the sign-in page, and signed-out visits were never counted.
 * The recipient's copy now carries a signed reader token (`r=`): /home shows
 * their own read without a session, the league page and Coach count the tap.
 */
import { readFileSync } from "node:fs";
import { emailReaderToken, homePreviewToken, readEmailReader } from "../src/lib/auth/home-preview";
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
check("round trip gives the account and username", JSON.stringify(readEmailReader(t, now, KEY)) === JSON.stringify({ userId: uid, username: "someone_9" }));
check("still valid at 13 days", readEmailReader(t, now + 13 * 86_400_000, KEY) !== null);
check("expired after 14 days", readEmailReader(t, now + 15 * 86_400_000, KEY) === null);
check("wrong key rejected", readEmailReader(t, now, "other") === null);
const [b, e] = t.split(".");
check("edited payload rejected", readEmailReader(`${Buffer.from(`${uid}:victim`).toString("base64url")}.${e}.${t.split(".")[2]}`, now, KEY) === null && !!b);
check("a home preview token is not a reader token", readEmailReader(homePreviewToken("someone_9", now, KEY), now, KEY) === null);
check("no token without a key", emailReaderToken(uid, "x", now, "") === null);

console.log("link tagging");
const app = "https://www.dynastygeneral.app";
const html = `<a href="${app}/home">h</a> <a href="${app}/leagues/1/coach?ask=x&amp;username=u">c</a> <a href="${app}/api/email/unsubscribe?u=1">u</a> <a href="https://fantasycalc.com">fc</a>`;
const tagged = tagEmailLinks(html, app, "email_welcome", { html: true, reader: t });
const enc = encodeURIComponent(t);
check("app links carry src and r", tagged.includes(`${app}/home?src=email_welcome&amp;r=${enc}`) && tagged.includes(`coach?ask=x&amp;username=u&amp;src=email_welcome&amp;r=${enc}`), tagged);
check("api and outside links untouched", tagged.includes(`${app}/api/email/unsubscribe?u=1"`) && tagged.includes(`"https://fantasycalc.com"`));
check("no reader: links unchanged from before", tagEmailLinks(html, app, "email_welcome", { html: true }) === tagEmailLinks(html, app, "email_welcome", { html: true, reader: null }) && !tagEmailLinks(html, app, "email_welcome", { html: true }).includes("r="));

console.log("wiring");
const home = readFileSync("src/app/home/page.tsx", "utf8");
const league = readFileSync("src/app/leagues/[leagueId]/page.tsx", "utf8");
const coach = readFileSync("src/app/leagues/[leagueId]/coach/page.tsx", "utf8");
const send = readFileSync("src/lib/email/welcome-send.ts", "utf8");
const resend = readFileSync("src/lib/email/welcome-resend.ts", "utf8");
check("/home opens a signed-out reader's own read and counts it", /readEmailReader\(r,/.test(home) && /reader\?\.username/.test(home) && /event: "home_view", userId: reader\.userId/.test(home));
check("league page counts a signed-out reader", /readEmailReader\(readerParam/.test(league) && /userId: reader\.userId/.test(league));
check("Coach counts the tap before the sign-in step", /readEmailReader\(r,/.test(coach) && coach.indexOf("readEmailReader(r") < coach.indexOf("redirect(signInHref"));
check("the signup send carries the recipient's token", /readerToken: emailReaderToken\(userId, username/.test(send));
check("the resend gives a token only on the real send, never the preview", /readerToken: args\.mode === "send" \? emailReaderToken/.test(resend));

console.log(`email-reader-link: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
