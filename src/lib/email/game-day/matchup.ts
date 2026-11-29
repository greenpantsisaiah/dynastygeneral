/**
 * Matchup read for the Sunday game-day email (Isaiah, 2026-11-28: "nothing I
 * can do about it"; the Charbonnet-vs-49ers case). Facts only: how many
 * fantasy points each NFL defense has allowed per game to each position this
 * season, in THIS league's scoring, from the league's own Sleeper scores.
 *
 * Every rostered player's weekly points (players_points, starters and bench)
 * is credited to the defense his team played that week (nflverse schedule).
 * Free agents are not in Sleeper's matchup rows, so the totals undercount;
 * the undercount is similar for every defense, so ranks are the read, and
 * copy cites the rank plus the per-game number "from players rostered in
 * this league".
 */

import type { SleeperMatchup, SleeperPlayer } from "@/lib/sleeper";
import { playerPosition } from "@/lib/strategy/archetypes/schema";

export const MATCHUP_POSITIONS = ["QB", "RB", "WR", "TE"] as const;
export type MatchupPos = (typeof MATCHUP_POSITIONS)[number];

/** A defense in the bottom this-many against a position is a tough matchup. */
export const TOUGH_RANK = 3;
/** A bench alternative's defense must sit at least this far from the stingiest. */
export const SOFT_RANK = 11;
/** Fewer than this many games played and a defense is not ranked. */
export const MIN_DEF_GAMES = 4;

export interface DefenseRead {
  team: string;
  /** Points allowed per game to the position (rostered players, league scoring). */
  perGame: number;
  games: number;
  /** 1 = fewest points allowed (toughest). */
  toughRank: number;
  /** Teams ranked at this position. */
  of: number;
}

export type DefenseTable = Map<MatchupPos, Map<string, DefenseRead>>;

export function buildDefenseTable(args: {
  matchupsByWeek: Record<number, SleeperMatchup[]>;
  players: Map<string, SleeperPlayer>;
  opponentsByWeek: Map<number, Map<string, string>> | undefined;
  week: number;
}): DefenseTable {
  const table: DefenseTable = new Map();
  if (!args.opponentsByWeek) return table;
  const sums = new Map<string, number>();
  const games = new Map<string, Set<number>>();
  for (const [wkStr, rows] of Object.entries(args.matchupsByWeek)) {
    const wk = Number(wkStr);
    if (!(wk < args.week)) continue;
    const opp = args.opponentsByWeek.get(wk);
    if (!opp) continue;
    for (const [, d] of opp) {
      const g = games.get(d) ?? new Set<number>();
      g.add(wk);
      games.set(d, g);
    }
    const seen = new Set<string>();
    for (const r of rows) {
      const pts = (r as Record<string, unknown>).players_points as Record<string, unknown> | undefined;
      if (!pts) continue;
      for (const [id, v] of Object.entries(pts)) {
        if (seen.has(id) || typeof v !== "number" || !Number.isFinite(v)) continue;
        seen.add(id);
        const p = args.players.get(id);
        const team = (p as Record<string, unknown> | undefined)?.team;
        const pos = p ? playerPosition(p) : null;
        if (typeof team !== "string" || !pos || !(MATCHUP_POSITIONS as readonly string[]).includes(pos)) continue;
        const def = opp.get(team);
        if (!def) continue;
        const k = `${pos}|${def}`;
        sums.set(k, (sums.get(k) ?? 0) + v);
      }
    }
  }
  for (const pos of MATCHUP_POSITIONS) {
    const reads: DefenseRead[] = [];
    for (const [team, g] of games) {
      if (g.size < MIN_DEF_GAMES) continue;
      reads.push({ team, perGame: (sums.get(`${pos}|${team}`) ?? 0) / g.size, games: g.size, toughRank: 0, of: 0 });
    }
    reads.sort((a, b) => a.perGame - b.perGame || a.team.localeCompare(b.team));
    const m = new Map<string, DefenseRead>();
    reads.forEach((r, i) => m.set(r.team, { ...r, toughRank: i + 1, of: reads.length }));
    table.set(pos, m);
  }
  return table;
}

export function defenseFor(table: DefenseTable, pos: string | null, opponent: string | null | undefined): DefenseRead | null {
  if (!pos || !opponent || !(MATCHUP_POSITIONS as readonly string[]).includes(pos)) return null;
  return table.get(pos as MatchupPos)?.get(opponent) ?? null;
}

/** "the fewest", "the 2nd-fewest", "the 6th-most". */
export function rankPhrase(d: DefenseRead): string {
  const fromTop = d.of - d.toughRank + 1;
  const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
  if (d.toughRank <= d.of / 2) return d.toughRank === 1 ? "the fewest" : `the ${ord(d.toughRank)}-fewest`;
  return fromTop === 1 ? "the most" : `the ${ord(fromTop)}-most`;
}
