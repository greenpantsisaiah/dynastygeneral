/**
 * Words for "Win your offseason" (Isaiah 2026-12-14): the /offseason landing,
 * the "Your offseason" card on the league scout, and the ad set that points
 * at the landing. Dynasty and keeper only: redraft rosters reset.
 *
 * Each public line is a row in docs/team/claims-register.md: C-062 the
 * landing headline + subhead, C-063 the card titles, C-064 the ad lines.
 * evals/offseason-scout.test.tsx fails when a line and its row disagree.
 * Never promise an offseason email: the brief and Game Day crons stop when
 * Sleeper's season_type leaves "regular" (issue #264). Client-safe.
 */

export const OFFSEASON_PATH = "/offseason";

export const OFFSEASON_TICKER = "Dynasty and keeper leagues";
export const OFFSEASON_HEADLINE = "Win your offseason.";
export const OFFSEASON_SUBHEAD =
  "Type your Sleeper username and see who holds the top picks in your next rookie draft by standings (or max points, if your league drafts that way), which of your veterans the age curve hits hardest by August, and which rebuilding teams have a veteran to sell you.";
/** The button opens the scouted league at the offseason card (CTA promise rule). */
export const OFFSEASON_BUTTON = "Scout my offseason";

export const OFFSEASON_HEADING = "Your offseason";
/** "Age watch" (not "Sell before August"): the age drop is a registered hypothesis, so the title names a watch, not an order. Same word the offseason product uses. */
export const OFFSEASON_SELL_TITLE = "Age watch";
export const OFFSEASON_DRAFT_TITLE = "Top of your rookie draft";
/** The projection caveat, every time the slots print (projectedDraftSlots). */
export const OFFSEASON_DRAFT_NOTE = "Projected by current standings, worst record first. Your league sets the real order.";

/** The caveat for the basis the slots were ordered by (#786): a max-points league reads its own rule. */
export function offseasonDraftNote(basis: "record" | "max_points"): string {
  return basis === "max_points"
    ? "Projected by max points so far, lowest first: the order this league used for its last rookie draft."
    : OFFSEASON_DRAFT_NOTE;
}
export const OFFSEASON_BUY_TITLE = "Who is selling";

/** The sample under the landing form is labeled, with a made-up league. */
export const OFFSEASON_SAMPLE_LABEL = "Sample · made-up dynasty league";

/**
 * The ad set (utm_campaign=offseason-1), one ad per angle. Headline and
 * primary text are C-064 verbatim; `content` is the utm_content tag.
 */
export const OFFSEASON_ADS = [
  {
    content: "picks",
    headline: "Who owns the top of your rookie draft?",
    primary:
      "Type your Sleeper username and see where the top 1sts in your next rookie draft project by standings (or max points, if your league drafts that way), and which team holds each one.",
  },
  {
    content: "age",
    headline: "Win your offseason.",
    primary:
      "Which of your veterans does the age curve hit hardest by August? Type your Sleeper username and see, with the teams in your league most short at each one's position.",
  },
  {
    content: "sellers",
    headline: "Who in your league is selling?",
    primary:
      "Type your Sleeper username: see every dynasty team's plan, and which rebuilding teams have a veteran for a room where you are not deep.",
  },
] as const;

export function offseasonAdUrl(content: string, campaign = "offseason-1"): string {
  return `https://www.dynastygeneral.app${OFFSEASON_PATH}?utm_source=meta&utm_medium=paid&utm_campaign=${campaign}&utm_content=${content}`;
}
