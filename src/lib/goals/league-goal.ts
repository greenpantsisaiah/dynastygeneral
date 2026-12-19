/**
 * League goal: what the user wants from the rest of the season in one league
 * once their team is out of the title race (issue #833, slice 2).
 *
 * Pure and client-safe (no Supabase import). The server read and write live
 * in `league-goal-store.ts`. The out-of-race stakes canonical (slice 3)
 * imports `ReadLeagueGoal` and `readLeagueGoal` from here.
 *
 * Four fixed choices, never free text. Unanswered is "not_set" (no row);
 * the product never picks a default for the user.
 */

export const LEAGUE_GOALS = ["finish_high", "doesnt_matter", "avoid_last", "finish_last"] as const;
export type LeagueGoal = (typeof LEAGUE_GOALS)[number];

/** What a read returns: one of the four choices, or "not_set" when there is no row. */
export type ReadLeagueGoal = LeagueGoal | "not_set";

/** The words a reader sees, in the order the control prints them. */
export const LEAGUE_GOAL_LABEL: Record<LeagueGoal, string> = {
  finish_high: "Finish as high as I can",
  doesnt_matter: "It does not matter to me",
  avoid_last: "Do not finish last",
  finish_last: "Finish last",
};

export function isLeagueGoal(v: unknown): v is LeagueGoal {
  return typeof v === "string" && (LEAGUE_GOALS as readonly string[]).includes(v);
}

/**
 * Read one stored value. A value outside the four choices (a bad row, a
 * future choice an older deploy does not know) reads as "not_set" and logs,
 * so one bad row never breaks the page and never reads as a choice.
 */
export function readLeagueGoal(raw: unknown): ReadLeagueGoal {
  if (raw == null) return "not_set";
  if (isLeagueGoal(raw)) return raw;
  console.error("[league-goal:bad-value]", typeof raw === "string" ? raw.slice(0, 40) : typeof raw);
  return "not_set";
}

/**
 * Whether the league page shows the goal control. Signed in, viewing your
 * own roster, and the team is out of the title race (the plan card's
 * `outOfRace`, `posture.out_of_race`: the caller passes the existing signal,
 * this never computes one).
 */
export function goalControlShown(args: { signedIn: boolean; viewingOwnRoster: boolean; outOfRace: boolean }): boolean {
  return args.signedIn && args.viewingOwnRoster && args.outOfRace;
}

export const GOAL_QUESTION = "What do you want from the rest of this season?";
