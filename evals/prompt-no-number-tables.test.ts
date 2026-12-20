/**
 * No model prompt teaches a value table (#728, owner rule OR34).
 *
 *   npx tsx --tsconfig tsconfig.json evals/prompt-no-number-tables.test.ts
 *
 * 2026-12-10 (#705): Coach priced a 2028 1st at about 60 and a 2027 2nd at
 * about 48 from a hand table in its prompt ("R1=100, R2=60", a year decay)
 * while `scoredFuturePickValues` said 22 and 16. #594 removed that table. A
 * rule in a prompt that teaches a number is a second, untested value model, so
 * this test reads every instruction string a model call sends and fails on:
 *   - a round or position label followed by =, : or ~ and a 2-3 digit number
 *     ("R2 = 60", "1st: 100", "QB1 ~70");
 *   - a multiplier written as a decay ("x 0.8", "* 0.85");
 *   - a "worth about N" phrase.
 * The data blocks (<current_state>, the user turn) are not scanned: numbers
 * there come from the canonicals. Allowed numbers sit in ALLOW, each with a reason.
 *
 * The call sites: Coach (buildCoachPrompt -> buildCoachTurn system, built on
 * every real league in the snapshot), the decision endpoints and briefings
 * (SYSTEM_PROMPT via engine/anthropic.ts runStructured), the scout verdict
 * (VERDICT_PROMPT) and the trade screenshot reader (READ_INSTRUCTIONS).
 */
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const LABEL = String.raw`(?:\bR[1-7]\b|\b[1-7](?:st|nd|rd|th)\b|\bround [1-7]\b|\b(?:QB|RB|WR|TE)[1-3]?\b|\b(?:first|second|third|fourth)(?:-round)?\b)`;
export const TABLE_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "label = number", re: new RegExp(`${LABEL}\\s*(?:=|:|~|≈)\\s*~?\\d{2,3}\\b`, "gi") },
  { name: "decay multiplier", re: /(?:^|[\s("'`])(?:x|×|\*)\s?0\.\d+/gi },
  { name: "worth about N", re: /\bworth (?:about|around|roughly|approximately|~)\s*\d+/gi },
];

/** Numbers that describe format, time or a scale's endpoints, never a value. Each with its reason. */
const ALLOW: Array<{ re: RegExp; why: string }> = [];

export function findTables(text: string): string[] {
  const hits: string[] = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const p of TABLE_PATTERNS) {
      for (const m of line.matchAll(p.re)) {
        if (ALLOW.some((a) => a.re.test(line))) continue;
        hits.push(`line ${i + 1} [${p.name}] "${m[0].trim()}" in: ${line.trim().slice(0, 140)}`);
      }
    }
  });
  return hits;
}

async function main() {
  console.log("1. The detector");
  check("catches R2 = 60", findTables("Price picks: R2 = 60.").length === 1);
  check("catches 1st: 100", findTables("a 1st: 100 points").length === 1);
  check("catches a year decay x 0.8", findTables("next year's pick x 0.8").length === 1);
  check("catches a quoted example table (a forbidden example still teaches the number)", findTables('no "R1 = 100, R2 = 60", no "x 0.8 for next year"').length === 3);
  check("catches worth about 70", findTables("a QB1 is worth about 70").length === 1);
  check("leaves a week number alone", findTables("week 14, the 1st round of the playoffs, 12 teams").length === 0);
  check("leaves a slot label alone", findTables("pick 1.01 and 2.05").length === 0);

  console.log("\n2. Every model prompt");
  const prompts: Array<[string, string]> = [];
  const { SYSTEM_PROMPT } = await import("../src/lib/engine/system-prompt");
  prompts.push(["engine/system-prompt.ts SYSTEM_PROMPT (decision endpoints, briefings)", SYSTEM_PROMPT]);
  const { VERDICT_PROMPT } = await import("../src/lib/scout/verdict");
  prompts.push(["scout/verdict.ts VERDICT_PROMPT", VERDICT_PROMPT]);
  const { READ_INSTRUCTIONS } = await import("../src/lib/trade/screenshot-read");
  prompts.push(["trade/screenshot-read.ts READ_INSTRUCTIONS", READ_INSTRUCTIONS]);
  const { CONTEND_OR_SELL_PROMPT, COACH_CONTRACT } = await import("../src/lib/coach/build-prompt");
  prompts.push(["coach/build-prompt.ts COACH_CONTRACT", COACH_CONTRACT], ["coach/build-prompt.ts CONTEND_OR_SELL_PROMPT", CONTEND_OR_SELL_PROMPT]);

  // The built Coach system prompt on every real league (covers the per-turn draft-live addendum).
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const { buildCoachTurn } = await import("../src/lib/coach/turn");
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const built: Array<[string, string]> = [];
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  try {
    for (const e of snap.leagues as Array<{ league: { league_id: string; name: string } }>) {
      const b = await buildCoachPrompt({ leagueId: e.league.league_id, username: snap.user.username, message: "what is my 1st worth?", activePlays: [], companionBeat: null, userId: "anonymous-dev" });
      if (!b.ok) continue;
      const turn = buildCoachTurn({ system: b.system, contextPayload: b.contextPayload, history: [], guards: "", message: "x", nextPickLabel: b.nextPickLabel, standingCallName: b.standingCallName });
      // Only the instruction block: turn.system[0]. turn.system[1] is <current_state>, data from the canonicals.
      built.push([`Coach system, ${e.league.name.trim()}`, turn.system[0].text]);
    }
  } finally {
    Object.assign(console, quiet);
  }
  check("built a Coach prompt for every real league", built.length === (snap.leagues as unknown[]).length, `${built.length} of ${(snap.leagues as unknown[]).length}`);
  for (const [name, text] of [...prompts, ...built]) {
    const hits = findTables(text);
    check(`${name}: no value table`, hits.length === 0, hits.slice(0, 4).join(" | "));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
