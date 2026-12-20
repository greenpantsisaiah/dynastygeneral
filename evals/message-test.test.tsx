/**
 * Homepage message test (bet 1, plan approved by Isaiah 2026-12-08). Fails
 * CI when the test stops being a fair test of the message, or a headline
 * drifts from its claims row:
 *   1. Each arm's headline + subhead is the exact text of its register row
 *      (C-040 arm A, C-041 arm B, C-042 arm C), approved or awaiting the
 *      claims steward.
 *   2. The three arms differ ONLY in headline and subhead: the rest of the
 *      hero (ticker, form, button, price line, links, sample) is identical,
 *      so a gap in form starts reads as a gap in the message.
 *   3. The form sits right under the message (button above a 390px fold,
 *      issue #487), and the default visitor keeps the default hero.
 *   4. Only the test campaign plus a known arm picks an arm.
 *   5. The verdict names a lead only when the counts support it (2 starts
 *      vs 0 is "no read yet", design-qa on PR #559) and always prints them.
 * Run: npm run test:message-test
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Hero } from "../src/components/landing/hero";
import { FLAGS } from "../src/lib/flags/registry";
import {
  MESSAGE_ARMS,
  MESSAGE_ARM_IDS,
  HERO_ARM_IDS,
  MESSAGE_TEST_BUTTON,
  messageArmFor,
  messageTestVerdict,
  chanceOfGap,
  type ArmReadout,
} from "../src/lib/landing/message-test";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
  }
}
const decode = (html: string) => html.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const text = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

console.log("\n1. Arm copy is its register row, word for word");
const register = readFileSync("docs/team/claims-register.md", "utf8");
const row = (id: string) => {
  const cells = (register.split("\n").find((l) => l.split("|")[1]?.trim() === id) ?? "").split("|").map((c) => c.trim());
  return { text: cells[2] ?? "", status: cells[cells.length - 2] ?? "" };
};
const ROW: Record<string, string> = { "arm-a": "C-040", "arm-b": "C-041", "arm-c": "C-042", "arm-d": "C-050" };
for (const id of MESSAGE_ARM_IDS) {
  const arm = MESSAGE_ARMS[id];
  const r = row(ROW[id]);
  check(`${id} matches ${ROW[id]}`, r.text === `${arm.headline} ${arm.subhead}`, `${r.text} | ${arm.headline} ${arm.subhead}`);
  check(`${ROW[id]} approved or awaiting the steward`, /^(approved|draft)/.test(r.status), r.status);
  check(`${id} no em dash`, !`${arm.headline}${arm.subhead}`.includes("\u2014"));
  check(`${id} no exclamation point`, !`${arm.headline}${arm.subhead}`.includes("!"));
}
check("every arm has its own headline", new Set(MESSAGE_ARM_IDS.map((id) => MESSAGE_ARMS[id].headline)).size === MESSAGE_ARM_IDS.length);
check("arms A to C are hero arms, arm D is the founder page", HERO_ARM_IDS.join() === "arm-a,arm-b,arm-c" && MESSAGE_ARMS["arm-d"].kind === "founder");
check("no arm promises username only (the form also asks for an email)", MESSAGE_ARM_IDS.every((id) => !/all it takes|only your|just your/i.test(MESSAGE_ARMS[id].subhead)));

console.log("\n2. Hero arms (A to C) differ only in the message");
const rendered = HERO_ARM_IDS.map((id) => {
  const arm = MESSAGE_ARMS[id];
  const html = decode(renderToStaticMarkup(<Hero arm={arm} />));
  const rest = html.replace(arm.headline, "HEADLINE").replace(arm.subhead, "SUBHEAD").replace(`data-arm="${id}"`, "");
  return { id, html, rest };
});
check("each arm renders its headline and subhead", rendered.every(({ id, html }) => html.includes(MESSAGE_ARMS[id].headline) && html.includes(MESSAGE_ARMS[id].subhead)));
check("everything else is identical across arms", rendered.every((r) => r.rest === rendered[0].rest));
check("one button label on every arm", rendered.every((r) => text(r.html).includes(MESSAGE_TEST_BUTTON)));

console.log("\n3. Form right under the message; default unchanged");
for (const r of rendered) {
  const h1 = r.html.indexOf("<h1");
  const form = r.html.indexOf("<form");
  const sample = r.html.indexOf(MESSAGE_ARMS[r.id].subhead) + MESSAGE_ARMS[r.id].subhead.length;
  const between = text(r.html.slice(sample, form));
  check(`${r.id}: headline, subhead, then the form with nothing between`, h1 > 0 && form > h1 && between === "", between);
}
const def = text(renderToStaticMarkup(<Hero />));
check("default hero unchanged", def.includes("What type of team did you actually build?") && def.includes("Show me what I built"));
check("default hero shows no arm copy", HERO_ARM_IDS.every((id) => !def.includes(MESSAGE_ARMS[id].headline)));

console.log("\n4. Only the test's ads pick an arm");
check("campaign + arm", messageArmFor({ utm_campaign: "msg-test-1", utm_content: "arm-c" })?.id === "arm-c");
check("case and spaces ignored", messageArmFor({ utm_campaign: "MSG-TEST-1", utm_content: " Arm-A " })?.id === "arm-a");
check("other campaign: default", messageArmFor({ utm_campaign: "launch-test-2", utm_content: "arm-a" }) === null);
check("arm D picks the founder page", messageArmFor({ utm_campaign: "msg-test-1", utm_content: "arm-d" })?.kind === "founder");
check("unknown arm: default", messageArmFor({ utm_campaign: "msg-test-1", utm_content: "arm-z" }) === null);
check("no tags: default", messageArmFor({}) === null);
check("repeated param: default", messageArmFor({ utm_campaign: ["msg-test-1", "x"], utm_content: "arm-a" }) === null);
const page = readFileSync("src/app/page.tsx", "utf8");
check("page gates on the flag and the canonical arm picker", /flagOn\("ad_message_test"/.test(page) && /messageArmFor\(/.test(page) && /arm=\{arm\}/.test(page));
// The body moved to HomeBody (#808) so the season eval renders the whole page.
const body = readFileSync("src/components/landing/home-body.tsx", "utf8");
check("page renders the body through HomeBody", /<HomeBody arm=\{arm\}/.test(page));
check("body renders the founder page only for the founder arm", /arm\?\.kind === "founder"/.test(body) && /<FounderStoryPage arm=\{arm\}/.test(body));
check("flag control is off", FLAGS.ad_message_test.variants[0] === "off");

console.log("\n5. Verdict never names a winner the counts can't support");
const r = (id: ArmReadout["id"], visits: number, form_starts: number): ArmReadout => ({ id, label: MESSAGE_ARMS[id].label, visits, form_starts, submits: 0 });
const v = (arms: ArmReadout[]) => messageTestVerdict(arms);
check("no read under 60 visits", v([r("arm-a", 80, 8), r("arm-b", 59, 1), r("arm-c", 70, 2), r("arm-d", 75, 2)]).startsWith("No read yet: the thinnest arm has 59 of 60"));
// design-qa case on PR #559: 2 starts against 0 is about 1 in 4 by chance.
const twoVsZero = v([r("arm-a", 60, 2), r("arm-b", 60, 1), r("arm-c", 60, 0), r("arm-d", 60, 1)]);
check("2 starts vs 0 is no read, not a winner", twoVsZero.startsWith("No read yet:") && !/Lead|Pass/.test(twoVsZero), twoVsZero);
check("2 vs 0 prints the counts and the chance", twoVsZero.includes("A, fear of loss 2 of 60 visits (3.3%) vs C, next season 0 of 60 visits (0%)") && twoVsZero.includes("about 1 in 4"), twoVsZero);
check("chanceOfGap(2,60,0,60) is about 0.25", Math.abs(chanceOfGap(2, 60, 0, 60) - 0.248) < 0.01);
const strong = v([r("arm-a", 60, 10), r("arm-b", 60, 5), r("arm-c", 60, 3), r("arm-d", 60, 6)]);
check("10 of 60 vs 3 of 60 is a lead, with counts", strong.startsWith("Lead: A, fear of loss 10 of 60 visits") && strong.includes("not proof"), strong);
const twoXButThin = v([r("arm-a", 60, 6), r("arm-b", 60, 4), r("arm-c", 60, 3), r("arm-d", 60, 4)]);
check("2x on 6 vs 3 starts is still no read", twoXButThin.startsWith("No read yet:"), twoXButThin);
check("flat when all within 3 points", v([r("arm-a", 100, 7), r("arm-b", 100, 5), r("arm-c", 100, 8), r("arm-d", 100, 6)]).startsWith("Flat:"));
check("all zero starts is flat, never a lead", v([r("arm-a", 60, 0), r("arm-b", 60, 0), r("arm-c", 60, 0), r("arm-d", 60, 0)]).startsWith("Flat:"));
const threeRunning = v([r("arm-a", 60, 10), r("arm-b", 60, 5), r("arm-c", 60, 3)]);
check("an arm with no ad yet sits out and is named", threeRunning.startsWith("Lead: A, fear of loss 10 of 60") && threeRunning.endsWith("Not running yet: D, founder story."), threeRunning);
check("one running arm is no read", v([r("arm-a", 90, 5)]).startsWith("No read yet: fewer than two arms"));
check("every verdict prints counts once read", [strong, twoXButThin, twoVsZero].every((t) => / of \d+ visits/.test(t)));

console.log(`\nmessage-test: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
