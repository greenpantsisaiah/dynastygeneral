/**
 * Roster posture classifier. Synthesizes:
 *   1. Current-year roster value rank (how the roster looks TODAY)
 *   2. Future capital rank (how much pick stash the roster holds)
 *   3. Champion history (won within the last 2 seasons?)
 *   4. Contender forecast peak year (when the model projects contention)
 *
 * Into a categorical posture + a recommended-lens recommendation +
 * a multi-year window framing.
 *
 * The classifier is a decision tree, not ML. Confidence is derived
 * from how cleanly the inputs agree.
 */

import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import { isContending } from "@/lib/strategy/verdict/title-race";
import { formatOdds, formatShare } from "@/lib/strategy/verdict/format-odds";
import { TITLE_RACE_BRACKET, type PostureSeason } from "@/lib/strategy/posture/season";
import {
  computeOwnedFuturePicks,
  totalFuturePickValue,
  SUPERFLEX_PICK_MULTIPLIER,
  resolveRookieRounds,
  type OwnedPick,
} from "@/lib/players/future-picks";
import type {
  ChampionHistory,
  ContenderWindow,
  FutureCapitalSummary,
  PostureCategory,
  RecommendedLens,
  RosterPosture,
} from "./types";

/**
 * Build a per-season-per-round breakdown of the user's owned picks.
 * The OwnedPick rows from computeOwnedFuturePicks group by season+round
 * with counts; we re-shape into the FutureCapitalSummary structure.
 */
function summarizeFutureCapital(args: {
  myPicks: OwnedPick[];
  totalValue: number;
  leagueRank: number | null;
  rankTotal: number;
}): FutureCapitalSummary {
  const bySeason: FutureCapitalSummary["by_season"] = {};
  let totalFirsts = 0;
  for (const p of args.myPicks) {
    const slot =
      bySeason[p.season] ??
      (bySeason[p.season] = {
        round_1: 0,
        round_2: 0,
        round_3: 0,
        round_4_plus: 0,
      });
    if (p.round === 1) {
      slot.round_1 += p.count;
      totalFirsts += p.count;
    } else if (p.round === 2) slot.round_2 += p.count;
    else if (p.round === 3) slot.round_3 += p.count;
    else slot.round_4_plus += p.count;
  }
  return {
    by_season: bySeason,
    total_value: args.totalValue,
    league_rank: args.leagueRank,
    rank_total: args.rankTotal,
    total_first_rounders: totalFirsts,
  };
}

function classifyTier(
  rank: number | null,
  total: number,
): "top_3" | "top_half" | "bottom_half" | "bottom_3" | "unknown" {
  if (rank == null || total <= 0) return "unknown";
  if (rank <= 3) return "top_3";
  if (rank <= Math.ceil(total / 2)) return "top_half";
  if (rank > total - 3) return "bottom_3";
  return "bottom_half";
}

function lensFor(category: PostureCategory): RecommendedLens {
  switch (category) {
    case "contender":
      return "defend_window";
    case "win_now":
      return "complete_contender";
    case "balanced":
      return "balance_both";
    case "rebuilder":
      return "patient_build";
    case "teardown":
      return "preserve_capital";
    case "tank":
      return "evaluate_teardown";
  }
}

const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};

/** Where a 1-indexed rank sits in the league, by thirds. */
export function rankBand(rank: number | null, n: number): "near the top" | "mid-pack" | "near the bottom" | "unranked" {
  if (rank == null || n <= 0) return "unranked";
  if (rank <= n / 3) return "near the top";
  if (rank > (2 * n) / 3) return "near the bottom";
  return "mid-pack";
}

/** "mid-pack now and later" / "mid-pack now, near the bottom in picks". */
export function axesRead(valueRank: number | null, futureRank: number | null, n: number): string {
  const now = rankBand(valueRank, n);
  const later = rankBand(futureRank, n);
  return now === later ? `${now} now and later` : `${now} now, ${later} in picks`;
}

/**
 * The banner headline, built from the facts the classifier read (Isaiah
 * 2026-11-29, BRAND_VOICE hard rule 8: every tagline carries a fact). The
 * old yearless lines (the contender "defend it" line, the balanced "pick a direction" line)
 * were true of any roster in the
 * category, so they said nothing.
 */
