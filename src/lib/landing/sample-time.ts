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

/**
 * The next rookie draft that has not happened yet. Dynasty rookie drafts
 * run after the NFL draft (late April) and mostly wrap by the end of May,
 * so through May the next one is this calendar year's; from June it is
 * next year's. Not `season + 1`: from March to May the season has already
 * rolled forward while that spring's rookie draft is still ahead, and
 * `season + 1` skipped it (coordinator review of #355).
 */
export function nextRookieDraft(now: Date): number {
  const y = now.getUTCFullYear();
  return now.getUTCMonth() < 5 ? y : y + 1;
}

/** The years a sample talks about, all relative to the current season. */
export function sampleYears(now: Date) {
  const season = sampleSeason(now);
  return {
    /** This season ("a 2026 contender"). */
    season,
    /** The next rookie draft not yet held ("his 2027 2nd"). */
    nextDraft: nextRookieDraft(now),
    /** Two seasons out (a rebuilder's title window). */
    plus2: season + 2,
    /**
     * The fourth rookie draft from now ("4 future firsts through 2030"):
     * four drafts counted from the next one not yet held, so it moves with
     * nextDraft, not with the season (season + 4 counted five in spring).
     */
    fourthDraft: nextRookieDraft(now) + 3,
  };
}
