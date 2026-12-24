/**
 * The posture rule, on ranks alone: the single decision tree behind every
 * plan (detect.ts applies it to a snapshot; plan.ts asks it "what would a
 * better rank read?"). Leaf module: imports types only.
 */

import type { ChampionHistory, PostureCategory } from "./types";

export function classifyTier(
  rank: number | null,
  total: number,
): "top_3" | "top_half" | "bottom_half" | "bottom_3" | "unknown" {
  if (rank == null || total <= 0) return "unknown";
  if (rank <= 3) return "top_3";
  if (rank <= Math.ceil(total / 2)) return "top_half";
  if (rank > total - 3) return "bottom_3";
  return "bottom_half";
}

/** Did this team win the league in either of the last 2 completed seasons? (The teardown input.) */
export function hasRecentTitle(championHistory: ChampionHistory | null | undefined, season: string): boolean {
  const currentYear = parseInt(season, 10);
  return (
    championHistory?.seasons.some((s) => {
      if (!s.was_me) return false;
      const yr = parseInt(s.season, 10);
      if (!Number.isFinite(yr)) return false;
      return Number.isFinite(currentYear) && currentYear - yr <= 2 && yr < currentYear;
    }) ?? false
  );
}

/**
 * How many teams the "bottom third" holds in an n-team league: the ranks above 2n/3 (10 teams: 7th to 10th, 4 teams;
 * 12 teams: 9th to 12th, 4 teams). The one cut the Tank rule and its printed definition both read (#816).
 */
export function bottomThirdCount(totalTeams: number): number {
  return totalTeams - Math.floor((2 * totalTeams) / 3);
}

/**
 * A team's place among `totals`, ties included: the first and last rank its total shares (1 = highest).
 * THE pick rank (#1131): sorting and taking the position gave teams with equal picks different ranks, in the
 * order Sleeper lists rosters. Totals are sums of decimals, so equal means within a millionth.
 */
export function sharedRank(totals: readonly number[], mine: number): { first: number; last: number } {
  const EPS = 1e-6;
  const above = totals.filter((t) => t > mine + EPS).length;
  const level = totals.filter((t) => Math.abs(t - mine) <= EPS).length;
  return { first: above + 1, last: above + Math.max(1, level) };
}

/** Which half of the league a (possibly shared) pick rank sits in; "level" when the tie spans the line. */
export function pickHalf(first: number | null, last: number | null | undefined, totalTeams: number): "top" | "bottom" | "level" | "unknown" {
  if (first == null || totalTeams <= 0) return "unknown";
  const cut = Math.ceil(totalTeams / 2);
  if ((last ?? first) <= cut) return "top";
  return first > cut ? "bottom" : "level";
}

export interface PostureFromRanks {
  category: PostureCategory;
  confidence: number;
  /** Why the category, not the ranks themselves (the headline states the ranks). */
  signal: string;
  /** The team is level in picks with others and the order inside that tie would change the plan, so roster value alone set it (#1131). */
  picksLevel?: true;
}

/**
 * The rule with a shared pick rank (#1131). `futureRankLast` is the last rank of the tie (absent or equal to
 * `futureRank` when nobody is level). When every rank in the tie reads the same plan, that plan stands. When
 * they differ, picks do not decide: top 3 in roster value reads Contender (no surplus of picks to spend), the
 * rest reads Middle. Only a top-3 or bottom-half team can get here; the top half outside the top 3 is Middle
 * on any pick rank.
 */
export function postureFromRanks(args: RankArgs & { futureRankLast?: number | null }): PostureFromRanks {
  const { futureRank, valueRank, totalTeams } = args;
  const last = args.futureRankLast ?? futureRank;
  const read = postureAtRank(args);
  if (futureRank == null || last == null || last <= futureRank) return read;
  for (let r = futureRank + 1; r <= last; r++) {
    if (postureAtRank({ ...args, futureRank: r }).category === read.category) continue;
    return classifyTier(valueRank, totalTeams) === "top_3"
      ? { category: "contender", confidence: 0.7, signal: "Top 3 in roster value, with future picks level with other teams: built to win now, with no extra picks to spend.", picksLevel: true }
      : { category: "balanced", confidence: 0.5, signal: "Bottom half in roster value, with future picks level with other teams: the picks do not set a direction.", picksLevel: true };
  }
  return read;
}

