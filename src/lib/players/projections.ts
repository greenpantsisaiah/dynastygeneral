/**
 * Sleeper projections cache. Provides per-player ADP across all
 * dynasty/redraft variants. Server-only.
 *
 * Data source: api.sleeper.com/projections/nfl/{season}?season_type=regular.
 * This is the same endpoint that powers the ADP column in Sleeper's
 * draft UI. Format-aware variants returned per player:
 *   adp_dynasty            generic dynasty
 *   adp_dynasty_2qb        superflex / 2QB dynasty
 *   adp_dynasty_ppr        PPR dynasty
 *   adp_dynasty_half_ppr   half-PPR dynasty
 *   adp_dynasty_std        standard-scoring dynasty
 *   adp_2qb / adp_ppr / adp_std / adp_half_ppr   redraft variants
 *   adp_rookie             rookie-only drafts
 *
 * We pick the right ADP variant at request time based on the league
 * snapshot's format + scoring; consumers see one number that matches
 * what their Sleeper draft UI shows.
 *
 * Endpoint is unofficial but stable; we cache 6h to avoid hammering it.
 */

import { z } from "zod";

const TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const SLEEPER_BASE = "https://api.sleeper.com";

const projectionEntrySchema = z
  .object({
    player_id: z.string().nullable().optional(),
    stats: z
      .object({
        adp_dynasty: z.number().nullable().optional(),
        adp_dynasty_2qb: z.number().nullable().optional(),
        adp_dynasty_ppr: z.number().nullable().optional(),
        adp_dynasty_half_ppr: z.number().nullable().optional(),
        adp_dynasty_std: z.number().nullable().optional(),
        adp_2qb: z.number().nullable().optional(),
        adp_ppr: z.number().nullable().optional(),
        adp_half_ppr: z.number().nullable().optional(),
        adp_std: z.number().nullable().optional(),
        adp_rookie: z.number().nullable().optional(),
      })
      .nullable()
      .optional(),
  })
  .passthrough();

const projectionsResponseSchema = z.array(projectionEntrySchema);

// Per-player record we expose. `all` is the raw map so callers can
// pick a custom variant; `dynasty` is the most common dynasty value.
export type PlayerAdp = {
  player_id: string;
  // Variant scores (lower = drafted earlier = more valuable). Any can
  // be missing if Sleeper hasn't tagged that variant for this player.
  adp_dynasty: number | null;
  adp_dynasty_2qb: number | null;
  adp_dynasty_ppr: number | null;
  adp_dynasty_half_ppr: number | null;
  adp_dynasty_std: number | null;
  adp_2qb: number | null;
  adp_ppr: number | null;
  adp_half_ppr: number | null;
  adp_std: number | null;
  adp_rookie: number | null;
};

type CacheEntry = {
  byPlayerId: Map<string, PlayerAdp>;
  fetchedAt: number;
};

const cache = new Map<string, CacheEntry>(); // keyed by season
const inflight: Map<string, Promise<CacheEntry>> = new Map();

