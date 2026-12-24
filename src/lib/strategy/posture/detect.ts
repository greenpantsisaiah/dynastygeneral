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
import { formatOdds, formatShare, printedPct } from "@/lib/strategy/verdict/format-odds";
import { seasonContending, type PostureSeason } from "@/lib/strategy/posture/season";
import {
  computeOwnedFuturePicks,
  totalFuturePickValue,
  SUPERFLEX_PICK_MULTIPLIER,
  resolveRookieRounds,
  type OwnedPick,
} from "@/lib/players/future-picks";
import { hasRecentTitle, pickHalf, postureFromRanks, sharedRank } from "./rules";
import { pickRankWords, planName } from "./plan";
import type {
  ChampionHistory,
  ContenderWindow,
  FutureCapitalSummary,
  PostureCategory,
  RecommendedLens,
  RosterPosture,
} from "./types";
import { countNoun } from "@/lib/voice/count-noun";

/**
 * Build a per-season-per-round breakdown of the user's owned picks.
 * The OwnedPick rows from computeOwnedFuturePicks group by season+round
 * with counts; we re-shape into the FutureCapitalSummary structure.
 */
function summarizeFutureCapital(args: {
  myPicks: OwnedPick[];
  totalValue: number;
  leagueRank: { first: number; last: number } | null;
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
  const rank = args.leagueRank;
  return {
    by_season: bySeason,
    total_value: args.totalValue,
    league_rank: rank?.first ?? null,
    // Only on a tie, so a team level with nobody carries no new field (Coach context unchanged).
    ...(rank && rank.last > rank.first ? { league_rank_last: rank.last, league_rank_words: pickRankWords(rank.first, rank.last, args.rankTotal) } : {}),
    rank_total: args.rankTotal,
    total_first_rounders: totalFirsts,
  };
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
      return "collect_picks";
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

/** rankBand for a pick rank that may be shared: "level" when the tie runs across bands. */
function pickBand(first: number | null, last: number | null | undefined, n: number): ReturnType<typeof rankBand> | "level" {
  const band = rankBand(first, n);
  return band === rankBand(last ?? first, n) ? band : "level";
}

/** "mid-pack now and later" / "mid-pack now, near the bottom in picks". */
export function axesRead(valueRank: number | null, futureRank: number | null, n: number, futureRankLast?: number | null): string {
  const now = rankBand(valueRank, n);
  const later = pickBand(futureRank, futureRankLast, n);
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
  facts: {
    valueRank: number | null;
    futureRank: number | null;
    /** Last rank of a pick tie (sharedRank); absent when nobody is level. */
    futureRankLast?: number | null;
    totalTeams: number;
    firstRounders: number;
    lastTitle: string | null;
    throughSeason?: string | null;
    /**
     * In-season, the team is out of the race (printed playoff odds under 2%,
     * or out of the title bracket). "Now" is this season's results, not the
     * roster value rank (#258: a 0-12 team read "mid-pack now").
     */
    outOfRace?: "playoff" | "title" | null;
  },
): string {
  const { valueRank: v, futureRank: f, totalTeams: n, firstRounders: r1, lastTitle } = facts;
  const value = v != null ? `${ordinal(v)} of ${n} in roster value` : `roster value unranked in a ${n}-team league`;
  const future = f != null ? `${pickRankWords(f, facts.futureRankLast, n)} in future picks` : "future picks unranked";
  // The build plans (rebuilder, teardown, tank) already read as next season's
  // plans; the others claim something about now, which the results overrule.
  if (facts.outOfRace && (category === "contender" || category === "win_now" || category === "balanced")) {
    const later = pickBand(f, facts.futureRankLast, n);
    return `${value}, ${future}: out of the ${facts.outOfRace} race now${later === "unranked" ? "" : `, ${later} in picks`}.`;
  }
  const firsts = `${countNoun(r1, "future first")}${facts.throughSeason ? ` through ${facts.throughSeason}` : ""}`;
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
      return `${value}, ${future}: ${axesRead(v, f, n, facts.futureRankLast)}.`;
    case "rebuilder":
      return year ? `${planName("rebuilder")}: ${value}, ${firsts}. Title window opens ${year}.` : `${planName("rebuilder")}: ${value}, ${firsts}.`;
    case "teardown":
      return `${planName("teardown")}: ${firsts} banked${lastTitle ? ` after the ${lastTitle} title` : ""}.${year ? ` Title window opens ${year}.` : ""}`;
    case "tank":
      return `${value}, ${future}: no window in view yet.`;
  }
}

/**
 * Why this season outranks the roster value, as a clause: the title odds
 * against an average team's share, read off the regular-season sim or the
 * live bracket (one wording for both, #615). Only called when contending.
 */
function seasonReasonFor(season: PostureSeason): string {
  if ("title_pct" in season) {
    return `${formatOdds(season.title_pct, { style: "symbol" })} to win the league, against an average team's ${formatShare(1 / Math.max(2, season.teams))}`;
  }
  if (season.bracket === "champion") return "league champion";
  const where = season.bracket === "bye" ? "a playoff bye" : "still alive in the playoff bracket";
  // In the bracket the brief's week table prints the title chance itself
  // (playoffOddsText); the plan says only which side of the average-team
  // line it sits on, so a bracket week's plan section carries no second
  // simulated number (scenario matrix).
  if (season.bracket_title_pct != null && season.teams != null) {
    return `${where} with at least an average team's chance to win the title (1 in ${Math.max(2, season.teams)})`;
  }
  return season.bracket === "bye" ? "a playoff bye, still in the title race" : where;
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
  // Teams with equal picks share a rank: sorting them gave a rank by Sleeper's roster order (#1131).
  const futureRank = rosterIds.includes(myRosterId) ? sharedRank(futureTotalsByRoster.map((r) => r.total_value), myFutureValue) : null;
  const myFutureRank = futureRank?.first ?? null;
  const myFutureRankLast = futureRank?.last ?? null;

  const futureCapital = summarizeFutureCapital({
    myPicks,
    totalValue: myFutureValue,
    leagueRank: futureRank,
    rankTotal: futureTotalsByRoster.length,
  });

  const currentYear = parseInt(snap.season, 10);
  const recentChampion = hasRecentTitle(championHistory, snap.season);

  // The rule itself lives in postureFromRanks (one decision tree, read by
  // the plan card's distance-to-next-plan too).
  const lastWin = championHistory?.seasons.find((s) => s.was_me);
  const fromRanks = postureFromRanks({
    valueRank: myCurrentValueRank,
    futureRank: myFutureRank,
    futureRankLast: myFutureRankLast,
    totalTeams,
    recentChampion,
    lastTitleSeason: lastWin?.season ?? null,
  });
  let { category, confidence } = fromRanks;
  const picksIn = pickHalf(myFutureRank, myFutureRankLast, totalTeams);
  const { signal } = fromRanks;
  const signals: string[] = [signal];

  // Season results outrank the roster-value read. A 9-3 title favorite
  // with an old, low-value roster wore "Tank" beside "the 9-3 title
  // favorite" on /home (ad funnel audit 2026-12-04, ladovina11, Sunday
  // Empire). Still contending (title odds at or above an average team's
  // share, the same line the analysts draw) means the push is this season.
  const season = args.season ?? null;
  // One rule for the regular season and the bracket (seasonContending, #615).
  const contendingNow = seasonContending(season);
  const seasonReason = !season || !contendingNow ? null : seasonReasonFor(season);
  const seasonLine = seasonReason ? `This season outranks the roster value: ${seasonReason}.` : null;
  // Balanced flips too: its lens ("neither the roster nor the picks lead,
  // pick one direction") would tell a title favorite to hedge, and /home
  // and the league page must give one label for one team.
  let seasonDriven: string | null = null;
  let seasonDecided = false;
  if (seasonLine && (category === "tank" || category === "rebuilder" || category === "teardown" || category === "balanced")) {
    // Level across the halves: no surplus to spend, so Contender, as in postureFromRanks.
    category = picksIn === "top" || picksIn === "level" ? "contender" : "win_now";
    seasonDriven = seasonReason;
    confidence = 0.7;
    signals.length = 0;
    signals.push(seasonLine);
  }

  // The other direction (#258): a team out of the race this season (printed
  // playoff odds under 2%, or out of the title bracket) is never read as
  // mid-pack or better NOW. The category stays the multi-year read (the
  // plan's definition is ranks), but the headline and the signal say the
  // season is decided.
  const outOfRace: "playoff" | "title" | null = !season || contendingNow
    ? null
    : "title_pct" in season
      ? season.playoff_pct != null && printedPct(season.playoff_pct) < 0.02 ? "playoff" : null
      : season.bracket === "eliminated" || season.bracket === "consolation" ? "title" : null;
  // Middle out of the race (#258): Middle's job is "pick a direction", and a
  // decided season has already picked it. The mirror of the contending flip
  // above: with top-half future picks the plan reads as next season's
  // build (Patient build). With bottom-half picks it stays Middle: a top-half
  // roster with thin picks has no case for a sell-off (Finders Keepers, 4th
  // in value, 8th in picks). A 0-14 team holding the 1.01 read "Middle ...
  // no plan to be on or off" (customer seats, Dec 16, 12 Man.).
  if (outOfRace && season && category === "balanced" && picksIn === "top") {
    category = "rebuilder";
    const decided = "title_pct" in season ? `${formatOdds(season.playoff_pct ?? 0)} to make the playoffs` : "out of the title bracket";
    seasonDriven = `this season is decided (${decided})${myFutureRank != null ? ` and you are ${pickRankWords(myFutureRank, myFutureRankLast, totalTeams)} in future picks` : ""}, so the plan is next season`;
    seasonDecided = true;
    confidence = 0.7;
  }
  if (outOfRace && season && "title_pct" in season) {
    signals.push(`This season is decided: ${formatOdds(season.playoff_pct ?? 0)} to make the playoffs. The roster value read is for next season.`);
  } else if (outOfRace) {
    signals.push("This season is decided: out of the title bracket. The roster value read is for next season.");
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
    season_reason: seasonDriven,
    // Only set when true, so a team the flip does not touch carries no new field (Coach context unchanged).
    ...(fromRanks.picksLevel && !seasonDriven ? { picks_level: true as const } : {}),
    ...(seasonDecided ? { season_decided: true as const } : {}),
    out_of_race: outOfRace,
    headline: headlineFor(category, window, {
      valueRank: myCurrentValueRank,
      futureRank: myFutureRank,
      futureRankLast: myFutureRankLast,
      totalTeams,
      firstRounders: futureCapital.total_first_rounders,
      lastTitle: championHistory?.seasons.find((s) => s.was_me)?.season ?? null,
      throughSeason: Object.keys(futureCapital.by_season).sort().at(-1) ?? null,
      outOfRace,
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

export { hasRecentTitle, postureFromRanks } from "./rules";
export type { PostureFromRanks } from "./rules";
