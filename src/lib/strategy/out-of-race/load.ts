/**
 * Loading the inputs `outOfRaceStakes` needs from outside a league build:
 * the flag, the stored goal and the draft-order rule. Server-side. Every
 * failure path logs a `[out-of-race:*]` tag and reads as "not set" / unknown,
 * so a bad read never breaks a page and never invents a stake.
 */
import { loadDraftOrderRule, type DraftOrderRuleResult } from "@/lib/players/draft-order-rule";
import type { ReadLeagueGoal } from "@/lib/goals/league-goal";
import type { OutOfRaceStakes } from "./stakes";
import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import { ownedPicksWithOrigin, resolveRookieRounds } from "@/lib/players/future-picks";

/** What a caller (the brief build, the lineup panel, Coach) hands in; absent means the flag is off for that read. */
export interface StakesOptions {
  enabled: boolean;
  /** The reader's stored goal per league id; a league not in the map reads "not_set". */
  goalByLeague?: Record<string, ReadLeagueGoal>;
  /**
   * The stakes the brief build already read per league. The lineup panel attaches these instead of reading its own,
   * so the claim, the plan card and the lineup row print one line (OR38).
   */
  byLeague?: Record<string, OutOfRaceStakes>;
  /** Test seam: the draft-order rule for a league. Defaults to `loadDraftOrderRule`. */
  ruleOf?: (leagueId: string) => Promise<DraftOrderRuleResult | null>;
}

export async function ruleFor(opts: StakesOptions | undefined, leagueId: string): Promise<DraftOrderRuleResult | null> {
  try {
    return await (opts?.ruleOf ? opts.ruleOf(leagueId) : loadDraftOrderRule({ leagueId }));
  } catch (err) {
    console.error("[out-of-race:rule]", leagueId, err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
    return null;
  }
}

export const goalFor = (opts: StakesOptions | undefined, leagueId: string): ReadLeagueGoal => opts?.goalByLeague?.[leagueId] ?? "not_set";

/** The reader's own next 1st (season and whether they still hold it), from the same pick ownership the plan read uses. */
export function ownNextFirst(args: { snap: LeagueSnapshot; myRosterId: number; seasons: string[] }): { season: string; held: boolean } | null {
  const season = [...args.seasons].sort()[0];
  if (!season) return null;
  const owned = ownedPicksWithOrigin({
    rosterId: args.myRosterId,
    rosterIds: args.snap.rosters.map((r) => r.roster_id),
    tradedPicks: args.snap.draft.traded_picks,
    season,
    rounds: resolveRookieRounds(args.snap.draft.rounds),
  });
  return { season, held: owned.some((p) => p.round === 1 && p.original_owner === args.myRosterId) };
}
