/**
 * Words on the league scout (/my-league), the landing for the "Scout every
 * team" ad (Isaiah 2026-12-10) and the username-first flow of issue #591.
 *
 * Each public line is a row in docs/team/claims-register.md: C-057 the
 * landing headline + subhead, C-058 the email ask under the scouted league (heading, ask, perk titles;
 * the perk lines quote C-011 and C-055).
 * evals/league-scout.test.tsx fails when a line and its row disagree.
 * Client-safe.
 */
import { notDraftedLine } from "@/lib/sleeper/roster-ownership";

export const SCOUT_HEADLINE = "Your league, scouted.";
export const SCOUT_SUBHEAD =
  "Type your Sleeper username and see how every team in your league is built: each room's rank, each dynasty team's plan, and which opponents are thin where you are strong.";
/** The button goes to the scouted league, so it says so (CTA promise rule). */
export const SCOUT_BUTTON = "Scout my league";

export const SCOUT_EMAIL_HEADING = "Free with your email: every league, every week.";
/** `weekday` is GAME_DAY_WEEKDAY (brief-schedule.ts), the day the lineup email goes out. */
/** C-058's first sentence; the offseason ask leads with it too (design-qa on #931). */
export const SCOUT_EMAIL_OPENS = "Add your email and every league you're in opens.";
export function scoutEmailAsk(weekday: string): string {
  return `${SCOUT_EMAIL_OPENS} During the season you also get two emails: the brief on Tuesday and the game-day email on ${weekday}.`;
}
/**
 * What the two emails bring, each shown with its sample (Isaiah 2026-12-10:
 * show what they get for the email, not only the other leagues). The lines
 * are approved rows quoted verbatim: C-011 (Tuesday week table) and the
 * first sentence of C-055 (game day); the titles are C-058.
 */
export function scoutEmailPerks(weekday: string): { when: string; title: string; line: string }[] {
  return [
    { when: "Tuesday", title: "What happened to each of your teams", line: "Last week's result and your playoff chance in each league, with the change since last Tuesday." },
    { when: weekday, title: "Who to root for and against", line: "Before the games: what each game means for your playoff hopes, revenge games, and who to root for and against across all your leagues." },
  ];
}
/** The signup lands on the /home preview of every league, so the button names that. */
export const SCOUT_EMAIL_BUTTON = "Open all my leagues";

/** The ad landing path (the ad URL carries utm tags; the form forwards them). */
export const SCOUT_PATH = "/my-league";

/** What the result page says when a username does not scout (the problem view). */
export function scoutProblemText(reason: "no_user" | "no_leagues" | "sleeper_down", username: string): string {
  if (reason === "no_user") return `No Sleeper account matches "${username}". Check the spelling.`;
  if (reason === "no_leagues") return `"${username}" has no Sleeper football leagues this season.`;
  return "Sleeper did not answer. Try again in a minute.";
}

/**
 * The sample scouted league under the form (Isaiah 2026-12-15: show what the
 * scout looks like before asking for a username). Every name is made up; the
 * rooms and angles come from the real scout code (sample-scout.tsx). Claims
 * register row C-065. The label names dynasty because the plan chips, plan
 * lines and value rank are dynasty and keeper only, and a redraft league past
 * its deadline gets no trade lines (claims steward on #731).
 */
export const SCOUT_SAMPLE_LABEL = "Sample · made-up dynasty league";
export const SCOUT_SAMPLE_LEAGUE = "Cold Tub Dynasty";
export const SCOUT_SAMPLE_NOTE = "Two of the nine opponents, and how to beat each.";

/**
 * The line a visitor sees the moment they send a username: on the button and
 * on the loading screen of the scouted league (issue #758: a cold scout took
 * 4.3 s to first byte with nothing on screen in Meta's in-app browser).
 * One line, so the tap and the wait read as one step.
 */
export function scoutingLine(username: string): string {
  const name = username.trim();
  return name ? `Scouting ${name}'s leagues` : "Scouting your leagues";
}

/** Under the loading line: what the wait is doing, no promised duration. */
export const SCOUTING_NOTE = "Reading every roster from Sleeper and ranking each room against the league.";

/** A cold scout slower than this logs `[my-league:slow]` (issue #758). */
export const SCOUT_SLOW_MS = 3000;

/** The scout page for a league that has not drafted: no team to scout, and nothing failed (#1059). */
export function undraftedScoutCopy(l: { name: string; teams: number }, leagues: number): { ticker: string; heading: string; line: string } {
  return {
    ticker: `Not drafted · ${l.teams} teams`,
    heading: notDraftedLine([l.name]),
    line: `There is no team to scout until the draft.${leagues > 1 ? " Pick another league above." : ""}`,
  };
}
