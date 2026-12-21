/**
 * LLM operational-context contract. Single source of truth for the
 * derived rules every endpoint that uses SYSTEM_PROMPT must ship to
 * the model.
 *
 * Why this exists: the SYSTEM_PROMPT hard rules ("Respect league
 * format before claiming a position 'doesn't start'", "Trade-ask
 * realism: ±15%") REFERENCE specific field names. Each endpoint
 * previously derived those fields inline, which drifted. This module
 * is the single computation; new endpoints import these helpers and
 * the field shape becomes a compile-time guarantee instead of a
 * convention. See INVARIANTS.md "LLM operational-rules contract."
 *
 * Pattern shipped 2026-04-24 after the cross-panel decision framework
 * audit. The "second QB doesn't start in superflex" failure happened
 * because raw starter_slots was shipped without a derived
 * second_qb_starts boolean; the LLM had to infer and got it wrong.
 * Centralizing the derivation makes that failure mode structurally
 * impossible from anywhere that imports `buildFormatRules`.
 */

import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import {
  SUPERFLEX_PICK_MULTIPLIER,
  startupPickValue,
} from "@/lib/players/future-picks";
import {
  futurePickPriceList,
  scoredFuturePickValues,
  scoringValueByIds,
  type FuturePickPrice,
} from "@/lib/players/value-mode";
import { valueSetFor } from "@/lib/players/values";

/**
 * Operational rules the LLM consults before making any
 * format-dependent claim ("doesn't start", "is bench-only", etc.).
 */
export type FormatRules = {
  qb_starters_max: number;
  rb_starters_max: number;
  wr_starters_max: number;
  te_starters_max: number;
  /**
   * Hard K and DST starter counts. Most leagues don't roster either,
   * but some do. When > 0, the position is real and should be
   * acknowledged; the system prompt has an explicit rule that
   * Coach must not deny K / DST when these are non-zero (founder
   * report 2026-05-11: "I couldn't convince the Coach that K and DST
   * are in this league"). K and DST don't get flex eligibility,
   * so the max equals the hard-slot count.
   */
  k_starters_max: number;
  dst_starters_max: number;
  /** True when the league rosters at least one K slot. */
  has_k: boolean;
  /** True when the league rosters at least one DST slot. */
  has_dst: boolean;
  /** True when the league starts ≥2 QBs (superflex / 2QB). */
  second_qb_starts: boolean;
  /** True when scoring includes a TE-premium multiplier. */
  te_premium: boolean;
  /** True when the league has a SUPER_FLEX slot. */
  is_superflex: boolean;
  flex_eligible: readonly ["RB", "WR", "TE"];
  sf_eligible: readonly ["QB", "RB", "WR", "TE"] | null;
  /**
   * League-type classification from Sleeper's league.settings.type:
   * "redraft" | "keeper" | "dynasty". Drives cornerstone-count logic
   * in trade analysis (see system-prompt rule "trade analysis must
   * weight keeper count when present"). Per coach trade-analysis bug
   * 2026-05-05: 5-keeper formats reward consolidation onto cornerstones
   * differently than dynasty / redraft and the LLM was missing this
   * signal entirely.
   */
  league_type: "redraft" | "keeper" | "dynasty";
  /** Number of players that carry over per season in keeper leagues; null otherwise. */
  max_keepers: number | null;
  /**
   * Taxi (developmental) squad slots. Sleeper's `league.settings.taxi_slots`.
   * 0 when the league has no taxi.
   */
  taxi_slots: number;
  /**
   * Years-of-experience cutoff for taxi eligibility. Sleeper's
   * `league.settings.taxi_years`. null when the league has no taxi.
   * Per Sleeper rule: a player is taxi-eligible only when
   * `years_exp <= taxi_years` AND not previously activated to the main
   * roster (the second clause is not derivable from snapshot alone).
   */
  taxi_years: number | null;
  /** True when taxi_slots > 0. The yes/no signal Coach reads first. */
  has_taxi: boolean;
  /**
   * IR / reserve slots. Sleeper's `league.settings.reserve_slots`
   * (mirrored by the IR entries in roster_positions). 0 when no IR.
   */
  ir_slots: number;
  /** True when ir_slots > 0. */
  has_ir: boolean;
  /** True when the league is configured as best ball (auto-optimized lineups). */
  best_ball: boolean;
  /** Sleeper settings.disable_trades / disable_adds (1 = off). Best ball does not imply either (#410). */
  trades_disabled: boolean;
  adds_disabled: boolean;
  /** Week the trade deadline lands on. null when absent. */
  trade_deadline_week: number | null;
  /** Week regular-season scoring ends. null when absent. */
  playoff_week_start: number | null;
  /**
   * Raw Sleeper `waiver_type` code (0/1/2). Sleeper does not expose a
   * stable enum, so we ship the raw number and tell Coach to ask the
   * user rather than infer FAAB vs rolling vs reverse-standings.
   * null when absent.
   */
  waiver_type_raw: number | null;
};

