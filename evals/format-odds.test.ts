/**
 * One printed odds number (issue #255).
 *
 *   npx tsx --tsconfig tsconfig.json evals/format-odds.test.ts
 *
 * Locks the canonical rounding in strategy/verdict/format-odds.ts and checks
 * that the brief headline, the Gambler line and game-day all print the same
 * probability the same way.
 */

import { formatOdds, formatShare, printedPct } from "../src/lib/strategy/verdict/format-odds";
import { fmtPct, printedPct as briefPrintedPct } from "../src/lib/email/trade-desk/league-week";
import { pctOf } from "../src/lib/email/game-day/panel";
import { gambler } from "../src/lib/strategy/verdict/voices";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("format-odds: rounding rule");
check("0.168 prints 15%", formatOdds(0.168) === "15%", formatOdds(0.168));
check("0.175 prints 20%", formatOdds(0.175) === "20%", formatOdds(0.175));
check("0.03 holds at 5%", formatOdds(0.03) === "5%", formatOdds(0.03));
check("0.97 holds at 95%", formatOdds(0.97) === "95%", formatOdds(0.97));
check("0.01 says under 2%", formatOdds(0.01) === "under 2%");
check("0.99 says over 98%", formatOdds(0.99) === "over 98%");
check("symbol style ends", formatOdds(0.01, { style: "symbol" }) === "<2%" && formatOdds(0.99, { style: "symbol" }) === ">98%");
check("printedPct matches the printed string", [0.03, 0.168, 0.5, 0.52, 0.97].every((p) => `${Math.round(printedPct(p) * 100)}%` === formatOdds(p)));
check("printedPct ends", printedPct(0.01) === 0 && printedPct(0.99) === 1);
check("shares print whole percent", formatShare(1 / 12) === "8%" && formatShare(0.83) === "83%");

console.log("format-odds: every surface reads the canonical");
const samples = [0.01, 0.03, 0.12, 0.168, 0.33, 0.52, 0.77, 0.97, 0.99];
check("brief fmtPct = canonical symbol style", samples.every((p) => fmtPct(p) === formatOdds(p, { style: "symbol" })));
check("brief printedPct = canonical", samples.every((p) => briefPrintedPct(p) === printedPct(p)));
check("game-day pctOf = canonical", samples.every((p) => pctOf(p) === formatOdds(p)));

console.log("format-odds: #255 headline vs Gambler on one card");
// 777. in the issue: 0.168 league-win chance, 12 teams. Headline said 15%,
// the Gambler said 17%.
const facts = { teams: 12, title_pct: 0.168, playoff_pct: 0.6, title_delta: 0, value_kept_by_selling: 0, roster_retained_share: 0.8 };
const line = gambler(facts).line;
check("Gambler prints the headline's number", line.includes(fmtPct(0.168)) && !line.includes("17%"), line);
check("Gambler's average-team share stays a definition (8%)", line.includes("average team's 8%"), line);
const card = gambler(facts, { record: "6-6", player: "Jonathan Taylor" }).line;
check("card Gambler prints the headline's number", card.includes("15%") && !card.includes("17%"), card);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
