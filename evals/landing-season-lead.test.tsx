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
import { SAMPLE_TEAM_TYPE } from "../src/components/landing/sample-team-type";
import { sampleLeadNameLine } from "../src/components/landing/sample-builds";
import { EMAIL_USE, HERO_SUBHEAD, HERO_SUBHEAD_SHORT, PAGE_DESCRIPTION, SIGNUP_DONE } from "../src/lib/landing/season-lead";
import { GAME_DAY_WEEKDAY } from "../src/lib/email/brief-schedule";
import { OFFSEASON_SAMPLE_LABEL } from "../src/lib/landing/offseason-copy";
import { MESSAGE_ARMS } from "../src/lib/landing/message-test";
import { FLAGS } from "../src/lib/flags/registry";
import { tradeClockWeek, tradeWindow } from "../src/lib/strategy/verdict/trade-window";
import { readFileSync } from "node:fs";
import snapshot from "./fixtures/real-leagues/izzydabomb.json";

void React;
let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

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
    // The card shows only in Sleeper's post phase, when dynasty trades are open (seasonPhase), so
    // the sample's move says so, as a real league's card does then (claims steward on #909).
    check(`${where}: the sample card says trades are open, never that they reopen`, /while trades are open/.test(html) && !/when trades reopen/.test(html), (html.match(/[^.]*trades[^.]*\./g) ?? []).join(" | "));
  }
}
check("the offseason signup confirmation promises no game-day email", !gameDayLine.test(SIGNUP_DONE.offseason) && !new RegExp(GAME_DAY_WEEKDAY).test(SIGNUP_DONE.offseason));
check("no line promises an email to redraft leagues", /dynasty and keeper/.test(EMAIL_USE.offseason) && /dynasty and keeper/.test(SIGNUP_DONE.offseason));

