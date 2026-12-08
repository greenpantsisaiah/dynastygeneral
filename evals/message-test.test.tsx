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
 *   5. The verdict uses the plan's pass and fail lines.
 * Run: npm run test:message-test
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Hero } from "../src/components/landing/hero";
import { FLAGS } from "../src/lib/flags/registry";
import {
  MESSAGE_ARMS,
  MESSAGE_ARM_IDS,
  MESSAGE_TEST_BUTTON,
  messageArmFor,
  messageTestVerdict,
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
const ROW: Record<string, string> = { "arm-a": "C-040", "arm-b": "C-041", "arm-c": "C-042" };
for (const id of MESSAGE_ARM_IDS) {
  const arm = MESSAGE_ARMS[id];
  const r = row(ROW[id]);
  check(`${id} matches ${ROW[id]}`, r.text === `${arm.headline} ${arm.subhead}`, `${r.text} | ${arm.headline} ${arm.subhead}`);
  check(`${ROW[id]} approved or awaiting the steward`, /^(approved|draft)/.test(r.status), r.status);
  check(`${id} no em dash`, !`${arm.headline}${arm.subhead}`.includes("—"));
  check(`${id} no exclamation point`, !`${arm.headline}${arm.subhead}`.includes("!"));
}
check("three different headlines", new Set(MESSAGE_ARM_IDS.map((id) => MESSAGE_ARMS[id].headline)).size === 3);
check("no arm promises username only (the form also asks for an email)", MESSAGE_ARM_IDS.every((id) => !/all it takes|only your|just your/i.test(MESSAGE_ARMS[id].subhead)));

console.log("\n2. Arms differ only in the message");
const rendered = MESSAGE_ARM_IDS.map((id) => {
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
check("default hero shows no arm copy", MESSAGE_ARM_IDS.every((id) => !def.includes(MESSAGE_ARMS[id].headline)));

console.log("\n4. Only the test's ads pick an arm");
check("campaign + arm", messageArmFor({ utm_campaign: "msg-test-1", utm_content: "arm-c" })?.id === "arm-c");
check("case and spaces ignored", messageArmFor({ utm_campaign: "MSG-TEST-1", utm_content: " Arm-A " })?.id === "arm-a");
check("other campaign: default", messageArmFor({ utm_campaign: "launch-test-2", utm_content: "arm-a" }) === null);
check("unknown arm: default", messageArmFor({ utm_campaign: "msg-test-1", utm_content: "arm-d" }) === null);
check("no tags: default", messageArmFor({}) === null);
check("repeated param: default", messageArmFor({ utm_campaign: ["msg-test-1", "x"], utm_content: "arm-a" }) === null);
const page = readFileSync("src/app/page.tsx", "utf8");
check("page gates on the flag and the canonical arm picker", /flagOn\("ad_message_test"/.test(page) && /messageArmFor\(/.test(page) && /arm=\{arm\}/.test(page));
check("flag control is off", FLAGS.ad_message_test.variants[0] === "off");

console.log("\n5. Verdict uses the plan's lines");
const r = (id: ArmReadout["id"], visits: number, form_starts: number): ArmReadout => ({ id, label: MESSAGE_ARMS[id].label, visits, form_starts, submits: 0 });
check("too early under 60 visits", messageTestVerdict([r("arm-a", 80, 8), r("arm-b", 59, 1), r("arm-c", 70, 2)]).startsWith("Too early: the thinnest arm has 59 of 60"));
check("pass at 2x", messageTestVerdict([r("arm-a", 60, 8), r("arm-b", 60, 4), r("arm-c", 60, 5)]).startsWith("Pass: A, fear of loss"));
check("pass when the worst arm has 0 starts", messageTestVerdict([r("arm-a", 60, 0), r("arm-b", 60, 2), r("arm-c", 60, 1)]).startsWith("Pass: B, where you stand"));
check("fail when within 3 points", messageTestVerdict([r("arm-a", 100, 7), r("arm-b", 100, 5), r("arm-c", 100, 8)]).startsWith("Fail:"));
check("no clear winner in between", messageTestVerdict([r("arm-a", 100, 12), r("arm-b", 100, 7), r("arm-c", 100, 8)]).startsWith("No clear winner"));
check("all zero starts is a fail, not a pass", messageTestVerdict([r("arm-a", 60, 0), r("arm-b", 60, 0), r("arm-c", 60, 0)]).startsWith("Fail:"));

console.log(`\nmessage-test: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
