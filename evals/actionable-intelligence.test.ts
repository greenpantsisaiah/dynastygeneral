/**
 * Actionable intelligence checks (docs/team/ACTIONABLE_INTELLIGENCE.md).
 * The real lines Isaiah flagged must FAIL; their rewrites must PASS. A check
 * that lets a shipped bad line through, or blocks a good rewrite, is broken.
 * Run: npm run test:actionable-intelligence
 */
import { gambler } from "../src/lib/strategy/verdict/voices";
import {
  actAndHoldTogether,
  countContradictsHold,
  countNamesNoMove,
  crossReference,
  decisionCount,
  factlessLine,
  headlineFindings,
  linkLandsOnNamedLeague,
  sloganLine,
  priorityOnHeldTarget,
} from "../src/lib/copy/actionable";

let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const LEAGUES = [
  { name: "12 Man.", id: "1360709342365519872" },
  { name: "777.", id: "1360707552823750656" },
  { name: "Dynasty Disasters", id: "1315790476086878208" },
];

console.log("AI2/AI6: the 2026-11-29 screen (priority on a league with nothing to fix)");
const agree = "First, fix the empty K in 777. Check the inactives news for your 4 starters listed Questionable or Doubtful. After that, spend your time on 12 Man.";
const actions = [
  { name: "777.", label: "Fix 777. →", sub: "locks 12:00 PM" },
  { name: "Dynasty Disasters", label: "Check Dynasty Disasters →", sub: "locks 12:00 PM" },
  { name: "12 Man.", label: "Open 12 Man. →", sub: "nothing to fix" },
];
check("shipped: 'spend your time on 12 Man' over 'nothing to fix' fails", priorityOnHeldTarget(agree, actions)?.rule === "AI6");
check("shipped: same item, act + hold, fails", actAndHoldTogether(["Spend your time on 12 Man.", "Open 12 Man. →", "nothing to fix"])?.rule === "AI2");
const agreeFixed = "First, put Dominic Zvada in the empty K in 777. by 12:00 PM CT. 12 Man. is your big game and its lineup is already your best.";
check("rewrite: priority names the move, 12 Man. is a stated hold, passes", priorityOnHeldTarget(agreeFixed, actions) === null);
check("priority on a league that has a fix passes", priorityOnHeldTarget("Spend your time on 777.", actions) === null);
check("a plain hold item passes AI2", actAndHoldTogether(["No changes: your 12 Man. lineup is already your best."]) === null);
check("a plain move item passes AI2", actAndHoldTogether(["Start Penix over Shough in 12 Man. by 12:00 PM CT."]) === null);

console.log("AI3: a decision count with no-change language");
const shippedHeadline = "1 decision to make today (777.). Big game: 12 Man., playoffs 95% with a win, 55% with a loss; 12 Man. needs no changes.";
check("shipped headline fails AI3", countContradictsHold(shippedHeadline)?.rule === "AI3");
check("shipped headline fails AI6 (count with no move)", countNamesNoMove(shippedHeadline)?.rule === "AI6");
const fixedHeadline = "1 decision today: put Dominic Zvada in your empty K in 777. by 12:00 PM CT. 12 Man. is your big game, playoffs 95% with a win, 55% with a loss.";
check("rewrite passes every headline check", headlineFindings(fixedHeadline).length === 0, JSON.stringify(headlineFindings(fixedHeadline)));
check("zero decisions with a hold passes", headlineFindings("No decisions today: every lineup is already your best.").length === 0);
check("decisionCount reads words and digits", decisionCount("No decisions today") === 0 && decisionCount("2 decisions today") === 2 && decisionCount("one move left") === 1);

console.log("AI5: pointers to other sections");
check("'See the Gambler above.' fails", crossReference("Lineup: See the Gambler above.")?.rule === "AI5");
check("'as noted below' fails", crossReference("Two holes, as noted below.")?.rule === "AI5");
check("a self-contained verdict passes", crossReference("Lineup: No changes (already your best).") === null);
check("ordinary prose with 'above' passes", crossReference("Playoffs 95% with a win, above the cut line.") === null);

console.log("AI1: factless, moveless summary lines");
check("'This season is the whole story.' fails", factlessLine("This season is the whole story.")?.rule === "AI1");
check("'Play to win this season.' fails", factlessLine("Play to win this season.")?.rule === "AI1");
check("a tagline with a fact passes", factlessLine("Redraft, 7-4: 62% to make the playoffs.") === null);
check("a hold tagline passes", factlessLine("No trade needed this week.") === null);

console.log("AI8: slogans in place of a number or a move");
check("'That is a live ticket; ride it.' fails", sloganLine("That is a live ticket; ride it.")?.rule === "AI8");
check("'a live ticket, so ride Saquon Barkley' fails", sloganLine("a live ticket, so ride Saquon Barkley")?.rule === "AI8");
check("'Play to win this season.' fails", sloganLine("Play to win this season.")?.rule === "AI8");
check("a number passes", sloganLine("That is 2.1 times an average team's chance, and a sale cashes out nothing in redraft.") === null);
check("'override' is not 'ride'", sloganLine("Override the default lineup.") === null);
{
  // Every Gambler line the panel can produce, redraft and dynasty, with and without a player.
  for (const horizon of ["this_season", "multi_year"] as const) {
    for (const title_pct of [0.01, 0.05, 0.08, 0.12, 0.3, 0.6]) {
      for (const ctx of [undefined, { player: "Saquon Barkley", record: "7-4" }]) {
        const line = gambler({ title_pct, playoff_pct: 0.9, teams: 12, horizon: horizon === "multi_year" ? undefined : horizon } as never, ctx as never).line;
        check(`gambler ${horizon} ${title_pct}${ctx ? " card" : ""}: no slogan`, sloganLine(line) === null, line);
      }
    }
  }
}

console.log("AI4: buttons land on the league they name");
check("'Open 12 Man.' to sleeper.com fails", linkLandsOnNamedLeague("Open 12 Man. →", "https://sleeper.com/leagues/1360709342365519872/team", LEAGUES)?.rule === "AI4");
check("'Open 12 Man.' to the app home fails", linkLandsOnNamedLeague("Open 12 Man. →", "https://dynastygeneral.app/home", LEAGUES)?.rule === "AI4");
check("'Open 12 Man.' to our lineup page passes", linkLandsOnNamedLeague("Open 12 Man. lineup →", "https://dynastygeneral.app/lineup/1360709342365519872?u=izzydabomb", LEAGUES) === null);
check("a label naming no league is not judged", linkLandsOnNamedLeague("All my leagues →", "/home", LEAGUES) === null);

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall actionable-intelligence checks passed");
