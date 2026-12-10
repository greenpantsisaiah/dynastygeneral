/**
 * Words on the league scout (/my-league), the landing for the "Scout every
 * team" ad (Isaiah 2026-12-10) and the username-first flow of issue #591.
 *
 * Each public line is a row in docs/team/claims-register.md: C-057 the
 * landing headline + subhead, C-058 the email ask under the scouted league.
 * evals/league-scout.test.tsx fails when a line and its row disagree.
 * Client-safe.
 */

export const SCOUT_HEADLINE = "Your league, scouted.";
export const SCOUT_SUBHEAD =
  "Type your Sleeper username and see how every team in your league is built: each room's rank, each dynasty team's plan, and where each opponent is thin where you are strong.";
/** The button goes to the scouted league, so it says so (CTA promise rule). */
export const SCOUT_BUTTON = "Scout my league";

export const SCOUT_EMAIL_HEADING = "Want all your leagues?";
/** `weekday` is GAME_DAY_WEEKDAY (brief-schedule.ts), the day the lineup email goes out. */
export function scoutEmailAsk(weekday: string): string {
  return `Add your email to open every league you're in, no password. Your lineup email comes ${weekday}, and the brief comes Tuesday during the season.`;
}
/** The signup lands on the /home preview of every league, so the button names that. */
export const SCOUT_EMAIL_BUTTON = "Open all my leagues";

/** The ad landing path (the ad URL carries utm tags; the form forwards them). */
export const SCOUT_PATH = "/my-league";
