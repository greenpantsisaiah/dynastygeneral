/**
 * A rookie Sleeper lists as IR, Out, PUP or suspended does not get credit
 * for games he will not play.
 *
 * The case (incident #772, customer council nightly run, 2026-12-16): Jadarian
 * Price (SEA RB, IR) read "44% Year-1 breakout" on Finders Keepers and 12 Man.
 * at 6.8 PPR points a game against a startable line of 6.9 in week 15. IR is a
 * 4-game minimum and 4 regular-season weeks were left, so his season average is
 * frozen under the line. The registered question (does his whole season end at
 * or above the line?) is settled at about 0, which prints as the 5% floor.
 *
 * Cause: `gamesLeftThisSeason` (rookie-season.ts) counted every remaining week
 * and ignored injury status. Fix: it reads the season simulator's known-absence
 * rule (`knownAbsenceGames`, verdict/from-sleeper.ts), one rule for both.
 *
 * Real data: the Coach prompt for every izzydabomb league on the committed
 * real-league snapshot, plus direct checks on the builder.
 *
 *   npx tsx --tsconfig tsconfig.json evals/rookie-injured-games-left.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { gamesLeftThisSeason } from "../src/lib/engine/inflection/rookie-season";
import { KNOWN_ABSENCE_WEEKS, knownAbsenceGames } from "../src/lib/strategy/verdict/from-sleeper";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Resolution = {
  window: string;
  p_story_a: number;
  in_season_read?: { games_played: number; current_read: string | null } | null;
};
type Card = { player_name: string; player_id?: string; position: string; resolutions: Resolution[] };

async function main() {
  console.log("1. Games left read the known-absence rule");
  const wk15 = { seasonType: "regular", week: 15 };
  check("a healthy rookie keeps every week left (4 in week 15)", gamesLeftThisSeason(wk15, 13, 13) === 4, String(gamesLeftThisSeason(wk15, 13, 13)));
  check("IR in week 15 leaves no games", gamesLeftThisSeason(wk15, 7, 14, "IR") === 0, String(gamesLeftThisSeason(wk15, 7, 14, "IR")));
  check("PUP in week 15 leaves no games", gamesLeftThisSeason(wk15, 7, 14, "PUP") === 0);
  check("Out costs exactly one game", gamesLeftThisSeason(wk15, 13, 13, "Out") === 3, String(gamesLeftThisSeason(wk15, 13, 13, "Out")));
  check("Questionable plays (no games taken off)", gamesLeftThisSeason(wk15, 13, 13, "Questionable") === 4);
  check("IR in week 10 still leaves games after the stay", gamesLeftThisSeason({ seasonType: "regular", week: 10 }, 9, 9, "IR") === 8 - KNOWN_ABSENCE_WEEKS.IR, String(gamesLeftThisSeason({ seasonType: "regular", week: 10 }, 9, 9, "IR")));
  check("one rule: knownAbsenceGames matches the simulator table", knownAbsenceGames("IR") === KNOWN_ABSENCE_WEEKS.IR && knownAbsenceGames("Out") === KNOWN_ABSENCE_WEEKS.Out && knownAbsenceGames("Questionable") === 0 && knownAbsenceGames(null) === 0);
  check("IR games already missed count toward the stay", knownAbsenceGames("IR", 3) === 1 && knownAbsenceGames("IR", 9) === 1, String(knownAbsenceGames("IR", 3)));

  console.log("2. Real cards: an IR / Out / PUP / suspended rookie gets no credit for games he misses");
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const statusById = new Map<string, string>();
  const nameStatus = new Map<string, string>();
  for (const [id, p] of Object.entries((snap as unknown as { players?: Record<string, { injury_status?: string | null; full_name?: string }> }).players ?? {})) {
    if (p?.injury_status) {
      statusById.set(id, p.injury_status);
      if (p.full_name) nameStatus.set(p.full_name, p.injury_status);
    }
  }
  const rookies: Array<{ league: string; card: Card; r: Resolution }> = [];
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
      for (const r of card.resolutions) if (r.window === "rookie_debut" && r.in_season_read) rookies.push({ league: league.name.trim(), card, r });
    }
  }
  check("in-season rookie cards are on the snapshot", rookies.length > 0, String(rookies.length));
  const price = rookies.filter((x) => x.card.player_name === "Jadarian Price");
  check("Jadarian Price (the reported case) has a rookie card on the snapshot", price.length > 0, String(price.length));
  for (const x of price) {
    check(`Jadarian Price (${x.league}, IR, under the line): breakout at the 5% floor, not 44%`, x.r.p_story_a <= 0.051, `${x.r.p_story_a} ${x.r.in_season_read?.current_read ?? ""}`);
  }
  const statusOf = (c: Card) => (c.player_id ? statusById.get(c.player_id) : undefined) ?? nameStatus.get(c.player_name);
  const ruledOut = rookies.filter((x) => ["IR", "PUP"].includes(statusOf(x.card) ?? ""));
  check("IR / PUP rookies are on the snapshot (the check has teeth)", ruledOut.length > 0, ruledOut.map((x) => x.card.player_name).join(", "));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
