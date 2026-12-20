/**
 * Marketing dates (marketing sync, 2026-12-03). Fails CI when a public
 * marketing page carries a date that can go stale:
 *   1. a literal calendar date ("Thu Dec 3"), year ("2027 2nd") or week
 *      number ("Week 16") in a homepage, how-it-works or pricing source file;
 *   2. a rendered homepage sample showing a past calendar date or a year
 *      before the current season;
 *   3. the season helper rolling over at the wrong month.
 * Why: the homepage trade sample said "Trade before Thu Dec 3" as a fixed
 * string, so from Dec 4 the page showed a deadline in the past.
 * Run: npm run test:marketing-dates
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { sampleSeason, sampleYears } from "../src/lib/landing/sample-time";
import { sampleCharacters, SampleTeams } from "../src/components/landing/sample-teams";
import { SampleTradeCard } from "../src/components/landing/sample-trade-card";
import { SampleGameDay } from "../src/components/landing/sample-game-day";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*";
const DATE_RE = new RegExp(`\\b${MONTH}\\.? \\d{1,2}\\b`);
const YEAR_RE = /\b20\d\d\b/;
const WEEK_RE = /\b[Ww]eek \d+\b/;

console.log("\n1. No literal date, year or week number in marketing sources");
function walk(p: string, out: string[] = []): string[] {
  if (statSync(p).isDirectory()) for (const f of readdirSync(p)) walk(join(p, f), out);
  else if (/\.(ts|tsx)$/.test(p)) out.push(p);
  return out;
}
const SOURCES = [
  "src/components/landing",
  "src/app/page.tsx",
  "src/app/how-it-works",
  "src/app/pricing",
].flatMap((p) => walk(p));
/** Code only: drop comment lines and trailing // comments. */
function codeLines(text: string): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  let inBlock = false;
  text.split("\n").forEach((raw, i) => {
    let line = raw;
    if (inBlock) {
      const end = line.indexOf("*/");
      if (end < 0) return;
      line = line.slice(end + 2);
      inBlock = false;
    }
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*")) return;
    if (t.startsWith("/*")) {
      if (!t.includes("*/")) inBlock = true;
      return;
    }
    line = line.replace(/\s\/\/ .*$/, "").replace(/\{\/\*.*?\*\/\}/g, "");
    out.push([i + 1, line]);
  });
  return out;
}
/**
 * Fixed past facts that never go stale: provenance stamps and the years a
 * finished backtest covered. Each entry names the exact text it allows.
 * A sample, deadline or "this season" line never belongs here.
 */
