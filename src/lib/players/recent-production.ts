/**
 * Recent production: what a player actually scored over the last few
 * finished weeks. The answer to "is he playing?" that a value number cannot
 * give (design-qa on #332: the game-day email named Kendre Miller, no depth
 * slot and 0 points in weeks 8-12, because the pickup was ranked by dynasty
 * value).
 *
 * Two sources, best first:
 *   1. The league's own matchup rows (`players_points`, the league's scoring),
 *      for any week he sat on a roster in this league.
 *   2. Sleeper's weekly stats (api.sleeper.com/stats/nfl/{season}/{week}),
 *      scored with the league's own scoring (leagueStatPoints).
 * A week with neither is unknown, never zero.
 */

import { z } from "zod";
import { leagueStatPoints, type LeagueScoring } from "./league-scoring";

/** Weeks read back from the last finished week. */
export const RECENT_WEEKS = 4;
/**
 * A week counts as "scored" at this many fantasy points. FIXME(#333): hardcoded,
 * no canonical yet: a flex-relevant floor chosen so a garbage-time carry does
 * not count as a role. Calibrate against the ledger once pickups are graded.
 */
export const SCORED_WEEK_PTS = 5;
/** Scored in this many of the last RECENT_WEEKS: a player with a role. */
export const SCORED_WEEKS_FOR_ROLE = 3;

export interface RecentProduction {
  /** Weeks with a known score (of RECENT_WEEKS). */
  known: number;
  /** Known weeks at or above SCORED_WEEK_PTS. */
  scored: number;
  /** Mean over the known weeks (a missed game or a bye counts as 0). */
  avg: number;
  /** Mean over the weeks he scored (games he played); null when he scored in none. */
  perGame: number | null;
  /** Games that went into `perGame` (known weeks with points other than 0). Print this beside `perGame`, never `known`. */
  games: number;
  /** The most recent known week and its points. */
  lastWeek: number;
  last: number;
  /** His most recent known weeks in a row under SCORED_WEEK_PTS (0 when he scored last week). */
  quiet: number;
}

type WeekPoints = Map<string, number>;
type RowLike = object;

/**
 * A reader over the last RECENT_WEEKS finished weeks (throughWeek and back).
 * `statsByWeek` holds Sleeper weekly stats already scored for this league; a
 * week missing from it (or empty, the source was down) is league rows only.
 */
export function recentProductionReader(args: {
  matchupsByWeek: Record<string | number, RowLike[] | undefined>;
  throughWeek: number;
  statsByWeek?: Map<number, WeekPoints>;
  weeks?: number;
}): (id: string) => RecentProduction | null {
  const n = args.weeks ?? RECENT_WEEKS;
  const weeks: Array<{ week: number; league: WeekPoints; stats: WeekPoints | null }> = [];
  for (let w = args.throughWeek; w > args.throughWeek - n && w >= 1; w--) {
    const league = new Map<string, number>();
    for (const r of args.matchupsByWeek[w] ?? []) {
      const pp = (r as { players_points?: unknown }).players_points;
      if (pp && typeof pp === "object") for (const [id, pts] of Object.entries(pp)) if (typeof pts === "number") league.set(id, pts);
    }
    const s = args.statsByWeek?.get(w);
    weeks.push({ week: w, league, stats: s && s.size > 0 ? s : null });
  }
  return (id) => {
    const pts: Array<{ week: number; p: number }> = [];
    for (const w of weeks) {
      const p = w.league.get(id) ?? (w.stats ? w.stats.get(id) ?? 0 : undefined);
      if (p != null) pts.push({ week: w.week, p });
    }
    if (pts.length === 0) return null;
    return {
      known: pts.length,
      scored: pts.filter((x) => x.p >= SCORED_WEEK_PTS).length,
      avg: pts.reduce((s, x) => s + x.p, 0) / pts.length,
      perGame: pts.some((x) => x.p !== 0) ? pts.filter((x) => x.p !== 0).reduce((s, x) => s + x.p, 0) / pts.filter((x) => x.p !== 0).length : null,
      games: pts.filter((x) => x.p !== 0).length,
      lastWeek: pts[0].week,
      last: pts[0].p,
      quiet: (() => { let q = 0; for (const x of pts) { if (x.p >= SCORED_WEEK_PTS) break; q++; } return q; })(),
    };
  };
}

/** Scored in SCORED_WEEKS_FOR_ROLE of the last weeks: he has a role, not just a roster spot. */
export function hasRecentRole(r: RecentProduction | null): boolean {
  return !!r && r.scored >= SCORED_WEEKS_FOR_ROLE;
}

/** Known weeks needed before "he has lost his job" is a fact, not a guess: the full window. */
export const LOST_ROLE_MIN_KNOWN = RECENT_WEEKS;
/** Latest weeks in a row without scoring: a bye plus one quiet game is not a lost job. */
export const LOST_ROLE_MIN_QUIET = 2;
/** Most scored weeks (of RECENT_WEEKS) a player can have and still read as out of a job. */
export const LOST_ROLE_MAX_SCORED = 1;

