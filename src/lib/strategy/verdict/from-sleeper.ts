/**
 * Adapters from Sleeper matchups to the season simulator and to a
 * player's started-points contribution. Pure; callers fetch matchups via
 * getMatchups (src/lib/sleeper/client.ts) and pass them in.
 *
 * Sleeper's matchup rows carry `starters`, `players`, `starters_points`
 * and `players_points` (passthrough fields on sleeperMatchupSchema). Weeks
 * that have not been played come back with the schedule (matchup_id) and
 * zero points, which is how the remaining schedule is read.
 */

import type { SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import { SHRINK_GAMES, type KnownAbsence, type SimInput, type SimTeam } from "./season-sim";

export interface SleeperSimArgs {
  rosterIds: number[];
  /** Matchup rows by week, for every regular-season week fetched. */
  matchupsByWeek: Record<number, SleeperMatchup[]>;
  /** Weeks strictly before this are final and scored; this week onward is remaining. */
  firstUnplayedWeek: number;
  /** league.settings.playoff_week_start; the regular season ends the week before. */
  playoffWeekStart: number;
  /** league.settings.playoff_teams (Sleeper default 6). */
  playoffTeams: number;
  /**
   * league.settings.league_average_match === 1: every roster also plays the
   * league median each week (a win for a score above it, a loss below).
   * Sleeper folds those games into roster.settings.wins / losses, so a
   * 11-week season reads 11-11, not 5-6. Off by default.
   */
  medianGame?: boolean;
  /**
   * Sleeper player records (injury_status, position). When present, starters
   * who are out today come off their roster's mean for the weeks they will
   * miss (computeKnownAbsences). Build it with loadSimPlayers
   * (verdict/load.ts): every rostered player plus every player in the
   * matchup rows. A narrower map changes the odds (#297), and any matchup
   * player missing from it is logged as [sim:players-missing].
   */
  players?: Map<string, SleeperPlayer>;
}

/**
 * Every player id the simulator can read from the players map: each roster's
 * players plus every player listed in a matchup row (starters and bench,
 * every week fetched, including players since dropped or traded). This is
 * the ONE id set every surface resolves before calling
 * buildSimInputFromSleeper, so the email, /home, the league page, Coach and
 * Game Day print the same odds (#297, #299). The league bench level in
 * computeKnownAbsences reads every bench week of the season; a map built
 * from today's rosters alone drops everyone cut since, which moved 777.
 * playoff odds from 90% to 95%.
 */
export function simPlayerIds(args: {
  rosterPlayerIds: Iterable<string>;
  matchupsByWeek: Record<number, SleeperMatchup[]>;
}): string[] {
  const ids = new Set<string>();
  for (const id of args.rosterPlayerIds) if (id) ids.add(id);
  for (const rows of Object.values(args.matchupsByWeek)) {
    for (const r of rows ?? []) {
      for (const id of r.players ?? []) if (id) ids.add(id);
      for (const id of r.starters ?? []) if (id && id !== "0") ids.add(id);
    }
  }
  return [...ids];
}

/**
 * Matchup player ids the players map does not cover, in the weeks the
 * known-absence correction reads. Non-empty means the odds depend on the
 * caller's map; computeKnownAbsences logs it as [sim:players-missing].
 */
export function missingSimPlayerIds(args: {
  matchupsByWeek: Record<number, SleeperMatchup[]>;
  firstUnplayedWeek: number;
  playoffWeekStart: number;
  players: Map<string, SleeperPlayer>;
}): string[] {
  const missing = new Set<string>();
  for (const [wk, rows] of Object.entries(args.matchupsByWeek)) {
    const w = Number(wk);
    if (w > args.firstUnplayedWeek || w >= args.playoffWeekStart) continue;
    for (const r of rows ?? []) for (const id of r.players ?? []) if (id && !args.players.has(id)) missing.add(id);
  }
  return [...missing].sort();
}

/**
 * The median game for one finished week: win above the league median, loss
 * below, tie on it. With an even field this is the top half winning, which
 * is how Sleeper scores league_average_match. Exported for the tests.
 */
export function medianResults(points: Map<number, number>): Map<number, "W" | "L" | "T"> {
  const vals = [...points.values()].sort((a, b) => a - b);
  const out = new Map<number, "W" | "L" | "T">();
  if (vals.length < 2) return out;
  const mid = Math.floor(vals.length / 2);
  const median = vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];
  for (const [id, p] of points) out.set(id, p > median ? "W" : p < median ? "L" : "T");
  return out;
}

