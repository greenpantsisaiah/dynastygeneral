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
import { oddsLine, pctOf } from "../src/lib/email/game-day/panel";
import { gambler, moneyball, strategist, titleVsFair } from "../src/lib/strategy/verdict/voices";
import { titleRace, titleRankOf, titleRankWords, titleStanding } from "../src/lib/strategy/verdict/title-race";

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

console.log("format-odds: words agree with the printed comparison (design-qa on #353)");
// 10 teams: an average team's share prints 10%. Raw 0.115 prints 10%: level,
// so never "better than a fair share".
const level = { teams: 10, title_pct: 0.115, playoff_pct: 0.6, title_delta: 0, value_kept_by_selling: 0, roster_retained_share: 0.8 };
const levelLine = gambler(level).line;
const levelCard = gambler(level, { record: "7-5", player: "Jonathan Taylor" }).line;
check("10% vs 10% prints level", levelLine.includes("10% against an average team's 10%"), levelLine);
check("level is not 'better than a fair share'", !/better than a fair share/i.test(levelLine) && !/better than a fair share/i.test(levelCard), levelCard);
check("level stance is lean_push", gambler(level).stance === "lean_push");
check("titleVsFair level", titleVsFair(0.115, 10).standing === "level");
// 6 teams, raw 0.174 (just above 1/6) prints 15% vs 17%: below as printed.
const below = { ...level, teams: 6, title_pct: 0.174 };
check("15% vs 17% is not 'better'", !/better than a fair share/i.test(gambler(below).line), gambler(below).line);
check("Strategist agrees: 15% vs 17% is not a real window", !/real window/.test(strategist(below).line), strategist(below).line);
// Clearly above still pushes.
const above = { ...level, title_pct: 0.2 };
check("20% vs 10% is better than a fair share", /better than a fair share/i.test(gambler(above).line) && gambler(above).stance === "push");
// Redraft: the "N times" ratio is the ratio of the printed numbers.
const redraft = { ...level, horizon: "this_season" as const, title_pct: 0.168, teams: 12 };
const rLine = gambler(redraft).line;
check("redraft ratio uses printed numbers (15/8 = 1.9)", rLine.includes("1.9 times"), rLine);
const rLevel = gambler({ ...redraft, teams: 10, title_pct: 0.115 }).line;
check("redraft level never says 'N times'", !/times an average/.test(rLevel), rLevel);

console.log("format-odds: the near-end band (design-qa follow-up on #353)");
check("2.1% prints under 5%, not 5%", formatOdds(0.021) === "under 5%" && formatOdds(0.021, { style: "symbol" }) === "<5%", formatOdds(0.021));
check("1.9% still prints under 2%", formatOdds(0.019) === "under 2%");
check("2.5% prints 5%", formatOdds(0.025) === "5%");
check("97.9% prints over 95%", formatOdds(0.979) === "over 95%" && formatOdds(0.979, { style: "symbol" }) === ">95%");
check("printedPct orders the bands: under 2% < under 5% < 5%", printedPct(0.019) < printedPct(0.021) && printedPct(0.021) < printedPct(0.03));

console.log("format-odds: every voice line agrees with its printed numbers (grid)");
// The class guard: over 4..16 teams and title 0..40%, the Gambler's words key
// only on what the line prints, so equal printed lines get equal verdicts.
const verdictByPrinted = new Map<string, string>();
let gridBad = 0;
let gridSplit = 0;
for (let teams = 4; teams <= 16; teams++) {
  for (let t = 0; t <= 0.4; t += 0.0005) {
    for (const horizon of [undefined, "this_season" as const]) {
      const f = { teams, title_pct: t, playoff_pct: 0.6, title_delta: 0, value_kept_by_selling: 0, roster_retained_share: 0.8, horizon };
      const g = gambler(f);
      const v = titleVsFair(t, teams);
      if (/better than a fair share|times an average/i.test(g.line) && v.standing !== "above") gridBad++;
      if (/close enough/i.test(g.line) && v.standing === "above") gridBad++;
      if (/real window/.test(strategist(f).line) && v.standing === "below") gridBad++;
      const key = `${teams}|${horizon}|${formatOdds(t)}`;
      const prev = verdictByPrinted.get(key);
      if (prev !== undefined && prev !== g.stance) gridSplit++;
      verdictByPrinted.set(key, g.stance);
    }
  }
}
check("no line's words contradict its printed numbers", gridBad === 0, `${gridBad} bad`);
check("same printed odds, same league size: same Gambler verdict", gridSplit === 0, `${gridSplit} splits`);

