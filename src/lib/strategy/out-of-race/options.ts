/**
 * The one place a server page turns "who is reading" into out-of-race stakes
 * options: the `league_goal_control` flag for that user and their stored goals.
 * Flag off, or signed out: undefined, so every consumer behaves as before.
 */
import { flagOn } from "@/lib/flags/server";
import { loadLeagueGoals } from "@/lib/goals/league-goal-store";
import type { StakesOptions } from "./load";

export async function stakesOptionsFor(userId: string | null | undefined): Promise<StakesOptions | undefined> {
  if (!userId || !flagOn("league_goal_control", userId)) return undefined;
  return { enabled: true, goalByLeague: await loadLeagueGoals({ userId }) };
}
