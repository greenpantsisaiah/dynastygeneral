/**
 * Coach's aging and rookie cards say what fits the player.
 *
 * The case (2026-12-15, coach-quality card check on main, week 15): the
 * first Coach requests that carried cards showed four wrong things a user
 * reads.
 *   1. Rookie QBs Jalon Daniels and Cade Klubnik read "1 established player
 *      ahead; clear secondary role". One QB plays; a QB behind an
 *      established one is a backup.
 *   2. Calvin Johnson, "retired at 30 after a 1,214-yard season", was a
 *      "Cliff" example. A retirement after a big season is no cliff.
 *   3. Every aging card showed only cliff examples, even one leaning
 *      "Keeps his role" (Saquon Barkley, 64%).
 *   4. One "no established players ahead" count carried Caleb Douglas from
 *      18% to a 68% breakout with 3 of 4 signals missing, and a card with no
 *      directional signal read 18% instead of its 35% prior.
 *
 * Fix (shared card builder, resolve.ts + comparators.ts): `roomRead` words
 * the room by position; no "Cliff" row is a retirement; `compsForLean`
 * shows the leaning side's examples first and none when that side has
 * none; `blendPrior` keeps the prior without directional evidence and moves
 * only as far as the live signals cover the card.
 *
 * Real data: the Coach prompt for every izzydabomb league on the committed
 * real-league snapshot, plus direct checks on the builder.
 *
 *   npx tsx --tsconfig tsconfig.json evals/inflection-card-labels.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { ALL_SOURCED_COMPARATORS } from "../src/lib/engine/inflection/comparators";
import { roomRead } from "../src/lib/engine/inflection/resolve";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Signal = { name: string; direction: string; observation: string };
type Resolution = {
  window: string;
  story_a_label: string;
  story_b_label: string;
  p_story_a: number;
  p_story_b: number;
  signals: Signal[];
  comparators: Array<{ player: string; outcome_summary: string; story: "a" | "b" }>;
  league_chat_framing: string;
};
type Card = { player_name: string; position: string; resolutions: Resolution[] };

async function main() {
  console.log("1. The builder's words and examples");
  check("a rookie QB behind an established QB is a backup", /backup/.test(roomRead("QB", 1).observation) && roomRead("QB", 1).direction === "story_b", roomRead("QB", 1).observation);
  check("no QB room reads as a secondary role", [0, 1, 2, 3].every((n) => !/secondary|second role/.test(roomRead("QB", n).observation)));
  check("a WR room names WRs", /established WR ahead/.test(roomRead("WR", 1).observation), roomRead("WR", 1).observation);
  const retired = ALL_SOURCED_COMPARATORS.filter((c) => c.story === "b" && /retir/i.test(c.outcome_summary));
  check("no 'Cliff' or bust example is a retirement", retired.length === 0, retired.map((c) => c.player).join(", "));

  console.log("2. Real Coach prompt, every league");
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const all: Array<{ league: string; card: Card; r: Resolution }> = [];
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
    if (!built.ok) continue;
    for (const card of (built.contextPayload as { inflections?: Card[] }).inflections ?? []) {
      for (const r of card.resolutions) all.push({ league: league.name.trim(), card, r });
    }
  }
  check("cards reach Coach on the snapshot", all.length >= 10, `${all.length}`);

  const qbRookies = all.filter((x) => x.r.window === "rookie_debut" && x.card.position === "QB");
  check("a rookie QB card is on the snapshot", qbRookies.length > 0, qbRookies.map((x) => x.card.player_name).join(", "));
  for (const x of qbRookies) {
    const room = x.r.signals.find((s) => s.name === "Position-room saturation");
    check(`${x.card.player_name} (${x.league}): the QB room never reads as a secondary role`, !!room && !/secondary|second role/.test(room.observation), room?.observation);
    const wrongCast = x.r.signals.find((s) => s.name === "QB tier" || /WR\/TE/.test((s as { description?: string }).description ?? ""));
    check(`${x.card.player_name} (${x.league}): a QB card has no receiver "QB tier" row`, !wrongCast, wrongCast?.name);
  }

  let leanA = 0;
  for (const x of all) {
    const lean = x.r.p_story_a >= x.r.p_story_b ? "a" : "b";
    if (lean === "a" && x.r.window.startsWith("aging_cliff_")) leanA++;
    const comps = x.r.comparators;
    const ok = comps.length === 0 || comps[0]!.story === lean;
    if (!ok) check(`${x.card.player_name} (${x.league}, ${x.r.window}): examples lead with the leaning side`, false, `${lean} vs ${comps[0]!.story}`);
    else passed++;
    const retiredHere = comps.filter((c) => c.story === "b" && /retir/i.test(c.outcome_summary));
    if (retiredHere.length) check(`${x.card.player_name}: no retirement as a cliff`, false, retiredHere[0]!.player);
    if (lean === "a" && comps.every((c) => c.story === "b") && comps.length > 0) check(`${x.card.player_name}: a card leaning ${x.r.story_a_label} never shows only cliffs`, false);
    if (/retired at/i.test(x.r.league_chat_framing)) check(`${x.card.player_name}: chat framing has no retirement example`, false);
  }
  check("an aging card leaning toward keeping the role is on the snapshot (the lean check has teeth)", leanA > 0, String(leanA));

  for (const x of all.filter((y) => y.r.window === "rookie_debut")) {
    const live = x.r.signals.filter((s) => s.direction !== "data_missing").length;
    const directional = x.r.signals.filter((s) => s.direction === "story_a" || s.direction === "story_b").length;
    if (live * 2 < x.r.signals.length) {
      check(`${x.card.player_name} (${x.league}): ${live} of ${x.r.signals.length} signals live, breakout under 50%`, x.r.p_story_a < 0.5, String(x.r.p_story_a));
    }
    if (directional === 0) {
      check(`${x.card.player_name} (${x.league}): no directional signal keeps the 35% prior`, Math.abs(x.r.p_story_a - 0.35) < 0.011, String(x.r.p_story_a));
    }
  }
  const douglas = all.find((x) => x.card.player_name === "Caleb Douglas" && x.r.window === "rookie_debut");
  check("Caleb Douglas (the reported case) is on the snapshot and under 50%", !!douglas && douglas.r.p_story_a < 0.5, String(douglas?.r.p_story_a));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