interface RankArgs {
  valueRank: number | null;
  futureRank: number | null;
  totalTeams: number;
  recentChampion?: boolean;
  lastTitleSeason?: string | null;
}

/**
 * THE posture decision tree, on ranks alone. Pure, so the plan card can ask
 * "what would a better rank read?" (plan.ts distanceToNextPlan) against the
 * very rule the classifier applies. Thresholds: top 3 = rank <= 3; top half =
 * rank <= ceil(n/2); bottom 3 = rank > n - 3; bottom third = rank > 2n/3.
 */
function postureAtRank(args: RankArgs): PostureFromRanks {
  const { valueRank: myCurrentValueRank, futureRank: myFutureRank, totalTeams, recentChampion } = args;
  const currentTier = classifyTier(myCurrentValueRank, totalTeams);
  const futureTier = classifyTier(myFutureRank, totalTeams);
  // Signals explain WHY the category, not the ranks themselves: the
  // headline already states both ranks (design-qa #227: the bullet
  // repeated the headline word for word).
  const bottomThird = (r: number | null) => r != null && r > totalTeams - bottomThirdCount(totalTeams);
  if (currentTier === "top_3" && (futureTier === "top_3" || futureTier === "top_half")) {
    return { category: "contender", confidence: 0.85, signal: "Top 3 in roster value with future picks in the top half: built to win now without spending the future." };
  }
  if (currentTier === "top_3" && (futureTier === "bottom_half" || futureTier === "bottom_3")) {
    return { category: "win_now", confidence: 0.8, signal: "Top 3 in roster value, but future picks sit in the bottom half: the title push is this season." };
  }
  if (currentTier === "top_half" && futureTier !== "bottom_3") {
    return { category: "balanced", confidence: 0.6, signal: "Top half in roster value, outside the top 3: not yet a favorite, not a rebuild." };
  }
  if ((currentTier === "bottom_half" || currentTier === "bottom_3") && (futureTier === "top_3" || futureTier === "top_half") && recentChampion) {
    return {
      category: "teardown",
      confidence: 0.9,
      signal: args.lastTitleSeason
        ? `Won the league in ${args.lastTitleSeason} and now holds top-half future picks: a deliberate sell-off.`
        : "Recent title and top-half future picks: a deliberate sell-off.",
    };
  }
  if ((currentTier === "bottom_half" || currentTier === "bottom_3") && (futureTier === "top_3" || futureTier === "top_half")) {
    return { category: "rebuilder", confidence: 0.8, signal: "Bottom half in roster value with top-half future picks: the picks are the plan." };
  }
  if ((currentTier === "bottom_3" && (futureTier === "bottom_half" || futureTier === "bottom_3")) || (bottomThird(myCurrentValueRank) && bottomThird(myFutureRank))) {
    // Bottom third on both axes reads as no window, not "balanced"
    // (design-qa #227: Europa, 7th of 10 and 9th in picks, wore BALANCED
    // over a lens that said "contend now").
    // The signal names the clause that fired, in ranks, so it never contradicts the ranks beside it (#816).
    const k = bottomThirdCount(totalTeams);
    const both = bottomThird(myCurrentValueRank) && bottomThird(myFutureRank);
    return {
      category: "tank",
      confidence: currentTier === "bottom_3" ? 0.75 : 0.6,
      signal: both
        ? `Roster value and future picks both sit in the bottom ${k} of ${totalTeams}: no title window in view yet.`
        : "Bottom 3 in roster value with future picks in the bottom half: no title window in view yet.",
    };
  }
  return {
    category: "balanced",
    confidence: 0.5,
    signal:
      currentTier === "top_half"
        ? "Top half in roster value but bottom 3 in future picks: competitive now, thin later."
        : "Bottom half in roster value without top-half future picks: neither a contender nor a stocked rebuild.",
  };
}

