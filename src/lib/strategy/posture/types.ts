/**
 * Roster Posture types. The synthesized read of where a roster sits
 * in the multi-year arc: contender, win-now, balanced, rebuilder,
 * teardown, or tank. Each posture maps to a different version of the
 * product (different hub framing, different Coach defaults, different
 * trade guardrails).
 *
 * Per founder direction 2026-05-16: dynasty is multi-year; the engine
 * needs to read where a roster sits on that arc and adapt guidance.
 * Phase 1 surfaces the posture + future capital; Phases 2-4 thread it
 * through Coach, Decision card, and trade endpoints.
 */

export type PostureCategory =
  | "contender"
  | "win_now"
  | "balanced"
  | "rebuilder"
  | "teardown"
  | "tank";

export type RecommendedLens =
  | "defend_window"
  | "complete_contender"
  | "balance_both"
  | "patient_build"
  | "preserve_capital"
  | "collect_picks";

export type FutureCapitalSummary = {
  /**
   * Per-future-season counts by round. Rounds 1-3 individually; R4+
   * grouped (rookie drafts rarely run past round 4).
   */
  by_season: Record<
    string,
    { round_1: number; round_2: number; round_3: number; round_4_plus: number }
  >;
  /**
   * Future-discounted total value across all owned future picks,
   * using the canonical valueForFuturePick scale + class-strength +
   * format multipliers.
   */
  total_value: number;
  /**
   * The user's league rank for total future capital. 1 = the most
   * future-pick capital in the league. Null when we can't compute it
   * (e.g., other rosters' picks not enumerable). When teams are level this
   * is the first rank of the tie: print it through pickRankWords (plan.ts).
   */
  league_rank: number | null;
  /** Last rank of the tie, and the rank in words ("level with all 12", "tied 3rd to 8th"). Only set when teams are level (#1131). */
  league_rank_last?: number;
  league_rank_words?: string;
  /** Total rosters compared (denominator for league_rank). */
  rank_total: number;
  /**
   * Count of future R1s owned, summed across all future seasons in the
   * 5-year horizon. The headline number on the posture banner.
   */
  total_first_rounders: number;
};

export type ContenderWindow = {
  /**
   * Earliest year the model thinks this roster could realistically
   * contend. Null when no window is in view (deep tank).
   */
  earliest_year: number | null;
  /**
   * Year the model thinks the contender ceiling is highest. Used as
   * the "your war is in YEAR" headline.
   */
  peak_year: number | null;
  /** Plain-English explanation of why this year. */
  why: string;
};

export type RosterPosture = {
  category: PostureCategory;
  /** 0..1 confidence the classifier has in this category. */
  confidence: number;
  contender_window: ContenderWindow;
  future_capital: FutureCapitalSummary;
  /**
   * Plain-English signals the classifier used. Surfaced under the
   * posture chip so the user can see WHY the engine read them this way.
   */
  signals: string[];
  /**
   * The product-mode lens the rest of the hub should adapt to. Drives
   * section ordering, Coach defaults, and trade guardrails downstream.
   */
  recommended_lens: RecommendedLens;
  /**
   * Set when this season's title odds moved the plan off its ranks read
   * (a title-race team that ranks as a build, or an out-of-race Middle with top-half picks, #258): the clause that says why,
   * e.g. "25% to win the league, against an average team's 8%". Surfaces
   * print it in place of the ranks definition, which the flipped plan's
   * ranks contradict (#615). Null when the plan is the ranks read.
   */
  season_reason: string | null;
  /** The team is level in picks with others and roster value alone set the plan (postureFromRanks, #1131). Never set beside season_reason. */
  picks_level?: true;
  /** True when season_reason is a decided season (out of the race), not a title race (#258): surfaces print the plan name then "this season is decided ...", never "this season: out of". */
  season_decided?: boolean;
  /**
   * In-season, this team is out of the race (printed playoff odds under 2%, or
   * out of the title bracket): the season is decided, so the plan's job is
   * build or sell whatever the ranks read (planJobFor, #258). Null otherwise.
   */
  out_of_race?: "playoff" | "title" | null;
  /**
   * Plain-English headline framing of the posture, e.g. "Your war is
   * in 2027." Used at the top of the PostureBanner so the user gets
   * the so-what in 1.5 seconds.
   */
  headline: string;
};

export type ChampionHistoryEntry = {
  season: string;
  /** True when the current user was champion that season. */
  was_me: boolean;
  /** Roster id of that season's champion (in that prior league). */
  champion_roster_id: number | null;
  /** Owner id of that season's champion. */
  champion_owner_id: string | null;
};

export type ChampionHistory = {
  seasons: ChampionHistoryEntry[];
  /** Most recent season the user won, or null if never. */
  last_championship_season: string | null;
};
