/**
 * Fetches everything the Sunday lineup panel reads for one Sleeper user:
 * leagues, rosters, users, this season's matchups, player meta and the
 * week's kickoffs. A league that fails to load is listed as not read,
 * never silently dropped.
 */

import { getLeagueUsers, getLeaguesForUser, getLosersBracket, getMatchups, getRosters, getUserByUsername, getWinnersBracket } from "@/lib/sleeper";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import { playoffStatus } from "@/lib/sleeper/playoff-status";
import { fetchSeasonMatchups, loadSimPlayers, playoffSettings } from "@/lib/strategy/verdict/load";
import { buildLeagueLineup, type FreeAgentCandidate, type LeagueLineup, type LineupPanel } from "./lineup";
import { resolveDraftState } from "@/lib/sleeper/draft-state";
import { buildLeagueContext } from "@/lib/engine/league-context";
import { loadWaiverPool } from "@/lib/email/trade-desk/waiver-pool";
import { fetchNflSchedule, type WeekSchedule } from "./schedule";

export async function loadLineupPanel(args: {
  username: string;
  season: string;
  week: number;
  now: Date;
  /** Pre-loaded kickoffs (offline renders); fetched from nflverse when absent. */
  schedule?: WeekSchedule | null;
  logTag: string;
  /** Read only this league (the per-league lineup page); the user must be in it. */
  onlyLeagueId?: string;
}): Promise<{ panel: LineupPanel; userNames: string[] } | { error: string }> {
  const su = await getUserByUsername(args.username);
  if (!su) return { error: "Sleeper user not found" };
  const schedule = args.schedule ?? (await fetchNflSchedule(args.season, args.week));
  if (!schedule) return { error: "NFL schedule unavailable" };
  const leagues: LeagueLineup[] = [];
  const skipped: LineupPanel["skipped"] = [];
  const userNames = new Set<string>();
  for (const lg of await getLeaguesForUser(su.user_id, args.season)) {
    if (args.onlyLeagueId && lg.league_id !== args.onlyLeagueId) continue;
    const name = lg.name.trim();
    userNames.add(name);
    try {
      const [rosters, users, matchupsByWeek] = await Promise.all([getRosters(lg.league_id), getLeagueUsers(lg.league_id), fetchSeasonMatchups(lg)]);
      for (const u of users) if (u.display_name) userNames.add(u.display_name);
      // The simulator's one players map (#297): rostered plus every past
      // matchup player, so points allowed counts players since dropped and
      // the swing odds match the email, /home and the league page.
      const players = await loadSimPlayers({
        rosterPlayerIds: rosters.flatMap((r) => (r.players as string[] | undefined) ?? []),
        matchupsByWeek,
      });
      for (const p of players.values()) {
        const n = (p as Record<string, unknown>).full_name;
        if (typeof n === "string" && n) userNames.add(n);
      }
      const ps = playoffSettings(lg);
      // Fantasy playoff weeks: who is still playing comes from the bracket.
      let playoff = null;
      if (args.week >= ps.playoffWeekStart) {
        const mine = rosters.find((r) => isRosterOwnedBy(r, su.user_id));
        const [winners, losers, weekRows] = await Promise.all([getWinnersBracket(lg.league_id), getLosersBracket(lg.league_id), getMatchups(lg.league_id, args.week)]);
        // fetchSeasonMatchups stops at the regular season; this week's lineups live in the playoff week's rows.
        matchupsByWeek[args.week] = weekRows;
        playoff = mine
          ? playoffStatus({
              week: args.week,
              playoffWeekStart: ps.playoffWeekStart,
              roundType: Number((lg.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0),
              rosterId: mine.roster_id,
              winners,
              losers,
            })
          : null;
      }
      // The free agent a hole with no bench fit names: the brief's waiver
      // pool, so the email and the lineup page agree on the pickup. A failed
      // read names no free agent; the move still says "a free agent".
      let freeAgents: FreeAgentCandidate[] | undefined;
      try {
        const draftState = await resolveDraftState(lg.league_id, su.user_id);
        const ctx = await buildLeagueContext({ league: lg, rosters, users, draftState, mySleeperUserId: su.user_id });
        freeAgents = (await loadWaiverPool({ available: ctx.pricedPool.available, valueOf: (id) => ctx.pricedPool.playerValuesById[id] })).pool;
      } catch (err) {
        console.error(`[${args.logTag}:free-agents]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
      const res = buildLeagueLineup({
        freeAgents,
        playoff,
        input: { league: lg, rosters, users, matchupsByWeek },
        sleeperUserId: su.user_id,
        week: args.week,
        schedule,
        players,
        now: args.now,
        ...ps,
      });
      if ("skip" in res) skipped.push({ leagueName: name, reason: res.skip, settled: res.settled });
      else leagues.push(res);
    } catch (err) {
      console.error(`[${args.logTag}:league]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      skipped.push({ leagueName: name, reason: "could not load" });
    }
  }
  return { panel: { week: args.week, leagues, skipped }, userNames: [...userNames] };
}