/**
 * A veteran who has lost his job: healthy (not Out / IR), in his third
 * season or later (years_exp 2+), and scoring in at most LOST_ROLE_MAX_SCORED of his last
 * RECENT_WEEKS known weeks, with his last LOST_ROLE_MIN_QUIET weeks in a row
 * quiet (a bye counts as 0, so one quiet week never flips a starter). He holds a roster spot and returns nothing this
 * season, so he is the first drop ahead of a hurt player who has a role to
 * come back to (Isaiah, 2026-12-03, Europa: the brief said drop Jalen
 * McMillan, on IR and about to return, while Deshaun Watson sat healthy with
 * no points in 3 of 4 weeks). Rookies and sophomores waiting for a job are not
 * this: a development stash is a dynasty bet, not a lost job. When Sleeper's
 * projections for the next PROJECTED_WEEKS weeks are in, they decide (see the
 * body): recent points cannot tell a starter back from injury from a backup
 * without a job (live Coach, Dec 3, told Isaiah to cut Jake Ferguson,
 * Dallas's TE1, as "healthy, scored in 1 of 4").
 */
export function lostRole(args: { recent: RecentProduction | null; out: boolean; yearsExp: number | null | undefined; projected?: ProjectedWeeks | null }): boolean {
  // Sleeper's projections for the coming weeks may CLEAR a lost job for anyone
  // (projected to play = he has a job, whatever his recent weeks say: Jake
  // Ferguson, DAL TE1 back from a knee injury, Dec 3). They may SET it only for
  // a healthy veteran (years_exp 2+): a rookie or second-year stash and a
  // hurt player are not "without a job" because they project 0 (reviewer on
  // #357). A hurt veteran with no projected week is `noReturn`, its own tier.
  const pj = args.projected;
  if (pj && pj.of > 0 && pj.weeks > 0) return false;
  if (pj && pj.of > 0 && pj.weeks === 0 && !args.out && args.yearsExp != null && args.yearsExp >= 2) return true;
  const r = args.recent;
  if (args.out || r == null || args.yearsExp == null || args.yearsExp < 2) return false;
  return r.known >= LOST_ROLE_MIN_KNOWN && r.scored <= LOST_ROLE_MAX_SCORED && r.quiet >= LOST_ROLE_MIN_QUIET;
}

/**
 * A hurt veteran (Out / IR, years_exp 2+) whom Sleeper projects for none of
 * the coming weeks: nothing to return to soon (Deshaun Watson, IR after ACL
 * surgery, Dec 3). Cut after a healthy veteran without a job and before
 * anyone else, but only when the add outvalues him (the caller's gate), so a
 * star out for a few weeks is never the drop.
 */
export function noReturn(args: { out: boolean; yearsExp: number | null | undefined; projected?: ProjectedWeeks | null }): boolean {
  const pj = args.projected;
  return args.out && args.yearsExp != null && args.yearsExp >= 2 && !!pj && pj.of > 0 && pj.weeks === 0;
}

const weekStatsSchema = z.array(
  z.object({
    player_id: z.string().nullable().optional(),
    stats: z.object({ pts_ppr: z.number().nullable().optional(), pts_half_ppr: z.number().nullable().optional(), pts_std: z.number().nullable().optional() }).passthrough().nullable().optional(),
  }).passthrough(),
);

/** One week's raw Sleeper lines (stats or projections), fetched once and scored per league. */
type RawLine = { id: string; stats: Record<string, unknown> };
const cache = new Map<string, Promise<RawLine[]>>();

/** Score a week's raw lines for one league (leagueStatPoints, the league's own scoring_settings). */
function scoreLines(lines: RawLine[], scoring: LeagueScoring | number): WeekPoints {
  const out: WeekPoints = new Map();
  for (const l of lines) {
    const p = leagueStatPoints(l.stats, scoring);
    if (p != null) out.set(l.id, p);
  }
  return out;
}

/**
 * One finished week of Sleeper stats, scored with the league's own scoring
 * (`scoring`: the league's scoring_settings; a bare number is reception
 * points only, the old read). Best effort: a failure logs `[week-stats]` and
 * returns an empty map, which the reader treats as unknown.
 */
export async function fetchWeekPoints(season: string, week: number, scoring: LeagueScoring | number): Promise<WeekPoints> {
  const key = `${season}:${week}`;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const out: RawLine[] = [];
      try {
        const res = await fetch(`https://api.sleeper.com/stats/nfl/${encodeURIComponent(season)}/${week}?season_type=regular`, { headers: { accept: "application/json" }, cache: "no-store" });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const parsed = weekStatsSchema.safeParse(await res.json());
        if (!parsed.success) throw new Error(`schema: ${parsed.error.issues[0]?.message ?? "unknown"}`);
        for (const e of parsed.data) if (e.player_id && e.stats) out.push({ id: e.player_id, stats: e.stats });
      } catch (err) {
        console.error("[week-stats]", season, week, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        cache.delete(key);
      }
      return out;
    })());
  }
  return scoreLines(await cache.get(key)!, scoring);
}

