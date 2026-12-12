/**
 * Email lint policy (2026-12-02 send audit).
 *
 *   npx tsx --tsconfig tsconfig.json evals/lint-policy.test.ts
 *
 * Locks: a style finding (a repeated sentence, a zero value line, a banned
 * word) never holds a person's email; a compliance or correctness finding
 * (no unsubscribe link, no postal address, NaN on the page, a dropped
 * league) does; unknown findings hold by default; a repeated sentence is cut
 * from its later spot; every bulk sender reads the policy; and the weekly
 * brief skips anyone a broadcast already reached this week under ANY
 * template version, so a mid-week fix never re-mails them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyLint, dropRepeatedSentences, withoutHiddenPreheader } from "../src/lib/email/lint-policy";
import { bannedFindings, repeatedSentences, visibleText } from "../src/lib/email/trade-desk/lint";
import { readdirSync, statSync } from "node:fs";
import { PLAN_NAME } from "../src/lib/strategy/posture/plan";
import { sendWithRateLimitRetry, isRateLimited, RATE_LIMIT_RETRIES } from "../src/lib/email/send-retry";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

console.log("\n── the 2026-12-02 Send now findings send, flagged ──");
// Verbatim from the Send now result page Isaiah screenshotted (0 of 25 sent).
const dec2 = [
  'sentence rendered twice: "Jalen McMillan is the lowest-value player on your bench (5 value points, IR)."',
  "a zero value line",
  'sentence rendered twice: "You have an open roster spot, so nobody has to go."',
  'item sentence repeated: "Send it before Thu Dec 10, 7:15 PM CT, the week 14 deadline."',
  'sentence rendered twice: "Send it before Thu Dec 10, 7:15 PM CT, the week 14 deadline."',
];
const v = classifyLint(dec2);
check("none of them holds an email", v.block.length === 0, v.block.join(" | "));
check("all of them are flagged", v.warn.length === dec2.length);

// The zero-value reason quotes its line since #347; the quoted form must warn too.
check("the quoted zero-value reason warns, never holds", classifyLint(['a zero value line: "Scored 0.0 pts, 4th"']).warn.length === 1);

console.log("\n── style findings warn ──");
for (const r of [
  "contains em dash",
  "contains the word \"push\"",
  "item wb-1 contains exclamation point",
  "a 0% or 100% probability (use <2% / >98%)",
  "item wb-2 has a 0% or 100% probability",
  'card title "Sell Jonathan Taylor" appears 2 times',
  'approved section missing: "Worth claiming"',
  "hero does not count the waiver claims",
  "subject does not match the first card",
  "subject leads with the product name instead of the decision",
  "uses the background: shorthand, which Gmail strips (use background-color)",
  'button "Open the league" text contrast 3.1:1 is under 4.5:1',
]) check(`warns: ${r}`, classifyLint([r]).warn.length === 1);

console.log("\n── compliance and correctness findings hold ──");
for (const r of [
  "missing unsubscribe link",
  "missing postal address",
  "postal address is a placeholder (no address found in the environment)",
  "NaN, undefined or null rendered",
  "item wb-3 renders NaN, undefined or null",
  "results week 11 disagrees with nfl_state week 13",
  "league 123 is neither rendered nor explained",
  'league "Dynasty Disasters" missing from the body',
  "trade card in 12 Man., whose trade window is closed",
  "missing plain-text part",
  "no lineup was read, so there is nothing true to send",
  "greeting contains \"@\"",
  "HTML is 120 KB (limit 95)",
  "some brand new rule nobody classified",
]) check(`holds: ${r}`, classifyLint([r]).block.length === 1);

console.log("\n── a repeated sentence is cut from its later spot ──");
const s1 = "Jalen McMillan is the lowest-value player on your bench (5 value points, IR).";
const s2 = "You have an open roster spot, so nobody can't go anywhere today friend.";
const html = `<html><body><p>Claim A. ${s1} Close second B.</p><p>Claim C. ${s1.replace(/'/g, "&#39;")}</p><p>${s2.replace(/'/g, "&#39;")}</p><p>${s2.replace(/'/g, "&#39;")}</p></body></html>`;
const text = `Claim A. ${s1} Close second B.\nClaim C. ${s1}\n${s2}\n${s2}`;
const dups = repeatedSentences(visibleText(html));
check("finds both repeats in full", dups.includes(s1) && dups.includes(s2), JSON.stringify(dups));
const fixed = dropRepeatedSentences(html, text, dups);
check("removes both", fixed.removed.length === 2);
check("html keeps one copy of each", fixed.html.split(s1).length - 1 === 1 && fixed.html.split(s2.replace(/'/g, "&#39;")).length - 1 === 1);
check("text keeps one copy of each", fixed.text.split(s1).length - 1 === 1 && fixed.text.split(s2).length - 1 === 1);
check("the first copy stays in place", fixed.text.startsWith(`Claim A. ${s1} Close second B.`));
check("no repeat left after repair", repeatedSentences(visibleText(fixed.html)).length === 0);
const once = dropRepeatedSentences(fixed.html, fixed.text, [s1]);
check("a sentence that appears once is never cut", once.removed.length === 0 && once.html === fixed.html);

console.log("\n── the hero survives a preheader repeat ──");
const hero = "2 claims worth making this week: add Tyler Warren in 12 Man.";
const withPre = `<body><div style="display:none;max-height:0;overflow:hidden;opacity:0;">${hero}</div><h1>${hero}</h1><p>Rest of the brief is here.</p></body>`;
const preDups = repeatedSentences(visibleText(withoutHiddenPreheader(withPre)));
check("a preheader copy of the hero is not a repeat to cut", preDups.length === 0, JSON.stringify(preDups));
check("the lint still sees the full body (warns, never cuts the hero)", repeatedSentences(visibleText(withPre)).length === 1);

console.log("\n── every bulk sender reads the policy ──");
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const brief = read("src/app/api/cron/weekly-brief/route.ts");
const gameDay = read("src/app/api/cron/game-day/route.ts");
const welcome = read("src/lib/email/welcome-send.ts");
for (const [name, src] of [["weekly brief", brief], ["game day", gameDay], ["welcome", welcome]] as const) {
  check(`${name} classifies lint`, src.includes("classifyLint("));
  check(`${name} holds only on BLOCK findings`, /verdict\.block\.length/.test(src) && !/if \(!preview && brief\.lint\.length > 0\)|if \(brief\.lint\.length > 0\)/.test(src));
}
check("weekly brief repairs repeats before the lint", read("src/lib/email/weekly-brief.ts").includes("dropRepeatedSentences("));

console.log("\n── one brief per person per week, any version ──");
check("weekly brief reads this week's sent rows across versions", /weekGuard\(/.test(brief) && /\.like\("kind"/.test(brief));
check("one person's error never stops the weekly brief batch", /\[cron:weekly-brief:user\]/.test(brief));
check("a failed send mark is logged", /\[cron:weekly-brief:mark\]/.test(brief));

console.log("\n── the practice run never sends ──");
const dryRoute = read("src/app/api/ops/email-dry-run/route.ts");
check("practice run needs the read-only HEALTH_TOKEN", /HEALTH_TOKEN/.test(dryRoute) && /status: 401/.test(dryRoute));
check("practice run calls the cron with dry=1&audit=1", /dry=1&audit=1/.test(dryRoute));
check("audit mode requires dry", /const audit = dry && /.test(brief));
const auditReturn = brief.indexOf("if (audit) {\n      auditRows.push(");
const sendGate = brief.indexOf("if (dry || !resend) return;");
const claimAt = brief.indexOf("claimSend(admin");
check("audit returns before the send gate, the claim and Resend", auditReturn > 0 && auditReturn < sendGate && auditReturn < claimAt && auditReturn < brief.indexOf("resend.emails.send"));
check("audit never previews to admins only", /guard\.mode === "preview" && !audit/.test(brief));
check("a weekly practice run is scheduled", /cron: "0 23 \* \* 1"/.test(read(".github/workflows/email-dry-run.yml")));

async function rateLimitChecks() {
  console.log("\n── a rate-limited send retries ──");
  const noWait = async () => {};
  let calls = 0;
  const ok = await sendWithRateLimitRetry(async () => (++calls < 3 ? { error: { name: "rate_limit_exceeded", message: "Too many requests", statusCode: 429 } } : { error: null }), noWait);
  check("retries a 429 until it goes", ok.error === null && calls === 3);
  calls = 0;
  const other = await sendWithRateLimitRetry(async () => (++calls, { error: { name: "validation_error", message: "bad to" } }), noWait);
  check("never retries a non-rate-limit error", calls === 1 && other.error?.name === "validation_error");
  calls = 0;
  await sendWithRateLimitRetry(async () => (++calls, { error: { name: "rate_limit_exceeded", message: "x" } }), noWait);
  check("gives up after the retry limit", calls === RATE_LIMIT_RETRIES + 1);
  check("reads Resend's 429 shapes", isRateLimited({ message: "Too many requests", statusCode: 429 }) && !isRateLimited(null));
  check("both bulk crons send through the retry", /sendWithRateLimitRetry\(\(\) => resend\.emails\.send/.test(brief) && /sendWithRateLimitRetry\(\(\) => resend\.emails\.send/.test(gameDay));
}

console.log("\n── one carve-out for every email lint (#623, 2026-12-12) ──");
{
  // Finders Keepers turned "Win-now push" on the Dec 12 capture: the brief lint
  // exempted plan names, the welcome and Game Day lints did not.
  for (const name of Object.values(PLAN_NAME)) check(`plan name "${name}" is our vocabulary, not a banned word`, bannedFindings(`Your plan: ${name}.`, []).length === 0);
  check("the push rule still fires on our own words", bannedFindings("Push for a title.", []).includes('contains the word "push"'));
  check("a user name is blanked", bannedFindings("League: Push It", ["Push It"]).length === 0);
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));
  const loops = walk(join(process.cwd(), "src")).filter((f) => !f.endsWith(join("trade-desk", "lint.ts")) && /of BANNED\)/.test(readFileSync(f, "utf8")));
  check("no lint loops over BANNED itself (use bannedFindings)", loops.length === 0, loops.join(", "));
}

void rateLimitChecks().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
});
