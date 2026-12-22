/**
 * The one value seam (CANONICAL). Every surface that scores a player reads
 * its number through this module, so the whole product flips from the market
 * value to the rubric projection at ONE point (`VALUE_MODE`).
 *
 * This is a LIGHT module on purpose: it depends only on `values`,
 * `enriched-player`, and `evaluation/wiring`, none of which import the
 * decision/strategy modules. That lets low-level callers (the LLM
 * trade-pricing contract in `engine/llm-contract.ts`) read the seam without a
 * circular import through `decision-synthesis/priced-pool` ->
 * `engine/roster-fit` -> `engine/llm-contract`. `priced-pool` re-exports these
 * names so its existing importers are unchanged.
 *
 *   - "market" (the SHADOW default): the scoring number is `v.value`
 *     LITERALLY, byte-identical to the pre-seam FantasyCalc passthrough.
 *   - "rubric": the scoring number is `evaluate().point_estimate`, which
 *     blends back to the market prior when signals are absent (never garbage).
 *
 * Flipping `VALUE_MODE` is the ONLY number-changing step and ships as its own
 * gated PR (canon-keeper + assumption-auditor + snapshot-diff fixtures +
 * founder eyeball; MODEL_LIVE_PLAN Phase D, FORWARD_EV_PLAN Stage 3a).
 *
 * Registered in CANONICAL_SOURCES.md under "Priced decision pool".
 */
import {
  futurePickKey,
  resolveFuturePickValues,
  resolvePlayerValues,
  type PickTier,
  type PlayerValue,
  type ValueSet,
} from "@/lib/players/values";
import { resolveEnrichedPlayers } from "@/lib/players/enriched-player";
import {
  evaluateForPlayer,
  isRubricPriorDriven,
} from "@/lib/engine/evaluation/wiring";
import type { EvaluationOutput } from "@/lib/engine/evaluation/types";

export type ValueMode = "market" | "rubric";
// FLIPPED to "rubric" 2026-06-19 (the value-pipe Phase 4 gate). The live
// board value is now `evaluate().point_estimate`: the four position
// rubrics blended with the FantasyCalc market prior at DEFAULT_PRIOR_WEIGHT
// (0.55, market-dominant). FantasyCalc remains the internal prior; it is no
// longer the leaf value any surface reads. Gated by: the value-flip diff
// (scripts/value-flip-diff.ts, founder-eyeballed, movers compressed after
// the prior-weight + TE-noise + cliff-breaker adjustments), dynasty-canon-
// keeper CRITIQUE (GO-with-adjustments), and dynasty-assumption-auditor
// (GO-with-adjustments). To revert in an incident, set this back to
// "market": the seam returns `v.value` byte-identically (the shadow path
// is still wired and tested).
export const VALUE_MODE: ValueMode = "rubric";

/**
 * The scoring mode for a league's value set. The rubric is a career read (age
 * curves, multi-year role signals blended with the dynasty market prior), so
 * it answers a dynasty question. A redraft or best ball league prices on the
 * this-season market directly ("market"): the number is FantasyCalc's redraft
 * value, byte-identical, with no dynasty rubric on top (incident #965).
 */
export function valueModeFor(set: ValueSet): ValueMode {
  return set === "redraft" ? "market" : VALUE_MODE;
}

/**
 * Select the scoring value for one player through the seam. The market
 * branch returns `v.value` LITERALLY (ignores `out`, no arithmetic), so it
 * is float-identical to the pre-seam value; the rubric branch returns the
 * rubric point estimate, falling back to the market value when the rubric
 * produced nothing (unknown position).
 */
export function scoringValueFor(
  v: PlayerValue,
  out: EvaluationOutput | null,
  mode: ValueMode,
): number {
  if (mode === "market") return v.value;
  return out?.point_estimate ?? v.value;
}

/**
 * The seam for value sites that are NOT the priced pool (trade pricing,
 * class strength, draft-paths fallback, after-action). Given a set of ids
 * (and optionally a pre-fetched FantasyCalc value map), resolves the rubric
 * inputs once, runs `evaluate()` per id, and returns the scoring number
 * through the SAME `scoringValueFor` seam so every surface flips together.
 *
 * In shadow mode (`VALUE_MODE === "market"`) `valueById[id]` is byte-identical
 * to the FantasyCalc `v.value`, so a site routed through this helper has zero
 * behavior change. `valueMap` is returned so callers that also need the market
 * fields (overall_rank / position_rank for trade pricing) read them off the
 * same fetch without a second FantasyCalc round-trip. When `valueMap` is
 * supplied (e.g. the priced pool already fetched it), no FantasyCalc fetch
 * happens here; the format flags are then unused. The output is scoped to
 * `ids`: a supplied valueMap may be a SUPERSET (the all-rosters-plus-available
 * pool), so only the requested ids land in the returned records.
 */
