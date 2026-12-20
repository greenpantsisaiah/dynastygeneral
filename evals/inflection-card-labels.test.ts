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
import { ALL_SOURCED_COMPARATORS, ROOKIE_SOURCED, draftTierOf } from "../src/lib/engine/inflection/comparators";
import { roomRead } from "../src/lib/engine/inflection/resolve";
import type { Position } from "../src/lib/strategy/archetypes/schema";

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
  in_season_read?: { games_played: number; line: string; rank_line: string | null; preseason_read: string; current_read: string | null };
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

  // The thin-evidence cap is on the PRESEASON read (draft capital, room). In
  // season the rookie's own production is evidence and may carry him past 50%.
  const preA = (r: (typeof all)[number]["r"]): number => {
    const m = r.in_season_read?.preseason_read.match(/(\d+)% Year-1 breakout/);
    return m ? Number(m[1]) / 100 : r.p_story_a;
  };
  for (const x of all.filter((y) => y.r.window === "rookie_debut")) {
    const pre = x.r.signals.filter((s) => s.name !== "This season's production");
    const live = pre.filter((s) => s.direction !== "data_missing").length;
    const directional = pre.filter((s) => s.direction === "story_a" || s.direction === "story_b").length;
    if (live * 2 < pre.length) {
      check(`${x.card.player_name} (${x.league}): ${live} of ${pre.length} preseason signals live, preseason breakout under 50%`, preA(x.r) < 0.5, String(preA(x.r)));
    }
    // In season the room row reads his snaps, not the preseason head count,
    // so the prior check applies to preseason cards only.
    if (directional === 0 && !x.r.in_season_read) {
      check(`${x.card.player_name} (${x.league}): no directional preseason signal keeps the 35% prior`, Math.abs(preA(x.r) - 0.35) < 0.011, String(preA(x.r)));
    }
  }
  const douglas = all.find((x) => x.card.player_name === "Caleb Douglas" && x.r.window === "rookie_debut");
  check("Caleb Douglas (the reported case) is on the snapshot and his preseason read is under 50%", !!douglas && preA(douglas.r) < 0.5, String(douglas && preA(douglas.r)));

  console.log("4b. Rookie examples come from his own draft tier");
  let day3 = 0;
  for (const x of all.filter((y) => y.r.window === "rookie_debut")) {
    const m = x.r.signals.find((s) => s.name === "Draft capital")?.observation.match(/pick (\d+)/);
    const pick = m ? Number(m[1]) : null;
    const tier = draftTierOf(pick);
    if (tier === "day3" && pick != null) day3++;
    const picks = new Map<string, number>((ROOKIE_SOURCED[x.card.position as Position] ?? []).map((r) => [r.player, r.pick]));
    const off = x.r.comparators.filter((c) => draftTierOf(picks.get(c.player)) !== tier);
    check(`${x.card.player_name} (${x.league}, pick ${pick ?? "unknown"}): examples are ${tier} picks`, off.length === 0, off.map((c) => `${c.player} No. ${picks.get(c.player)}`).join(", "));
    if (tier === "day3") check(`${x.card.player_name} (${x.league}): a Day 3 rookie shows no first-round example`, x.r.comparators.every((c) => (picks.get(c.player) ?? 999) > 32));
  }
  check("Day 3 rookies are on the snapshot (the check has teeth)", day3 > 0, String(day3));

  console.log("5. In-season rookie split counts this season's production");
  const ranked = all.filter((x) => x.r.window === "rookie_debut" && x.r.in_season_read?.rank_line);
  check("rookies with a league rank are on the snapshot", ranked.length >= 10, String(ranked.length));
  let up = 0;
  let down = 0;
  for (const x of ranked) {
    const read = x.r.in_season_read!;
    const now = read.current_read?.match(/(\d+)% Year-1 breakout/);
    check(`${x.card.player_name} (${x.league}): carries a read counting his season`, !!now || /^His (regular )?season is (decided|over)/.test(read.current_read ?? ""), read.current_read ?? "null");
    if (!now) continue;
    check(`${x.card.player_name} (${x.league}): the card's odds are the read now`, Math.abs(Number(now[1]) / 100 - x.r.p_story_a) <= 0.03, `${now[1]} vs ${x.r.p_story_a}`);
    const sig = x.r.signals.find((s) => s.name === "This season's production");
    check(`${x.card.player_name} (${x.league}): production is a signal on the card`, !!sig);
    if (sig?.direction === "story_a") {
      up++;
      check(`${x.card.player_name} (${x.league}): a top-third rookie reads above his preseason split`, x.r.p_story_a > preA(x.r), `${x.r.p_story_a} vs ${preA(x.r)}`);
    }
    if (sig?.direction === "story_b") {
      down++;
      check(`${x.card.player_name} (${x.league}): a bottom-third rookie reads at or below his preseason split`, x.r.p_story_a <= preA(x.r), `${x.r.p_story_a} vs ${preA(x.r)}`);
    }
  }
  check("both directions are on the snapshot (the check has teeth)", up > 0 && down > 0, `${up} up, ${down} down`);
  const named = (n: string) => all.find((x) => x.card.player_name === n && x.r.window === "rookie_debut" && x.r.in_season_read?.rank_line);
  const tate = named("Carnell Tate");
  const sarratt = all.find((x) => x.card.player_name === "Elijah Sarratt" && x.r.window === "rookie_debut" && x.r.in_season_read);
  check("Tate (the reported case, 1st among rookie WRs) leans breakout", !!tate && tate.r.p_story_a >= 0.6, `${tate?.r.in_season_read?.rank_line} ${tate?.r.p_story_a}`);
  const noRead = all.filter((x) => x.r.window === "rookie_debut" && x.r.in_season_read && !x.r.in_season_read.current_read);
  check("no in-season rookie keeps the preseason chance (every one prints a read now)", noRead.length === 0, noRead.map((x) => `${x.card.player_name} (${x.league})`).join(", "));
  check("every in-season read stays inside the 5% to 95% printed band", all.every((x) => x.r.window !== "rookie_debut" || !x.r.in_season_read || (x.r.season_decided || x.r.season_short ? x.r.p_story_a == null : x.r.p_story_a != null && x.r.p_story_a >= 0.05 && x.r.p_story_a <= 0.95)));
  check("Sarratt (1.1 points a game) leans slow start", !!sarratt && sarratt.r.p_story_a <= 0.3, `${sarratt?.r.in_season_read?.line} ${sarratt?.r.p_story_a}`);


  console.log("6. A breakout is a starter's output, and the room row reads his snaps (design-qa on #743)");
  let lined = 0;
  for (const x of ranked) {
    const sig = x.r.signals.find((s) => s.name === "This season's production");
    // A decided card states the line once, in its current read (design-qa on #933).
    const lineSrc = x.r.season_decided ? x.r.in_season_read?.current_read : sig?.observation;
    const m = x.r.season_decided
      ? lineSrc?.match(/([\d.]+) points a game, (?:[\d.]+ (?:under|over)|on) this league's startable line of ([\d.]+)/)
      : lineSrc?.match(/; ([\d.]+) against a startable line of ([\d.]+) \(the (\d+)(?:st|nd|rd|th) best rostered/);
    if (!m) continue;
    lined++;
    if (x.r.season_decided || x.r.season_short) continue; // no odds to lean
    // Week 15 on the snapshot: with three or four games left, the season
    // mostly decides the registered question (does his whole season end
    // over the line?).
    const under = Number(m[1]) < Number(m[2]);
    if (under) {
      check(`${x.card.player_name} (${x.league}): under the startable line (${m[1]} vs ${m[2]}) leans slow start`, x.r.p_story_a < 0.5, String(x.r.p_story_a));
      check(`${x.card.player_name} (${x.league}): production under the line is not a breakout signal`, sig!.direction !== "story_a", sig!.direction);
    } else if (x.r.in_season_read!.games_played >= 6 && Number(m[1]) >= Number(m[2]) + 1) {
      check(`${x.card.player_name} (${x.league}): a point or more over the line after ${x.r.in_season_read!.games_played} games leans breakout`, x.r.p_story_a > 0.5, String(x.r.p_story_a));
    }
  }
  check("every ranked rookie carries the startable line", lined === ranked.length, `${lined} of ${ranked.length}`);
  const price = all.find((x) => x.card.player_name === "Jadarian Price" && x.r.window === "rookie_debut" && x.r.in_season_read);
  check("Jadarian Price (6.8 against a 6.9 line) does not read as a breakout", !!price && price.r.p_story_a < 0.5 && price.r.signals.find((s) => s.name === "This season's production")?.direction !== "story_a", String(price?.r.p_story_a));
  const emmett = all.find((x) => x.card.player_name === "Emmett Johnson" && x.league.startsWith("12 Man") && x.r.window === "rookie_debut");
  check("Emmett Johnson (11.2 against a 6.9 line, week 15) reads near certain, not held at a preseason weight", !!emmett && emmett.r.p_story_a >= 0.9 && emmett.r.p_story_a <= 0.95, String(emmett?.r.p_story_a));
  for (const x of all.filter((y) => y.r.window === "rookie_debut" && y.r.in_season_read?.rank_line)) {
    check(`${x.card.player_name} (${x.league}): a rank among rookies prints only from 3 games`, x.r.in_season_read!.games_played >= 3, String(x.r.in_season_read!.games_played));
  }
  // Games left scale by how often he has played (design-qa round 3: Robert
  // Henry Jr., 1 game and 0% of snaps, read 18%; Cade Klubnik, 1 game, 16%).
  for (const n of ["Robert Henry Jr.", "Cade Klubnik", "Ty Simpson", "Adam Randall", "Dean Connors"]) {
    const cards = all.filter((x) => x.card.player_name === n && x.r.window === "rookie_debut" && x.r.in_season_read);
    check(`${n} is on the snapshot in season (teeth)`, cards.length > 0, String(cards.length));
    for (const x of cards) check(`${n} (${x.league}, ${x.r.in_season_read!.games_played} game) reads the 5% floor`, x.r.p_story_a <= 0.05, String(x.r.p_story_a));
    for (const x of cards) check(`${n} (${x.league}): the card prints the read now and leads its examples with the slow-start side`, !!x.r.in_season_read!.current_read && (x.r.comparators.length === 0 || x.r.comparators[0]!.story === "b"), x.r.in_season_read!.current_read ?? "null");
  }
  const black = all.find((x) => x.card.player_name === "Kaelon Black" && x.r.window === "rookie_debut");
  check("Kaelon Black (5.6 against a 6.8 line, plays every week) still reads about 10%", !!black && black.r.p_story_a >= 0.06 && black.r.p_story_a <= 0.15, String(black?.r.p_story_a));
  const hibner = named("Matt Hibner");
  if (hibner) check("Hibner (2.4 points a game, 3rd of 9 rookie TEs) does not lean breakout", hibner.r.p_story_a < 0.35, String(hibner.r.p_story_a));
  for (const x of all.filter((y) => y.r.window === "rookie_debut" && y.r.in_season_read)) {
    const room = x.r.signals.find((s) => s.name === "Position-room saturation");
    const snaps = room?.observation.match(/^Plays (\d+)% of snaps in his games/);
    if (!room || !snaps) continue;
    if (Number(snaps[1]) >= 50) check(`${x.card.player_name} (${x.league}): a ${snaps[1]}% snap rookie's room row is not a limit`, room.direction === "story_a" && !/limits|holding him back/.test(room.observation), room.observation);
  }
  if (tate) {
    const room = tate.r.signals.find((s) => s.name === "Position-room saturation");
    check("Tate's room row reads his snaps, not the crowded room", !!room && /has not held him back|the job is his/.test(room.observation) && !/crowded/.test(room.observation), room?.observation);
  }
  for (const x of all.filter((y) => y.r.window === "rookie_debut")) {
    check(`${x.card.player_name} (${x.league}): the examples name their draft group`, /^(1st-round|Day 2|Day 3 and undrafted) rookie (QB|RB|WR|TE)s$/.test(x.r.comparator_group ?? ""), x.r.comparator_group);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
