/**
 * This season's standing for the posture label (tank / rebuilder / win-now):
 * the ONE input every caller passes to classifyRosterPosture, so /home, the
 * welcome email, the league page banner and Coach label a team the same way.
 *
 * - Regular season: the contend-or-sell verdict's simulated title odds.
 * - Fantasy playoffs: the season simulator declines mid-bracket, so the
 *   bracket is the fact, read through the SAME test as the regular season:
 *   a team alive or on a bye is contending only when its live-bracket title
 *   odds (loadPlayoffOdds, title_odds@v3) are at or above an average team's
 *   1 in N (isContending). The champion always is. The bare bracket state
 *   decides alone only when the bracket sim declines.
 *
 * #615 (2026-12-11): the bracket rule counted every alive team as
 * contending, so 12 Man. (6 seed, about 2% to win the title) flipped from
 * Patient build to Contender in the first playoff brief.
 *
 * Design-qa on #412 (2026-12-05): Coach only read the odds behind a dark
 * flag, and every surface fell back to "Tank" for a 9-3 team once the
 * bracket started.
 */
import type { RosterHorizon } from "@/lib/roster/roster-horizon";
import type { SleeperLeague } from "@/lib/sleeper/schemas";
import type { ContendOrSellVerdict } from "@/lib/strategy/verdict/compose";
import { getRosters } from "@/lib/sleeper/client";
import { playoffStatus, type PlayoffStatus, type PlayoffStatusKind } from "@/lib/sleeper/playoff-status";
import { fetchSeasonMatchups, playoffSettings } from "@/lib/strategy/verdict/load";
import { loadLiveBrackets } from "@/lib/strategy/verdict/live-bracket";
import { loadPlayoffOdds, teamPlayoffOdds, type PlayoffOddsRoster } from "@/lib/strategy/verdict/playoff-odds";
import { isContending } from "@/lib/strategy/verdict/title-race";
import { printedPct } from "@/lib/strategy/verdict/format-odds";
import { lastCompletedWeek } from "@/lib/strategy/verdict/weeks";

export type PostureSeason =
  /** playoff_pct: the verdict's simulated playoff odds, so a team out of the race is never read as mid-pack or better now (#258). */
  | { title_pct: number; teams: number; playoff_pct?: number }
  | {
      bracket: PlayoffStatusKind;
      /** Live-bracket title odds (title_odds@v3); absent when the bracket sim declined. */
      bracket_title_pct?: number;
      teams?: number;
    };

/** Bracket states that are still in the title race. */
export const TITLE_RACE_BRACKET: readonly PlayoffStatusKind[] = ["alive", "bye", "champion"];

/** The odds when the verdict loaded, else the bracket state when known. */
export function postureSeason(args: {
  verdict: ContendOrSellVerdict | null;
  teams: number;
  bracket?: PlayoffStatus | null;
  /** This team's live-bracket title odds (teamPlayoffOdds(...).title_pct), when the bracket sim ran. */
  bracketTitlePct?: number | null;
}): PostureSeason | null {
  if (args.verdict) return { title_pct: args.verdict.odds.title_pct, teams: args.teams, playoff_pct: args.verdict.odds.playoff_pct };
  if (args.bracket && args.bracket.kind !== "unknown") {
    return args.bracketTitlePct != null
      ? { bracket: args.bracket.kind, bracket_title_pct: args.bracketTitlePct, teams: args.teams }
      : { bracket: args.bracket.kind };
  }
  return null;
}

/**
 * Contending now, one rule for both halves of the season (#615): title odds
 * at or above an average team's share. In the bracket the champion always
 * is, an eliminated or consolation team never is, and an alive team is read
 * on its bracket title odds when the sim ran.
 */