export function headlineFor(
  category: PostureCategory,
  window: ContenderWindow,
  facts: { valueRank: number | null; futureRank: number | null; totalTeams: number; firstRounders: number; lastTitle: string | null; throughSeason?: string | null },
): string {
  const { valueRank: v, futureRank: f, totalTeams: n, firstRounders: r1, lastTitle } = facts;
  const value = v != null ? `${ordinal(v)} of ${n} in roster value` : `roster value unranked in a ${n}-team league`;
  const future = f != null ? `${ordinal(f)} in future picks` : "future picks unranked";
  const firsts = `${r1} future first${r1 === 1 ? "" : "s"}${facts.throughSeason ? ` through ${facts.throughSeason}` : ""}`;
  const year = window.peak_year;
  switch (category) {
    case "contender":
      return `${value}, ${future}: ${year ? `a ${year}` : "a"} contender that keeps its picks.`;
    case "win_now": {
      // "but" only when the two ranks pull apart (strong now, thin later).
      // A season-driven win-now can be weak on both (design-qa #412:
      // "9th of 12 in roster value but 7th in future picks").
      const joiner = v != null && f != null && v <= n / 2 && f > n / 2 ? " but " : ", ";
      return `${value}${joiner}${future}: ${year ? `the title push is ${year}` : "the title push is this season"}.`;
    }
    case "balanced":
      // The classifier's mixed-signal fallback also lands here (e.g. 5th
      // now, 11th in picks), so each axis is described on its own
      // (reviewer, #227: one "mid-pack" read was false for those).
      return `${value}, ${future}: ${axesRead(v, f, n)}.`;
    case "rebuilder":
      return year ? `Patient build: ${value}, ${firsts}. Title window opens ${year}.` : `Patient build: ${value}, ${firsts}.`;
    case "teardown":
      return `Active teardown: ${firsts} banked${lastTitle ? ` after the ${lastTitle} title` : ""}.${year ? ` Title window opens ${year}.` : ""}`;
    case "tank":
      return `${value}, ${future}: no window in view yet.`;
  }
}

