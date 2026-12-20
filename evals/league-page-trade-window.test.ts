/**
 * League page trade gates in the fantasy playoffs (QA 2026-12-17).
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-page-trade-window.test.ts
 *
 * Production, 777. (redraft, deadline week 12) in week 15 as thomas798354:
 * the header still offered "Check an offer" and "Find a trade", and the team
 * card told him to "Address next: QB" while trades were closed. The page read
 * its trade gates off the contend-or-sell verdict (`contendOrSell.trade_window`),
 * which stands down at `playoff_week_start`, so from week 15 every gate fell
 * back to "trades open". Same class as #587 (plan card). Every gate now reads
 * one value, `postureTradesOpen`, from the canonical `tradeWindow`.
 *
 * 1. On the committed real-league snapshot, every league past its deadline in
 *    a playoff week reads closed through the canonical, so a page gated on it
 *    hides the trade buttons.
 * 2. The league page reads no trade gate off the verdict.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { tradeWindow } from "../src/lib/strategy/verdict/trade-window";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

const snap = loadRealLeagueSnapshot("izzydabomb");
const week = Number((snap.nfl_state as { week?: number }).week);

console.log(`1. Real-league snapshot, week ${week}: trades read closed past the deadline`);
let playoffLeagues = 0;
for (const { league } of snap.leagues) {
  const s = (league.settings ?? {}) as Record<string, unknown>;
  const deadline = typeof s.trade_deadline === "number" ? s.trade_deadline : null;
  const playoffStart = typeof s.playoff_week_start === "number" ? s.playoff_week_start : null;
  if (playoffStart == null || week < playoffStart) continue;
  playoffLeagues++;
  const w = tradeWindow({ best_ball: Number(s.best_ball ?? 0) > 0, trade_deadline_week: deadline }, week);
  const shouldClose = Number(s.best_ball ?? 0) > 0 || (deadline != null && deadline <= 18 && week > deadline);
  check(`${league.name.trim()}: trades ${shouldClose ? "closed" : "open"} in week ${week}`, w.open === !shouldClose, JSON.stringify(w));
}
check("the snapshot has leagues in the playoffs (where the verdict stands down)", playoffLeagues > 0);
check(
  "777. (deadline week 12) reads closed",
  snap.leagues.some(({ league }) => league.name === "777." && !tradeWindow({ best_ball: false, trade_deadline_week: 12 }, week).open),
);

console.log("\n2. The league page gates trades on the canonical window only");
const page = readFileSync(join(__dirname, "../src/app/leagues/[leagueId]/page.tsx"), "utf8");
const code = page.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
check("no gate reads contendOrSell.trade_window", !/contendOrSell\??\.trade_window/.test(code));
check("the trade buttons hide on the canonical window", /:\s*!postureTradesOpen \? \(/.test(code));
check("the team card's room label follows the canonical window", (code.match(/movesClosed=\{inSeasonLayout && !postureTradesOpen\}/g) ?? []).length === 2);
check("Coach quick prompts follow the canonical window", /tradeOpen: postureTradesOpen/.test(code));
check(
  "with no snapshot the window comes from league settings, never a fixed open",
  !/postureTradesOpen = leagueSnapshot[\s\S]{0,200}?:\s*true;/.test(code) && /trade_deadline_week: typeof leagueSettings\.trade_deadline/.test(code),
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
