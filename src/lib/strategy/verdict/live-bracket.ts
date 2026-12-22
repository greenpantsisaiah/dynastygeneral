/**
 * This season's playoff brackets, as every surface reads them (#1029).
 *
 * Sleeper posts a round's winners hours after the scores are final: on Tue
 * Dec 22 2026 week 15 was scored, the week had moved to 16, and every
 * round-1 result and round-2 slot was still blank. Surfaces then read teams
 * that had lost as alive. `loadLiveBrackets` fills what Sleeper has left
 * blank from the final scores; what Sleeper has posted always wins.
 *
 * What it does not fill: a tied game (Sleeper's tie-break is not in the
 * API) and the losers bracket's results (in a toilet bowl the lower score
 * moves on, and the API does not say which kind a league runs;
 * playoffStatus reads those teams as in the consolation bracket).
 */

import { getLosersBracket, getWinnersBracket } from "@/lib/sleeper/client";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup } from "@/lib/sleeper/schemas";
import { fromOf, reseedRound, roundWeek, titlePathMatches } from "@/lib/sleeper/playoff-status";
import { isUndraftedLeague } from "@/lib/sleeper/roster-ownership";
import { bracketSeeds } from "./bracket-sim";
import { fetchPlayoffWeeks, playoffSettings } from "./load";
import { lastCompletedWeek } from "./weeks";

export interface FilledBracket {
  winners: SleeperBracketEntry[];
  /** Match numbers whose result came from the scores, not from Sleeper's bracket. */
  fromScores: number[];
  /** Played matches still with no result: a tie, or no scores to read. */
  open: number[];
}

/** Pure: the winners bracket with every played round settled from its scores and the next round's slots filled. */
export function fillBracketFromScores(args: {
  winners: SleeperBracketEntry[];
  matchupsByWeek: Record<number, SleeperMatchup[] | undefined>;
  /** Latest week with final scores (lastCompletedWeek). */
  resultsWeek: number;
  playoffWeekStart: number;
  roundType?: number;
  /** Playoff seed by roster id (bracketSeeds), for a league that reseeds. */
  seeds?: Record<number, number>;
}): FilledBracket {
  const winners = args.winners.map((e) => ({ ...e }));
  const fromScores: number[] = [];
  const open: number[] = [];
  const roundType = args.roundType ?? 0;
  const rounds = Math.max(0, ...winners.map((e) => e.r ?? 0));
  const byM = new Map(winners.map((e) => [e.m, e]));
  // Read before any slot fills: an open slot is what marks a reseeded round.
  const path = titlePathMatches(winners);
  const linked = new Set(winners.flatMap((e) => (["t1_from", "t2_from"] as const).map((s) => fromOf(e, s)?.w)).filter((m) => m != null));

  const points = (rosterId: number, round: number): number | null => {
    const first = roundWeek(round, args.playoffWeekStart, roundType);
    const last = first + (roundType === 2 || (roundType === 1 && round === rounds) ? 1 : 0);
    if (last > args.resultsWeek) return null;
    let sum = 0;
    for (let w = first; w <= last; w++) {
      const p = args.matchupsByWeek[w]?.find((r) => r.roster_id === rosterId)?.points;
      if (p == null) return null;
      sum += p;
    }
    return Math.round(sum * 100) / 100;
  };
  const played = (round: number) => roundWeek(round, args.playoffWeekStart, roundType) + (roundType === 2 || (roundType === 1 && round === rounds) ? 1 : 0) <= args.resultsWeek;

  for (let r = 1; r <= rounds; r++) {
    const here = winners.filter((e) => e.r === r);
    for (const e of here) for (const t of ["t1", "t2"] as const) {
      if (e[t] != null) continue;
      const f = fromOf(e, `${t}_from`);
      e[t] = (f?.w != null ? byM.get(f.w)?.w : f?.l != null ? byM.get(f.l)?.l : null) ?? null;
    }
    const isOpen = (e: SleeperBracketEntry, t: "t1" | "t2") => e[t] == null && fromOf(e, `${t}_from`) == null;
    const reseeded = here.filter((e) => e.w == null && (isOpen(e, "t1") || isOpen(e, "t2")));
    const feeders = winners.filter((e) => e.r === r - 1 && e.p == null && !linked.has(e.m as number));
    if (r > 1 && reseeded.length && feeders.length && feeders.every((e) => e.w != null && e.l != null)) {
      const seeds = args.seeds;
      const title = reseeded.filter((e) => path.has(e.m as number));
      const rest = reseeded.filter((e) => !path.has(e.m as number));
      const slots = (es: SleeperBracketEntry[]) => es.reduce((n, e) => n + Number(isOpen(e, "t1")) + Number(isOpen(e, "t2")), 0);
      const inPlay = [...title.flatMap((e) => [e.t1, e.t2]), ...feeders.map((e) => e.w)].filter((x): x is number => x != null);
      if (seeds && inPlay.every((id) => seeds[id] != null) && slots(title) === feeders.length) {
        const filled = reseedRound(title, feeders.map((e) => e.w as number), (id) => seeds[id]);
        for (const e of title) Object.assign(e, filled.get(e.m as number));
      }
      // The losers' placement game, when there is exactly one it can be.
      if (rest.length === 1 && slots(rest) === 2 && feeders.length === 2) Object.assign(rest[0], { t1: feeders[0].l, t2: feeders[1].l });
    }
    for (const e of here) {
      if (e.w != null || !played(r)) continue;
      const a = e.t1 != null ? points(e.t1, r) : null;
      const b = e.t2 != null ? points(e.t2, r) : null;
      if (a == null || b == null || a === b) {
        open.push(e.m as number);
        continue;
      }
      [e.w, e.l] = a > b ? [e.t1, e.t2] : [e.t2, e.t1];
      fromScores.push(e.m as number);
    }
  }
  return { winners, fromScores, open };
}

