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
import { BANNED_PATTERNS, BANNED_PHRASES, taglineProblem } from "../src/lib/voice/tagline-rules";
import { teamTile, type LeagueCharacter } from "../src/lib/decisions/character";
import { PLAN_NAME as POSTURE_LABEL } from "../src/lib/strategy/posture/plan";
import { SAMPLE_CHARACTERS, SAMPLE_TILES } from "../src/components/landing/sample-teams";
import type { PostureCategory } from "../src/lib/strategy/posture/types";
import { headlineFor } from "../src/lib/strategy/posture/detect";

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
/** Prompt text that quotes a banned phrase only to forbid it (reviewer on #396). */
const PROMPT_QUOTES = [{ file: join("src", "lib", "coach", "build-prompt.ts"), phrase: "worth monitoring" }];
for (const q of PROMPT_QUOTES) check(`${q.file} quotes "${q.phrase}" only as never "${q.phrase}"`, readFileSync(q.file, "utf8").toLowerCase().includes(`never "${q.phrase}"`));
for (const f of files) {
  // Code only: comments may quote a banned phrase as the example of what
  // a rule forbids (src/lib/copy/actionable.ts does).
  const src = readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join("\n");
  const low = src.toLowerCase();
  for (const b of BANNED_PHRASES) {
    // A model prompt may quote a banned phrase to forbid it ("never \"worth monitoring\""): only
    // as that exact quoted "never" form, in a file listed in PROMPT_QUOTES, so a reflow cannot hide it.
    const quoted = PROMPT_QUOTES.some((q) => q.file === f && q.phrase === b.phrase);
    const rest = quoted ? low.split(`never "${b.phrase}"`).join("") : low;
    check(`${f}: no "${b.phrase}"`, !rest.includes(b.phrase), b.why);
  }
  for (const b of BANNED_PATTERNS) check(`${f}: no ${b.pattern}`, !b.pattern.test(src), b.why);
}
console.log(`  scanned ${files.length} files`);

console.log("\n2. Every generated tile note carries a fact");
const kinds: LeagueCharacter["kind"][] = ["dynasty", "keeper", "redraft", "best_ball"];
const postures = Object.keys(POSTURE_LABEL) as PostureCategory[];
// Real headlines from the canonical builder, so the tile and the banner are both checked.
const win = (peak: number | null) => ({ earliest_year: peak, peak_year: peak, why: "" });
const HEADLINES = Object.fromEntries(
  postures.map((cat) => [
    cat,
    [2028, null].flatMap((y) =>
      [{ valueRank: 5, futureRank: 2 }, { valueRank: null, futureRank: null }].map((r) =>
        headlineFor(cat, win(y), { ...r, totalTeams: 12, firstRounders: 3, lastTitle: y ? "2024" : null }),
      ),
    ),
  ]),
) as Record<PostureCategory, string[]>;
for (const cat of postures) for (const h of HEADLINES[cat]) check(`banner headline ok (${cat}): ${h}`, taglineProblem(h) === null, taglineProblem(h) ?? "");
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

console.log("\n2b. Balanced headline describes each axis truthfully");
// Reviewer #227: 5th of 12 now, 11th in picks read as mid-pack on both axes.
const bal = (v: number | null, f: number | null) => headlineFor("balanced", win(null), { valueRank: v, futureRank: f, totalTeams: 12, firstRounders: 1, lastTitle: null });
check("5th now, 11th in picks names the picks as near the bottom", bal(5, 11) === "5th of 12 in roster value, 11th in future picks: mid-pack now, near the bottom in picks.", bal(5, 11));
check("7th of 10, 9th: near the bottom both ways", headlineFor("balanced", win(null), { valueRank: 7, futureRank: 9, totalTeams: 10, firstRounders: 0, lastTitle: null }).endsWith("near the bottom now and later."));
for (const n of [8, 10, 12, 14])
  for (let v = 1; v <= n; v++)
    for (let f = 1; f <= n; f++) {
      const h = headlineFor("balanced", win(null), { valueRank: v, futureRank: f, totalTeams: n, firstRounders: 0, lastTitle: null });
      const mid = (r: number) => r > n / 3 && r <= (2 * n) / 3;
      const nowClaim = h.match(/: (near the top|mid-pack|near the bottom) now/)?.[1];
      const laterClaim = h.includes("now and later") ? nowClaim : h.match(/now, (near the top|mid-pack|near the bottom) in picks/)?.[1];
      const band = (r: number) => (r <= n / 3 ? "near the top" : r > (2 * n) / 3 ? "near the bottom" : "mid-pack");
      check(`balanced ${v}/${f} of ${n}: each axis claim matches its rank`, nowClaim === band(v) && laterClaim === band(f) && (!h.includes("mid-pack") || mid(v) || mid(f)), h);
    }

console.log("\n3. Homepage sample tiles");
for (const t of SAMPLE_TILES) check(`sample ${t.leagueName}: note carries a fact`, !!t.note && taglineProblem(t.note) === null, t.note ?? "null");
// A sample first move never strengthens the team's own title rival, and a
// team still going for it is never told to sell (reviewer, 2026-11-30).
for (const s of SAMPLE_CHARACTERS) {
  if (!s.move) continue;
  const rival = s.c.rival?.manager;
  check(`sample ${s.name}: first move does not name its title rival`, !rival || !s.move.includes(rival), s.move);
  const going = s.c.posture?.category === "contender" || s.c.posture?.category === "win_now";
  check(`sample ${s.name}: a contender's first move is not a sell offer`, !going || !/^offer\b/i.test(s.move), s.move);
}

console.log("\n4. The rule catches what it should");
check("flags the templated teams-read headline", taglineProblem("Your 8 teams, read") !== null);
check("flags the old redraft tagline", taglineProblem("This season is the whole story.") !== null);
check("flags a fact-free line", taglineProblem("Your window is open now. Defend it.") !== null);
for (const old of ["Your window is open now. Defend it.", "Mid-pack. Two playable lenses; pick a direction.", "Close to contention. Complete the roster.", "Bottom of the league. Decide whether to commit to teardown.", "Patient build. Accumulate young assets and picks."])
  check(`old fact-free posture headline is gone from src: ${old}`, !files.some((f) => readFileSync(f, "utf8").includes(old)));
check("accepts a fact line", taglineProblem("Deep WR room (4th of 10), weakest QB room in the league: a 7-4 title threat, neck and neck with yardmaster9000.") === null);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
