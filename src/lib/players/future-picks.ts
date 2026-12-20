/**
 * Future-pick valuation primitives. Single source of truth for the
 * scout (`scoreTeamForLeague`) and the windows engine (the "Future
 * picks held" component of the future-earned-value window).
 *
 * Calibration source: KeepTradeCut snapshot 2026-04-22. Round-base
 * values are anchored to 2027 Mid-1st / WR1 ratio (5638 / 9998 ≈ 0.564)
 * which implies R1 ≈ 100 on the scout's 180-point dynasty scale. R2/R3/R4
 * ratios pulled from KTC 2027 Early 2nd (3800) and DLF/FantasyCalc
 * consensus on round spacing. Year decay matches the KTC-implied
 * 2028 Mid / 2027 Mid ratio (0.80) per the assumption auditor's
 * `audit:future-picks` finding (2026-04-22).
 *
 * Re-anchor whenever the gap between this scale and the KTC market
 * exceeds ±15% on representative picks. Don't shave decimals; the
 * precision isn't there.
 */

import type { TradedPick } from "@/lib/sleeper/draft-state";

export const FUTURE_PICK_VALUE_BY_ROUND: Record<number, number> = {
  1: 100, // 2027 Mid 1st ≈ 56% of WR1 per KTC; on our 180 scale: ~100
  2: 60, // KTC R2/R1 ≈ 0.67 (2027 Early 2nd / 2027 Early 1st)
  3: 28, // KTC R3/R1 ≈ 0.28 typical
};
export const FUTURE_PICK_VALUE_LATE = 12; // R4+, KTC R4/R1 ≈ 0.12

export const FUTURE_PICK_YEAR_DECAY: Record<number, number> = {
  1: 1.0, // next season: full value
  2: 0.8, // +2 seasons (matches KTC implied 2028 Mid / 2027 Mid = 0.80)
  3: 0.6, // +3 seasons
  4: 0.45, // +4 seasons (extrapolated; KTC doesn't price this far out)
  5: 0.32, // +5 seasons (rare; lottery-ticket values)
};

// Smooth decay continues to year 5 rather than the prior hard cutoff
// at year 3 (a 0/non-zero discontinuity in a continuous quantity).
export const FUTURE_PICK_HORIZON = 5;

// Class-strength override. The market currently bids 2027 picks ABOVE
// 2026 picks because the 2027 class is perceived stronger; flat year
// decay misses this. Source: FantasyLife (Apr 2026) reporting
// rebuilders accumulating 2027 picks "with little to no interest in
// 2026 picks." KTC corroborates: 2027 Early 1st (6913) > 2026 Mid 1st
// (4677). Refresh annually; default 1.0 for unknown seasons.
/** When the class-strength read above was taken; surfaces print it so the premium reads as dated. */
export const CLASS_STRENGTH_AS_OF = "April 2026";

export const CLASS_STRENGTH_MULTIPLIER: Record<string, number> = {
  "2026": 0.95,
  "2027": 1.10,
  "2028": 1.0,
  "2029": 1.0,
};

// Superflex format inflates pick value because rookie QBs add scarcity-
// premium upside. Industry consensus is ~30-50% QB premium in SF; we
// apply a conservative 1.20× to all SF-league pick values pending
// position-specific class adjustments.
export const SUPERFLEX_PICK_MULTIPLIER = 1.20;

/**
 * Approximate STARTUP-draft pick value on a 0-100 scale, calibrated to
 * the KTC startup pick chart (Apr 2026 snapshot). NOT for rookie/future
 * picks (use `valueForFuturePick` for those).
 *
 * Why this exists: Coach was freelancing trade pricing for startup
 * picks because no scale was plumbed. Result: "offer 6.2 for 4.3"
 * confidently proposed as a fair ask when KTC says pick 39 ≈ 2x pick 62.
 * Any pick value here, even rough, makes the LLM contradict the data
 * on the table rather than make up numbers from nothing.
 *
 * Piecewise-linear interpolation between anchor points. Anchors derived
 * from KTC startup-pick chart 2026-04-22:
 *   pick 1   ≈ 100   (1.01)
 *   pick 12  ≈ 83    (1.12)
 *   pick 24  ≈ 62    (2.12)
 *   pick 36  ≈ 45    (3.12)
 *   pick 48  ≈ 34    (4.12)
 *   pick 60  ≈ 25    (5.12)
 *   pick 84  ≈ 15    (7.12)
 *   pick 120 ≈ 8     (10.12)
 *   pick 150+ ≈ 3-5  (13+)
 *
 * Re-anchor when the gap to KTC exceeds ±15% on representative picks.
 * Don't shave decimals; the precision isn't there.
 */
