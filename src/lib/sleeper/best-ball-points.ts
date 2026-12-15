/**
 * Best-ball week scores, read the way Sleeper settles them.
 *
 * In a best-ball league Sleeper scores each roster on its best possible
 * lineup, but until it finalizes the week the matchup row's `points` is the
 * sum of whatever lineup happened to be set (often stale or half empty).
 * On Dec 8, 2026 (week 13, the night before the Tuesday brief) one roster
 * read 6.0 points against a best lineup of 49.9, and the brief would have
 * printed "Scored 6.0" and moved playoff odds on it.
 *
 * `bestBallWeekPoints` sets each row's `points` to the larger of Sleeper's
 * number and the best lineup from `players_points` over the league's
 * starting slots. Once Sleeper finalizes, the two agree, so this is a no-op;
 * before, it is the score Sleeper will settle on. Applied once at ingest in
 * `fetchSeasonMatchups`, so the simulator, the brief, /home, Game Day and
 * Coach all read the same week scores.
 */
import type { SleeperMatchup, SleeperPlayer } from "./schemas";
import { bestLineup, eligibleFor, NON_LINEUP } from "@/lib/email/trade-desk/look-back";

type Row = SleeperMatchup & { players_points?: Record<string, number> | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The best lineup a row's players could field, or null when the row has no player points. */
export function bestBallRowPoints(row: SleeperMatchup, slots: string[], players: Map<string, SleeperPlayer>): number | null {
  const pp = (row as Row).players_points;
  if (!pp || slots.length === 0) return null;
  const ids = (row.players && row.players.length > 0 ? row.players : Object.keys(pp)).filter((id) => id && id !== "0");
  if (ids.length === 0) return null;
  const pool = ids.map((id) => ({ id, pts: Number(pp[id] ?? 0) || 0, pos: eligibleFor(players.get(id)) }));
  return round2(bestLineup(slots, pool).total);
}

/** Week rows with best-ball `points` raised to the best lineup. Returns new rows; never mutates. */
export function bestBallWeekPoints(args: {
  rows: SleeperMatchup[];
  rosterPositions: string[] | null | undefined;
  players: Map<string, SleeperPlayer>;
}): SleeperMatchup[] {
  const slots = (args.rosterPositions ?? []).filter((s) => !NON_LINEUP.has(s));
  return args.rows.map((r) => {
    const best = bestBallRowPoints(r, slots, args.players);
    if (best == null) return r;
    const had = r.points ?? 0;
    return best > had + 0.01 ? { ...r, points: best } : r;
  });
}

/** Every player id that appears in a season's matchup rows (for resolving positions once). */
export function matchupPlayerIds(matchupsByWeek: Record<number, SleeperMatchup[]>): string[] {
  const ids = new Set<string>();
  for (const rows of Object.values(matchupsByWeek)) {
    for (const r of rows ?? []) {
      for (const id of r.players ?? []) if (id && id !== "0") ids.add(id);
      for (const id of Object.keys((r as Row).players_points ?? {})) ids.add(id);
    }
  }
  return [...ids];
}
