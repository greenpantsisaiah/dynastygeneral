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
import { landingSeasonFor } from "../src/lib/landing/season-lead-load";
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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