export function startupPickValue(overallPick: number): number {
  // Re-anchored 2026-04-25 per audit finding "12-24 segment is the
  // highest-drift region." Source: FantasyPros April 2026 dynasty
  // trade value chart, normalized to 100 for pick 1.01. Reference
  // anchors:
  //   1.01: 100   1.06: 87   1.12: 73
  //   2.01: 67    2.06: 52   2.12: 41   <- this segment was 16+ pts off
  //   3.01: 38    3.06: 30   3.12: 22
  //   4.12: ~14   5.12: ~10  7.12: ~6   10.12: ~4   13+: ~2
  //
  // Round-turn premium (1.12 → 2.01) baked in: snake-turn back-to-
  // back picks command a small bonus over the linear extrapolation.
  // Same for 2.12 → 3.01 (smaller).
  if (overallPick <= 1) return 100;
  if (overallPick <= 12) return 100 - (overallPick - 1) * 2.45; // 100 → 73
  if (overallPick <= 13) return 67; // turn premium 1.12 (73) → 2.01 (67)
  if (overallPick <= 24) return 67 - (overallPick - 13) * 2.36; // 67 → 41
  if (overallPick <= 25) return 38; // turn premium 2.12 (41) → 3.01 (38)
  if (overallPick <= 36) return 38 - (overallPick - 25) * 1.45; // 38 → 22
  if (overallPick <= 48) return Math.max(14, 22 - (overallPick - 36) * 0.67); // 22 → 14
  if (overallPick <= 60) return Math.max(10, 14 - (overallPick - 48) * 0.33); // 14 → 10
  if (overallPick <= 84) return Math.max(6, 10 - (overallPick - 60) * 0.17); // 10 → 6
  if (overallPick <= 120) return Math.max(4, 6 - (overallPick - 84) * 0.06); // 6 → 4
  return Math.max(2, 4 - (overallPick - 120) * 0.02); // tail
}

// Default Sleeper rookie-draft round count when we can't read it from
// draft.settings.rounds. 4 is the modal dynasty league setup.
export const DEFAULT_ROOKIE_ROUNDS = 4;

// Rookie drafts realistically run 4-6 rounds. Startup drafts run 20+.
// When the active draft is a STARTUP, snap.draft.rounds returns that
// big number and using it for future-pick enumeration produces absurd
// counts (e.g., "150 future picks owned"). Cap so we always treat the
// future-pick horizon as a rookie-draft horizon.
const MAX_PLAUSIBLE_ROOKIE_ROUNDS = 6;

/**
 * Resolve the rookie-round count to use for future-pick enumeration.
 * Falls back to DEFAULT_ROOKIE_ROUNDS when the source rounds is missing
 * or implausibly large (likely a startup-draft setting bleeding through).
 */
export function resolveRookieRounds(rawRounds: number | null | undefined): number {
  if (typeof rawRounds !== "number" || rawRounds <= 0) {
    return DEFAULT_ROOKIE_ROUNDS;
  }
  if (rawRounds > MAX_PLAUSIBLE_ROOKIE_ROUNDS) return DEFAULT_ROOKIE_ROUNDS;
  return rawRounds;
}

export function valueForFuturePick(
  round: number,
  yearOffset: number,
): number {
  if (yearOffset < 1 || yearOffset > FUTURE_PICK_HORIZON) return 0;
  const base = FUTURE_PICK_VALUE_BY_ROUND[round] ?? FUTURE_PICK_VALUE_LATE;
  const decay = FUTURE_PICK_YEAR_DECAY[yearOffset] ?? 0;
  return base * decay;
}

export type OwnedPick = { season: string; round: number; count: number };

