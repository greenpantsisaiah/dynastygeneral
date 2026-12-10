/**
 * Marketing samples print what the product prints (marketing sync,
 * 2026-12-04). Fails CI when a homepage sample shows a number or an
 * analyst line the real brief or game-day email could never produce:
 *   1. every chance printed on a sample sits on the product's 5-point grid
 *      (format-odds.ts, #255) or is a definition (an average team's 1 in N,
 *      a roster's retained value);
 *   2. the trade sample's analysts are the real `convene` output for its
 *      facts, and those facts would earn a real trade card (2+ lean sell);
 *   3. the game-day sample's game line is the email's own `stakesLine`.
 * Why: after #353 rounded every printed chance to 5 points, the homepage
 * still showed "Title if you sell 12%", "64% to win" and a Strategist
 * "Sell now" at title odds above an average team's, which the engine
 * never says. Hand-written samples drift; these lock them to the code.
 * Run: npm run test:marketing-samples
 */
import { renderToStaticMarkup } from "react-dom/server";
import { SampleTeams } from "../src/components/landing/sample-teams";
import {
  SampleTradeCard,
  SAMPLE_TRADE_CONTEXT,
  SAMPLE_TRADE_FACTS,
  SAMPLE_TRADE_PANEL,
} from "../src/components/landing/sample-trade-card";
import { SampleGameDay } from "../src/components/landing/sample-game-day";
import { sellLeaningCount } from "../src/lib/email/trade-desk/model";
import { convene } from "../src/lib/strategy/verdict/voices";
import { SAMPLE_BUILD_LEAGUES } from "../src/components/landing/sample-builds";
import { SAMPLE_CHARACTERS } from "../src/components/landing/sample-teams";
import { BUILD_POSITIONS } from "../src/lib/strategy/build/bands";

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

console.log("\n3. Game-day sample game line comes from stakesLine");
check("game line on the 5-point grid", /\b65% to win\. Playoffs 90% now: 95% with a win, 80% with a loss\./.test(game), game.slice(0, 400));

console.log("\n4. Builds sample agrees with the hero tiles and the classifier's room rule");
for (const l of SAMPLE_BUILD_LEAGUES) {
  const me = l.builds.find((b) => b.isMe);
  check(`${l.leagueName}: one team of mine`, l.builds.filter((b) => b.isMe).length === 1);
  if (!me) continue;
  const tile = SAMPLE_CHARACTERS.find((c) => c.name === l.leagueName);
  check(`${l.leagueName}: a hero tile with the same name`, !!tile);
  const n = l.builds.length;
  for (const pos of BUILD_POSITIONS) {
    const r = me.rooms[pos];
    check(`${l.leagueName} ${pos}: room of = league size`, r.of === n, `${r.of} vs ${n}`);
    // classify.ts: elite needs top 3, strong is top third, light needs bottom 3.
    const ok = r.level === "elite" ? r.rank <= 3 : r.level === "strong" ? r.rank <= Math.ceil(n / 3) : r.level === "light" ? r.rank > n - 3 : r.rank > Math.ceil(n / 3);
    check(`${l.leagueName} ${pos}: ${r.level} at rank ${r.rank} is reachable`, ok);
  }
  if (tile) {
    const strong = tile.c.strongest!;
    const weak = tile.c.weakest!;
    check(`${l.leagueName}: strongest tile group ${strong.position} is a top room`, ["elite", "strong"].includes(me.rooms[strong.position as "QB"].level));
    check(`${l.leagueName}: weakest tile group ${weak.position} is light`, me.rooms[weak.position as "QB"].level === "light");
  }
  check(`${l.leagueName}: lead room is elite`, me.lead === null || me.rooms[me.lead].level === "elite");
}

console.log(`\nmarketing-samples: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