/** Coming weeks read for "will he score": the next two games. */
export const PROJECTED_WEEKS = 2;
/** A projection at or above this is a week he is expected to play. */
export const PROJECTED_PLAYS_PTS = 1;

export interface ProjectedWeeks {
  /** Coming weeks (of PROJECTED_WEEKS) the source answered for anyone. */
  of: number;
  /** Of those, weeks he is projected to play (PROJECTED_PLAYS_PTS+). */
  weeks: number;
  /** Mean projected points over the weeks the source answered (0 when none). */
  perWeek: number;
  /** Projected points for the first coming week (0 when he has no row); null when that week's read failed. */
  next?: number | null;
  /** He has a row in the first coming week's projections (false: Sleeper projects nothing for him, not 0.0). */
  listed?: boolean;
}

/**
 * A reader over Sleeper's projections for the coming weeks (one map per
 * week, fetchWeekProjections). A week whose map is empty (the source was
 * down) is unknown and not counted, so a failed fetch never reads as
 * "projected for nothing".
 */
export function projectedReader(byWeek: readonly WeekPoints[]): (id: string) => ProjectedWeeks | null {
  const weeks = byWeek.filter((w) => w.size > 0);
  if (weeks.length === 0) return () => null;
  return (id) => {
    const pts = weeks.map((w) => w.get(id) ?? 0);
    const next = byWeek[0] && byWeek[0].size > 0 ? (byWeek[0].get(id) ?? 0) : null;
    const listed = !!byWeek[0] && byWeek[0].size > 0 && byWeek[0].has(id);
    return { of: weeks.length, weeks: pts.filter((p) => p >= PROJECTED_PLAYS_PTS).length, perWeek: pts.reduce((s, p) => s + p, 0) / weeks.length, next, listed };
  };
}

/** Fewer entries than this is a broken response, not a week of projections (a real week lists every rostered player). */
export const MIN_PROJECTED_ENTRIES = 200;
/** Projections move with injury news: a cached week is refetched after this long. */
const PROJ_TTL_MS = 3 * 60 * 60 * 1000;
const projCache = new Map<string, { at: number; p: Promise<RawLine[]> }>();

/**
 * Sleeper's projections for one coming week, scored with the league's own
 * scoring (`scoring`: the league's scoring_settings, so the start/sit blend
 * compares a projection and a season rate on one scale; a bare number is
 * reception points only). Best effort: a failure logs `[week-projections]`
 * and returns an empty map (unknown).
 */
export async function fetchWeekProjections(season: string, week: number, scoring: LeagueScoring | number): Promise<WeekPoints> {
  const key = `${season}:${week}`;
  const hit = projCache.get(key);
  if (!hit || Date.now() - hit.at > PROJ_TTL_MS) {
    projCache.set(key, { at: Date.now(), p: (async () => {
      const out: RawLine[] = [];
      try {
        const res = await fetch(`https://api.sleeper.com/projections/nfl/${encodeURIComponent(season)}/${week}?season_type=regular`, { headers: { accept: "application/json" }, cache: "no-store" });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const parsed = weekStatsSchema.safeParse(await res.json());
        if (!parsed.success) throw new Error(`schema: ${parsed.error.issues[0]?.message ?? "unknown"}`);
        for (const e of parsed.data) if (e.player_id && e.stats) out.push({ id: e.player_id, stats: e.stats });
      } catch (err) {
        console.error("[week-projections]", season, week, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        projCache.delete(key);
      }
      return out;
    })() });
  }
  const out = scoreLines(await projCache.get(key)!.p, scoring);
  if (out.size < MIN_PROJECTED_ENTRIES) {
    // A 200 with nothing (or a fragment) in it: a player missing from a
    // partial map would read as "projected for nothing", so the week is
    // unknown and drop calls fall back to recent points. Open an incident.
    console.error("[week-projections:empty]", season, week, out.size);
    projCache.delete(key);
    return new Map() as WeekPoints;
  }
  return out;
}

/** The next PROJECTED_WEEKS weeks after `afterWeek`, fetched in parallel, as a reader. */
export async function loadProjectedReader(args: { season: string; afterWeek: number; rec: number; lastWeek?: number }): Promise<(id: string) => ProjectedWeeks | null> {
  const weeks: number[] = [];
  for (let w = args.afterWeek + 1; w <= args.afterWeek + PROJECTED_WEEKS && w <= (args.lastWeek ?? 18); w++) weeks.push(w);
  return projectedReader(await Promise.all(weeks.map((w) => fetchWeekProjections(args.season, w, args.rec))));
}
