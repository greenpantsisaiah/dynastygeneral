/**
 * Fetches everything the Sunday lineup panel reads for one Sleeper user:
 * leagues, rosters, users, this season's matchups, player meta and the
 * week's kickoffs. A league that fails to load is listed as not read,
 * never silently dropped.
 */

import { getLeagueUsers, getLeaguesForUser, getLosersBracket, getMatchups, getRosters, getUserByUsername, getWinnersBracket } from "@/lib/sleeper";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import { playoffStatus } from "@/lib/sleeper/playoff-status";
import { resolvePlayers } from "@/lib/players/cache";
import { fetchSeasonMatchups, playoffSettings } from "@/lib/strategy/verdict/load";
import { buildLeagueLineup, type LeagueLineup, type LineupPanel } from "./lineup";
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
      const ids = new Set<string>();
      for (const r of rosters) for (const id of (r.players as string[] | undefined) ?? []) ids.add(id);
      // Past weeks' players too, so points allowed counts players since dropped.
      for (const rows of Object.values(matchupsByWeek)) for (const r of rows) for (const id of r.players ?? []) ids.add(id);
      const players = await resolvePlayers([...ids]);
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
      const res = buildLeagueLineup({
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