console.log("\n4. The whole page in the offseason, before and after Sleeper's rollover (design-qa on #808)");
// Every section page.tsx mounts (HomeBody), every arm, plus the full founder
// page, in both offseason states: the card showing (post, week 18 on) and
// after the rollover (off, week 0: about February to August).
const OFF = { season: "offseason", offseasonCard: true } as const;
const ROLLED = { season: "offseason", offseasonCard: false } as const;
// Banned by capability, not by one phrase (claims steward on #808): no odds,
// no lineup or game-day product, no trade clock, no buyer-and-ask promise.
const inSeasonBody: [string, RegExp][] = [
  ["game-day kicker", new RegExp(`${GAME_DAY_WEEKDAY}, before the weekend`)],
  ["game day", /game day|Every game you're in/i],
  // Odds a league has only in season (the Honesty section's "odds" disclaimer and the draft-day survival odds are not promises of either).
  ["playoff or title odds", /playoff odds|title odds|% playoffs|win it all|playoff chance|title threat/i],
  ["lineup move", /First move|lineup (call|email|move)|\bStart [A-Z][a-z]+ [A-Z][a-z]+ over\b/],
  ["trade clock", /Trade before/],
  ["rooting question", /Who am I rooting for this weekend/],
  ["start and sit headline", /Don't let one lineup call end your season/],
  ["the manager to ask", /the manager to ask|what to ask for/i],
  ["in-season team tile", inSeasonTile],
  // #903: the hero subheads, the arm D line and the page description.
  ["title chances or this week's move", /chances to win the title|what to do this week|trades and lineups/i],
];
const pageSet = (read: typeof OFF | typeof ROLLED, tag: string): [string, string][] => [
  [`homepage${tag}`, text(renderToStaticMarkup(<HomeBody arm={null} read={read} shortPhoneSub />))],
  ...arms.map((a) => [`homepage ${a.id}${tag}`, text(renderToStaticMarkup(<HomeBody arm={a as never} read={read} shortPhoneSub />))] as [string, string]),
];
const pages = pageSet(OFF, "");
const rolledPages = pageSet(ROLLED, " (after rollover)");
for (const [where, html] of [...pages, ...rolledPages]) {
  for (const [what, re] of inSeasonBody) check(`${where}: no ${what}`, !re.test(html), (html.match(re) ?? [""])[0]);
  check(`${where}: the email line promises only the Tuesday offseason brief`, html.includes(EMAIL_USE.offseason) && !gameDayLine.test(html));
}
for (const [where, html] of rolledPages) {
  check(`${where}: no offseason card after the rollover`, !html.includes(OFFSEASON_SAMPLE_LABEL) && !/Top of your rookie draft/.test(html));
}
for (const [where, html] of rolledPages.filter(([w]) => !/arm-d/.test(w))) {
  check(`${where}: leads with the team-type sample, which holds all offseason`, /data-testid="sample-team-type"|Your team · /.test(html));
  // design-qa round 3 on #880: the hero's team is not repeated by the builds map.
  const heroLine = SAMPLE_TEAM_TYPE.nameLine;
  check(`${where}: the builds map opens on another team than the hero's`, sampleLeadNameLine(1) !== heroLine && html.includes(sampleLeadNameLine(1)) && (html.match(/Core age 25\.9/g) ?? []).length <= 1, String((html.match(/Core age 25\.9/g) ?? []).length));
}
check("the claims steward's offseason lines print word for word", ["The veterans on your roster the age curve hits hardest by August: the ones to shop this offseason.", "Where your own next rookie 1st projects by final standings, and the 1sts you hold from other teams. Your league sets the real order.", "Your plan in each dynasty and keeper league, and the move or hold it calls for. If all your leagues are redraft or best ball, you get one wrap when the season ends.", "Redraft and best ball leagues get a season wrap, never a trade you can't make."].every((l) => pages[0][1].includes(l)), pages[0][1].slice(0, 200));
const founderRolled = rolledPages.find(([w]) => /arm-d/.test(w))![1];
const tradesQ = FOUNDER_QUESTIONS.find((q) => q.id === "trades")!;
check("founder page after the rollover: no offseason card (same gate as /)", !founderRolled.includes(OFFSEASON_SAMPLE_LABEL));
check("founder page after the rollover: the trades answer promises only the brief", founderRolled.includes(tradesQ.offseasonAnswer!.brief) && !founderRolled.includes(tradesQ.offseasonAnswer!.card));
// Claims steward round 3 on #880 (rewrites A and B), word for word; design-qa
// round 3: the question after the rollover matches the brief-only answer.
const STEWARD_A = "In your dynasty and keeper leagues, the Tuesday offseason brief names the veterans to shop: the ones the age curve hits hardest by August.";
const STEWARD_B = "During the season, the playoff and title numbers come from 5,000 simulated seasons of your league.";
check("founder page after the rollover: steward rewrite A word for word", founderRolled.includes(STEWARD_A) && tradesQ.offseasonAnswer!.brief === STEWARD_A);
check("founder page in the offseason: steward rewrite B word for word, never 'every'", founderRolled.includes(STEWARD_B) && !/every playoff and title number/.test(founderRolled));
check("founder page after the rollover: the trades question asks what the answer answers", founderRolled.includes("Which of my veterans should I shop this offseason?") && !founderRolled.includes(tradesQ.question));
const offHome = pages[0][1];
check("the offseason body says what the offseason brief carries", /Tuesday, in the offseason/.test(offHome) && /Age watch/.test(offHome) && /Your next 1st/.test(offHome));
// #903: the description (meta, Open Graph, JSON-LD) follows the season, through one table.
for (const [what, re] of inSeasonBody) check(`offseason page description: no ${what}`, !re.test(PAGE_DESCRIPTION.offseason), (PAGE_DESCRIPTION.offseason.match(re) ?? [""])[0]);
for (const [what, re] of inSeasonBody) check(`offseason hero subheads: no ${what}`, !re.test(HERO_SUBHEAD.offseason) && !re.test(HERO_SUBHEAD_SHORT.offseason));
const pageSrc = readFileSync("src/app/page.tsx", "utf8");
check("page.tsx builds its description from the season (generateMetadata + PAGE_DESCRIPTION)", /export async function generateMetadata/.test(pageSrc) && /PAGE_DESCRIPTION\[season\]/.test(pageSrc) && !/export const metadata/.test(pageSrc) && /jsonLdFor\(season\.season\)/.test(pageSrc));
check("the offseason hero prints the offseason subhead", offHome.includes(HERO_SUBHEAD.offseason) && offHome.includes(HERO_SUBHEAD_SHORT.offseason));
check("arm D's offseason line drops 'what to do this week'", armForSeason(MESSAGE_ARMS["arm-d"], "offseason")!.subhead === MESSAGE_ARMS["arm-d"].offseasonSubhead && pages.find(([w]) => w === "homepage arm-d")![1].includes(MESSAGE_ARMS["arm-d"].offseasonSubhead!));
check("arm A stands down in the offseason (default page)", armForSeason(MESSAGE_ARMS["arm-a"], "offseason") === null && pages.find(([w]) => w === "homepage arm-a")![1] === offHome);
check("arm A keeps its page in season", armForSeason(MESSAGE_ARMS["arm-a"], "in_season")?.id === "arm-a");
check("arms B, C and D keep their pages in the offseason", ["arm-b", "arm-c", "arm-d"].every((id) => armForSeason(MESSAGE_ARMS[id as keyof typeof MESSAGE_ARMS], "offseason")?.id === id));
const founderOff = pages.find(([w]) => w === "homepage arm-d")![1];
check("founder intro counts the questions it shows", /These are the three questions I kept asking/.test(founderOff));
check("founder page with the card: the steward's answer and the card", founderOff.includes(tradesQ.offseasonAnswer!.card) && founderOff.includes(OFFSEASON_SAMPLE_LABEL));
check("founder page with the card: the trades question still asks who needs it", founderOff.includes(tradesQ.question));
check("founder page with the card: the sample says trades are open, never that they reopen", /while trades are open/.test(founderOff) && !/when trades reopen/.test(founderOff));
{
  // Q1's plan card image is a fixed in-season capture ("Trades closed after week 12 ... This week:
  // root for ..."); the offseason shows the team-type sample instead (issue #905, C-081).
  const armD = MESSAGE_ARMS["arm-d"] as never;
  const raw = (season: "in_season" | "offseason", offseasonCard: boolean) => renderToStaticMarkup(<FounderStoryPage season={season} arm={armD} offseasonCard={offseasonCard} />);
  const planSection = (html: string) => html.split('data-question="plan"')[1]?.split("</section>")[0] ?? "";
  for (const [label, card] of [["with the card", true], ["after the rollover", false]] as const) {
    const q1 = planSection(raw("offseason", card));
    check(`founder page ${label}: Q1 shows no in-season plan card image`, !q1.includes("plan-card.png") && !/Trades closed after week|This week: root for/.test(q1));
    check(`founder page ${label}: Q1 shows the team-type sample with its plan`, q1.includes('data-testid="sample-team-type"') && /Contender/.test(q1), text(q1).slice(0, 200));
    check(`founder page ${label}: Q1 carries no odds, lineup or trade clock`, !/playoff odds|title odds|Trade before|this week/i.test(text(q1)));
  }
  const q1In = planSection(raw("in_season", false));
  check("founder page in season: Q1 keeps the real plan card image", q1In.includes("plan-card.png") && !q1In.includes('data-testid="sample-team-type"'));
}
check("founder page drops the game-day question in the offseason", !founderOff.includes(FOUNDER_QUESTIONS.find((q) => q.id === "rooting")!.question) && founderOff.includes(FOUNDER_QUESTIONS[0].question));

// #904: every offseason section describes something an offseason reader gets.
// The keep-or-sell analysts weigh a season-simulator call, which needs a
// finished regular-season week, so no offseason reader gets one.
const analystsSection = /Keep him or sell him: 3 analysts|Every keep-or-sell call|Is your title chance better than a fair share/;
for (const [where, html] of [...pages, ...rolledPages]) {
  check(`${where}: no keep-or-sell analysts section (#904)`, !analystsSection.test(html), (html.match(analystsSection) ?? [""])[0]);
}
const verdictLoader = readFileSync("src/lib/strategy/verdict/load.ts", "utf8");
check("the keep-or-sell verdict still needs a regular-season week (why the section stands down)", /args\.seasonType !== "regular"/.test(verdictLoader));
// #904: arm C's headline and its sample agree, before and after the rollover.
const armCWith = pages.find(([w]) => w === "homepage arm-c")![1];
const armCRolled = rolledPages.find(([w]) => w === "homepage arm-c (after rollover)")![1];
check("arm C with the offseason card: the playoffs headline over the offseason card", armCWith.includes(MESSAGE_ARMS["arm-c"].headline) && armCWith.includes(OFFSEASON_SAMPLE_LABEL));
check("arm C after the rollover: no 'Out of the playoffs?' over the new-season team", !/Out of the playoffs/.test(armCRolled) && armCRolled.includes(MESSAGE_ARMS["arm-c"].rolloverHeadline!) && /Your team · /.test(armCRolled), armCRolled.slice(0, 160));
check("arm C after the rollover: the headline asks what the sample answers (the plan)", /built to win/.test(MESSAGE_ARMS["arm-c"].rolloverHeadline!) && /Contender|Patient build|Teardown|Win-now push|Middle|Tank/.test(armCRolled));

console.log("\n5. In season the whole page is today's page");
const ON = { season: "in_season", offseasonCard: false } as const;
const inHome = text(renderToStaticMarkup(<HomeBody arm={null} read={ON} shortPhoneSub />));
check("in season the hero keeps today's subheads word for word", inHome.includes(HERO_SUBHEAD.in_season) && HERO_SUBHEAD.in_season.includes("your chances to win the title") && armForSeason(MESSAGE_ARMS["arm-d"], "in_season")!.subhead.includes("what to do this week"));
check("in season keeps the game-day and Tuesday sections", /Every game you're in/.test(inHome) && /The trade worth trying/.test(inHome) && !/Tuesday, in the offseason/.test(inHome));
const founderOn = text(renderToStaticMarkup(<HomeBody arm={MESSAGE_ARMS["arm-d"]} read={ON} shortPhoneSub />));
check("in season the founder intro still says four", /These are the four questions I kept asking/.test(founderOn));
check("in season the founder page keeps all four questions", FOUNDER_QUESTIONS.every((q) => founderOn.includes(q.question)));
check("in season keeps the keep-or-sell analysts section", /Keep him or sell him: 3 analysts/.test(inHome));
check("in season arm C keeps its playoffs headline", text(renderToStaticMarkup(<HomeBody arm={MESSAGE_ARMS["arm-c"]} read={ON} shortPhoneSub />)).includes(MESSAGE_ARMS["arm-c"].headline));
check("in season arm A keeps its headline", text(renderToStaticMarkup(<HomeBody arm={MESSAGE_ARMS["arm-a"]} read={ON} shortPhoneSub />)).includes(MESSAGE_ARMS["arm-a"].headline));

console.log("\n6. The card shows only while it renders on a reader's league (C-062, C-078)");
check("post at week 18: offseason, card shows", JSON.stringify(landingReadFor({ season_type: "post", week: 18 }, true)) === JSON.stringify({ season: "offseason", offseasonCard: true }));
check("post in the playoffs (week 20): card shows", offseasonCardShows("offseason", 20));
check("after Sleeper's rollover (week reset): no card", !offseasonCardShows("offseason", 1) && !offseasonCardShows("offseason", 0));
check("no week read: no card", !offseasonCardShows("offseason", null));
check("in season: never the card", !offseasonCardShows("in_season", 18));
check("off at week 0 (the rollover): offseason, no card", JSON.stringify(landingReadFor({ season_type: "off", week: 0 }, true)) === JSON.stringify({ season: "offseason", offseasonCard: false }));

console.log("\n7. Sleeper's postseason week numbering (design-qa fix 5)");
// No Sleeper state recorded during an NFL postseason is committed yet; the
// gate must hold under either numbering: weeks that keep counting (19, 20)
// or weeks that restart at 1. tradeClockWeek is the one read for the scout
// card and this gate, so the two cannot disagree.
check("post, week keeps counting (19): clock reads 19", tradeClockWeek({ season_type: "post", week: 19 }) === 19);
check("post, week restarts at 1: clock reads 18", tradeClockWeek({ season_type: "post", week: 1 }) === 18);
check("post, no week: clock reads 18", tradeClockWeek({ season_type: "post", week: null }) === 18);
check("off at week 0 reads 0 (new season leagues)", tradeClockWeek({ season_type: "off", week: 0 }) === 0);
check("regular season reads Sleeper's week", tradeClockWeek({ season_type: "regular", week: 12 }) === 12);
for (const week of [1, 2, 4, 18, 19, 22]) {
  check(`post week ${week}: the homepage card shows`, landingReadFor({ season_type: "post", week }, true).offseasonCard);
  check(`post week ${week}: a week-17 deadline reads passed on the scout`, tradeWindow({ best_ball: false, trade_deadline_week: 17 }, tradeClockWeek({ season_type: "post", week })).open === false);
}
const scoutPage = readFileSync("src/app/my-league/[username]/page.tsx", "utf8");
const welcome = readFileSync("src/lib/email/welcome-send.ts", "utf8");
check("the league scout page reads the week through tradeClockWeek", /nflWeek: tradeClockWeek\(nfl\)/.test(scoutPage));
check("the welcome scout reads the week through tradeClockWeek", /nflWeek: tradeClockWeek\(nfl\)/.test(welcome));
const recorded = (snapshot as { nfl_state?: { season_type?: string; week?: number } }).nfl_state;
if (recorded?.season_type === "post") {
  check(`recorded post state (week ${recorded.week}): card shows`, landingReadFor(recorded, true).offseasonCard);
} else {
  console.log(`  (committed snapshot nfl_state is ${recorded?.season_type ?? "missing"}, week ${recorded?.week ?? "?"}; the recorded-post check runs once the weekly capture records a postseason state)`);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