export function computeOwnedFuturePicks(args: {
  rosterId: number;
  rosterIds: number[];
  tradedPicks: TradedPick[];
  leagueSeason: string;
  rounds: number;
}): OwnedPick[] {
  const { rosterId, rosterIds, tradedPicks, leagueSeason, rounds } = args;
  const currentYear = parseInt(leagueSeason, 10);
  if (!Number.isFinite(currentYear) || rounds <= 0) return [];
  // Trade override map: (season, round, original_owner) → current_owner.
  // Picks not in this map default to original_owner == roster.roster_id.
  const overrides = new Map<string, number>();
  for (const t of tradedPicks) {
    overrides.set(
      `${t.season}:${t.round}:${t.original_owner}`,
      t.current_owner,
    );
  }
  const counts = new Map<string, number>();
  for (let yr = currentYear + 1; yr <= currentYear + FUTURE_PICK_HORIZON; yr++) {
    const season = String(yr);
    for (let round = 1; round <= rounds; round++) {
      for (const rid of rosterIds) {
        const key = `${season}:${round}:${rid}`;
        const owner = overrides.get(key) ?? rid;
        if (owner === rosterId) {
          const k = `${season}:${round}`;
          counts.set(k, (counts.get(k) ?? 0) + 1);
        }
      }
    }
  }
  return Array.from(counts.entries())
    .map(([k, count]) => {
      const [season, roundStr] = k.split(":");
      return { season, round: Number(roundStr), count };
    })
    .sort(
      (a, b) =>
        a.season.localeCompare(b.season) || a.round - b.round,
    );
}

/**
 * One season's picks a roster owns, each with its ORIGINAL owner (whose
 * finish sets the draft slot). Same override rule as
 * computeOwnedFuturePicks, kept per pick instead of counted.
 */
export function ownedPicksWithOrigin(args: {
  rosterId: number;
  rosterIds: number[];
  tradedPicks: TradedPick[];
  season: string;
  rounds: number;
}): Array<{ season: string; round: number; original_owner: number }> {
  const overrides = new Map<string, number>();
  for (const t of args.tradedPicks) overrides.set(`${t.season}:${t.round}:${t.original_owner}`, t.current_owner);
  const out: Array<{ season: string; round: number; original_owner: number }> = [];
  for (let round = 1; round <= args.rounds; round++) {
    for (const rid of args.rosterIds) {
      if ((overrides.get(`${args.season}:${round}:${rid}`) ?? rid) === args.rosterId) out.push({ season: args.season, round, original_owner: rid });
    }
  }
  return out;
}

/**
 * Expected dynasty value of the rookie produced by a future pick,
 * post-NFL-draft. Used by the contender-outlook forecast to materialize
 * "the player this pick becomes" once the pick has landed in some prior
 * year, then age that player forward via the position age curve.
 *
 * Hit-rate priors (top-24 seasonal finish, years 1-3 inclusive,
 * blended across positions):
 *   R1 ≈ 50%, R2 ≈ 30%, R3 ≈ 15%, R4+ ≈ 6%.
 * Sources: The Dynasty Guru "How Often Do Rookie Picks Hit?" (45.8%
 * R1, 30.6% R2), IDP Show 2018-2022 update (56% R1, 33.3% R2),
 * Campus2Canton WR-only data (48.7% R1 WR top-24). These are
 * multi-year hit windows, not year-1-only; the prior "top-24 year 1"
 * framing was undercounting hits per the assumption auditor's
 * 2026-04-22 review (audit:specific). Coarse blends across
 * QB/RB/WR/TE; v2 will split by position.
 *
 * If-hit value (100) anchors to a typical top-24 post-rookie-year
 * dynasty value on the scout's 180-point scale (top-24 mean of the
 * KTC class median; well above replacement, below the elite ceiling).
 * If-miss value (15) is "waiver-wire-replaceable" residual. Hit-rate
 * weighted:
 *   R1  = 0.50*100 + 0.50*15 = 57.5
 *   R2  = 0.30*100 + 0.70*15 = 40.5
 *   R3  = 0.15*100 + 0.85*15 = 27.75
 *   R4+ = 0.06*100 + 0.94*15 = 20.1
 *
 * Class-strength + format multipliers (passed in by caller) layer on
 * top so a 2027 pick worth more in the SF market gets the same lift
 * as `valueForFuturePick` already grants.
 */
const ROOKIE_HIT_RATE_BY_ROUND: Record<number, number> = {
  1: 0.50,
  2: 0.30,
  3: 0.15,
};
const ROOKIE_HIT_RATE_LATE = 0.06;
const ROOKIE_HIT_VALUE = 100;
const ROOKIE_MISS_VALUE = 15;

export function expectedRookieValue(
  round: number,
  classStrengthMultiplier: number,
  formatMultiplier: number,
): number {
  const hitRate =
    ROOKIE_HIT_RATE_BY_ROUND[round] ?? ROOKIE_HIT_RATE_LATE;
  const blended =
    hitRate * ROOKIE_HIT_VALUE + (1 - hitRate) * ROOKIE_MISS_VALUE;
  return blended * classStrengthMultiplier * formatMultiplier;
}

