/**
 * The Coach prompt has one builder (`buildCoachPrompt`, src/lib/coach/build-prompt.ts)
 * that the route and the eval harness (scripts/coach-eval.ts) both call, so the
 * scored prompt is the shipped prompt.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-prompt.test.ts
 */

import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  const { buildCoachPrompt, COACH_CONTRACT } = await import("../src/lib/coach/build-prompt");
  const { SYSTEM_PROMPT } = await import("../src/lib/engine/system-prompt");
  const europa = snap.leagues.find((l) => l.league.name === "Europa");

  console.log("1. The builder runs on the committed snapshot");
  console.warn = () => {};
  console.error = () => {};
  const r = await buildCoachPrompt({
    leagueId: europa!.league.league_id,
    username: "izzydabomb",
    message: "Add Mac Jones, drop Jalen McMillan?",
    activePlays: [],
    companionBeat: null,
    userId: "anonymous-dev",
  }).finally(() => Object.assign(console, quiet));
  check("Europa prompt builds", r.ok, r.ok ? "" : `${r.status} ${r.error}`);
  if (r.ok) {
    check("system prompt is the shared prompt plus the Coach contract", r.system.startsWith(SYSTEM_PROMPT) && r.system.includes(COACH_CONTRACT));
    const me = (r.contextPayload as { me?: { drop_candidates?: unknown[]; roster_room?: unknown } }).me;
    check("payload carries the drop list and roster room", Array.isArray(me?.drop_candidates) && !!me?.roster_room);
    check("guards carry the season clock", r.guards.length > 0);
  }
  const missing = await buildCoachPrompt({ leagueId: "1", username: "", message: "hi", activePlays: [], companionBeat: null, userId: "anonymous-dev" });
  check("an unknown league returns 404, not a throw", !missing.ok && missing.status === 404);

  console.log("1b. Coach's posture reads the season odds with every flag at its default");
  // design-qa on #412: with contend_or_sell_verdict dark (its default), the
  // verdict never loaded, so Coach called title contenders "tank".
  const savedOverrides = process.env.FLAG_OVERRIDES;
  delete process.env.FLAG_OVERRIDES;
  const { flagOn } = await import("../src/lib/flags/server");
  check("contend_or_sell_verdict is dark by default", !flagOn("contend_or_sell_verdict", "izzydabomb"));
  const oddsLeagues: string[] = [];
  console.warn = () => {};
  console.error = () => {};
  try {
    for (const e of snap.leagues) {
      const b = await buildCoachPrompt({ leagueId: e.league.league_id, username: "izzydabomb", message: "am I a contender?", activePlays: [], companionBeat: null, userId: "anonymous-dev" });
      if (!b.ok) continue;
      const payload = b.contextPayload as { posture?: { category?: string; signals?: string[] } | null; contend_or_sell?: unknown };
      const odds = (payload.posture?.signals ?? []).some((x) => /to win the league, against an average team/.test(x));
      if (odds) {
        oddsLeagues.push(e.league.name);
        const cat = payload.posture?.category ?? "";
        if (["tank", "rebuilder", "teardown"].includes(cat)) check(`${e.league.name}: a team in the title race is not labeled ${cat}`, false);
      }
      if (payload.contend_or_sell !== undefined) check(`${e.league.name}: the flagged contend_or_sell field stays out while the flag is dark`, false);
    }
  } finally {
    Object.assign(console, quiet);
    if (savedOverrides !== undefined) process.env.FLAG_OVERRIDES = savedOverrides;
  }
  check("the posture cites the season odds in at least one contending league", oddsLeagues.length > 0, oddsLeagues.join(", "));

  console.log("2. The route and the harness send the same request");
  const route = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
  const harness = readFileSync("scripts/coach-eval.ts", "utf8");
  check("the route builds its prompt with buildCoachPrompt", route.includes("await buildCoachPrompt("));
  check("the route builds no payload of its own", !route.includes("const contextPayload = {"));
  check("the harness calls the same builder", harness.includes("buildCoachPrompt("));
  const model = route.match(/model: "([^"]+)",\n\s+max_tokens: (\d+),\n\s+temperature: ([\d.]+)/);
  check(
    "the harness uses the route's model, max tokens and temperature",
    !!model &&
      harness.includes(`COACH_MODEL = "${model[1]}"`) &&
      harness.includes(`COACH_MAX_TOKENS = ${model[2]}`) &&
      harness.includes(`COACH_TEMPERATURE = ${model[3]}`),
    model ? model.slice(1).join(", ") : "route model not found",
  );
  check("the harness sends the route's web search tool", /max_uses: 3/.test(route) && /max_uses: 3/.test(harness));

  // Coach copies worked examples from its prompt verbatim (#662). The
  // Value-vs-ADP phrasing rule names the sentence's shape, never a real
  // player and number (design-qa on #655).
  const phrasing = readFileSync("src/lib/coach/build-prompt.ts", "utf8").match(/Never use the bare word "EV"[\s\S]{0,400}/)?.[0] ?? "";
  check(
    "the Value-vs-ADP phrasing rule gives a shape, not a worked example",
    phrasing.length > 0 && !/\d+ picks after his ADP|\+\d+(\.\d+)? value banked|Warren/.test(phrasing),
    phrasing.slice(0, 200),
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
