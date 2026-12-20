/**
 * When Game Day runs, and how it stands down (issue #264, slice 2).
 *
 * Game Day is a regular-season email: the weekly brief carries the
 * offseason (#660). Three places have to agree on that, or the offseason
 * fills the incident log while nothing is wrong:
 *
 * 1. The cron exits before its send gate outside the regular season
 *    (`gameDayRuns`), with `GAME_DAY_OFF_SEASON_NOTE` as its result.
 * 2. The pre-send check the hourly incident watch reads
 *    (/api/ops/email-approvals) expects no Game Day preview while Game Day
 *    stands down. Before this, every Saturday from the NFL playoffs to
 *    September opened "the preview notice never went out" for an email
 *    that was never due.
 * 3. The Send now page reads the same note and says why nothing was sent.

 */

/** The cron's result note when Game Day stands down for the season. */
export const GAME_DAY_OFF_SEASON_NOTE = "regular_season_only";

/** True while Game Day sends: the NFL regular season, with a week number. */
export function gameDayRuns(nfl: { season_type?: string | null; week?: number | null } | null | undefined): boolean {
  return !!nfl && nfl.season_type === "regular" && !!nfl.week;
}

/** What the Send now page says when the cron stood down for the season. */
export const GAME_DAY_OFF_SEASON_LINE =
  "Game Day is a regular-season email, so it is off until week 1. The Tuesday brief carries the offseason.";
