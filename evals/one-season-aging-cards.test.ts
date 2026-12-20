/**
 * Redraft and best ball get no career aging-cliff cards once the season is
 * under way (issue #770).
 *
 * The case (Dec 15 QA sweep, Imaginary Football, redraft, week 15): the
 * league page told izzydabomb his starting RB Derrick Henry was "71% cliff"
 * and Kirk Cousins "45% cliff" in a playoff week. The roster resets after
 * this season, so a career read informs no decision; Coach got the same
 * cards. Fix at the shared layer: `buildInflectionsFromSnapshot` drops
 * `aging_cliff_*` windows for one-season leagues in the regular season and
 * playoffs (`dropsAgingCliffs`); rookie cards (this season's read) stay, and
 * preseason drafts keep the aging cards.
 *
 * Real-league snapshot (izzydabomb, week 15): every one-season league's real
 * Coach prompt carries no aging-cliff card, every dynasty or keeper league
 * with an aging starter still does, and the league page passes the flag.
 *
 *   npx tsx --tsconfig tsconfig.json evals/one-season-aging-cards.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { dropsAgingCliffs, keepForLeague } = await import("../src/lib/engine/inflection/from-snapshot");
  const { isThisSeasonOnly } = await import("../src/lib/email/build-brief");

  console.log("1. The rule");
  check("redraft in the regular season drops aging cards", dropsAgingCliffs({ thisSeasonOnly: true, seasonClock: { seasonType: "regular", week: 15 } }));
  check("redraft in the playoffs drops aging cards", dropsAgingCliffs({ thisSeasonOnly: true, seasonClock: { seasonType: "post", week: 1 } }));
  check("redraft preseason keeps them", !dropsAgingCliffs({ thisSeasonOnly: true, seasonClock: { seasonType: "pre", week: 0 } }));
  check("dynasty keeps them", !dropsAgingCliffs({ thisSeasonOnly: false, seasonClock: { seasonType: "regular", week: 15 } }));
  const both = {
    player_id: "1",
    player_name: "Two windows",
    position: "RB",
    resolutions: [{ window: "aging_cliff_rb" }, { window: "rookie_debut" }],
  } as unknown as Parameters<typeof keepForLeague>[0];
  const kept = keepForLeague(both, { thisSeasonOnly: true, seasonClock: { seasonType: "regular", week: 15 } });
  check("a rookie window survives beside a dropped aging window", kept?.resolutions.map((r) => r.window).join(",") === "rookie_debut");

  console.log("2. Real Coach prompt, every izzydabomb league (week 15 snapshot)");
  const quiet = { warn: console.warn, error: console.error };
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  let oneSeason = 0;
  let dynastyWithAging = 0;
  for (const { league } of snap.leagues) {
    console.error = () => {};
    console.warn = () => {};
    const built = await buildCoachPrompt({
      leagueId: league.league_id,
      username: "izzydabomb",
      message: "Which of my players are at a turning point?",
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
    }).finally(() => Object.assign(console, quiet));
    if (!built.ok) {
      check(`${league.name}: prompt built`, false);
      continue;
    }
    const cards = (built.contextPayload as { inflections?: Array<{ player_name: string; resolutions: Array<{ window: string }> }> }).inflections ?? [];
    const aging = cards.filter((c) => c.resolutions.some((r) => r.window.startsWith("aging_cliff_"))).map((c) => c.player_name);
    if (isThisSeasonOnly(league as Parameters<typeof isThisSeasonOnly>[0])) {
      oneSeason++;
      check(`${league.name} (one season): no aging-cliff card`, aging.length === 0, aging.join(", ") || "none");
    } else if (aging.length) {
      dynastyWithAging++;
    }
  }
  check("the snapshot has one-season leagues to check", oneSeason >= 2, `${oneSeason}`);
  check("dynasty and keeper leagues still get aging cards", dynastyWithAging >= 3, `${dynastyWithAging} leagues`);

  console.log("3. The league page passes the flag");
  const page = readFileSync("src/app/leagues/[leagueId]/page.tsx", "utf8");
  const call = page.slice(page.indexOf("buildInflectionsFromSnapshot({"));
  check("page.tsx passes thisSeasonOnly to buildInflectionsFromSnapshot", /^[\s\S]*?thisSeasonOnly[\s\S]*?\}\);/.test(call.slice(0, call.indexOf("});") + 3)));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
