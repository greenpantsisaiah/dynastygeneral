/**
 * Marketing samples print what the product prints (marketing sync,
 * 2026-12-04). Fails CI when a homepage sample shows a number or an
 * analyst line the real brief or game-day email could never produce:
 *   1. every chance printed on a sample sits on the product's 5-point grid
 *      (format-odds.ts, #255) or is a definition (an average team's 1 in N,
 *      a roster's retained value);
 *   2. the trade sample's analysts are the real `convene` output for its
 *      facts, and those facts would earn a real trade card (2+ lean sell);
 *   3. the game-day sample follows the approved option A email (This
 *      weekend with stakes and last meeting, Your moves, root for) and
 *      prints its computed lines through the email's own helpers.
 * Why: after #353 rounded every printed chance to 5 points, the homepage
 * still showed "Title if you sell 12%", "64% to win" and a Strategist
 * "Sell now" at title odds above an average team's, which the engine
 * never says. Hand-written samples drift; these lock them to the code.
 * Run: npm run test:marketing-samples
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { SampleTeams } from "../src/components/landing/sample-teams";
import {
  SampleTradeCard,
  SAMPLE_TRADE_CONTEXT,
  SAMPLE_TRADE_FACTS,
  SAMPLE_TRADE_PANEL,
} from "../src/components/landing/sample-trade-card";
import { SampleGameDay, SAMPLE_HERO, SAMPLE_SWAP } from "../src/components/landing/sample-game-day";
import { swapRowWhy } from "../src/lib/email/game-day/panel";
import { ASK, ASK_SUB } from "../src/lib/email/game-day/email";
import { FORECAST_NOTE } from "../src/lib/email/game-day/games";
import { WAIVER_NOTE } from "../src/lib/email/game-day/moves";
import { sellLeaningCount } from "../src/lib/email/trade-desk/model";
import { convene } from "../src/lib/strategy/verdict/voices";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

/** Visible text only: tags (and their style widths) removed, entities decoded. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** Shares an average team has in the samples' made-up leagues (definitions, whole percent). */
const SHARES = new Set([8, 10, 13]);

function percentsOffGrid(t: string): string[] {
  const out: string[] = [];
  for (const m of t.matchAll(/([<>]?)(\d+(?:\.\d+)?)%/g)) {
    const n = Number(m[2]);
    if (m[1]) {
      if (!(n === 2 || n === 98 || n === 5 || n === 95)) out.push(m[0]);
      continue;
    }
    const share = new RegExp(`average team(?:'s| has) ${n}%`).test(t);
    // A roster's retained value is a definition, printed to the whole percent.
    const retained = new RegExp(`about ${n}% of its value`).test(t);
    if (n % 5 === 0 && n >= 5 && n <= 95) continue;
    if ((share && SHARES.has(n)) || retained) continue;
    out.push(m[0]);
  }
  return out;
}

const trade = text(renderToStaticMarkup(<SampleTradeCard />));
const game = text(renderToStaticMarkup(<SampleGameDay />));
const teams = text(renderToStaticMarkup(<SampleTeams />));

console.log("\n1. Every printed chance is on the product's 5-point grid");
for (const [name, t] of [["trade card", trade], ["game day", game], ["team tiles", teams]] as const) {
  const off = percentsOffGrid(t);
  check(`${name}: no off-grid chance`, off.length === 0, off.join(", "));
}

console.log("\n2. Trade sample is the engine's own panel and would earn a card");
const panel = convene(SAMPLE_TRADE_FACTS, undefined, SAMPLE_TRADE_CONTEXT);
check("panel is convene() over the sample facts", JSON.stringify(panel) === JSON.stringify(SAMPLE_TRADE_PANEL));
check("2+ analysts lean sell (cardFor shows no card below 2)", sellLeaningCount(panel) >= 2, `${sellLeaningCount(panel)}`);
for (const v of panel.voices) check(`${v.voice} line printed verbatim`, trade.includes(v.line), v.line);
check("verdict head counts the panel", trade.includes(`${sellLeaningCount(panel)} of 3 lean sell`));

console.log("\n3. Game-day sample follows the approved option A email");
{
  // design-qa on #458: hero, inactives headers, calendar row and the closing Coach card are sections too.
  const order = [SAMPLE_HERO.headline, "This weekend", "Your moves", "Lineups", "RULED OUT? DO THIS", "Add 11:30 AM check to Google Calendar", "Waivers", "Trades", "Root for, root against", ASK];
  const at = order.map((h) => game.indexOf(h));
  check("every section present", at.every((i) => i >= 0), order.filter((_, i) => at[i] < 0).join(", "));
  check("sections in the email's order", at.every((v, i) => i === 0 || v > at[i - 1]), at.join(","));
  check("forecast footnote is the email's FORECAST_NOTE", game.includes(FORECAST_NOTE));
  check("a stakes line comes from forecastStakes", /Playoffs 80% with a win, 35% with a loss/.test(game));
  check("a last meeting comes from meetingTag", /Revenge: lost 118\.6-141\.2 in wk 3/.test(game));
  check("waiver note is the email's WAIVER_NOTE", game.includes(WAIVER_NOTE));
  // #468: start/sit reads Sleeper's projection; the sample's reason is the email's own row reason.
  const why = swapRowWhy(SAMPLE_SWAP);
  check("lineup reason is swapRowWhy on a projection swap", game.includes(why) && /^Sleeper projects /.test(why), why);
  check("hero names the playoff-swing league", /is your playoff game/.test(SAMPLE_HERO.headline) && game.includes("Couch GMs Dynasty vs"));
  check("hero move count matches the lineup rows", SAMPLE_HERO.headline.startsWith("1 lineup move") && (game.match(/Fix [^→]+→/g) ?? []).length === 1);
  check("closing card is the email's ASK and ASK_SUB", game.includes(ASK) && game.includes(ASK_SUB));
  check("no banned bare 'Set:' label (OR5)", !/\bSet:/.test(game));
  const moves = readFileSync("src/lib/email/game-day/moves.ts", "utf8");
  const intro = "Lineups, waivers and trades, in that order, every week.";
  check("Your moves intro is the email's own line", moves.includes(intro) && game.includes(intro));
}

console.log(`\nmarketing-samples: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