/**
 * Trade pricing context. Pick values from the KTC-anchored
 * `startupPickValue` scale (format-multiplied for SF). Player values
 * resolved from FantasyCalc, normalized 0-100 to compose with picks.
 *
 * Endpoints that don't have draft state (e.g. assembleContext) ship
 * `pick_values: []`. The SYSTEM_PROMPT rule "no pricing = describe
 * ASK SHAPES" handles the empty case correctly.
 */
export type TradePricing = {
  scale_note: string;
  fairness_band_pct: number;
  player_values_present: boolean;
  player_value_count: number;
  player_values: Record<
    string,
    { value: number; overall_rank: number | null; position_rank: number | null }
  >;
  /**
   * The CURRENT draft's slots (1.01, 2.05...) on the startup scale. Only
   * while that draft is ahead or live (pre_draft / drafting / paused);
   * empty once it is complete, because a startup slot is not a future
   * rookie pick (2026-12-10: Coach priced a 2028 1st off this list).
   */
  pick_values: Array<{
    pick_label: string;
    pick_no: number;
    round: number;
    ktc_value: number;
  }>;
  /**
   * Future rookie picks ("2028 1st", "2027 1st (late)") on the SAME scale
   * as player_values, from `scoredFuturePickValues` (the price the sell
   * cards and the pasted-offer check use). Already priced for the year
   * out: never apply a year discount on top. A pick not listed is unpriced.
   */
  future_pick_values: FuturePickPrice[];
  /** Multiplier applied to pick values for SF leagues (rookie QB premium). */
  sf_pick_multiplier: number;
};

/**
 * Per-position deficit between starter requirement and current count.
 * Use this for "do I need another QB" reasoning instead of inferring
 * from raw position_counts (which produces format-blind "second QB
 * doesn't start" failures in superflex).
 */
export type StarterDemand = {
  QB: number;
  RB: number;
  WR: number;
  TE: number;
};

/**
 * Aggregate operational context. Endpoints that emit LLM calls should
 * pin a field of this type into their payload at a known path so the
 * SYSTEM_PROMPT rules can reference it cleanly.
 */
export type OperationalContext = {
  format_rules: FormatRules;
  pricing: TradePricing;
  starter_demand_remaining: StarterDemand | null;
};

const FLEX_ELIGIBLE = ["RB", "WR", "TE"] as const;
const SF_ELIGIBLE = ["QB", "RB", "WR", "TE"] as const;

/**
 * Derive FormatRules from a LeagueSnapshot. Single source of truth.
 *
 * The starter-max derivation accounts for FLEX, REC_FLEX, and
 * SUPER_FLEX slots: a position can start in its hard slot AND in any
 * eligible flex. RB and WR share FLEX; WR and TE additionally share
 * REC_FLEX; QB additionally claims SUPER_FLEX. The "max" counts assume
 * every flex is filled with the position in question (so a 1QB league
 * with 1 SUPER_FLEX has qb_starters_max = 2).
 */