export function classifyRosterPosture(args: {
  snap: LeagueSnapshot;
  myRosterId: number;
  /** 1-indexed value rank for the current year (from draftProgress.league_rank). Null when ungraded. */
  myCurrentValueRank: number | null;
  /** Total rosters in the league. */
  totalTeams: number;
  /** Champion history walking the previous_league_id chain. Null when not loaded. */
  championHistory?: ChampionHistory | null;
  /** Optional contender-forecast peak year + score, for the war-year headline. */
  contenderForecast?: {
    peak_year: number | null;
    peak_score: number | null;
  } | null;
  /**
   * This season's standing (posture/season.ts): the verdict's simulated
   * title odds in the regular season, the bracket state in the fantasy
   * playoffs. Roster value and picks are the multi-year read; a team still
   * in the title race this season is never labeled tank, rebuilder or
   * teardown. Every caller passes it (/home tile, welcome email, league
   * page banner, Coach posture) via loadPostureSeason / postureSeason.
   */
  season?: PostureSeason | null;
}): RosterPosture {
  const {
    snap,
    myRosterId,
    myCurrentValueRank,
    totalTeams,
    championHistory,
    contenderForecast,
  } = args;

  const isSuperflex = snap.format === "superflex" || snap.format === "2qb";
  const formatMultiplier = isSuperflex ? SUPERFLEX_PICK_MULTIPLIER : 1.0;
  const rosterIds = snap.rosters.map((r) => r.roster_id);
  const rounds = resolveRookieRounds(snap.draft.rounds);

  // My future picks + value.
  const myPicks = computeOwnedFuturePicks({
    rosterId: myRosterId,
    rosterIds,
    tradedPicks: snap.draft.traded_picks,
    leagueSeason: snap.season,
    rounds,
  });
  const myFutureValue = totalFuturePickValue(
    myPicks,
    snap.season,
    formatMultiplier,
  );

  // League-wide ranking on future capital. Loop every roster, compute
  // their total future value, sort. O(rosters^2 × rounds × horizon)
  // worst case, but rounds ≤ 6 and horizon = 5 so this is cheap.
  const futureTotalsByRoster: Array<{
    roster_id: number;
    total_value: number;
  }> = [];
  for (const rid of rosterIds) {
    const picks = computeOwnedFuturePicks({
      rosterId: rid,
      rosterIds,
      tradedPicks: snap.draft.traded_picks,
      leagueSeason: snap.season,
      rounds,
    });
    const value = totalFuturePickValue(
      picks,
      snap.season,
      formatMultiplier,
    );
    futureTotalsByRoster.push({ roster_id: rid, total_value: value });
  }
  futureTotalsByRoster.sort((a, b) => b.total_value - a.total_value);
  const myFutureRank =
    futureTotalsByRoster.findIndex((r) => r.roster_id === myRosterId) + 1 ||
    null;

  const futureCapital = summarizeFutureCapital({
    myPicks,
    totalValue: myFutureValue,
    leagueRank: myFutureRank,
    rankTotal: futureTotalsByRoster.length,
  });

  // Tier classification on the two axes.
  const currentTier = classifyTier(myCurrentValueRank, totalTeams);
  const futureTier = classifyTier(myFutureRank, totalTeams);

  // Recent-champion signal: did we win in the last 2 seasons?
  const currentYear = parseInt(snap.season, 10);
  const recentChampion =
    championHistory?.seasons.some((s) => {
      if (!s.was_me) return false;
      const yr = parseInt(s.season, 10);
      if (!Number.isFinite(yr)) return false;
      return Number.isFinite(currentYear) && currentYear - yr <= 2 && yr < currentYear;
    }) ?? false;

  // Posture decision tree.
  let category: PostureCategory;
  let confidence: number;
  const signals: string[] = [];

  // Signals explain WHY the category, not the ranks themselves: the
  // headline already states both ranks (design-qa #227: the bullet
  // repeated the headline word for word).
  const bottomThird = (r: number | null) => r != null && r > (2 * totalTeams) / 3;
  if (currentTier === "top_3" && (futureTier === "top_3" || futureTier === "top_half")) {
    category = "contender";
    confidence = 0.85;
    signals.push("Top 3 in roster value with future picks in the top half: built to win now without spending the future.");
  } else if (currentTier === "top_3" && (futureTier === "bottom_half" || futureTier === "bottom_3")) {
    category = "win_now";
    confidence = 0.8;
    signals.push("Top 3 in roster value, but future picks sit in the bottom half: the title push is this season.");
  } else if (currentTier === "top_half" && futureTier !== "bottom_3") {
    category = "balanced";
    confidence = 0.6;
    signals.push("Top half in roster value, outside the top 3: not yet a favorite, not a rebuild.");
  } else if (
    (currentTier === "bottom_half" || currentTier === "bottom_3") &&
    (futureTier === "top_3" || futureTier === "top_half") &&
    recentChampion
  ) {
    category = "teardown";
    confidence = 0.9;
    const lastWin = championHistory?.seasons.find((s) => s.was_me);
    signals.push(
      lastWin
        ? `Won the league in ${lastWin.season} and now holds top-half future picks: a deliberate sell-off.`
        : "Recent title and top-half future picks: a deliberate sell-off.",
    );
  } else if (
    (currentTier === "bottom_half" || currentTier === "bottom_3") &&
    (futureTier === "top_3" || futureTier === "top_half")
  ) {
    category = "rebuilder";
    confidence = 0.8;
    signals.push("Bottom half in roster value with top-half future picks: the picks are the plan.");
  } else if (
    (currentTier === "bottom_3" && (futureTier === "bottom_half" || futureTier === "bottom_3")) ||
    (bottomThird(myCurrentValueRank) && bottomThird(myFutureRank))
  ) {
    // Bottom third on both axes reads as no window, not "balanced"
    // (design-qa #227: Europa, 7th of 10 and 9th in picks, wore BALANCED
    // over a lens that said "contend now").
    category = "tank";
    confidence = currentTier === "bottom_3" ? 0.75 : 0.6;
    signals.push("Roster value and future picks both sit in the bottom third: no title window in view yet.");
  } else {
    category = "balanced";
    confidence = 0.5;
    signals.push(
      currentTier === "top_half"
        ? "Top half in roster value but bottom 3 in future picks: competitive now, thin later."
        : "Bottom half in roster value without top-half future picks: neither a contender nor a stocked rebuild.",
    );
  }

  // Season results outrank the roster-value read. A 9-3 title favorite
  // with an old, low-value roster wore "Tank" beside "the 9-3 title
  // favorite" on /home (ad funnel audit 2026-12-04, ladovina11, Sunday
  // Empire). Still contending (title odds at or above an average team's
  // share, the same line the analysts draw) means the push is this season.
  const season = args.season ?? null;
  const contendingNow = season
    ? "title_pct" in season
      ? isContending(season.title_pct, season.teams)
      : TITLE_RACE_BRACKET.includes(season.bracket)
    : false;
  const seasonLine = !season || !contendingNow
    ? null
    : "title_pct" in season
      ? `This season outranks the roster value: ${formatOdds(season.title_pct, { style: "symbol" })} to win the league, against an average team's ${formatShare(1 / Math.max(2, season.teams))}.`
      : season.bracket === "champion"
        ? "This season outranks the roster value: league champion."
        : season.bracket === "bye"
          ? "This season outranks the roster value: a playoff bye, still in the title race."
          : "This season outranks the roster value: still alive in the playoff bracket.";
  // Balanced flips too: its lens ("neither the roster nor the picks lead,
  // pick one direction") would tell a title favorite to hedge, and /home
  // and the league page must give one label for one team.
  if (seasonLine && (category === "tank" || category === "rebuilder" || category === "teardown" || category === "balanced")) {
    category = futureTier === "top_3" || futureTier === "top_half" ? "contender" : "win_now";
    confidence = 0.7;
    signals.length = 0;
    signals.push(seasonLine);
  }

  // Contender window. Use the forecast peak_year when available; for
  // teardown/rebuilder default to currentYear + 2 (the typical rookie
  // pick maturation window).
  let peakYear: number | null = null;
  let windowWhy = "Contender window not yet projected.";
  if (contenderForecast?.peak_year) {
    peakYear = contenderForecast.peak_year;
    windowWhy = `Forecast model projects peak roster value in ${peakYear}.`;
  } else if (
    category === "teardown" ||
    category === "rebuilder"
  ) {
    if (Number.isFinite(currentYear)) {
      peakYear = currentYear + 2;
      windowWhy = `Owned future capital matures into starters around ${peakYear}-${peakYear + 1}.`;
    }
  } else if (category === "contender" || category === "win_now") {
    if (Number.isFinite(currentYear)) {
      peakYear = currentYear;
      windowWhy = "Roster value is concentrated in current-year producers.";
    }
  }

  const window: ContenderWindow = {
    earliest_year:
      category === "contender" || category === "win_now"
        ? Number.isFinite(currentYear)
          ? currentYear
          : null
        : peakYear,
    peak_year: peakYear,
    why: windowWhy,
  };

  return {
    category,
    confidence,
    contender_window: window,
    future_capital: futureCapital,
    signals,
    recommended_lens: lensFor(category),
    headline: headlineFor(category, window, {
      valueRank: myCurrentValueRank,
      futureRank: myFutureRank,
      totalTeams,
      firstRounders: futureCapital.total_first_rounders,
      lastTitle: championHistory?.seasons.find((s) => s.was_me)?.season ?? null,
      throughSeason: Object.keys(futureCapital.by_season).sort().at(-1) ?? null,
    }),
  };
}

/**
 * 1-indexed rank of a roster by total rostered player value (the value the
 * posture classifier reads as "current-year roster value rank"). One
 * helper so the league page, Coach and /home rank the same way. Null when
 * the roster is not in the snapshot.
 */
export function rosterValueRank(args: {
  snap: LeagueSnapshot;
  rosterId: number;
  valueOf: (playerId: string) => number | undefined;
}): number | null {
  const totals = args.snap.rosters.map((r) => {
    let sum = 0;
    for (const id of r.player_ids ?? []) {
      const v = args.valueOf(id);
      if (typeof v === "number") sum += v;
    }
    return { rid: r.roster_id, sum };
  });
  totals.sort((a, b) => b.sum - a.sum);
  const idx = totals.findIndex((t) => t.rid === args.rosterId);
  return idx >= 0 ? idx + 1 : null;
}
