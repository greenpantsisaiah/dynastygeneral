/**
 * Dates and years for the homepage samples (marketing sync, 2026-12-03).
 *
 * The samples once carried a literal "Trade before Thu Dec 3" chip and
 * literal season years, so the page aged into showing a past deadline.
 * Rule: a marketing sample never prints a calendar date; deadlines are
 * relative ("Thursday, 7:15 PM CT"), and every year is computed from
 * the current NFL season here. `evals/marketing-dates.test.ts` fails on a
 * literal date, year, or week number in a public marketing file.
 */

/**
 * The NFL season a date belongs to: September through February is one
 * season (Jan and Feb 2027 still read as the 2026 season). From March,
 * dynasty talk is about the season starting that fall.
 */
export function sampleSeason(now: Date): number {
  const y = now.getUTCFullYear();
  return now.getUTCMonth() < 2 ? y - 1 : y;
}

/** The years a sample talks about, all relative to the current season. */
export function sampleYears(now: Date) {
  const season = sampleSeason(now);
  return {
    /** This season ("a 2026 contender"). */
    season,
    /** The next rookie draft ("his 2027 2nd"). */
    nextDraft: season + 1,
    /** Two seasons out (a rebuilder's title window). */
    plus2: season + 2,
    /** Four rookie drafts out (picks owned "through 2030"). */
    plus4: season + 4,
  };
}
