/**
 * Founder-story page, homepage message test arm D (Isaiah's bet, 2026-12-09).
 * Fails CI when the page says something the product does not do:
 *   1. Every public line is its claims-register row word for word (C-050 to
 *      C-056), approved or awaiting the claims steward.
 *   2. The lines the copy council cut stay cut: no research "back to the
 *      1960s", no scenario vignettes, no accuracy or beats-the-market claim,
 *      no "not vibe coded" defensiveness.
 *   3. The numbers on the page still hold: 5,000 sims is the simulator's
 *      default, 100+ test suites with 20+ on the real-league snapshot, and the
 *      engine's own RB curve drops about a quarter from 28 to 29.
 *   4. The page: form and button first, every question beside its visual, and
 *      the closing button carries the same label and lands on the form (CTA
 *      promise rule).
 * Run: npx tsx --tsconfig tsconfig.json evals/founder-story.test.tsx
 */
import { existsSync, readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { FounderStoryPage } from "../src/components/landing/founder-story";
import { MESSAGE_ARMS, MESSAGE_TEST_BUTTON } from "../src/lib/landing/message-test";
import {
  AGE_CHART_CAPTION,
  FOUNDER_FINAL,
  FOUNDER_QUESTIONS,
  FOUNDER_STORY,
  PLAN_CARD_CAPTION,
  PLAN_CARD_NAMES,
  PLAN_LIST,
  TRUST_HEADLINE,
  TRUST_LINES,
} from "../src/lib/landing/founder-story";
import { PLAN_ORDER, planName } from "../src/lib/strategy/posture/plan";
import { DEFAULT_SIMS } from "../src/lib/strategy/verdict/season-sim";
import { ageRetention } from "../src/lib/players/age-curve";
// @ts-expect-error plain .mjs helper without types
import { listEvalFiles } from "../scripts/run-evals.mjs";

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

console.log("\n1. Every line is its register row");
const register = readFileSync("docs/team/claims-register.md", "utf8");
const row = (id: string) => {
  const cells = (register.split("\n").find((l) => l.split("|")[1]?.trim() === id) ?? "").split("|").map((c) => c.trim());
  return { text: cells[2] ?? "", status: cells[cells.length - 2] ?? "" };
};
const arm = MESSAGE_ARMS["arm-d"];
const lines: Array<[string, string]> = [
  ["C-050", `${arm.headline} ${arm.subhead}`],
  ["C-051", FOUNDER_STORY.join(" ")],
  ...FOUNDER_QUESTIONS.map((q) => [q.claim, q.answer] as [string, string]),
  ["C-056", TRUST_LINES.join(" ")],
];
for (const [id, t] of lines) {
  const r = row(id);
  check(`${id} matches its row`, r.text === t, `${r.text} | ${t}`);
  check(`${id} approved or awaiting the steward`, /^(approved|draft)/.test(r.status), r.status);
}
check("plan list is the canonical plan names", PLAN_LIST === `${PLAN_ORDER.map(planName).slice(0, -1).join(", ")} or ${planName(PLAN_ORDER.at(-1)!)}`);

console.log("\n2. Cut lines stay cut, voice rules hold");
const all = [arm.headline, arm.subhead, ...FOUNDER_STORY, ...FOUNDER_QUESTIONS.flatMap((q) => [q.question, q.answer]), ...TRUST_LINES, TRUST_HEADLINE, FOUNDER_FINAL, PLAN_CARD_CAPTION, AGE_CHART_CAPTION].join(" \n ");
check("no em dash", !all.includes("\u2014"));
check("no exclamation point", !all.includes("!"));
for (const [name, re] of [
  ["research back to the 1960s (not delivered)", /19[0-6]0s|decades of data|since 19\d\d/i],
  ["scenario vignettes (not delivered)", /vignette|scenario/i],
  ["choose your own risk (Soundboard not wired)", /risk (level|dial)|choose (your|when to take)/i],
  ["accuracy or beats-the-market claim", /beats? the (market|experts|consensus)|accura|calibrat|proven|predicts/i],
  ["defensive 'vibe coding' line", /vibe/i],
  ["hedging openers / Voice C", /honestly|here's the thing|buckle up|it depends/i],
] as Array<[string, RegExp]>) {
  check(`no ${name}`, !re.test(all), all.match(re)?.[0]);
}

console.log("\n3. The numbers still hold");
check("5,000 is the simulator default", DEFAULT_SIMS === 5000 && TRUST_LINES[0].includes("5,000"));
const evalFiles: string[] = listEvalFiles();
const realLeague = evalFiles.filter((f) => /loadRealLeagueSnapshot/.test(readFileSync(f, "utf8")));
check("over 100 test suites", evalFiles.length > 100, evalFiles.length);
check("dozens on real league data (20+)", realLeague.length >= 20, realLeague.length);
const drop = 1 - ageRetention("RB", 29) / ageRetention("RB", 28);
check("engine RB drop 28 to 29 is about a quarter (20 to 30%)", drop >= 0.2 && drop <= 0.3, drop);
check("receivers hold until about 30 (90%+ through 30)", [27, 28, 29, 30].every((a) => ageRetention("WR", a) >= 0.9));
check("the research answer cites its source", /Northwestern Sports Analytics Group, 2020/.test(FOUNDER_QUESTIONS.find((q) => q.id === "research")!.answer));

console.log("\n4. The page");
const html = decode(renderToStaticMarkup(<FounderStoryPage arm={arm} />));
const t = text(html);
const h1 = html.indexOf("<h1");
const form = html.indexOf("<form");
check("headline, subhead, then the form", h1 > 0 && form > html.indexOf(arm.subhead) && html.indexOf(arm.subhead) > h1);
check("form comes before the story and the questions", form < html.indexOf(FOUNDER_STORY[0]) && form < html.indexOf(FOUNDER_QUESTIONS[0].question));
check("button label is the test's one label", t.includes(MESSAGE_TEST_BUTTON));
check("every question renders with its answer, in order", FOUNDER_QUESTIONS.every((q, i, qs) => html.includes(q.answer) && (i === 0 || html.indexOf(q.question) > html.indexOf(qs[i - 1].question))));
check("every question has a visual", FOUNDER_QUESTIONS.every((q) => {
  const at = html.indexOf(`data-question="${q.id}"`);
  const next = html.indexOf("<section", at + 1);
  const block = html.slice(at, next < 0 ? undefined : next);
  // The right column holds an image, a chart or a sample card, not just the answer.
  const visual = block.slice(block.indexOf(q.answer) + q.answer.length);
  return /<img|<svg/.test(visual) || text(visual).length > 120;
}));
check("plan card image is committed", existsSync("public/landing/founder/plan-card.png") && html.includes("%2Flanding%2Ffounder%2Fplan-card.png"));
check("plan card says names changed", t.includes(PLAN_CARD_CAPTION) && /names changed/i.test(PLAN_CARD_CAPTION));
const finalCta = html.slice(html.lastIndexOf(FOUNDER_FINAL));
check("closing button: same label, lands on the form", finalCta.includes('href="#start"') && text(finalCta).includes(MESSAGE_TEST_BUTTON) && html.includes('id="start"'));
check("no real league or manager name from the snapshot in the copy", !/izzydabomb|Europa|Final Countdown|Mud Crabs|12 Man\.|Dynasty Disasters|Finders Keepers/.test(t));

// One made-up league per sample (QA on #575): the plan card image's names
// appear in no other sample the page renders, so no league reads as two teams.
{
  const sampleSrc = ["sample-game-day.tsx", "sample-trade-card.tsx", "sample-teams.tsx"].map((f) => readFileSync(`src/components/landing/${f}`, "utf8")).join("\n");
  const others = sampleSrc + "\n" + html.replace(/alt="[^"]*"/g, "");
  for (const n of [PLAN_CARD_NAMES.league, ...PLAN_CARD_NAMES.teams, ...PLAN_CARD_NAMES.players]) {
    check(`plan card name "${n}" is used by no other sample`, !others.includes(n));
  }
  const script = readFileSync("scripts/render-founder-story-shots.tsx", "utf8");
  check("plan card render script takes its names from PLAN_CARD_NAMES", /PLAN_CARD_NAMES\.league/.test(script) && /PLAN_CARD_NAMES\.teams/.test(script) && !/"Couch GMs/.test(script));
}

// /built-by tells the same founder story; it must not promise what this page dropped (2026-12-09).
const builtBy = readFileSync("src/app/built-by/page.tsx", "utf8");
check("/built-by: no free-tier league cap (nothing is gated)", !/Free tier covers/i.test(builtBy));
check("/built-by: no 'every constant audited' claim", !/Every constant/i.test(builtBy));
check("/built-by: no beats-the-market or unconfirmed tenure claim", !/beats? the market|two decades/i.test(builtBy));
check("/built-by: no literal year in copy", !/\b20[2-3][0-9]\b/.test(builtBy));
check("/built-by: founder title matches C-051 (strategic intelligence analyst)", builtBy.includes("strategic intelligence analyst") && !/(former|dynasty) intelligence analyst/.test(builtBy));
check("/built-by: no unbuilt platform promised", !/MyFantasyLeague next/i.test(builtBy));

console.log(`\nfounder-story: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