function pairs(rows: SleeperMatchup[]): Array<[number, number]> {
  const byMatch = new Map<number, number[]>();
  for (const r of rows) {
    if (r.matchup_id == null) continue;
    const list = byMatch.get(r.matchup_id) ?? [];
    list.push(r.roster_id);
    byMatch.set(r.matchup_id, list);
  }
  const out: Array<[number, number]> = [];
  for (const list of byMatch.values()) if (list.length === 2) out.push([list[0], list[1]]);
  return out;
}

export function buildSimInputFromSleeper(args: SleeperSimArgs): SimInput {
  const teams = new Map<number, SimTeam>(
    args.rosterIds.map((id) => [id, { roster_id: id, wins: 0, losses: 0, ties: 0, points_for: 0 }]),
  );
  const scored: Record<number, number[]> = {};
  for (const id of args.rosterIds) scored[id] = [];
  const remaining: SimInput["remaining"] = [];

  for (let week = 1; week < args.playoffWeekStart; week++) {
    const rows = args.matchupsByWeek[week];
    if (!rows || rows.length === 0) continue;
    if (week >= args.firstUnplayedWeek) {
      remaining.push(pairs(rows));
      continue;
    }
    const pts = new Map(rows.map((r) => [r.roster_id, r.points ?? 0]));
    for (const r of rows) {
      if (!teams.has(r.roster_id)) continue;
      const p = r.points ?? 0;
      scored[r.roster_id].push(p);
      teams.get(r.roster_id)!.points_for += p;
    }
    if (args.medianGame) {
      const weekPts = new Map<number, number>();
      for (const r of rows) if (teams.has(r.roster_id)) weekPts.set(r.roster_id, r.points ?? 0);
      for (const [id, res] of medianResults(weekPts)) {
        const t = teams.get(id)!;
        if (res === "W") t.wins++;
        else if (res === "L") t.losses++;
        else t.ties++;
      }
    }
    for (const [a, b] of pairs(rows)) {
      const ta = teams.get(a);
      const tb = teams.get(b);
      if (!ta || !tb) continue;
      const pa = pts.get(a) ?? 0;
      const pb = pts.get(b) ?? 0;
      if (pa > pb) {
        ta.wins++;
        tb.losses++;
      } else if (pb > pa) {
        tb.wins++;
        ta.losses++;
      } else {
        ta.ties++;
        tb.ties++;
      }
    }
  }
  const known = args.players ? computeKnownAbsences({ ...args, players: args.players }) : null;
  return {
    teams: [...teams.values()],
    scored,
    remaining,
    playoffTeams: args.playoffTeams,
    medianGame: args.medianGame === true,
    ...(known && known.absences.length > 0 ? { weeklyShift: known.weeklyShift, absences: known.absences } : {}),
  };
}

/**
 * Upcoming games a player with this Sleeper designation is assumed to miss.
 * Floors from NFL rules, not a fitted injury model: reserve/injured and
 * in-season PUP both sit a player at least 4 games; Out and a suspension of
 * unknown length cover the next game. Questionable and Doubtful players
 * usually play or are decided on game day, so they stay in.
 * FIXME: hardcoded, no canonical yet. Replace with absence lengths measured
 * from nflverse injury reports (scoping doc "Depth risk in title odds",
 * 2026-11-29); log the change as a new playoff_odds / title_odds version.
 */
export const KNOWN_ABSENCE_WEEKS: Readonly<Record<string, number>> = {
  IR: 4,
  PUP: 4,
  Out: 1,
  Sus: 1,
  Suspended: 1,
};
/** IR and PUP carry a minimum stay; games already missed count toward it. */
const MINIMUM_STAY = new Set(["IR", "PUP"]);

/**
 * Upcoming games a player with this Sleeper designation misses (CANONICAL,
 * incident #772): `KNOWN_ABSENCE_WEEKS`, less the games he has already sat
 * for a minimum stay (IR, PUP), never under 1 while the tag stands. 0 for a
 * player who is not ruled out (healthy, Questionable, Doubtful). The season
 * simulator and the rookie card's games left both read it.
 */
export function knownAbsenceGames(status: string | null | undefined, gamesAlreadyMissed = 0): number {
  if (typeof status !== "string" || !(status in KNOWN_ABSENCE_WEEKS)) return 0;
  const weeks = KNOWN_ABSENCE_WEEKS[status];
  return MINIMUM_STAY.has(status) ? Math.max(1, weeks - Math.max(0, gamesAlreadyMissed)) : weeks;
}