export function buildFormatRulesFromSnapshot(
  snap: LeagueSnapshot,
): FormatRules {
  const ss = snap.starter_slots;
  const sfSlots = ss.superflex ?? 0;
  const flexSlots = ss.flex ?? 0;
  const recFlexSlots = ss.rec_flex ?? 0;
  const isSF = snap.format === "superflex" || snap.format === "2qb";
  const qbStartersMax = ss.hard.QB + sfSlots;
  // Skill positions: a hard starter PLUS any flex they're eligible
  // for. Conservative max (assume all flex is the position).
  const teStartersMax = ss.hard.TE + flexSlots + recFlexSlots;
  const rbStartersMax = ss.hard.RB + flexSlots;
  const wrStartersMax = ss.hard.WR + flexSlots + recFlexSlots;
  // K and DST: hard slots only (no flex eligibility in any standard
  // Sleeper format). Most leagues run 0 of each; some run 1 of each.
  const kStartersMax = ss.hard.K ?? 0;
  const dstStartersMax = ss.hard.DST ?? 0;
  // League-mechanic settings (taxi, IR, trade deadline, waivers, best
  // ball). The snapshot's league_settings block is the source of truth;
  // fall back to "not configured" sentinels when absent (synthetic test
  // snapshots) so the FormatRules shape is always complete.
  const settings = snap.league_settings;
  const taxiSlots = settings?.taxi_slots ?? 0;
  const irSlots = settings?.ir_slots ?? ss.ir_slots ?? 0;
  return {
    qb_starters_max: qbStartersMax,
    rb_starters_max: rbStartersMax,
    wr_starters_max: wrStartersMax,
    te_starters_max: teStartersMax,
    k_starters_max: kStartersMax,
    dst_starters_max: dstStartersMax,
    has_k: kStartersMax > 0,
    has_dst: dstStartersMax > 0,
    second_qb_starts: qbStartersMax >= 2,
    te_premium: snap.scoring.includes("TE-premium"),
    is_superflex: isSF,
    flex_eligible: FLEX_ELIGIBLE,
    sf_eligible: isSF ? SF_ELIGIBLE : null,
    league_type: snap.league_type,
    max_keepers: snap.max_keepers,
    taxi_slots: taxiSlots,
    taxi_years: taxiSlots > 0 ? settings?.taxi_years ?? null : null,
    has_taxi: taxiSlots > 0,
    ir_slots: irSlots,
    has_ir: irSlots > 0,
    best_ball: settings?.best_ball ?? false,
    trades_disabled: settings?.trades_disabled ?? false,
    adds_disabled: settings?.adds_disabled ?? false,
    trade_deadline_week: settings?.trade_deadline_week ?? null,
    playoff_week_start: settings?.playoff_week_start ?? null,
    waiver_type_raw: settings?.waiver_type_raw ?? null,
  };
}

/**
 * Variant of `buildFormatRules` that takes already-parsed inputs.
 * Used by endpoints (e.g. `assembleContext`) that don't have a full
 * LeagueSnapshot but DO have roster_positions + scoring info.
 */
