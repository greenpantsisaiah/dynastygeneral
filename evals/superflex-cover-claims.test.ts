/**
 * Issue #817 (customer seats, Fri Dec 18, 12 Man.): the brief's claim card said "Only 1 healthy QB
 * for 2 starting spots ... a QB spot in your lineup is empty, and an empty spot scores 0" while
 * Sleeper had George Pickens (WR) in the SUPER_FLEX and the lineup card on the same page said no
 * change. getHardStarterReqs counts the superflex as a QB spot (right for value and depth), and
 * waiverClaims read every QB spot short of a healthy QB as empty, though any healthy RB, WR or TE
 * can start there.
 *
 * Rules locked here, on the committed real-league capture (week 15, Sleeper's projections replayed),
 * with izzydabomb's 12 Man. roster as Sleeper had it on Dec 18 (Mason Rudolph not on it, Pickens in
 * the superflex, Tyler Shough Out, Michael Penix Jr. on IR, Shedeur Sanders on taxi):
 *   1. A flex spot the starter count includes that a healthy player of another position holds is
 *      not empty: no empty-slot claim, no "an empty spot scores 0" line, in a week that counts or not.
 *   2. In a week that counts, with projections, a QB add is measured against the player holding that
 *      spot, named with his position ("your superflex, X (WR, n)", n the engine's expected points), and is a
 *      claim only when it clears the 2-point lineup edge; that player is never the drop.
 *   3. flexCovers fills the narrowest flex first, so the superflex is the spot a non-QB holds.
 *
 *   npx tsx --tsconfig tsconfig.json evals/superflex-cover-claims.test.ts
 */
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { flexCovers } from "../src/lib/email/trade-desk/waivers";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

const TWELVE_MAN = "1360709342365519872";
const RUDOLPH = "4972";
const PICKENS = "8137";

type Lg = { league: { league_id: string; settings: Record<string, unknown> }; rosters: { owner_id: string | null; players: string[]; starters: string[] }[] };

async function brief(counts: boolean) {
  // The Dec 15 playoff-week pin: the live snapshot moves on weekly, and from Dec 19 week 15 reads as played.
  const snap = loadPlayoffWeekSnapshot();
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const uid = (snap.user as { user_id: string }).user_id;
  const lg = (snap.leagues as unknown as Lg[]).find((l) => l.league.league_id === TWELVE_MAN)!;
  const me = lg.rosters.find((r) => r.owner_id === uid)!;
  // Sleeper on Dec 18: Rudolph back on waivers, Pickens in the superflex.
  me.players = me.players.filter((id) => id !== RUDOLPH);
  me.starters = me.starters.map((id) => (id === RUDOLPH ? PICKENS : id));
  // Week 15 is a consolation game for this team; with the playoffs set to start in week 16, the same week counts.
  // It counts only for a team still in the race (OR38: a decided dynasty team's adds are for next season), so every team makes these playoffs.
  if (counts) lg.league.settings = { ...lg.league.settings, playoff_week_start: 16, playoff_teams: lg.rosters.length };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const log = console.log;
  try {
    console.log = () => {};
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { leagues } = await buildBriefLeagues({
      username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
      now: new Date("2026-12-15T15:00:00Z"), lastCalls: [],
    });
    return leagues.find((l) => l.leagueId === TWELVE_MAN || l.leagueName.startsWith("12 Man"))!;
  } finally {
    console.log = log;
    (restore as unknown as (() => void) | undefined)?.();
  }
}

async function main() {
  console.warn = () => {};
  console.error = () => {};

  console.log("1. The superflex Pickens holds is not empty");
  for (const counts of [false, true]) {
    const l = await brief(counts);
    const label = counts ? "week counts" : "consolation week";
    check(`${label}: the replay built 12 Man.`, !!l);
    const claims = (l as { waivers?: { position: string; reasonKind: string; reason: string; dropWhy?: string | null; drop?: { id: string } | null; add: { id: string } }[] }).waivers ?? [];
    const text = [...claims.flatMap((c) => [c.reason, c.dropWhy ?? ""]), ...(l.waiverHolds ?? []).map((h) => h.line)].join(" ");
    check(`${label}: no empty-slot QB claim`, !claims.some((c) => c.position === "QB" && c.reasonKind === "empty_slot"), claims.map((c) => c.reason));
    check(`${label}: no "an empty spot scores 0"`, !/empty spot scores 0|spot in your lineup is empty/.test(text), text);
    check(`${label}: no "1 healthy QB for 2 starting spots"`, !/healthy QB for 2 starting spots/.test(text), text);
    check(`${label}: Pickens is never the drop`, !claims.some((c) => c.drop?.id === PICKENS), claims.map((c) => c.drop));
    if (counts) {
      console.log("\n2. In a week that counts, a QB add is measured against the superflex holder");
      const qbLines = [...claims.filter((c) => c.position === "QB").map((c) => c.reason), ...(l.waiverHolds ?? []).filter((h) => h.position === "QB").map((h) => h.line)];
      check("week counts: a QB claim or check is printed", qbLines.length > 0, text);
      for (const line of qbLines) {
        check("week counts: the QB line names the superflex holder with his position and expected points", /your superflex, [A-Z][^(]+\((RB|WR|TE), \d+\.\d\)/.test(line), line);
      }
      const qbClaim = claims.find((c) => c.position === "QB");
      if (qbClaim) check("week counts: a QB claim clears the 2-point edge and says he starts", /so he starts for you this week\./.test(qbClaim.reason), qbClaim.reason);
    }
  }

  console.log("\n3. flexCovers");
  type T = { id: string; pos: "QB" | "RB" | "WR" | "TE"; pts: number };
  const ps: T[] = [
    { id: "qb1", pos: "QB", pts: 20 },
    { id: "rb1", pos: "RB", pts: 15 }, { id: "rb2", pos: "RB", pts: 12 }, { id: "rb3", pos: "RB", pts: 6 },
    { id: "wr1", pos: "WR", pts: 14 }, { id: "wr2", pos: "WR", pts: 13 }, { id: "wr3", pos: "WR", pts: 11 }, { id: "wr4", pos: "WR", pts: 9 },
    { id: "te1", pos: "TE", pts: 8 },
  ];
  const slots = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX", "BN", "BN"];
  const fc = (players: T[]) => flexCovers({ rosterPositions: slots, players, posOf: (p) => p.pos, idOf: (p) => p.id, need: { QB: 2, RB: 2, WR: 2, TE: 1 }, order: (p) => p.pts });
  const c = fc(ps);
  check("one QB, two FLEX, one SUPER_FLEX: the weakest flex starter holds the superflex", c.QB?.length === 1 && c.QB[0].player.id === "rb3" && c.QB[0].slot === "SUPER_FLEX", c);
  check("no cover for RB/WR/TE (their counts are hard slots)", !c.RB && !c.WR && !c.TE, c);
  check("two healthy QBs: no cover", !fc([...ps, { id: "qb2", pos: "QB", pts: 18 }]).QB, fc([...ps, { id: "qb2", pos: "QB", pts: 18 }]));
  const thin = fc(ps.filter((p) => ["qb1", "rb1", "rb2", "wr1", "wr2", "te1", "wr3", "wr4"].includes(p.id)));
  check("nobody left for the superflex: no cover (the spot is empty)", !thin.QB, thin);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.log(e);
  process.exit(1);
});
