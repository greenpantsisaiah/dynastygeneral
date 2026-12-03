/**
 * Coach never recommends a trade once trades are closed
 * (src/lib/coach/trade-closed.ts).
 *
 * Bug (Isaiah, 2026-12-01, Europa): Coach said "Offer Waller to
 * jonfromchicago for Germie Bernard" after Europa's week-12 trade
 * deadline. The trade window lived only inside the flagged
 * contend_or_sell verdict, so the rule had nothing to bind on. Real
 * league settings: evals/fixtures/real-leagues/izzydabomb.json.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-trade-closed.test.ts
 */
import { readFileSync } from "node:fs";
import { buildFormatRulesFromRosterPositions } from "../src/lib/engine/llm-contract";
import { tradeWindow } from "../src/lib/strategy/verdict/trade-window";
import {
  buildLeagueState,
  replyRecommendsClosedTrade,
  seasonClockGuard,
  tradeClosedCorrection,
  tradeClosedGuard,
} from "../src/lib/coach/trade-closed";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

type Fx = { leagues: Array<{ league: { name: string; roster_positions: string[]; settings: Record<string, unknown> } }> };
const fx = JSON.parse(readFileSync("evals/fixtures/real-leagues/izzydabomb.json", "utf8")) as Fx;
const europa = fx.leagues.find((l) => l.league.name === "Europa")!.league;
const rules = buildFormatRulesFromRosterPositions({
  rosterPositions: europa.roster_positions,
  scoringHighlights: [],
  isSuperflex: europa.roster_positions.includes("SUPER_FLEX"),
  leagueType: "dynasty",
  leagueSettings: europa.settings,
});

console.log("Europa (real league settings)");
check("Europa's trade deadline is week 12", rules.trade_deadline_week === 12, String(rules.trade_deadline_week));
const dec1 = buildLeagueState({ season: "2026", week: 13, seasonType: "regular", tradeWindow: tradeWindow(rules, 13) });
check("week 13: trades closed, deadline passed", !dec1.trade_window.open && dec1.trade_window.reason === "deadline_passed");
check("guard fires on every turn while closed", tradeClosedGuard(dec1).includes("[GUARD] Trades are closed"));
check("guard offers cut, hold, waiver paths", /hold, cut, waiver adds/.test(tradeClosedGuard(dec1)));
const wk12 = buildLeagueState({ season: "2026", week: 12, seasonType: "regular", tradeWindow: tradeWindow(rules, 12) });
check("week 12: trades still open, no guard", wk12.trade_window.open && tradeClosedGuard(wk12) === "");

console.log("post-model check on Coach's actual reply (2026-12-01)");
const reply = "Recommendation: Offer Waller to jonfromchicago for Germie Bernard or Tank Bigsby (value 7.8, young RB depth). If no deal closes in 48 hours, cut him.";
check("the Waller reply is flagged while trades are closed", replyRecommendsClosedTrade(reply, dec1));
check("the same reply is fine while trades are open", !replyRecommendsClosedTrade(reply, wk12));
const cutOnly = "Cut Waller. He is your fourth TE and the roster spot is worth more as a waiver stash.";
check("a cut-only reply is not flagged", !replyRecommendsClosedTrade(cutOnly, dec1));
const framed = "Trades are closed until the offseason. When trades reopen, offer Waller to jonfromchicago for a young WR.";
check("an offseason-framed trade idea is not flagged", !replyRecommendsClosedTrade(framed, dec1));
check("the correction names the deadline", tradeClosedCorrection(dec1).includes("week 12"));

console.log("season clock");
check("in season: no 'training camp' as the next checkpoint", /Do not tell the user to wait for training camp/.test(seasonClockGuard(dec1)));
const off = buildLeagueState({ season: "2027", week: 0, seasonType: "off", tradeWindow: tradeWindow(rules, 0) });
check("offseason: no season-clock guard, trades open", seasonClockGuard(off) === "" && off.trade_window.open);
check("no em dash in any guard or correction", ![tradeClosedGuard(dec1), seasonClockGuard(dec1), tradeClosedCorrection(dec1)].some((t) => t.includes("—")));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