export async function scoringValueByIds(args: {
  ids: readonly string[];
  valueMap?: Map<string, PlayerValue>;
  isSuperflex: boolean;
  isPpr: boolean;
  isHalfPpr: boolean;
  isTePremium?: boolean;
  /** The league's market (`valueSetFor`); defaults to dynasty. */
  valueSet?: ValueSet;
}): Promise<{
  valueById: Record<string, number>;
  valueMap: Map<string, PlayerValue>;
  evaluationById: Record<string, EvaluationOutput>;
  priorDrivenById: Record<string, boolean>;
}> {
  const ids = [...new Set(args.ids)];
  const valueById: Record<string, number> = {};
  const evaluationById: Record<string, EvaluationOutput> = {};
  const priorDrivenById: Record<string, boolean> = {};

  const valueMap =
    args.valueMap ??
    (await resolvePlayerValues({
      ids,
      isSuperflex: args.isSuperflex,
      isPpr: args.isPpr,
      isHalfPpr: args.isHalfPpr,
      isTePremium: args.isTePremium,
      valueSet: args.valueSet,
    }));

  // A this-season league reads the redraft market directly: no rubric pass.
  const mode = valueModeFor(args.valueSet ?? "dynasty");
  if (mode === "market") {
    for (const id of ids) {
      const v = valueMap.get(id);
      if (v) valueById[id] = v.value;
    }
    return { valueById, valueMap, evaluationById, priorDrivenById };
  }

  // Resolve rubric inputs only for the requested ids (a supplied valueMap
  // may be a superset; do not over-resolve the whole pool). Best-effort: an
  // enrichment failure degrades to market-only scoring (the pre-seam path).
  const enriched = await resolveEnrichedPlayers({
    playerIds: ids,
    valueMap,
  }).catch((err) => {
    console.error(
      "[scoring-value:enriched]",
      err instanceof Error ? `${err.message}\n${err.stack}` : err,
    );
    return new Map<string, never>();
  });

  // Scope to the requested ids. A supplied valueMap may be a superset (the
  // pool prices all rosters + available); only the requested ids land here.
  for (const id of ids) {
    const v = valueMap.get(id);
    if (!v) continue;
    const e = enriched.get(id);
    const out = e
      ? evaluateForPlayer({
          player_signals: e.signals,
          team_signals: e.team_signals,
          ktc_value: e.ktc_value,
          adp: e.adp,
          search_rank: e.search_rank,
          position: e.position,
          age: e.age,
          years_exp: e.years_exp,
        })
      : null;
    valueById[id] = scoringValueFor(v, out, VALUE_MODE);
    if (out) {
      evaluationById[id] = out;
      priorDrivenById[id] = isRubricPriorDriven(out);
    }
  }

  return { valueById, valueMap, evaluationById, priorDrivenById };
}

/**
 * Puts future picks on the SCORING scale players are priced on. Picks have
 * no rubric (no position, no signals), so their honest estimate is the
 * market price. But players read through the rubric blend, which on the
 * live seam sits about 1 point under market in the 15-35 band where picks
 * live (2026-11-27 snapshot check). A pick left at raw market would look
 * about 4% rich next to a player of the same market value, enough to move a
 * rung across the +/-5% "about even" band.
 *
 * So each pick takes the median (scoring - market) shift of the players
 * whose MARKET value is within PICK_ALIGN_WINDOW of the pick's: the same
 * blend, read off the players it was applied to. Fewer than
 * PICK_ALIGN_MIN_PLAYERS neighbours leaves the market price. In "market"
 * mode the shift is exactly 0, so picks equal market, like players.
 */
export const PICK_ALIGN_WINDOW = 0.15; // INTERNAL_HEURISTIC: the trade fairness band width
export const PICK_ALIGN_MIN_PLAYERS = 5; // INTERNAL_HEURISTIC
export function alignPicksToScoring(args: {
  picks: Map<string, number>;
  marketById: Map<string, number>;
  scoredById: Record<string, number>;
}): Map<string, number> {
  const pairs: Array<[number, number]> = [];
  for (const [id, m] of args.marketById) {
    const s = args.scoredById[id];
    if (typeof s === "number" && m > 0) pairs.push([m, s - m]);
  }
  const out = new Map<string, number>();
  for (const [key, m] of args.picks) {
    const near = pairs.filter(([pm]) => Math.abs(pm - m) <= m * PICK_ALIGN_WINDOW).map(([, d]) => d).sort((a, b) => a - b);
    if (near.length < PICK_ALIGN_MIN_PLAYERS) {
      out.set(key, m);
      continue;
    }
    const mid = Math.floor(near.length / 2);
    const median = near.length % 2 ? near[mid] : (near[mid - 1] + near[mid]) / 2;
    out.set(key, Math.max(0, m + median));
  }
  return out;
}