console.log("format-odds: title rank words follow the printed odds (#531, grid)");
// Every pair of raw title chances: equal printed odds share a rank and read "tied"; the
// rank word never splits two lines that print the same, and agrees with titleRace.
let rankBad = 0;
const rankBadEx: string[] = [];
for (let a = 0; a <= 0.6; a += 0.0025) {
  for (let b = 0; b <= 0.6; b += 0.0025) {
    const s = titleStanding(a, [b]);
    const words = titleRankWords(s);
    const same = formatOdds(a) === formatOdds(b);
    const ok = same
      ? s.rank === 1 && s.tied === 1 && words === "tied for the best chance" && titleRace(a, b) === "level"
      : printedPct(a) > printedPct(b)
        ? s.rank === 1 && s.tied === 0 && words === "best chance" && titleRace(a, b) === "lead"
        : s.rank === 2 && s.tied === 0 && words === "2nd-best chance" && titleRace(a, b) === "trail";
    if (!ok) { rankBad++; if (rankBadEx.length < 3) rankBadEx.push(`${a.toFixed(4)} vs ${b.toFixed(4)}: ${formatOdds(a)}/${formatOdds(b)} ${JSON.stringify(s)} ${words}`); }
  }
}
check("rank words follow the printed odds for every pair", rankBad === 0, `${rankBad} bad: ${rankBadEx.join(" | ")}`);
check("three teams at 30%, one at 40%: tied for 2nd", titleRankWords(titleStanding(0.302, [0.298, 0.31, 0.4])) === "tied for the 2nd-best chance" && titleRankOf(titleStanding(0.302, [0.298, 0.31, 0.4]), 12) === "tied 2nd of 12");
check("a clear 3rd reads 3rd-best, no tie", titleRankWords(titleStanding(0.1, [0.3, 0.2, 0.05])) === "3rd-best chance");

console.log("format-odds: best ball lines say best ball");
const bb = { teams: 12, title_pct: 0.2, playoff_pct: 0.7, title_delta: 0, value_kept_by_selling: 0, roster_retained_share: 1, horizon: "this_season" as const, best_ball: true };
const bbLines = [gambler(bb).line, strategist(bb).line, gambler({ ...bb, title_pct: 0.04 }).line, gambler({ ...bb, playoff_pct: 0.01 }).line, strategist({ ...bb, playoff_pct: 0.01 }).line];
check("no best ball line says redraft", bbLines.every((l) => !/redraft/i.test(l)), bbLines.join(" | "));
check("best ball lines name best ball", bbLines.filter((l) => /best ball/i.test(l)).length >= 3, bbLines.join(" | "));
check("redraft lines still say redraft", /redraft/.test(gambler({ ...bb, best_ball: false }).line));

// Best ball sets its own lineup and has no trades (design-qa on #356): no voice, at any odds, advises a
// lineup, trade, sale or waiver move there. Grid over title, playoff chance and league size, all three voices.
const ADVICE = /\b(start|starting|lineup|bench|trade|trades|sell|selling|sale|sold|cash|shop|offer|waiver|claim|pick ?up|drop|add)\b/i;
const bbBad: string[] = [];
for (const teams of [8, 10, 12, 14]) for (let t = 0; t <= 0.6; t += 0.01) for (const pl of [0.005, 0.03, 0.3, 0.7, 0.99]) {
  const f = { ...bb, teams, title_pct: t, playoff_pct: pl };
  for (const l of [moneyball(f).line, gambler(f).line, strategist(f).line]) if (ADVICE.test(l)) bbBad.push(l);
}
check("no best ball line advises a lineup, trade or waiver move", bbBad.length === 0, [...new Set(bbBad)].slice(0, 3).join(" | "));

console.log("format-odds: game-day favored / coin flip / underdog counts follow the printed chance");
// Europa at 41.9% printed "40% to win" with a red bar while the hero counted it a coin flip (design-qa on #356).
const countOf = (w: number) => oddsLine({ leagues: [{ game: { win_pct: w } }] } as unknown as Parameters<typeof oddsLine>[0]);
let flipBad = 0;
for (let w = 0; w <= 1.0001; w += 0.001) {
  const line = countOf(w);
  const printed = printedPct(w);
  const want = printed >= 0.6 ? "favored" : printed <= 0.4 ? "the underdog" : "a coin flip";
  if (!line.includes(want)) flipBad++;
}
check("Europa 41.9% reads as the underdog, matching its printed 40%", countOf(0.419).includes("the underdog") && !countOf(0.419).includes("coin flip"), countOf(0.419));
check("every win chance gets the word its printed number earns", flipBad === 0, `${flipBad} bad`);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