/**
 * The one read of this season's brackets (evals/blank-bracket.test.ts fails
 * on a surface that reads Sleeper's directly). Throws when Sleeper's bracket
 * read fails; the caller logs it. A played round Sleeper has not filled
 * warns; one the scores cannot settle opens an incident.
 */
export async function loadLiveBrackets(args: {
  league: SleeperLeague;
  /** nfl_state week. */
  nflWeek: number;
  rosters: Array<Parameters<typeof bracketSeeds>[0][number] & { players?: string[] | null }>;
  /** fetchSeasonMatchups(league, nflWeek) when the caller has it; the playoff weeks are fetched when absent. */
  matchupsByWeek?: Record<number, SleeperMatchup[]>;
  now?: Date;
}): Promise<{ winners: SleeperBracketEntry[]; losers: SleeperBracketEntry[] }> {
  const { playoffWeekStart } = playoffSettings(args.league);
  const id = args.league.league_id;
  // The bracket Sleeper posts for a league that never drafted has no game in it: every reader sees "not posted".
  if (isUndraftedLeague(args.league, args.rosters)) return { winners: [], losers: [] };
  const [winners, losers, matchupsByWeek] = await Promise.all([
    getWinnersBracket(id),
    getLosersBracket(id),
    args.matchupsByWeek ?? fetchPlayoffWeeks(args.league, args.nflWeek),
  ]);
  const resultsWeek = lastCompletedWeek({ nflWeek: args.nflWeek, matchupsByWeek, now: args.now });
  const roundType = Number((args.league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
  const filled = fillBracketFromScores({ winners, matchupsByWeek, resultsWeek, playoffWeekStart, roundType, seeds: bracketSeeds(args.rosters) });
  if (filled.fromScores.length) console.warn("[bracket:from-scores]", id, `Sleeper has not posted results for match ${filled.fromScores.join(", ")}; read from week ${resultsWeek} scores`);
  if (filled.open.length) console.error("[bracket:unsettled]", id, `match ${filled.open.join(", ")} is played with no result from Sleeper or the scores`);
  return { winners: filled.winners, losers };
}