/**
 * Starters who are out today, and how much each one's absence costs his
 * roster per upcoming week. The team mean in the simulator is this season's
 * average, which still contains the weeks he played. The correction takes
 * off his share of that average: (his started ppg minus the next healthy
 * player at his position) times the share of scored weeks he started. A
 * player who already sat for weeks has a smaller share, so a long absence
 * is not taken off twice.
 */
export function computeKnownAbsences(args: SleeperSimArgs & { players: Map<string, SleeperPlayer> }): {
  weeklyShift: Record<number, number[]>;
  absences: KnownAbsence[];
} {
  const scoredWeeks = scoredRegularWeeks(args.matchupsByWeek, args.firstUnplayedWeek, args.playoffWeekStart);
  // A matchup player the map cannot place drops out of the bench level and
  // the replacement search, so the odds would depend on which ids the
  // caller loaded. Say so (opens an incident) instead of changing the math
  // silently.
  const missing = missingSimPlayerIds(args);
  if (missing.length > 0) {
    console.error(
      "[sim:players-missing]",
      `${missing.length} matchup player(s) not in the players map (build it with loadSimPlayers)`,
      missing.slice(0, 10).join(","),
    );
  }
  const posOf = (id: string) => playerPosition(args.players.get(id));
  const statusOf = (id: string): string | null => {
    const s = args.players.get(id)?.injury_status;
    return typeof s === "string" && s in KNOWN_ABSENCE_WEEKS ? s : null;
  };

  // League bench level by position: what a body off the bench or the wire
  // scores. Used when a roster has nobody behind the injured starter.
  const benchLevel = leagueBenchLevels(args.matchupsByWeek, scoredWeeks, posOf);

  const weeklyShift: Record<number, number[]> = {};
  const absences: KnownAbsence[] = [];
  for (const rid of args.rosterIds) {
    const rowFor = (w: number) => args.matchupsByWeek[w]?.find((r) => r.roster_id === rid);
    const played = scoredWeeks.filter((w) => rowFor(w));
    if (played.length === 0) continue;
    // Current roster: this week's row lists it when Sleeper has the week, else the last scored week.
    const current = rowFor(args.firstUnplayedWeek)?.players ?? rowFor(played[played.length - 1])?.players ?? [];
    for (const id of current) {
      const status = statusOf(id);
      const pos = posOf(id);
      if (!status || !pos) continue;
      const startedIn = played.filter((w) => (rowFor(w)?.starters ?? []).includes(id));
      if (startedIn.length === 0) continue;
      const { ppg_started } = startedPoints(args.matchupsByWeek, rid, id, args.firstUnplayedWeek);
      if (ppg_started == null) continue;

      // Who steps in: a healthy player at the position who was not already
      // starting next to him (a fellow starter keeps his own slot).
      const candidates = current.filter((o) => {
        if (o === id || posOf(o) !== pos || statusOf(o)) return false;
        const coStarted = startedIn.filter((w) => (rowFor(w)?.starters ?? []).includes(o)).length;
        return coStarted * 2 < startedIn.length;
      });
      const repl = replacementPpg(args.matchupsByWeek, rid, candidates, args.firstUnplayedWeek, benchLevel(pos));
      const replacement = repl.player_id ? repl : { player_id: null, ppg: benchLevel(pos) };

      let sat = 0;
      for (let k = played.length - 1; k >= 0 && !(rowFor(played[k])?.starters ?? []).includes(id); k--) sat++;
      const weeksOut = knownAbsenceGames(status, sat);
      const share = startedIn.length / played.length;
      const loss = share * Math.max(0, ppg_started - replacement.ppg);
      if (loss <= 0) continue;
      const arr = weeklyShift[rid] ?? [];
      for (let w = 0; w < weeksOut; w++) arr[w] = (arr[w] ?? 0) - loss;
      weeklyShift[rid] = Array.from(arr, (x) => x ?? 0);
      absences.push({
        roster_id: rid,
        player_id: id,
        position: pos,
        status,
        weeks_out: weeksOut,
        ppg_started,
        replacement_id: replacement.player_id,
        replacement_ppg: replacement.ppg,
        start_share: share,
        weekly_loss: loss,
      });
    }
  }
  return { weeklyShift, absences };
}

