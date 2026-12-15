/**
 * Owner rules that a machine can check (docs/team/OWNER_RULES.md).
 *
 * OR4: no bare verdicts, no invented confidence. A "% confidence" (or
 * "% confident") render in user-facing code is banned unless the number
 * comes from a registered prediction type. The files below rendered one
 * before the rule existed (2026-11-28); they are known debt, tracked in the
 * OR4 owner-feedback issue (#207). The list only shrinks: a new file fails, and a
 * listed file that no longer renders one fails until it is removed here.
 * Run: npm run test:owner-rules
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  ambiguousStatus,
  headlineHasActionCount,
  heroOpensWithDecisionCount,
  wordsPerFact,
  WORDS_PER_FACT_BUDGET,
} from "../src/lib/copy/owner-rules";
import { BANNED } from "../src/lib/email/trade-desk/lint";
import { readAutoSubPolicy } from "../src/lib/sleeper/auto-sub";
import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";

let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const ROOT = join(__dirname, "..");
// User-facing code: pages, components, email renderers, share cards.
const SCAN = ["src/app", "src/components", "src/lib/email", "src/lib/share", "src/lib/decisions", "src/lib/home"];

// Known debt at 2026-11-28 (#207). Shrink only.
const KNOWN_DEBT = new Set<string>([]);

// Three shapes: "N% confidence", "conf {N}%" (a label then a number), and a percent printed straight
// off a confidence field ("{Math.round(x.confidence * 100)}%", also primary_confidence). #687: the first
// shape alone missed the league page.
// The shape-match percent on the team identity panel ("strong match . 94%", `similarity * 100`) is a fourth: a fit score
// with no registered prediction type behind it.
const CONFIDENCE_RENDERS = [/%\s*confiden(ce|t)\b/i, /\bconf\s+\{/i, /confidence\s*\*\s*100\s*\)?\s*\}?\s*%/i, /similarity\s*\*\s*100\s*\)?\s*\}?\s*%/i];
const CONFIDENCE_RENDER = { test: (l: string) => CONFIDENCE_RENDERS.some((r) => r.test(l)) };

function walk(dir: string, out: string[]) {
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e)) out.push(p);
  }
}

/** Code lines only: drop // and block-comment lines so a comment never trips the rule. */
function codeLines(src: string): string[] {
  const noBlocks = src.replace(/\/\*[\s\S]*?\*\//g, "");
  return noBlocks.split("\n").filter((l) => !/^\s*\/\//.test(l));
}

console.log("OR4: no invented confidence numbers in user-facing code");
check("OR4 lint catches the shapes #687 found on the league page", [
  "conf {Math.round(out.confidence * 100)}%",
  "{conf} · {Math.round(item.confidence * 100)}%",
  "{Math.round(data.build.primary_confidence * 100)}% match to this build",
  "87% confidence",
  "{data.comparator.confidence_label} match · {Math.round(data.comparator.similarity * 100)}%",
].every((l) => CONFIDENCE_RENDER.test(l)) && !CONFIDENCE_RENDER.test("const pct = Math.min(1, w.confidence) * 100;"));
const files: string[] = [];
for (const d of SCAN) walk(join(ROOT, d), files);
// /admin/* is the operator debug surface (raw ids and scores on purpose); readers never see it.
files.splice(0, files.length, ...files.filter((f) => !relative(ROOT, f).startsWith("src/app/admin/")));
const offenders = new Set<string>();
for (const f of files) {
  if (codeLines(readFileSync(f, "utf8")).some((l) => CONFIDENCE_RENDER.test(l))) {
    offenders.add(relative(ROOT, f));
  }
}
const fresh = [...offenders].filter((f) => !KNOWN_DEBT.has(f));
check(
  "no new file renders a \"% confidence\" number",
  fresh.length === 0,
  `${fresh.join(", ")}: show the analysts' reasoning instead, or source the number from a registered prediction type (docs/team/OWNER_RULES.md OR4)`,
);
const cleared = [...KNOWN_DEBT].filter((f) => !offenders.has(f));
check(
  "known-debt list only holds files that still render one",
  cleared.length === 0,
  `${cleared.join(", ")} no longer render a confidence number; remove them from KNOWN_DEBT`,
);

// ---------- OR5 to OR7 helpers (renderers call these in their own tests) ----------
// Examples are Isaiah's gameday4 comments, 2026-11-28 (#209).
console.log("OR5: status words name the action");
check("\"Lineup: Set: no bench player...\" is ambiguous", ambiguousStatus("Lineup: Set: no bench player clearly beats a starter.") !== null);
check("\"Lineup: No changes needed\" is clear", ambiguousStatus("Lineup: No changes needed. Best matchup: Jakobi Meyers vs TEN.") === null);
check("\"Lineup set.\" inside a headline is ambiguous", ambiguousStatus("55% with a loss. Lineup set. 1 fix below.") !== null);

console.log("OR5 (tightened after a repeat): bare \"set\" is banned as a status");
import_banned_check();
const gameday5Rows = [
  "Lineup: Set: no bench player clearly beats a starter. Best matchup: Ladd McConkey vs NE.",
  "Lineup: Not yet. Start DeMario Douglas for Tez Johnson by 3:05 PM CT.",
  "Lineup set. 1 fix below.",
];
for (const row of gameday5Rows) check(`gameday5 wording fails: "${row.slice(0, 32)}..."`, ambiguousStatus(row) !== null);
for (const ok of ["Lineup: Already optimal. Best matchup: Ladd McConkey vs NE.", "Optimal lineup is set.", "Lineup: Make 1 swap. Start DeMario Douglas by 3:05 PM CT."]) {
  check(`conclusion passes: "${ok.slice(0, 32)}..."`, ambiguousStatus(ok) === null);
}

console.log("OR6: headlines count the recommended actions");
check("\"1 swap\" counts", headlineHasActionCount("12 Man. is your big game: 95% with a win, 55% with a loss. 1 swap today."));
check("\"No changes\" counts", headlineHasActionCount("No changes in 6 leagues, 1 swap in Dynasty Disasters"));
check("a headline with only odds does not count", !headlineHasActionCount("12 Man. is your big game: playoffs 95% with a win, 55% with a loss."));

console.log("OR6 (tightened after a repeat): the hero opens with the decision count");
const gameday5Hero = "12 Man. is your big game: playoffs 95% with a win, 55% with a loss. Lineup set. 1 fix below.";
check("the gameday5 hero fails (count buried at the end)", !heroOpensWithDecisionCount(gameday5Hero));
check("\"1 decision today: ...\" passes", heroOpensWithDecisionCount("1 decision today: start DeMario Douglas in Dynasty Disasters before 3:05 PM CT. 12 Man. is your big game."));
check("\"No decisions today.\" passes", heroOpensWithDecisionCount("No decisions today. All 7 lineups are already your best."));
check("a count in the second sentence fails", !heroOpensWithDecisionCount("Big week. 2 decisions before kickoff."));

console.log("OR7: words per fact");
const model = "Your biggest game: 95% to make playoffs with a win, 55% without, only 35% to win, ZERO CHANGES for your best attempt at it.";
check(`Isaiah's model sentence is within ${WORDS_PER_FACT_BUDGET} words per fact`, wordsPerFact(model) <= WORDS_PER_FACT_BUDGET, String(wordsPerFact(model)));
const gameday4 = "12 Man. lineup is already your best: every starter still to play is active, no bench player clearly outscores one and no QB, RB, WR or TE starter faces a top-3 defense at his position.";
check("the gameday4 Gambler paragraph is over budget", wordsPerFact(gameday4) > WORDS_PER_FACT_BUDGET, String(wordsPerFact(gameday4)));

console.log("OR10: auto-sub policy read from the real leagues");
check("missing settings read as off", readAutoSubPolicy(undefined).auto_sub === false);
check("best ball never auto-subs (no lineup advice at all)", readAutoSubPolicy({ best_ball: 1, max_subs: 3 }).auto_sub === false);
for (const user of listRealLeagueSnapshots()) {
  const snap = loadRealLeagueSnapshot(user, { allowStale: true });
  const byName = new Map(snap.leagues.map((l) => [l.league.name.trim(), readAutoSubPolicy(l.league.settings)]));
  for (const [name, p] of byName) {
    check(`${user} / ${name}: policy is defined`, typeof p.auto_sub === "boolean" && p.max_subs >= 0);
  }
  if (user === "izzydabomb") {
    // Captured 2026-11-28; the gameday4 Tez Johnson swap was in Dynasty Disasters.
    check("Dynasty Disasters has auto-sub on (3 a week)", byName.get("Dynasty Disasters")?.auto_sub === true && byName.get("Dynasty Disasters")?.max_subs === 3);
    check("Europa has auto-sub off", byName.get("Europa")?.auto_sub === false);
  }
}

function import_banned_check() {
  const hits = (t: string) => BANNED.some(([re]) => re.test(t));
  check("email lint bans \"Lineup: Set:\"", hits("Lineup: Set: no bench player clearly beats a starter."));
  check("email lint bans \"Lineup set.\"", hits("55% with a loss. Lineup set. 1 fix below."));
  check("email lint bans \"Lineup: Not yet.\"", hits("Lineup: Not yet. Start DeMario Douglas."));
  check("email lint allows \"Lineup: Already optimal.\"", !hits("Lineup: Already optimal. Best matchup: Ladd McConkey vs NE."));
  // Reviewer block on #184 (2026-11-30): live game-day copy must keep sending.
  for (const live of [
    "No decisions today: every lineup is set. 12 Man. is your big game, playoffs 95% with a win, 55% with a loss.",
    "Optimal lineup is set.",
    "Your lineup there is set, so the job is rooting.",
    "Every starter in 12 Man. has kicked off for week 12, and Sleeper locks each player at his kickoff, so this lineup is set.",
  ]) {
    check(`email lint allows the conclusion "${live.slice(0, 40)}..."`, !hits(live));
    check(`ambiguousStatus agrees on "${live.slice(0, 40)}..."`, ambiguousStatus(live) === null);
  }
  check("email lint allows the verb in \"set a backup\"", !hits("Auto-sub is on: keep him in and set a backup on the bench."));
}

console.log(failed === 0 ? "\nowner rules: all checks passed" : `\nowner rules: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