export function buildFormatRulesFromRosterPositions(args: {
  rosterPositions: string[];
  scoringHighlights: string[];
  isSuperflex: boolean;
  leagueType?: "redraft" | "keeper" | "dynasty";
  maxKeepers?: number | null;
  /**
   * Optional Sleeper `league.settings` passthrough. When provided,
   * taxi / IR / waivers / trade-deadline / best-ball / playoff fields
   * populate from it. Callers that already extracted the settings
   * record should pass it here so Coach context isn't blind to these
   * league rules.
   */
  leagueSettings?: Record<string, unknown> | null;
}): FormatRules {
  const {
    rosterPositions,
    scoringHighlights,
    isSuperflex,
    leagueType = "dynasty",
    maxKeepers = null,
    leagueSettings,
  } = args;
  const countSlot = (slot: string): number =>
    rosterPositions.filter((p) => p === slot).length;
  const flexCount =
    countSlot("FLEX") + countSlot("REC_FLEX") + countSlot("WRRB_FLEX");
  const recFlexCount = countSlot("REC_FLEX");
  const sfSlots =
    countSlot("SUPER_FLEX") +
    countSlot("SUPERFLEX") +
    countSlot("SF") +
    countSlot("Q_FLEX");
  const qbStartersMax = countSlot("QB") + sfSlots;
  const teStartersMax = countSlot("TE") + flexCount + recFlexCount;
  const rbStartersMax = countSlot("RB") + flexCount;
  const wrStartersMax = countSlot("WR") + flexCount + recFlexCount;
  // K and DEF / DST: count both raw slot names. Sleeper uses "DEF"
  // historically; some leagues / formats use "DST". Treat as the same
  // position.
  const kStartersMax = countSlot("K");
  const dstStartersMax = countSlot("DEF") + countSlot("DST");
  const tePremium = scoringHighlights.some((s) => /TE.?premium|TEP/i.test(s));
  // Parse league-mechanic settings if the caller passed them through.
  // Sleeper exposes these on `league.settings`; absent it we land at
  // safe "not configured" sentinels.
  const num = (key: string): number | null => {
    if (!leagueSettings) return null;
    const v = leagueSettings[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const taxiSlots = num("taxi_slots") ?? 0;
  const irSlots = num("reserve_slots") ?? 0;
  return {
    qb_starters_max: qbStartersMax,
    rb_starters_max: rbStartersMax,
    wr_starters_max: wrStartersMax,
    te_starters_max: teStartersMax,
    k_starters_max: kStartersMax,
    dst_starters_max: dstStartersMax,
    has_k: kStartersMax > 0,
    has_dst: dstStartersMax > 0,
    second_qb_starts: qbStartersMax >= 2,
    te_premium: tePremium,
    is_superflex: isSuperflex,
    flex_eligible: FLEX_ELIGIBLE,
    sf_eligible: isSuperflex ? SF_ELIGIBLE : null,
    league_type: leagueType,
    max_keepers: maxKeepers,
    taxi_slots: taxiSlots,
    taxi_years: taxiSlots > 0 ? num("taxi_years") : null,
    has_taxi: taxiSlots > 0,
    ir_slots: irSlots,
    has_ir: irSlots > 0,
    best_ball: (num("best_ball") ?? 0) > 0,
    trades_disabled: (num("disable_trades") ?? 0) > 0,
    adds_disabled: (num("disable_adds") ?? 0) > 0,
    trade_deadline_week: num("trade_deadline"),
    playoff_week_start: num("playoff_week_start"),
    waiver_type_raw: num("waiver_type"),
  };
}

/**
 * Compute per-position starter demand (how many more bodies the user
 * needs to fill all eligible starter slots at each position).
 * Format-aware via the FormatRules input.
 */
export function buildStarterDemand(args: {
  positionCounts: Record<string, number>;
  rules: FormatRules;
}): StarterDemand {
  const { positionCounts, rules } = args;
  return {
    QB: Math.max(0, rules.qb_starters_max - (positionCounts.QB ?? 0)),
    RB: Math.max(0, rules.rb_starters_max - (positionCounts.RB ?? 0)),
    WR: Math.max(0, rules.wr_starters_max - (positionCounts.WR ?? 0)),
    TE: Math.max(0, rules.te_starters_max - (positionCounts.TE ?? 0)),
  };
}

/**
 * Build the pricing block for a snapshot. Resolves player values via
 * FantasyCalc (cached), prices the user's pick schedule via the KTC-
 * anchored startup-pick scale, and returns the `TradePricing` shape
 * the SYSTEM_PROMPT trade-realism rule expects.
 *
 * The `pickIds` set is the value resolution scope. Pass at minimum
 * the user's roster + the top-N available pool; FantasyCalc returns
 * a flat dataset and the cache is shared across formats so widening
 * the set is cheap.
 */
/**
 * Enumerate every pick label for the first N rounds of a snake draft.
 * Used to seed `picksToPrice` for trade-analysis endpoints so the LLM
 * has values for ALL picks, not just the user's own. Without this, the
 * LLM is forced to bracket-and-guess pick values for any pick the
 * user doesn't own (the counterparty's first-rounder, for example),
 * which is exactly the hallucination class observed 2026-05-05 in the
 * founder's "Final Countdown" league when Coach said "I don't have 1.9
 * priced but I'll bracket it" and bracketed wrong.
 *
 * Note: pick_label format is `${round}.${positionInRound}` matching
 * the rest of the codebase (e.g. "1.5", "2.8"). pick_no is the global
 * pick number (1-indexed). Snake reversal is implicit: round 1 has
 * positionInRound 1..teams left-to-right; round 2 has positionInRound
 * 1..teams as well, but pick_no starts at teams+1 (the reversal is
 * already handled because we're labeling by position-in-round, not by
 * draft slot).
 *
 * Default round count is 8 because most realistic trade scenarios
 * involve picks within rounds 1-6 plus some fluff in rounds 6-8;
 * pricing all 12 teams x 8 rounds = 96 picks adds negligible context
 * size.
 */
export function enumerateAllLeaguePicks(
  totalTeams: number,
  rounds: number = 8,
): Array<{
  pick_label: string;
  pick_no: number;
  round: number;
}> {
  const out: Array<{ pick_label: string; pick_no: number; round: number }> =
    [];
  for (let round = 1; round <= rounds; round++) {
    for (let positionInRound = 1; positionInRound <= totalTeams; positionInRound++) {
      const pick_no = (round - 1) * totalTeams + positionInRound;
      out.push({
        pick_label: `${round}.${positionInRound}`,
        pick_no,
        round,
      });
    }
  }
  return out;
}

export async function buildTradePricing(args: {
  snap: LeagueSnapshot;
  pickIds: Iterable<string>;
  /** Picks to price; usually `snap.draft.my_pick_schedule.slice(0, 8)`. */
  picksToPrice?: Array<{
    pick_label: string;
    pick_no: number;
    round: number;
  }>;
}): Promise<TradePricing> {
  const { snap, pickIds, picksToPrice = [] } = args;
  const isSF = snap.format === "superflex" || snap.format === "2qb";
  const sfMult = isSF ? SUPERFLEX_PICK_MULTIPLIER : 1.0;

  // Coach trade-pricing player_values through the ONE value seam. The scalar
  // `value` flows through `scoringValueFor` (market in shadow, rubric on flip)
  // so the price Coach quotes is the same scoring value the board ranks on;
  // the market RANK fields (overall_rank / position_rank) stay FantasyCalc.
  const valueIds = new Set<string>(pickIds);
  const { valueById: tradeValueById, valueMap: playerValueMap } =
    await scoringValueByIds({
      ids: [...valueIds],
      isSuperflex: isSF,
      isPpr: snap.scoring.includes("PPR"),
      isHalfPpr: snap.scoring.includes("half-PPR"),
      isTePremium: snap.scoring.includes("TE-premium"),
      valueSet: valueSetFor(snap),
    });
  const player_values: TradePricing["player_values"] = {};
  for (const [id, v] of playerValueMap.entries()) {
    player_values[id] = {
      value: tradeValueById[id] ?? v.value,
      overall_rank: v.overall_rank,
      position_rank: v.position_rank,
    };
  }

  const picks = await buildPickPricing({
    draftStatus: snap.draft.status,
    season: snap.season,
    leagueType: snap.league_type,
    isSuperflex: isSF,
    isPpr: snap.scoring.includes("PPR"),
    isHalfPpr: snap.scoring.includes("half-PPR"),
    scoredById: Object.fromEntries(Object.entries(player_values).map(([id, v]) => [id, v.value])),
    picksToPrice,
  });

  return {
    scale_note: PRICING_SCALE_NOTE,
    fairness_band_pct: 15,
    player_values_present: playerValueMap.size > 0,
    player_value_count: playerValueMap.size,
    player_values,
    pick_values: picks.pick_values,
    future_pick_values: picks.future_pick_values,
    sf_pick_multiplier: sfMult,
  };
}

export const PRICING_SCALE_NOTE =
  "One 0-100 scale. player_values: FantasyCalc through the scoring seam. future_pick_values: future rookie picks on that same scale, already priced for how far out they are (no extra year discount). pick_values: current-draft slots only, present only while that draft is ahead or live. Sides compose by plain addition.";

/**
 * The pick half of every LLM pricing block (Coach and the decision
 * endpoints). Two kinds of pick, never mixed:
 * - `pick_values`: the CURRENT draft's slots on the startup scale, only
 *   while that draft is ahead or live (pre_draft / drafting / paused).
 * - `future_pick_values`: future rookie picks from `scoredFuturePickValues`
 *   on the player scale (none in redraft).
 * Bug class avoided: 2026-12-10, Coach priced a 2028 1st off the startup
 * curve plus a hand year discount (60 vs the market's 22).
 */
export async function buildPickPricing(args: {
  draftStatus: string | null | undefined;
  season: string;
  leagueType: string | null | undefined;
  isSuperflex: boolean;
  isPpr: boolean;
  isHalfPpr: boolean;
  scoredById: Record<string, number>;
  picksToPrice: Array<{ pick_label: string; pick_no: number; round: number }>;
}): Promise<Pick<TradePricing, "pick_values" | "future_pick_values">> {
  const sfMult = args.isSuperflex ? SUPERFLEX_PICK_MULTIPLIER : 1.0;
  const draftOpen = ["pre_draft", "drafting", "paused"].includes(args.draftStatus ?? "");
  const pick_values = draftOpen
    ? args.picksToPrice.map((p) => ({
        pick_label: p.pick_label,
        pick_no: p.pick_no,
        round: p.round,
        ktc_value: Math.round(startupPickValue(p.pick_no) * sfMult),
      }))
    : [];
  const future_pick_values =
    args.leagueType === "redraft"
      ? []
      : futurePickPriceList(
          await scoredFuturePickValues({
            isSuperflex: args.isSuperflex,
            isPpr: args.isPpr,
            isHalfPpr: args.isHalfPpr,
            scoredById: args.scoredById,
          }),
          args.season,
        );
  return { pick_values, future_pick_values };
}

/**
 * Compose the full operational context for a snapshot. Most endpoints
 * use this directly; the few that don't have a snapshot (e.g.
 * `assembleContext` which works from raw league + rosters) build the
 * pieces individually.
 */
export async function buildOperationalContext(args: {
  snap: LeagueSnapshot;
  pickIds: Iterable<string>;
  picksToPrice?: TradePricing["pick_values"];
}): Promise<OperationalContext> {
  const rules = buildFormatRulesFromSnapshot(args.snap);
  const me = args.snap.rosters.find((r) => r.is_me);
  const pricing = await buildTradePricing({
    snap: args.snap,
    pickIds: args.pickIds,
    picksToPrice: args.picksToPrice,
  });
  return {
    format_rules: rules,
    pricing,
    starter_demand_remaining: me
      ? buildStarterDemand({ positionCounts: me.position_counts, rules })
      : null,
  };
}
