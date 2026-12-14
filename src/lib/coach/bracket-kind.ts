/**
 * Where this user's team stands in the fantasy bracket this week, for the
 * Coach starter prompts (#644). The same playoffStatus read the brief and
 * /home use; no odds here (the prompts name none). Null outside the
 * playoffs or on any failed read (logged, never thrown).
 */
import { getLosersBracket, getRosters, getWinnersBracket } from "@/lib/sleeper/client";
import type { SleeperLeague } from "@/lib/sleeper/schemas";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import { playoffStatus } from "@/lib/sleeper/playoff-status";
import { playoffSettings } from "@/lib/strategy/verdict/load";

export async function loadBracketKind(args: { league: SleeperLeague; sleeperUserId: string | null; nflWeek: number | null }): Promise<string | null> {
  const { playoffWeekStart } = playoffSettings(args.league);
  if (!args.sleeperUserId || args.nflWeek == null || args.nflWeek < playoffWeekStart) return null;
  try {
    const [rosters, winners, losers] = await Promise.all([getRosters(args.league.league_id), getWinnersBracket(args.league.league_id), getLosersBracket(args.league.league_id)]);
    const mine = rosters.find((r) => isRosterOwnedBy(r, args.sleeperUserId));
    if (!mine) return null;
    const roundType = Number((args.league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
    return playoffStatus({ week: args.nflWeek, playoffWeekStart, roundType, rosterId: mine.roster_id, winners, losers }).kind;
  } catch (err) {
    console.error("[coach:bracket-kind]", args.league.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}
