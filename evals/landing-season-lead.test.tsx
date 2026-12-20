/**
 * Issue #808 (EXP-M4, flag landing_season_lead): the homepage must not promise
 * an email or show a card the reader will not get once the NFL regular season
 * ends. Game Day exits outside the regular season and only dynasty and keeper
 * leagues get the Tuesday offseason brief (#264).
 *
 * Locked here, on the real hero component:
 *   1. The season read is the brief cron's test: "post" and "off" are the
 *      offseason, "regular" and "pre" are not, and the flag off is in-season.
 *   2. An in-season render keeps today's line ("For your <weekday> lineup
 *      email and Tuesday brief.") and the team tiles.
 *   3. An offseason render (default hero, every message-test arm and the
 *      founder page) has no game-day weekday line, no in-season team tile, and
 *      leads with the /offseason sample card (C-062, C-063).
 *
 *   npx tsx --tsconfig tsconfig.json evals/landing-season-lead.test.tsx
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Hero } from "../src/components/landing/hero";
import { FounderStoryPage } from "../src/components/landing/founder-story";
import { landingReadFor, landingSeasonFor, offseasonCardShows } from "../src/lib/landing/season-lead-load";
import { HomeBody } from "../src/components/landing/home-body";
import { armForSeason } from "../src/lib/landing/message-test";
import { FOUNDER_QUESTIONS } from "../src/lib/landing/founder-story";
import { EMAIL_USE, SIGNUP_DONE } from "../src/lib/landing/season-lead";
import { GAME_DAY_WEEKDAY } from "../src/lib/email/brief-schedule";
import { OFFSEASON_SAMPLE_LABEL } from "../src/lib/landing/offseason-copy";
import { MESSAGE_ARMS } from "../src/lib/landing/message-test";
import { FLAGS } from "../src/lib/flags/registry";

void React;
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

console.log("1. The season read");
check("regular season reads in-season", landingSeasonFor("regular", true) === "in_season");
check("preseason reads in-season", landingSeasonFor("pre", true) === "in_season");
check("post reads offseason", landingSeasonFor("post", true) === "offseason");
check("off reads offseason", landingSeasonFor("off", true) === "offseason");
check("Sleeper unreadable reads in-season", landingSeasonFor(null, true) === "in_season");
check("flag off reads in-season all year", landingSeasonFor("off", false) === "in_season");
check("flag landing_season_lead is registered, control first", FLAGS.landing_season_lead?.variants[0] === "off");

const gameDayLine = new RegExp(`${GAME_DAY_WEEKDAY} lineup email`);
const inSeasonTile = /Sample · your teams page|First move|title threat/;

console.log("\n2. In season: today's homepage");
const inHero = text(renderToStaticMarkup(<Hero season="in_season" />));
check("the email line names the game-day email and the Tuesday brief", inHero.includes(EMAIL_USE.in_season), inHero.slice(0, 400));
check("the lead sample is the team tiles", inSeasonTile.test(inHero));
check("no offseason sample", !inHero.includes(OFFSEASON_SAMPLE_LABEL));
const defaultHero = text(renderToStaticMarkup(<Hero />));
check("no season given renders in-season (today's page)", defaultHero === inHero);

console.log("\n3. Offseason: only what the reader will get");
const arms = Object.values(MESSAGE_ARMS) as { id: string; kind: string }[];
const renders: [string, string][] = [
  ["default hero", text(renderToStaticMarkup(<Hero season="offseason" />))],
  ...arms.filter((a) => a.kind !== "founder").map((a) => [`arm ${a.id}`, text(renderToStaticMarkup(<Hero season="offseason" arm={a as never} />))] as [string, string]),
  ...arms.filter((a) => a.kind === "founder").map((a) => [`founder page ${a.id}`, text(renderToStaticMarkup(<FounderStoryPage season="offseason" arm={a as never} />))] as [string, string]),
];
check("every message-test arm is rendered", renders.length === 1 + arms.length, renders.map(([w]) => w));
for (const [where, html] of renders) {
  check(`${where}: no game-day weekday line`, !gameDayLine.test(html), html.slice(0, 300));
  check(`${where}: the email line promises only the Tuesday offseason brief`, html.includes(EMAIL_USE.offseason));
  if (!where.startsWith("founder")) {
    check(`${where}: no in-season team tile`, !inSeasonTile.test(html));
    check(`${where}: leads with the offseason sample card`, html.includes(OFFSEASON_SAMPLE_LABEL) && html.includes("Top of your rookie draft"));
  }
}
check("the offseason signup confirmation promises no game-day email", !gameDayLine.test(SIGNUP_DONE.offseason) && !new RegExp(GAME_DAY_WEEKDAY).test(SIGNUP_DONE.offseason));
check("no line promises an email to redraft leagues", /dynasty and keeper/.test(EMAIL_USE.offseason) && /dynasty and keeper/.test(SIGNUP_DONE.offseason));

console.log("\n4. The whole page in the offseason (design-qa on #808)");
// Every section page.tsx mounts (HomeBody), every arm, plus the full founder page.
const OFF = { season: "offseason", offseasonCard: true } as const;
const inSeasonBody: [string, RegExp][] = [
  ["game-day kicker", new RegExp(`${GAME_DAY_WEEKDAY}, before the weekend`)],
  ["game-day promise", /Every game you're in/],
  ["trade clock", /Trade before/],
  ["playoff chance", /playoff chance/i],
  ["rooting question", /Who am I rooting for this weekend/],
  ["start and sit headline", /Don't let one lineup call end your season/],
];
const pages: [string, string][] = [
  ["homepage", text(renderToStaticMarkup(<HomeBody arm={null} read={OFF} shortPhoneSub />))],
  ...arms.map((a) => [`homepage ${a.id}`, text(renderToStaticMarkup(<HomeBody arm={a as never} read={OFF} shortPhoneSub />))] as [string, string]),
];
for (const [where, html] of pages) {
  for (const [what, re] of inSeasonBody) check(`${where}: no ${what}`, !re.test(html), (html.match(re) ?? [""])[0]);
  check(`${where}: the email line promises only the Tuesday offseason brief`, html.includes(EMAIL_USE.offseason) && !gameDayLine.test(html));
}
const offHome = pages[0][1];
check("the offseason body says what the offseason brief carries", /Tuesday, in the offseason/.test(offHome) && /Age watch/.test(offHome) && /Your next 1st/.test(offHome));
check("arm A stands down in the offseason (default page)", armForSeason(MESSAGE_ARMS["arm-a"], "offseason") === null && pages.find(([w]) => w === "homepage arm-a")![1] === offHome);
check("arm A keeps its page in season", armForSeason(MESSAGE_ARMS["arm-a"], "in_season")?.id === "arm-a");
check("arms B, C and D keep their pages in the offseason", ["arm-b", "arm-c", "arm-d"].every((id) => armForSeason(MESSAGE_ARMS[id as keyof typeof MESSAGE_ARMS], "offseason")?.id === id));
const founderOff = pages.find(([w]) => w === "homepage arm-d")![1];
check("founder intro counts the questions it shows", /These are the three questions I kept asking/.test(founderOff));
check("founder page drops the game-day question in the offseason", !founderOff.includes(FOUNDER_QUESTIONS.find((q) => q.id === "rooting")!.question) && founderOff.includes(FOUNDER_QUESTIONS[0].question));

console.log("\n5. In season the whole page is today's page");
const ON = { season: "in_season", offseasonCard: false } as const;
const inHome = text(renderToStaticMarkup(<HomeBody arm={null} read={ON} shortPhoneSub />));
check("in season keeps the game-day and Tuesday sections", /Every game you're in/.test(inHome) && /The trade worth trying/.test(inHome) && !/Tuesday, in the offseason/.test(inHome));
const founderOn = text(renderToStaticMarkup(<HomeBody arm={MESSAGE_ARMS["arm-d"]} read={ON} shortPhoneSub />));
check("in season the founder intro still says four", /These are the four questions I kept asking/.test(founderOn));
check("in season the founder page keeps all four questions", FOUNDER_QUESTIONS.every((q) => founderOn.includes(q.question)));
check("in season arm A keeps its headline", text(renderToStaticMarkup(<HomeBody arm={MESSAGE_ARMS["arm-a"]} read={ON} shortPhoneSub />)).includes(MESSAGE_ARMS["arm-a"].headline));

console.log("\n6. The card shows only while it renders on a reader's league (C-062)");
check("post at week 18: offseason, card shows", JSON.stringify(landingReadFor({ season_type: "post", week: 18 }, true)) === JSON.stringify({ season: "offseason", offseasonCard: true }));
check("post in the playoffs (week 20): card shows", offseasonCardShows("offseason", 20));
check("after Sleeper's rollover (week reset): no card", !offseasonCardShows("offseason", 1) && !offseasonCardShows("offseason", 0));
check("no week read: no card", !offseasonCardShows("offseason", null));
check("in season: never the card", !offseasonCardShows("in_season", 18));
const rolled = text(renderToStaticMarkup(<HomeBody arm={null} read={{ season: "offseason", offseasonCard: false }} shortPhoneSub />));
check("after the rollover the email line and body stay offseason, the card is gone", rolled.includes(EMAIL_USE.offseason) && !rolled.includes(OFFSEASON_SAMPLE_LABEL) && /Tuesday, in the offseason/.test(rolled));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
