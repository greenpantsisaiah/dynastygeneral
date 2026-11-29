/**
 * Tagline lint (QA seat, 2026-11-29). Fails the build when:
 *   1. a banned phrase (src/lib/voice/tagline-rules.ts) appears anywhere in src/;
 *   2. a team tile note built by `teamTile` for any league kind, posture,
 *      and standing is fact-free or banned;
 *   3. the homepage sample tiles carry a fact-free or banned note.
 * Why: "This season is the whole story." stayed live a day after the voice
 * rule banned it, because the rule lived in memory, not in CI.
 * Run: npm run test:tagline-lint
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { BANNED_PHRASES, taglineProblem } from "../src/lib/voice/tagline-rules";
import { teamTile, type LeagueCharacter } from "../src/lib/decisions/character";
import { POSTURE_LABEL } from "../src/lib/decisions/character";
import { SAMPLE_TILES } from "../src/components/landing/sample-teams";
import type { PostureCategory } from "../src/lib/strategy/posture/types";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("\n1. No banned phrase in src/");
const RULES_FILE = join("src", "lib", "voice", "tagline-rules.ts");
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f) && p !== RULES_FILE) out.push(p);
  }
  return out;
}
const files = walk("src");
for (const f of files) {
  const low = readFileSync(f, "utf8").toLowerCase();
  for (const b of BANNED_PHRASES) check(`${f}: no "${b.phrase}"`, !low.includes(b.phrase), b.why);
}
console.log(`  scanned ${files.length} files`);

console.log("\n2. Every generated tile note carries a fact");
const kinds: LeagueCharacter["kind"][] = ["dynasty", "keeper", "redraft", "best_ball"];
const postures = Object.keys(POSTURE_LABEL) as PostureCategory[];
const HEADLINES: Record<PostureCategory, string[]> = {
  contender: ["Your window is open now. Defend it."],
  win_now: ["Close to contention. Peak projects 2027.", "Close to contention. Complete the roster."],
  balanced: ["Mid-pack. Two playable lenses; pick a direction."],
  rebuilder: ["Patient build. War year projects 2028.", "Patient build. Accumulate young assets and picks."],
  teardown: ["Active teardown. Your war is in 2028."],
  tank: ["Bottom of the league. Decide whether to commit to teardown."],
};
const standings: Array<Pick<LeagueCharacter, "me" | "rival">> = [
  { me: { wins: 7, losses: 4, ties: 0, title_pct: 0.25, playoff_pct: 0.9 }, rival: { manager: "yardmaster9000", wins: 7, losses: 4, ties: 0, title_pct: 0.3 } },
  { me: { wins: 9, losses: 2, ties: 0, title_pct: 0.4, playoff_pct: 0.99 }, rival: { manager: "Rival", wins: 8, losses: 3, ties: 0, title_pct: 0.2 } },
  { me: { wins: 5, losses: 6, ties: 0, title_pct: 0.03, playoff_pct: 0.3 }, rival: { manager: "Rival", wins: 9, losses: 2, ties: 0, title_pct: 0.35 } },
  { me: { wins: 2, losses: 9, ties: 0, title_pct: 0.001, playoff_pct: 0.01 }, rival: null },
  { me: null, rival: null },
];
const rooms: Array<Pick<LeagueCharacter, "strongest" | "weakest">> = [
  { strongest: { position: "WR", rank: 4, total: 10 }, weakest: { position: "QB", rank: 10, total: 10 } },
  { strongest: { position: "RB", rank: 1, total: 12 }, weakest: { position: "TE", rank: 6, total: 12 } },
  { strongest: { position: "QB", rank: 7, total: 12 }, weakest: null },
];
let tiles = 0;
for (const kind of kinds)
  for (const cat of [null, ...postures])
    for (const head of cat ? HEADLINES[cat] : [""])
      for (const s of standings)
        for (const r of rooms) {
          const posture = cat && (kind === "dynasty" || kind === "keeper") ? { category: cat, headline: head } : null;
          const t = teamTile("L", "League", { kind, posture, ...r, ...s });
          if (!t) continue;
          tiles++;
          if (t.note) check(`tile note ok: ${t.note}`, taglineProblem(t.note) === null, taglineProblem(t.note) ?? "");
          check(`${kind}/${cat ?? "none"}: a tile with rooms always has a note`, !!t.note);
        }
console.log(`  checked ${tiles} tiles`);

console.log("\n3. Homepage sample tiles");
for (const t of SAMPLE_TILES) check(`sample ${t.leagueName}: note carries a fact`, !!t.note && taglineProblem(t.note) === null, t.note ?? "null");

console.log("\n4. The rule catches what it should");
check("flags the old redraft tagline", taglineProblem("This season is the whole story.") !== null);
check("flags a fact-free line", taglineProblem("Your window is open now. Defend it.") !== null);
check("accepts a fact line", taglineProblem("Deep WR room (4th of 10), weakest QB room in the league: a 7-4 title threat, neck and neck with yardmaster9000.") === null);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