export function seasonContending(season: PostureSeason | null): boolean {
  if (!season) return false;
  if ("title_pct" in season) return isContending(season.title_pct, season.teams);
  if (season.bracket === "champion") return true;
  if (!TITLE_RACE_BRACKET.includes(season.bracket)) return false;
  return season.bracket_title_pct != null && season.teams != null ? isContending(season.bracket_title_pct, season.teams) : true;
}

/**
 * This season is decided for the team: "playoff" when its printed playoff odds
 * are under 2%, "title" when it is out of the title bracket, null while it can
 * still win or when nothing is known. The one read behind the posture's
 * `out_of_race` and which season a roster move is for (`rosterHorizon`).
 */
export function outOfRaceRead(season: PostureSeason | null): "playoff" | "title" | null {
  if (!season || seasonContending(season)) return null;
  if ("title_pct" in season) return season.playoff_pct != null && printedPct(season.playoff_pct) < 0.02 ? "playoff" : null;
  return season.bracket === "eliminated" || season.bracket === "consolation" ? "title" : null;
}

/**
 * THE answer to which season a roster move is for (roster-horizon.ts).
 * "next_season" only where players carry over (dynasty, keeper) and this season is
 * decided: out of the playoffs or the title bracket, or the title already won.
 * Unknown race: this season, never a guess.
 */
export function rosterHorizon(args: { kind: string | null | undefined; season: PostureSeason | null | undefined }): RosterHorizon {
  if (args.kind !== "dynasty" && args.kind !== "keeper") return "this_season";
  const s = args.season ?? null;
  if (s && "bracket" in s && s.bracket === "champion") return "next_season";
  return outOfRaceRead(s) ? "next_season" : "this_season";
}

/**
 * Same as postureSeason, fetching the bracket itself when the verdict did
 * not load and the week is a fantasy playoff week. Never throws.
 */
export async function loadPostureSeason(args: {
  league: SleeperLeague;
  rosterId: number;
  teams: number;
  nflWeek: number | null;
  seasonType: string | null;
  verdict: ContendOrSellVerdict | null;
  logTag: string;
  /** Raw Sleeper rosters (records seed the bracket sim); fetched when absent. */
  rosters?: PlayoffOddsRoster[];
}): Promise<PostureSeason | null> {
  if (args.verdict) return postureSeason({ verdict: args.verdict, teams: args.teams });
  const { playoffWeekStart } = playoffSettings(args.league);
  if (args.seasonType !== "regular" || args.nflWeek == null || args.nflWeek < playoffWeekStart) return null;
  try {
    const rosters = args.rosters ?? (await getRosters(args.league.league_id));
    const matchupsByWeek = await fetchSeasonMatchups(args.league, args.nflWeek);
    const { winners, losers } = await loadLiveBrackets({ league: args.league, nflWeek: args.nflWeek, rosters, matchupsByWeek });
    const bracket = playoffStatus({
      week: args.nflWeek,
      playoffWeekStart,
      roundType: Number((args.league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0),
      rosterId: args.rosterId,
      winners,
      losers,
    });
    // Title odds from the live bracket, the same loader the brief prints (#615).
    // A declined sim falls back to the bracket state alone, never a guess.
    let bracketTitlePct: number | null = null;
    if (bracket.kind === "alive" || bracket.kind === "bye") {
      try {
        // The brief's clock: odds start from the first week without final scores.
        const firstUnplayedWeek = lastCompletedWeek({ nflWeek: args.nflWeek, matchupsByWeek }) + 1;
        const po = await loadPlayoffOdds({ league: args.league, rosters, firstUnplayedWeek, matchupsByWeek, winners });
        bracketTitlePct = teamPlayoffOdds(po, { rosterId: args.rosterId, aheadWeek: firstUnplayedWeek })?.title_pct ?? null;
      } catch (err) {
        console.error(`[${args.logTag}:posture-bracket-odds]`, args.league.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
    }
    return postureSeason({ verdict: null, teams: args.teams, bracket, bracketTitlePct });
  } catch (err) {
    console.error(`[${args.logTag}:posture-bracket]`, args.league.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}