function pointsMap(row: SleeperMatchup): Record<string, number> {
  const raw = (row as Record<string, unknown>).players_points;
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

export interface StartedPoints {
  player_id: string;
  weeks_started: number;
  ppg_started: number | null;
}

/** Average points a player scored in the weeks this roster started him. */
export function startedPoints(
  matchupsByWeek: Record<number, SleeperMatchup[]>,
  rosterId: number,
  playerId: string,
  firstUnplayedWeek: number,
): StartedPoints {
  let total = 0;
  let n = 0;
  for (const [wk, rows] of Object.entries(matchupsByWeek)) {
    if (Number(wk) >= firstUnplayedWeek) continue;
    const row = rows.find((r) => r.roster_id === rosterId);
    if (!row || !(row.starters ?? []).includes(playerId)) continue;
    total += pointsMap(row)[playerId] ?? 0;
    n++;
  }
  return { player_id: playerId, weeks_started: n, ppg_started: n > 0 ? total / n : null };
}

/** Finished regular-season weeks with matchup rows, ascending. */
export function scoredRegularWeeks(matchupsByWeek: Record<number, SleeperMatchup[]>, firstUnplayedWeek: number, playoffWeekStart: number): number[] {
  return Object.keys(matchupsByWeek)
    .map(Number)
    .filter((w) => w < firstUnplayedWeek && w < playoffWeekStart && (matchupsByWeek[w]?.length ?? 0) > 0)
    .sort((a, b) => a - b);
}

/**
 * League bench level by position (the median non-zero bench week): what a
 * body off the bench or the wire scores. The prior every replacement average
 * shrinks toward (replacementPpg). Zero-point bench weeks are mostly byes and
 * inactive players, so they are skipped.
 */
export function leagueBenchLevels(
  matchupsByWeek: Record<number, SleeperMatchup[]>,
  scoredWeeks: number[],
  posOf: (id: string) => string | null,
): (pos: string) => number {
  const benchPts = new Map<string, number[]>();
  for (const w of scoredWeeks) {
    for (const row of matchupsByWeek[w] ?? []) {
      const starters = new Set(row.starters ?? []);
      const pts = pointsMap(row);
      for (const id of row.players ?? []) {
        if (starters.has(id) || !(pts[id] > 0)) continue;
        const pos = posOf(id);
        if (!pos) continue;
        const list = benchPts.get(pos) ?? [];
        list.push(pts[id]);
        benchPts.set(pos, list);
      }
    }
  }
  return (pos: string) => {
    const v = [...(benchPts.get(pos) ?? [])].sort((a, b) => a - b);
    if (v.length === 0) return 0;
    const m = Math.floor(v.length / 2);
    return v.length % 2 === 0 ? (v[m - 1] + v[m]) / 2 : v[m];
  };
}

/**
 * Best weekly average among the roster's other players at a position, a
 * stand-in for who starts if the player is sold. Counts every scored week
 * the replacement was on the roster, started or benched.
 *
 * `priorPpg` (the league bench level at the position) shrinks each average by
 * SHRINK_GAMES pseudo-games before the best is picked, the same shrinkage the
 * simulator applies to team means. Without it a 3-game fill-in who averaged
 * 31 points beat the injured 26-point starter he was covering for, so the
 * absence cost 0 (2026-12-04 fresh snapshot, 777.: Emmett Johnson over McCaffrey)
 * and "best starter Out" left expected wins unchanged. Required: production
 * callers pass the bench level (leagueBenchLevels); `null` reads raw averages
 * and exists for tests only (#383 review: the sell package still read raw).
 */
export function replacementPpg(
  matchupsByWeek: Record<number, SleeperMatchup[]>,
  rosterId: number,
  candidateIds: string[],
  firstUnplayedWeek: number,
  priorPpg: number | null,
): { player_id: string | null; ppg: number } {
  let best: { player_id: string | null; ppg: number } = { player_id: null, ppg: 0 };
  for (const id of candidateIds) {
    let total = 0;
    let n = 0;
    for (const [wk, rows] of Object.entries(matchupsByWeek)) {
      if (Number(wk) >= firstUnplayedWeek) continue;
      const row = rows.find((r) => r.roster_id === rosterId);
      if (!row || !(row.players ?? []).includes(id)) continue;
      total += pointsMap(row)[id] ?? 0;
      n++;
    }
    const ppg = n > 0 ? (priorPpg == null ? total / n : (total + SHRINK_GAMES * priorPpg) / (n + SHRINK_GAMES)) : 0;
    if (ppg > best.ppg) best = { player_id: id, ppg };
  }
  return best;
}