export function totalFuturePickValue(
  picks: OwnedPick[],
  leagueSeason: string,
  formatMultiplier: number,
): number {
  const currentYear = parseInt(leagueSeason, 10);
  if (!Number.isFinite(currentYear)) return 0;
  let total = 0;
  for (const p of picks) {
    const yr = parseInt(p.season, 10);
    if (!Number.isFinite(yr)) continue;
    const classStrength = CLASS_STRENGTH_MULTIPLIER[p.season] ?? 1.0;
    total +=
      valueForFuturePick(p.round, yr - currentYear) *
      p.count *
      classStrength *
      formatMultiplier;
  }
  return total;
}

/** A projected rookie-draft slot range: `lo === hi` for a team alone on its record. */
export interface ProjectedSlot {
  lo: number;
  hi: number;
}

/**
 * What a projected slot is ordered by. "record": worst record first (the
 * default, and every league whose rule we could not detect). "max_points":
 * lowest max potential points first, for a league whose last rookie draft
 * followed max points (`loadDraftOrderRule`, #786: Dynasty Disasters).
 */
export type DraftSlotBasis = "record" | "max_points";

/**
 * The one choice of basis for a snapshot: max points only when the league's
 * detected rule is max points AND every roster carries its max points, so the
 * order and its label never disagree. Everything else reads record.
 */
export function draftSlotBasisFor(snap: {
  draft_order?: { rule: string } | null;
  rosters: ReadonlyArray<{ max_points?: number | null }>;
}): DraftSlotBasis {
  return snap.draft_order?.rule === "max_points" && snap.rosters.length > 0 && snap.rosters.every((r) => typeof r.max_points === "number")
    ? "max_points"
    : "record";
}

/** "1,956.3": a max-points total the way Sleeper's standings print it. */
export function maxPointsWords(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/**
 * The words every surface prints beside a projected slot: "by current
 * standings" / "by final record" for record order, "by max points so far" /
 * "by final max points" for a max-points league. One source, so a slot is
 * never ordered one way and labelled another.
 */
export function slotBasisWords(basis: DraftSlotBasis, opts: { final?: boolean } = {}): string {
  if (basis === "max_points") return opts.final ? "by final max points" : "by max points so far";
  return opts.final ? "by final record" : "by current standings";
}

/**
 * Where each team's NEXT rookie-draft 1st projects to land (council #258,
 * Isaiah's Sam and Vic seats: "your 2027 1sts: projected slots 1, 4 and 9").
 * Record basis: the worst record picks first; teams level on record share a
 * range ("1.01 or 1.02"), since the snapshot carries no points tiebreak.
 * Max-points basis (#786): the lowest max potential points picks first, for
 * the leagues whose last rookie draft followed that rule.
 *
 * A projection, not the league's draft order: every surface labels it with
 * `slotBasisWords`. Null before any game is played.
 *
 * The one source for a projected slot; never re-rank records inline.
 */
export function projectedDraftSlots(
  rosters: ReadonlyArray<{ roster_id: number; wins: number; losses: number; ties: number; max_points?: number | null }>,
  basis: DraftSlotBasis = "record",
): Map<number, ProjectedSlot> | null {
  const pct = (r: { wins: number; losses: number; ties: number }) => {
    const g = r.wins + r.losses + r.ties;
    return g > 0 ? (r.wins + 0.5 * r.ties) / g : null;
  };
  if (rosters.length === 0 || rosters.some((r) => pct(r) == null)) return null;
  const keyOf =
    basis === "max_points" && rosters.every((r) => typeof r.max_points === "number")
      ? (r: (typeof rosters)[number]) => r.max_points as number
      : (r: (typeof rosters)[number]) => pct(r) as number;
  const out = new Map<number, ProjectedSlot>();
  for (const r of rosters) {
    const mine = keyOf(r);
    const worse = rosters.filter((o) => keyOf(o) < mine).length;
    const level = rosters.filter((o) => o.roster_id !== r.roster_id && keyOf(o) === mine).length;
    out.set(r.roster_id, { lo: worse + 1, hi: worse + 1 + level });
  }
  return out;
}

/** "1.01", "1.01 or 1.02", "1.04 to 1.06": a projected slot the way managers say it. */
export function slotLabel(s: ProjectedSlot, round = 1): string {
  const at = (n: number) => `${round}.${String(n).padStart(2, "0")}`;
  if (s.lo === s.hi) return at(s.lo);
  return s.hi - s.lo === 1 ? `${at(s.lo)} or ${at(s.hi)}` : `${at(s.lo)} to ${at(s.hi)}`;
}
