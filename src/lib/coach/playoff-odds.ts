/**
 * Coach's live-bracket odds (issue #324, the Coach slice). From
 * playoff_week_start the contend-or-sell verdict stands down, so Coach had no
 * title or game chance in exactly the weeks the brief, Game Day and /home
 * print one. This mirrors the same loader those surfaces read
 * (loadPlayoffOdds, title_odds@v3 and matchup_win_odds@v2) on the same clock
 * (first week without final scores, lastCompletedWeek + 1), and hands Coach
 * the PRINTED numbers (formatOdds, playoffOddsSentence, titleField), so chat
 * can only quote what the other surfaces print.
 *
 * Null outside the fantasy playoffs, when the user has no roster, or when the
 * sim declines (an unposted or unreadable bracket): Coach then states no
 * odds. A failed read logs [coach:playoff-odds] (opens an incident) and never
 * throws.
 */
import { getMatchups } from "@/lib/sleeper/client";
import type { SleeperLeague, SleeperMatchup } from "@/lib/sleeper/schemas";
import { formatOdds, playoffOddsSentence } from "@/lib/strategy/verdict/format-odds";
import { playoffSettings } from "@/lib/strategy/verdict/load";
import { lastCompletedWeek } from "@/lib/strategy/verdict/weeks";
import { titleRankWords } from "@/lib/strategy/verdict/title-race";
import { titleField } from "@/lib/strategy/posture/season-plan";
import {
  loadPlayoffOdds,
  teamPlayoffOdds,
  PLAYOFF_GAME_TYPE,
  PLAYOFF_ODDS_TYPE,
  type PlayoffOdds,
  type PlayoffOddsRoster,
} from "@/lib/strategy/verdict/playoff-odds";
import { managerLabel, type LabelRoster } from "./league-identity";

export interface CoachPlayoffOdds {
  /** Registered prediction types these numbers come from. */
  prediction_types: [typeof PLAYOFF_ODDS_TYPE, typeof PLAYOFF_GAME_TYPE];
  /** The NFL week the odds start from (the first week without final scores). */
  week: number;
  me: {
    alive: boolean;
    /** Printed title chance ("25%", "under 2%"); null once out of the title race. */
    title_odds: string | null;
    /** Printed chance to win this week's title-path game; null on a bye, a later game, or out of the race. */
    game_odds: string | null;
    /** The exact sentence the brief and Game Day print ("60% to win this game, 25% to win the title."). */
    sentence: string | null;
    /** Rank among teams still in the title race, on the printed odds ("tied for the best chance"). */
    title_rank: string | null;
    /** Teams still in the title race, the user included. */
    teams_in_race: number | null;
  };
  /** Every other team still in the title race, best printed odds first. */
  alive_teams: Array<{ team: string; title_odds: string }>;
}

/** Pure projection of one bracket sim onto Coach's payload. Null when the sim declined or the roster is not in it. */
export function coachPlayoffOddsFrom(
  po: PlayoffOdds,
  args: { myRosterId: number; rosters: Array<LabelRoster & { roster_id: number }> },
): CoachPlayoffOdds | null {
  if (!po.ok) return null;
  const mine = teamPlayoffOdds(po, { rosterId: args.myRosterId, aheadWeek: po.week });
  if (!mine) return null;
  const others = args.rosters
    .filter((r) => r.roster_id !== args.myRosterId && po.odds[r.roster_id])
    .map((r) => ({ label: managerLabel(r), title_pct: po.odds[r.roster_id].title_pct, alive: po.odds[r.roster_id].alive }));
  const field = mine.alive ? titleField({ myTitlePct: mine.title_pct, others }) : null;
  return {
    prediction_types: [PLAYOFF_ODDS_TYPE, PLAYOFF_GAME_TYPE],
    week: po.week,
    me: {
      alive: mine.alive,
      title_odds: mine.alive ? formatOdds(mine.title_pct) : null,
      game_odds: mine.game_win_pct != null ? formatOdds(mine.game_win_pct) : null,
      sentence: playoffOddsSentence(mine),
      title_rank: field ? titleRankWords(field.standing) : null,
      teams_in_race: field ? field.teams : null,
    },
    alive_teams: others
      .filter((o) => o.alive)
      .sort((a, b) => b.title_pct - a.title_pct)
      .map((o) => ({ team: o.label, title_odds: formatOdds(o.title_pct) })),
  };
}

/** Loads the live-bracket odds for Coach on the brief's clock. Never throws. */
export async function loadCoachPlayoffOdds(args: {
  league: SleeperLeague;
  /** Raw Sleeper rosters (records seed the bracket). */
  rosters: PlayoffOddsRoster[];
  /** Snapshot rosters, for the manager labels every surface prints. */
  labelRosters: Array<LabelRoster & { roster_id: number }>;
  myRosterId: number;
  nflWeek: number | null;
  seasonType: string | null;
  /** This season's matchups when already fetched (fetchSeasonMatchups). */
  matchupsByWeek?: Record<number, SleeperMatchup[]> | null;
  now?: Date;
}): Promise<CoachPlayoffOdds | null> {
  const { playoffWeekStart } = playoffSettings(args.league);
  if (args.seasonType !== "regular" || args.nflWeek == null || args.nflWeek < playoffWeekStart) return null;
  try {
    // The brief's clock: odds start from the first week without final scores.
    const nowRows = args.matchupsByWeek?.[args.nflWeek] ?? (await getMatchups(args.league.league_id, args.nflWeek));
    const firstUnplayedWeek = lastCompletedWeek({ nflWeek: args.nflWeek, matchupsByWeek: { [args.nflWeek]: nowRows }, now: args.now }) + 1;
    if (firstUnplayedWeek < playoffWeekStart) return null;
    const po = await loadPlayoffOdds({
      league: args.league,
      rosters: args.rosters,
      firstUnplayedWeek,
      track: args.myRosterId,
      ...(args.matchupsByWeek ? { matchupsByWeek: args.matchupsByWeek } : {}),
    });
    return coachPlayoffOddsFrom(po, { myRosterId: args.myRosterId, rosters: args.labelRosters });
  } catch (err) {
    console.error("[coach:playoff-odds]", args.league.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

/** Coach's rule for `playoff_odds` (#324), interpolated into COACH_CONTRACT. */
export const PLAYOFF_ODDS_PROMPT = `In the fantasy playoffs \`playoff_odds\` carries the live-bracket odds the
brief, Game Day and /home print: \`me.sentence\` (say it as written),
\`me.title_odds\`, \`me.game_odds\` (this week's bracket game; null on a
bye), \`me.title_rank\` among \`me.teams_in_race\` teams still alive, and
\`alive_teams\` (each team's \`title_odds\`). Quote these strings exactly;
never compute, round or estimate a playoff chance yourself. They are
simulations, so say "the simulation gives you", not "you will". When
\`playoff_odds\` is null, state no title or game chance as a number. When
\`me.alive\` is false, the user is out of the title race.
`;