async function fetchProjections(season: string): Promise<CacheEntry> {
  // Pull QB/RB/WR/TE in one URL via multi-value query params.
  const params = new URLSearchParams();
  params.set("season_type", "regular");
  params.set("order_by", "adp");
  for (const pos of ["QB", "RB", "WR", "TE"]) {
    params.append("position[]", pos);
  }
  const url = `${SLEEPER_BASE}/projections/nfl/${encodeURIComponent(
    season,
  )}?${params.toString()}`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Sleeper projections ${season} failed: ${res.status}`);
  }
  const json = (await res.json()) as unknown;
  const parsed = projectionsResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `Sleeper projections ${season} did not match schema: ${parsed.error.message}`,
    );
  }
  const byPlayerId = new Map<string, PlayerAdp>();
  for (const entry of parsed.data) {
    const id = entry.player_id;
    if (!id) continue;
    const stats = entry.stats ?? {};
    byPlayerId.set(id, {
      player_id: id,
      adp_dynasty: stats.adp_dynasty ?? null,
      adp_dynasty_2qb: stats.adp_dynasty_2qb ?? null,
      adp_dynasty_ppr: stats.adp_dynasty_ppr ?? null,
      adp_dynasty_half_ppr: stats.adp_dynasty_half_ppr ?? null,
      adp_dynasty_std: stats.adp_dynasty_std ?? null,
      adp_2qb: stats.adp_2qb ?? null,
      adp_ppr: stats.adp_ppr ?? null,
      adp_half_ppr: stats.adp_half_ppr ?? null,
      adp_std: stats.adp_std ?? null,
      adp_rookie: stats.adp_rookie ?? null,
    });
  }
  return { byPlayerId, fetchedAt: Date.now() };
}

export async function getProjections(season: string): Promise<CacheEntry> {
  const cached = cache.get(season);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) return cached;
  const existing = inflight.get(season);
  if (existing) return existing;
  const promise = fetchProjections(season)
    .then((entry) => {
      cache.set(season, entry);
      return entry;
    })
    .finally(() => {
      inflight.delete(season);
    });
  inflight.set(season, promise);
  return promise;
}

// Pick the right ADP variant for a given league format + scoring set.
// Falls back through plausible defaults so we always return SOME number
// when one exists for the player.
export type AdpFormatKey = {
  isSuperflex: boolean;
  isPpr: boolean;
  isHalfPpr: boolean;
  isTePremium: boolean;
  // Rookies (years_exp === 0) get adp_rookie preference. Sleeper's
  // dynasty variants are sparse for unsigned rookies pre-NFL-draft;
  // adp_rookie is the only field consistently populated for them.
  isRookie?: boolean;
  // Player position. Optional but required for the TE-premium ADP
  // adjustment below: Sleeper does NOT publish a TE-premium ADP
  // variant, so we apply a downward multiplier to TE ADPs to compensate
  // for TE-premium drafts pulling TEs earlier than standard PPR ADP
  // suggests. Without it, TE ADPs in TE-premium leagues systematically
  // underestimate how early TEs go (and the engine's earned_value
  // rule reads the wrong scarcity signal).
  position?: string | null;
};

// Multiplier applied to TE ADPs in TE-premium leagues to compensate
// for the missing adp_dynasty_te_premium variant from Sleeper. 0.90
// shifts TE ADPs ~10% earlier, matching the asymmetric KTC value
// uplift (TE_PREMIUM_MULTIPLIER = 1.18 in players/values.ts) within
// reasonable calibration. Conservative single number rather than a
// tier-of-bonus scheme; refresh when we have ground-truth data on
// actual TE-premium league draft order.
const TE_PREMIUM_ADP_MULTIPLIER = 0.90;

/**
 * Pick the REDRAFT ADP variant for a league format. Redraft ADP is
 * literally purpose-built for "expected production this season" -
 * the entire fantasy industry's collective opinion on who will score
 * the most points in a single year. Used as the talent half of the
 * starter_talent signal: redraft ADP captures trades (Mike Evans
 * to a new team gets repriced), injury comebacks (market reflects
 * post-injury outlook), role promotions (WR2 to WR1 lifts ADP), and
 * rookies' year-1 outlook in one signal.
 *
 * Falls through SF -> scoring-specific -> PPR -> any-ppr. Returns
 * null when no redraft variant is populated for the player.
 */
export function pickRedraftAdpFromVariants(
  adp: PlayerAdp | undefined,
  fmt: AdpFormatKey,
): { value: number | null; variant: string } {
  if (!adp) return { value: null, variant: "none" };
  const candidates: Array<[number | null, string]> = [];
  if (fmt.isSuperflex) candidates.push([adp.adp_2qb, "redraft_2qb"]);
  if (fmt.isPpr) {
    candidates.push([adp.adp_ppr, "redraft_ppr"]);
  } else if (fmt.isHalfPpr) {
    candidates.push([adp.adp_half_ppr, "redraft_half_ppr"]);
  } else {
    candidates.push([adp.adp_std, "redraft_std"]);
  }
  // Final fallback: PPR is the most common scoring; if our
  // format-specific lookup missed, try PPR before giving up.
  candidates.push([adp.adp_ppr, "redraft_ppr_fallback"]);
  for (const [v, variant] of candidates) {
    if (v != null && Number.isFinite(v) && v < 999) {
      return { value: v, variant };
    }
  }
  return { value: null, variant: "none" };
}

/**
 * Expose every available ADP variant for a player. Per founder
 * feedback 2026-05-08: "your ADP and the ADP I'm used to seeing
 * are different planets. How would I even know that or see the
 * ADP it's referencing as such bargains?" Solution: stop hiding
 * variants behind a single resolved number; surface all of them so
 * the user can cross-reference against whatever variant their
 * Sleeper UI happens to default to.
 *
 * Returns an array of { variant, value, label } for every variant
 * Sleeper publishes. Variants with null / 999 sentinel are skipped.
 * Caller picks a small comparison set to render alongside the
 * format-matched primary.
 */
export type AdpVariantEntry = {
  variant: string;
  value: number;
  // User-facing label, e.g., "Dynasty SF" / "Dynasty 1QB" / "Rookie".
  // Voice A: terse, no jargon.
  label: string;
};

export const VARIANT_LABELS: Record<string, string> = {
  adp_dynasty: "Dynasty",
  adp_dynasty_2qb: "Dynasty SF",
  adp_dynasty_ppr: "Dynasty PPR",
  adp_dynasty_half_ppr: "Dynasty half-PPR",
  adp_dynasty_std: "Dynasty std",
  adp_2qb: "Redraft SF",
  adp_ppr: "Redraft PPR",
  adp_half_ppr: "Redraft half-PPR",
  adp_std: "Redraft std",
  adp_rookie: "Rookie pool",
};

/**
 * Plain name of an ADP source, the words Coach and the UI print ("Dynasty
 * SF ADP"), never the Sleeper key ("adp_dynasty_2qb" / "dynasty_2qb").
 * Accepts the key with or without the adp_ prefix and the TE-premium
 * suffix `pickAdpFromVariants` adds. Null when there is no ADP.
 * Bug: coach-eval q015 (2026-12-04, 2026-12-06) printed "adp_variant" because
 * the context carried only the key and the prompt told Coach to cite it.
 */
export function adpSourceLabel(variant: string | null | undefined): string | null {
  if (!variant || variant === "none") return null;
  const teAdj = variant.endsWith("_te_premium_adj");
  const base = teAdj ? variant.slice(0, -"_te_premium_adj".length) : variant;
  const key = base.startsWith("adp_") ? base : `adp_${base}`;
  const label = VARIANT_LABELS[key] ?? base.replace(/_/g, " ");
  return `${label} ADP${teAdj ? ", TE premium adjusted" : ""}`;
}

export function getAllAdpVariants(
  adp: PlayerAdp | undefined,
): AdpVariantEntry[] {
  if (!adp) return [];
  const fields: Array<[keyof PlayerAdp, string]> = [
    ["adp_dynasty", "adp_dynasty"],
    ["adp_dynasty_2qb", "adp_dynasty_2qb"],
    ["adp_dynasty_ppr", "adp_dynasty_ppr"],
    ["adp_dynasty_half_ppr", "adp_dynasty_half_ppr"],
    ["adp_dynasty_std", "adp_dynasty_std"],
    ["adp_2qb", "adp_2qb"],
    ["adp_ppr", "adp_ppr"],
    ["adp_half_ppr", "adp_half_ppr"],
    ["adp_std", "adp_std"],
    ["adp_rookie", "adp_rookie"],
  ];
  const out: AdpVariantEntry[] = [];
  for (const [key, variant] of fields) {
    const v = adp[key];
    if (typeof v === "number" && Number.isFinite(v) && v < 999) {
      out.push({
        variant,
        value: v,
        label: VARIANT_LABELS[variant] ?? variant,
      });
    }
  }
  return out;
}

export function pickAdpFromVariants(
  adp: PlayerAdp | undefined,
  fmt: AdpFormatKey,
): { value: number | null; variant: string } {
  if (!adp) return { value: null, variant: "none" };

  // Preference order: most specific dynasty variant matching format,
  // then any dynasty variant, then redraft as last resort.
  const candidates: Array<[number | null, string]> = [];

  // Rookies: prefer rookie-draft ADP first. It's the most informative
  // signal for someone yet to play an NFL snap.
  if (fmt.isRookie) {
    candidates.push([adp.adp_rookie, "rookie"]);
  }

  if (fmt.isSuperflex) {
    candidates.push([adp.adp_dynasty_2qb, "dynasty_2qb"]);
  }
  if (fmt.isPpr) {
    candidates.push([adp.adp_dynasty_ppr, "dynasty_ppr"]);
  } else if (fmt.isHalfPpr) {
    candidates.push([adp.adp_dynasty_half_ppr, "dynasty_half_ppr"]);
  } else {
    candidates.push([adp.adp_dynasty_std, "dynasty_std"]);
  }
  candidates.push([adp.adp_dynasty, "dynasty"]);
  // Redraft fallbacks
  if (fmt.isSuperflex) candidates.push([adp.adp_2qb, "2qb"]);
  if (fmt.isPpr) candidates.push([adp.adp_ppr, "ppr"]);
  else if (fmt.isHalfPpr) candidates.push([adp.adp_half_ppr, "half_ppr"]);
  else candidates.push([adp.adp_std, "std"]);

  for (const [v, variant] of candidates) {
    // Skip Sleeper's "999" sentinel and null/undefined
    if (v != null && Number.isFinite(v) && v < 999) {
      // TE-premium adjustment: in TE-premium leagues, TEs go earlier
      // than standard PPR ADP shows. Apply only to TE position.
      if (
        fmt.isTePremium &&
        typeof fmt.position === "string" &&
        fmt.position.toUpperCase() === "TE"
      ) {
        return {
          value: Math.round(v * TE_PREMIUM_ADP_MULTIPLIER),
          variant: `${variant}_te_premium_adj`,
        };
      }
      return { value: v, variant };
    }
  }
  return { value: null, variant: "none" };
}
