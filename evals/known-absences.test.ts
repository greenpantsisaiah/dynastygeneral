/**
 * Known absences in the season simulator: a starter who is Out or on IR
 * today comes off his roster's weekly mean for the weeks he will miss.
 * Before 2026-11-29 the odds gave full credit for injured starters (a team
 * whose best RB went on IR kept his 20-point weeks). Toy league for the
 * math, then the committed real-league snapshot for the live shape.
 * Run: npm run test:known-absences
 */

import fx from "./fixtures/pinned/izzydabomb-2026-12-12-week14.json"; // the regular-season pin (REGULAR_SEASON_PIN, incident #724)
import { buildSimInputFromSleeper, computeKnownAbsences, replacementPpg, KNOWN_ABSENCE_WEEKS } from "../src/lib/strategy/verdict/from-sleeper";
import { simulateSeason } from "../src/lib/strategy/verdict/season-sim";
import { playoffSettings } from "../src/lib/strategy/verdict/load";
import type { SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;

// Four rosters, 6 scored weeks, 4 remaining, 2 playoff teams. Roster 1 has
// an RB1 ("a1", 20 ppg started 5 of 6 weeks), an RB2 who starts beside him
// ("a2"), and a bench RB ("a3", 8 ppg).
const ids = [1, 2, 3, 4];
const pairsOf = (w: number): Array<[number, number]> => (w % 2 === 0 ? [[1, 2], [3, 4]] : [[1, 3], [2, 4]]);
const byWeek: Record<number, SleeperMatchup[]> = {};
for (let w = 1; w <= 10; w++) {
  const played = w <= 6;
  byWeek[w] = pairsOf(w).flatMap(([a, b], m) =>
    [a, b].map((rid) => {
      const starters = rid === 1 ? (w === 6 ? ["a2", "a3"] : ["a1", "a2"]) : [`r${rid}`];
      const players = rid === 1 ? ["a1", "a2", "a3"] : [`r${rid}`];
      const pp: Record<string, number> = rid === 1 ? { a1: w === 6 ? 0 : 20, a2: 12, a3: 8 } : { [`r${rid}`]: 30 + rid };
      const points = played ? starters.reduce((s, id) => s + (pp[id] ?? 0), 0) + 80 + ((w * 7 + rid * 3) % 11) : 0;
      return { roster_id: rid, matchup_id: m + 1, points, starters, players, players_points: played ? pp : {} } as unknown as SleeperMatchup;
    }),
  );
}
const player = (id: string, position: string, injury_status: string | null = null) =>
  [id, { player_id: id, position, injury_status } as unknown as SleeperPlayer] as const;
const healthy = new Map<string, SleeperPlayer>([player("a1", "RB"), player("a2", "RB"), player("a3", "RB"), ...[2, 3, 4].map((r) => player(`r${r}`, "QB"))]);
const base = { rosterIds: ids, matchupsByWeek: byWeek, firstUnplayedWeek: 7, playoffWeekStart: 11, playoffTeams: 2 };

console.log("\n── no injuries: the simulator is unchanged ──");
{
  const plain = simulateSeason(buildSimInputFromSleeper(base));
  const withMap = simulateSeason(buildSimInputFromSleeper({ ...base, players: healthy }));
  check("healthy roster adds no shift", buildSimInputFromSleeper({ ...base, players: healthy }).weeklyShift === undefined);
  check(
    "odds identical with and without a healthy player map",
    plain.ok && withMap.ok && ids.every((id) => plain.odds[id].title_pct === withMap.odds[id].title_pct && plain.odds[id].playoff_pct === withMap.odds[id].playoff_pct),
  );
}

console.log("\n── an Out starter comes off his roster's mean ──");
{
  const out = new Map(healthy);
  out.set(...player("a1", "RB", "Out"));
  const { absences, weeklyShift } = computeKnownAbsences({ ...base, players: out });
  const a = absences[0];
  check("one absence, on roster 1", absences.length === 1 && a.roster_id === 1 && a.player_id === "a1", JSON.stringify(absences));
  check("replacement is the bench RB, not the RB2 starting beside him", a?.replacement_id === "a3", a?.replacement_id ?? "none");
  check("start share = 5 of 6 scored weeks", near(a?.start_share ?? 0, 5 / 6));
  check("weekly loss = share x (20 - 8)", near(a?.weekly_loss ?? 0, (5 / 6) * 12));
  check("Out misses one week", a?.weeks_out === KNOWN_ABSENCE_WEEKS.Out && weeklyShift[1].length === 1);
  const plain = simulateSeason(buildSimInputFromSleeper(base));
  const hurt = simulateSeason(buildSimInputFromSleeper({ ...base, players: out }));
  check(
    "roster 1 expected wins and title odds drop",
    plain.ok && hurt.ok && hurt.odds[1].mean_wins < plain.odds[1].mean_wins && hurt.odds[1].title_pct < plain.odds[1].title_pct,
    plain.ok && hurt.ok ? `wins ${plain.odds[1].mean_wins.toFixed(3)} -> ${hurt.odds[1].mean_wins.toFixed(3)}, title ${plain.odds[1].title_pct} -> ${hurt.odds[1].title_pct}` : "sim declined",
  );
  check("odds still sum to the field", hurt.ok && near(ids.reduce((s, id) => s + hurt.odds[id].playoff_pct, 0), 2, 1e-9) && near(ids.reduce((s, id) => s + hurt.odds[id].title_pct, 0), 1, 1e-9));
}

console.log("\n── IR: 4-game minimum, games already missed count toward it ──");
{
  const ir = new Map(healthy);
  ir.set(...player("a1", "RB", "IR"));
  const a = computeKnownAbsences({ ...base, players: ir }).absences[0];
  check("sat week 6, so 3 more weeks", a?.weeks_out === KNOWN_ABSENCE_WEEKS.IR - 1, String(a?.weeks_out));
  const q = new Map(healthy);
  q.set(...player("a1", "RB", "Questionable"));
  check("Questionable stays in", computeKnownAbsences({ ...base, players: q }).absences.length === 0);
}

console.log("\n── real-league snapshot ──");
{
  const f = fx as unknown as {
    nfl_state: { week: number };
    players: Record<string, SleeperPlayer>;
    leagues: Array<{ league: Parameters<typeof playoffSettings>[0]; rosters: Array<{ roster_id: number }>; matchups: Record<string, SleeperMatchup[]> }>;
  };
  const players = new Map(Object.entries(f.players));
  let total = 0;
  let sane = true;
  let moved = 0;
  for (const l of f.leagues) {
    const mbw: Record<number, SleeperMatchup[]> = {};
    for (const [k, v] of Object.entries(l.matchups)) mbw[Number(k)] = v;
    const args = { rosterIds: l.rosters.map((r) => r.roster_id), matchupsByWeek: mbw, firstUnplayedWeek: f.nfl_state.week, ...playoffSettings(l.league) };
    const sim = buildSimInputFromSleeper({ ...args, players });
    for (const a of sim.absences ?? []) {
      total++;
      if (!(a.weekly_loss > 0 && a.weekly_loss <= a.ppg_started && a.start_share > 0 && a.start_share <= 1 && a.weeks_out >= 1 && a.weeks_out <= 4)) sane = false;
      if (!(a.status in KNOWN_ABSENCE_WEEKS)) sane = false;
    }
    const before = simulateSeason(buildSimInputFromSleeper(args));
    const after = simulateSeason(sim);
    if (before.ok && after.ok) {
      for (const id of args.rosterIds) if (Math.abs(after.odds[id].playoff_pct - before.odds[id].playoff_pct) >= 0.02) moved++;
      const t = args.rosterIds.reduce((s, id) => s + after.odds[id].title_pct, 0);
      if (!near(t, 1, 1e-9)) sane = false;
    }
  }
  check("snapshot has injured starters to correct", total > 0, String(total));
  check("every absence is bounded and every league's title odds sum to 1", sane);
  check("the correction moves some teams' playoff odds by 2+ points", moved > 0, String(moved));
}

console.log("\n── a short hot streak is not the replacement (2026-12-04, 777.) ──");
{
  // McMillan-style case: a fill-in scored 31 over 3 games and "beat" the 26-point starter he covered for, so the
  // absence cost 0 and the best starter going Out left expected wins unchanged. Shrunk toward the bench level,
  // 3 games at 31 against a bench of 8 read 19.5, below the starter.
  const mk = (pts: Record<string, number>) => ({ roster_id: 1, matchup_id: 1, points: 0, players: Object.keys(pts), starters: [], players_points: pts }) as unknown as SleeperMatchup;
  const weeks: Record<number, SleeperMatchup[]> = { 1: [mk({ hot: 31 })], 2: [mk({ hot: 31 })], 3: [mk({ hot: 31, steady: 12 })], 4: [mk({ steady: 12 })] };
  const raw = replacementPpg(weeks, 1, ["hot", "steady"], 5, null);
  check("raw averages pick the 3-game streak", raw.player_id === "hot" && near(raw.ppg, 31));
  const shrunk = replacementPpg(weeks, 1, ["hot", "steady"], 5, 8);
  check("shrunk toward the bench level, the streak reads 19.5", shrunk.player_id === "hot" && near(shrunk.ppg, (3 * 31 + 3 * 8) / 6), JSON.stringify(shrunk));
  check("and stays under a 26-point starter", shrunk.ppg < 26);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