/**
 * THE price of a future rookie pick on the scoring scale players are priced
 * on: FantasyCalc's pick market (`resolveFuturePickValues`) aligned with
 * `alignPicksToScoring`. Keyed by `futurePickKey`. Every surface that puts a
 * number on a future pick reads this: the sell cards' asks
 * (`verdict/load.ts`), the pasted-offer check (`engine/offer-pricing.ts`),
 * and the LLM pricing block Coach and the decision endpoints read
 * (`engine/llm-contract.ts`). Empty when FantasyCalc is unreachable; callers
 * then name the pick as unpriced, never estimate it.
 *
 * Bug class avoided: 2026-12-10 Isaiah, Dynasty Disasters. Coach had no
 * future-pick prices, so it priced a 2028 1st at "~100, year-discounted to
 * ~60" and a 2027 2nd at "~48" from a hardcoded R1=100 / R2=60 table in
 * the system prompt, while this canonical priced them at 22 and 16. Its
 * "fair" offer overpaid by about a third.
 */
export async function scoredFuturePickValues(args: {
  isSuperflex: boolean;
  isPpr: boolean;
  isHalfPpr: boolean;
  scoredById: Record<string, number>;
}): Promise<Map<string, number>> {
  const market = await resolveFuturePickValues({
    isSuperflex: args.isSuperflex,
    isPpr: args.isPpr,
    isHalfPpr: args.isHalfPpr,
  });
  return alignPicksToScoring({ ...market, scoredById: args.scoredById });
}

/**
 * The sell list's floor for one league: its cheapest tradable pick on the
 * league's scoring scale. Null in redraft and when picks are unpriced (logged
 * under `[<tag>:pick-floor]`). The brief's plan and the league scout both read
 * it, so their sell lists are cut at the same price (#988, #995).
 */
export async function leaguePickFloor(args: {
  snap: {
    league_type: string;
    format: string;
    scoring: readonly string[] | string;
    season: string;
    rounds: number;
  };
  leagueId: string;
  scoredById: Record<string, number>;
  logTag: string;
}): Promise<number | null> {
  const { snap } = args;
  if (snap.league_type === "redraft") return null;
  const values = await scoredFuturePickValues({
    isSuperflex: snap.format === "superflex" || snap.format === "2qb",
    isPpr: snap.scoring.includes("PPR"),
    isHalfPpr: snap.scoring.includes("half-PPR"),
    scoredById: args.scoredById,
  }).catch((err) => {
    console.error(`[${args.logTag}:pick-floor]`, args.leagueId, err instanceof Error ? err.message : err);
    return new Map<string, number>();
  });
  return cheapestFuturePick(values, snap.season, snap.rounds)?.value ?? null;
}

export interface FuturePickPrice {
  /** "2028 1st", or "2027 1st (late)" when the market prices the slot band. */
  pick: string;
  season: string;
  round: number;
  tier: PickTier | null;
  value: number;
}

const ORDINAL: Record<number, string> = { 1: "1st", 2: "2nd", 3: "3rd" };

/**
 * The future-pick price list an LLM reads: every priced pick in a season
 * after `currentSeason`, rounds 1..`maxRound`, sorted by season, round,
 * then early / mid / late / slot unknown. Pure.
 */
export function futurePickPriceList(
  values: Map<string, number>,
  currentSeason: string,
  maxRound = 4,
): FuturePickPrice[] {
  const order: Record<string, number> = { early: 0, mid: 1, late: 2, none: 3 };
  const out: FuturePickPrice[] = [];
  for (const [key, value] of values) {
    const [season, r, t] = key.split(":");
    const round = Number(r);
    if (!(Number(season) > Number(currentSeason)) || !(round >= 1 && round <= maxRound)) continue;
    if (key !== futurePickKey(season, round, (t as PickTier) || undefined)) continue;
    const tier = (t as PickTier) || null;
    const name = `${season} ${ORDINAL[round] ?? `${round}th`}`;
    out.push({ pick: tier ? `${name} (${tier})` : name, season, round, tier, value: Math.round(value * 10) / 10 });
  }
  return out.sort(
    (a, b) =>
      Number(a.season) - Number(b.season) ||
      a.round - b.round ||
      order[a.tier ?? "none"] - order[b.tier ?? "none"],
  );
}

/**
 * The cheapest future rookie pick a league can trade, on the player scoring
 * scale: the lowest price in `futurePickPriceList` within the league's own
 * rounds. A player worth less than this cannot be sold "for picks"; no pick
 * is small enough to match him. Null when no pick is priced (FantasyCalc
 * unreachable, or a redraft league). Pure.
 *
 * Bug class avoided: #988 (2026-12-21, Dynasty Disasters). The plan's sell
 * list printed "sell Jordan Mason (27) and Kalif Raymond (32) for picks"
 * while Raymond priced below the league's cheapest 4th.
 */
export function cheapestFuturePick(
  values: Map<string, number>,
  currentSeason: string,
  rounds: number,
): FuturePickPrice | null {
  let low: FuturePickPrice | null = null;
  for (const p of futurePickPriceList(values, currentSeason, rounds)) {
    if (!low || p.value < low.value) low = p;
  }
  return low;
}