const ALLOWED: Array<{ file: string; text: string; why: string }> = [
  { file: "src/components/landing/home-charts.tsx", text: "cohort baked 2026-05-08", why: "data provenance stamp" },
  { file: "src/components/landing/preview.tsx", text: "peak 2030 contender", why: "alt text of a fixed screenshot" },
  { file: "src/app/pricing/page.tsx", text: "across 2022 to 2024", why: "years a finished backtest covered" },
  { file: "src/components/landing/sample-team-type.tsx", text: "2000-03-01", why: "a real player's birth date; the printed age is computed from it, so it cannot go stale" },
  { file: "src/components/landing/sample-team-type.tsx", text: "2001-05-29", why: "a real player's birth date; the printed age is computed from it, so it cannot go stale" },
  { file: "src/components/landing/sample-team-type.tsx", text: "2000-12-18", why: "a real player's birth date; the printed age is computed from it, so it cannot go stale" },
];
for (const f of SOURCES) {
  for (const [n, raw] of codeLines(readFileSync(f, "utf8"))) {
    let line = raw;
    for (const a of ALLOWED) if (a.file === f) line = line.split(a.text).join("");
    for (const [label, re] of [["date", DATE_RE], ["year", YEAR_RE], ["week", WEEK_RE]] as const) {
      const m = line.match(re);
      check(`${f}:${n} has no literal ${label}`, !m, m?.[0]);
    }
    // The production compiler dropped the space in "his {y.nextDraft} 2nd" and
    // shipped "his 20272nd" (design-qa on #355). Join a computed number and the
    // word after it inside one template literal instead.
    // It also dropped the space in "{...1st`} would" on a line carrying an
    // HTML entity. Copy that mixes a computed value into prose is one
    // template literal: no {expr} followed by a space and text in landing JSX.
    const bare = line.replace(/`[^`]*`/g, "``").replace(/\{\{[^}]*\}\}/g, "");
    const glue = bare.match(/\}[ \t]+\d/) ?? (/&[a-z]+;|&#/.test(bare) ? bare.match(/\}[ \t]+(?![\w-]+=)[A-Za-z]/) : null);
    check(`${f}:${n} keeps computed values inside one template literal`, !glue, glue?.[0]);
  }
}

console.log("\n2. Rendered samples show no past date and no past season");
const now = new Date();
const season = sampleSeason(now);
const html = [SampleTeams, SampleTradeCard, SampleGameDay].map((C) => renderToStaticMarkup(<C />)).join(" ");
const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'");
for (const m of text.matchAll(/\b20\d\d\b/g)) {
  check(`rendered year ${m[0]} is not before the ${season} season`, Number(m[0]) >= season);
}
const dated = text.match(new RegExp(DATE_RE.source, "g")) ?? [];
check("rendered samples carry no calendar date", dated.length === 0, dated.join(", "));
const glued = text.match(/\b20\d\d(?:st|nd|rd|th|[A-Za-z])|\b\d+(?:st|nd|rd|th)[a-z]/g) ?? [];
check("no year or ordinal is glued to the next word", glued.length === 0, glued.join(", "));
check("trade card names the pick with a space", text.includes(`their ${sampleYears(now).nextDraft} 2nd`) && text.includes(`Their ${sampleYears(now).nextDraft} 1st`));
check("trade chip is relative", text.includes("Trade before Thursday, 7:15 PM CT"));

console.log("\n3. Season helper");
check("Dec 3 2026 is the 2026 season", sampleSeason(new Date(Date.UTC(2026, 11, 3))) === 2026);
check("Jan 20 2027 is still the 2026 season", sampleSeason(new Date(Date.UTC(2027, 0, 20))) === 2026);
check("Mar 1 2027 is the 2027 season", sampleSeason(new Date(Date.UTC(2027, 2, 1))) === 2027);
check("next draft follows the season", sampleYears(new Date(Date.UTC(2027, 8, 15))).nextDraft === 2028);
// Every day of a two-year span: the next rookie draft is never in the past
// and never skips one still ahead (a draft is held by the end of May).
for (let d = Date.UTC(2026, 0, 1); d < Date.UTC(2028, 0, 1); d += 86_400_000) {
  const day = new Date(d);
  const nd = sampleYears(day).nextDraft;
  const thisYearsDraftDone = day.getUTCMonth() >= 5;
  const expected = thisYearsDraftDone ? day.getUTCFullYear() + 1 : day.getUTCFullYear();
  check(`next rookie draft on ${day.toISOString().slice(0, 10)} is ${expected}`, nd === expected, String(nd));
}
check("Apr 15 2027 (season rolled, draft ahead) names the 2027 draft", sampleYears(new Date(Date.UTC(2027, 3, 15))).nextDraft === 2027);
check("May 31 2027 still names the 2027 draft", sampleYears(new Date(Date.UTC(2027, 4, 31))).nextDraft === 2027);
for (const [label, d] of [["Dec 3 2026", Date.UTC(2026, 11, 3)], ["Apr 15 2027", Date.UTC(2027, 3, 15)], ["Jun 1 2027", Date.UTC(2027, 5, 1)]] as const) {
  const y = sampleYears(new Date(d));
  check(`${label}: "4 future firsts" span exactly four drafts`, y.fourthDraft - y.nextDraft + 1 === 4, `${y.nextDraft}-${y.fourthDraft}`);
}
check("Jun 1 2027 names the 2028 draft", sampleYears(new Date(Date.UTC(2027, 5, 1))).nextDraft === 2028);
const later = sampleCharacters(new Date(Date.UTC(2028, 9, 1)));
check("2028 sample tile says 2028", later[0].c.posture?.headline.includes("2028") === true, later[0].c.posture?.headline);

console.log(`\nmarketing dates: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
