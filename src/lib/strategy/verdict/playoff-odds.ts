/**
 * Title odds inside the fantasy playoffs (title_odds@v3, issue #324): the
 * ONE loader every surface reads from playoff_week_start on. Before this the
 * season simulator stopped at the regular season and every surface went
 * dark on title odds in exactly the weeks the remaining teams care most.
 *
 * It reuses the season simulator's inputs (fetchSeasonMatchups,
 * loadSimPlayers, buildSimInputFromSleeper: the same team means, sd and
 * known absences the v2 odds read) and walks the live winners
 * bracket (loadLiveBrackets) with simulateBracket. A failed bracket read, or a bracket that
 * names rosters the league does not have, logs [playoff-sim] (opens an
 * incident) and returns ok: false; it never guesses.
 */

import { getMatchups } from "@/lib/sleeper/client";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import { buildSimInputFromSleeper } from "./from-sleeper";
import { fetchSeasonMatchups, loadSimPlayers, playoffSettings } from "./load";
import { loadLiveBrackets } from "./live-bracket";
import { bracketSeeds, simulateBracket, type BracketSimResult } from "./bracket-sim";

export const PLAYOFF_ODDS_TYPE = "title_odds@v3";
/** The registered type for the next title-path game chance (`game_win_pct`). */
export const PLAYOFF_GAME_TYPE = "matchup_win_odds@v2";

export interface PlayoffOddsRoster {
  roster_id: number;
  players?: string[] | null;
  settings?: { wins?: number; losses?: number; ties?: number; fpts?: number; fpts_decimal?: number } | null;
}

export type PlayoffOdds =
  | (Extract<BracketSimResult, { ok: true }> & {
      prediction_type: typeof PLAYOFF_ODDS_TYPE;
      /** The NFL week the odds start from (the first unplayed week). */
      week: number;
    })
  | { ok: false; reason: string };

export async function loadPlayoffOdds(args: {
  league: SleeperLeague;
  rosters: PlayoffOddsRoster[];
  /** First week without final scores (lastCompletedWeek + 1). */
  firstUnplayedWeek: number;
  /** Roster whose next title-path game to report (BracketGame). */
  track?: number;
  /** Pre-fetched inputs; fetched here when absent. */
  matchupsByWeek?: Record<number, SleeperMatchup[]>;
  playersMap?: Map<string, SleeperPlayer>;
  winners?: SleeperBracketEntry[];
  sims?: number;
}): Promise<PlayoffOdds> {
  const { playoffWeekStart, playoffTeams, medianGame } = playoffSettings(args.league);
  if (args.firstUnplayedWeek < playoffWeekStart) return { ok: false, reason: "the fantasy playoffs have not started" };
  const settings = (args.league.settings ?? {}) as Record<string, unknown>;
  const roundType = Number(settings.playoff_round_type ?? 0);

  // This week's rows carry today's rosters (the known-absence read); the
  // simulator itself reads regular-season weeks only.
  const matchupsByWeek = { ...(args.matchupsByWeek ?? (await fetchSeasonMatchups(args.league, args.firstUnplayedWeek))) };
  if (!matchupsByWeek[args.firstUnplayedWeek]) {
    matchupsByWeek[args.firstUnplayedWeek] = await getMatchups(args.league.league_id, args.firstUnplayedWeek).catch(() => []);
  }

  let winners = args.winners;
  if (!winners) {
    try {
      winners = (await loadLiveBrackets({ league: args.league, nflWeek: args.firstUnplayedWeek, rosters: args.rosters, matchupsByWeek })).winners;
    } catch (err) {
      console.error("[playoff-sim]", args.league.league_id, "winners bracket read failed", err instanceof Error ? `${err.message}\n${err.stack}` : err);
      return { ok: false, reason: "the playoff bracket could not be read from Sleeper" };
    }
  }

  const playersMap =
    args.playersMap ??
    (await loadSimPlayers({ rosterPlayerIds: args.rosters.flatMap((r) => r.players ?? []), matchupsByWeek }));
  const season = buildSimInputFromSleeper({
    rosterIds: args.rosters.map((r) => r.roster_id),
    matchupsByWeek,
    firstUnplayedWeek: args.firstUnplayedWeek,
    playoffWeekStart,
    playoffTeams,
    medianGame,
    players: playersMap,
  });

  const res = simulateBracket(
    {
      season,
      winners,
      firstUnplayedWeek: args.firstUnplayedWeek,
      playoffWeekStart,
      roundType,
      seeds: bracketSeeds(args.rosters),
    },
    { sims: args.sims, track: args.track },
  );
  if (!res.ok) {
    // An unposted bracket is a normal state early in week 1; a malformed one is a fault.
    if (!/not posted/.test(res.reason)) console.error("[playoff-sim]", args.league.league_id, res.reason);
    return res;
  }
  return { ...res, prediction_type: PLAYOFF_ODDS_TYPE, week: args.firstUnplayedWeek };
}

/**
 * One team's read off the bracket sim, as the surfaces print it: its chance
 * to win the title, whether it is still alive, and its chance to win the
 * title-path game it plays in `aheadWeek` (null on a bye or when its next
 * game is a later week). Null when the sim declined or the roster is not in
 * the league's result.
 */
export function teamPlayoffOdds(
  po: PlayoffOdds,
  args: { rosterId: number; aheadWeek: number },
): { title_pct: number; alive: boolean; game_win_pct: number | null } | null {
  if (!po.ok) return null;
  const o = po.odds[args.rosterId];
  if (!o) return null;
  const g = po.game;
  return {
    title_pct: o.title_pct,
    alive: o.alive,
    game_win_pct: o.alive && g && g.roster_id === args.rosterId && g.week === args.aheadWeek && g.opponent_id != null ? g.win_pct : null,
  };
}
