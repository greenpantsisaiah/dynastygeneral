/**
 * Ad landing hero (marketing, 2026-12-05). Fails CI when the hero that
 * paid-ad visitors see stops matching the ads or the approved claims:
 *   1. it carries C-018 and C-007 word for word from the claims register,
 *      and both rows are approved;
 *   2. the signup form comes before the long description, so it sits
 *      high on a phone;
 *   3. only the listed campaign gets it; other visitors keep the default.
 * Why: the $200 Meta test (launch-test-1) promised "every league on one
 * page" while the landing hero asked "What type of team did you build?"
 * and put the form below the fold at 390px (funnel audit, Dec 4).
 * Run: npm run test:ad-landing
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { AD_HERO_BUTTON, AD_HERO_HEADLINE, AD_HERO_SUBHEAD, Hero } from "../src/components/landing/hero";
import { FLAGS } from "../src/lib/flags/registry";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}
const text = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const register = readFileSync("docs/team/claims-register.md", "utf8");
const row = (id: string) => {
  const line = register.split("\n").find((l) => l.split("|")[1]?.trim() === id) ?? "";
  const cells = line.split("|").map((c) => c.trim());
  return { text: cells[2] ?? "", status: cells[cells.length - 2] ?? "" };
};

console.log("\n1. Ad hero carries the approved claims verbatim");
const ad = text(renderToStaticMarkup(<Hero adLeagues />));
for (const id of ["C-018", "C-007"]) {
  const r = row(id);
  check(`${id} approved`, /^approved/.test(r.status), r.status);
  check(`${id} printed word for word`, r.text.length > 0 && ad.includes(r.text), r.text);
}
// The hero's own lines are register rows too (C-031 headline, C-032
// subhead). Approval is the claims steward's: until then the row is
// "draft" and the reviewer holds the PR (merge gate, not this test).
for (const [id, line] of [["C-031", AD_HERO_HEADLINE], ["C-032", AD_HERO_SUBHEAD]] as const) {
  const r = row(id);
  check(`${id} is the hero line`, r.text === line, `${r.text} vs ${line}`);
  check(`${id} printed`, ad.includes(line));
  check(`${id} approved or awaiting the steward`, /^(approved|draft)/.test(r.status), r.status);
}
check("headline promises odds, like the ads", /title odds/i.test(AD_HERO_HEADLINE));
check("subhead names redraft and dynasty", /redraft/i.test(AD_HERO_SUBHEAD) && /dynasty/i.test(AD_HERO_SUBHEAD));
check("button says what the ads promise", ad.includes(AD_HERO_BUTTON) && /odds/i.test(AD_HERO_BUTTON));
check("no line above the form repeats the username field", !ad.includes("Type your Sleeper username to see yours"));

console.log("\n2. Form before the long description");
const html = renderToStaticMarkup(<Hero adLeagues />);
const formAt = html.indexOf("<form");
const descAt = html.indexOf("best and thinnest");
check("form rendered", formAt > 0);
check("form comes before the description", formAt > 0 && formAt < descAt, `${formAt} vs ${descAt}`);

console.log("\n3. Default visitors keep the default hero");
const def = text(renderToStaticMarkup(<Hero />));
check("default hero unchanged", def.includes("What type of team did you actually build?") && def.includes("Show me what I built") && !def.includes("on one page."));
const page = readFileSync("src/app/page.tsx", "utf8");
check("page gates on the campaign and the flag", /AD_LEAGUES_CAMPAIGNS/.test(page) && /flagOn\("ad_landing_leagues_hero"/.test(page));
check("flag control is off", FLAGS.ad_landing_leagues_hero.variants[0] === "off");

console.log(`\nad-landing: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
