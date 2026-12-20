/**
 * Dynasty player VALUES cache (KTC-equivalent, FantasyCalc-sourced).
 * Server-only.
 *
 * Why this exists: per dynasty-trade-realism-tester audit 2026-04-24,
 * Coach was freelancing player-for-player trade math because no value
 * scale was plumbed (only pick values were). Result: confident-but-
 * wrong trade asks that destroy user trust faster than any other
 * failure mode. Player KTC values bind the LLM's trade reasoning to
 * real numbers; receiving side must stay within ±15% of sending side
 * (the trade-realism rule in `system-prompt.ts`).
 *
 * Data source: FantasyCalc public API
 *   https://api.fantasycalc.com/values/current?isDynasty=true&numQbs=N&numTeams=12&ppr=N
 *
 * Free, no auth, no scrape required. KTC and FantasyCalc agree to
 * within ~5-10% on top-200 players (consensus dynasty market). The
 * 0-100 scale is normalized so it composes arithmetically with the
 * pick-value scale (`startupPickValue` / `valueForFuturePick`).
 *
 * Mapping FantasyCalc players to Sleeper player_ids: by normalized
 * name + position, with team as a tiebreaker. The dataset is small
 * enough (~500 players) that a single linear pass per request is fine.
 *
 * TTL: 24h. Dynasty values move slowly; the engine doesn't need
 * intra-day freshness here. Re-pull triggers on cache miss or expiry.
 */

import { z } from "zod";
import { __dumpAllPlayers } from "./cache";

const TTL_MS = 24 * 60 * 60 * 1000;
const FANTASYCALC_BASE = "https://api.fantasycalc.com";

// Format variants we'll cache. Keyed by `${numQbs}:${ppr}` so that a
// 1QB-PPR league and a SF-half-PPR league have separate caches; the
// this-season (redraft) set is prefixed `redraft:` (see `valueSetKey`).
type FormatKey = string; // e.g. "1:1", "2:1", "1:0.5", "redraft:1:0.5"

/**
 * Which market a league is priced on (CANONICAL, CANONICAL_SOURCES.md
 * "Value set by league type"). A dynasty or keeper roster carries over, so
 * it reads the dynasty market (FantasyCalc `isDynasty=true`). A redraft or
 * best ball roster resets after this season, so it reads the this-season
 * market (`isDynasty=false`, same endpoint). Every value-ranked read (room
 * ranks, startable counts, lineup rank, trade pricing) follows from the one
 * value map priced on this set, so a surface never re-decides it.
 *
 * Bug class avoided: incident #965 (2026-12-20). Imaginary Football (redraft,
 * 1 seed) read "0 startable QBs" and "Lineup rank 7/10" because the dynasty
 * market put rookies above his starting QB, while the same page said his QB
 * beat every free agent.
 */
export type ValueSet = "dynasty" | "redraft";

export function valueSetFor(league: {
  league_type: "redraft" | "keeper" | "dynasty";
  league_settings?: { best_ball: boolean };
}): ValueSet {
  return league.league_settings?.best_ball || league.league_type === "redraft" ? "redraft" : "dynasty";
}

/** Cache and snapshot key for one FantasyCalc value set. */
export function valueSetKey(numQbs: number, ppr: number, set: ValueSet = "dynasty"): string {
  return set === "redraft" ? `redraft:${numQbs}:${ppr}` : `${numQbs}:${ppr}`;
}

const fantasyCalcEntrySchema = z
  .object({
    player: z
      .object({
        name: z.string(),
        position: z.string().nullable().optional(),
        maybeTeam: z.string().nullable().optional(),
        sleeperId: z.string().nullable().optional(),
      })
      .passthrough(),
    value: z.number(),
    overallRank: z.number().nullable().optional(),
    positionRank: z.number().nullable().optional(),
  })
  .passthrough();

const fantasyCalcResponseSchema = z.array(fantasyCalcEntrySchema);
export type FantasyCalcEntry = z.infer<typeof fantasyCalcEntrySchema>;

export type PlayerValue = {
  player_id: string; // Sleeper player_id
  name: string;
  position: string | null;
  team: string | null;
  // 0-100 normalized value. Top dynasty player ≈ 100.
  value: number;
  // Original FantasyCalc value for debugging / re-anchoring.
  raw_value: number;
  overall_rank: number | null;
  position_rank: number | null;
};

type CacheEntry = {
  byPlayerId: Map<string, PlayerValue>;
  byNamePosKey: Map<string, PlayerValue>;
  fetchedAt: number;
  // Top-of-dataset value used to scale to 0-100. Surfaced so consumers
  // can re-anchor or debug if FantasyCalc shifts their internal scale.
  scale_max: number;
  /** Future rookie picks on the same 0-100 scale (see `futurePickKey`). */
  pickValues: Map<string, number>;
};

const cache = new Map<FormatKey, CacheEntry>();
const inflight = new Map<FormatKey, Promise<CacheEntry>>();

function formatKey(numQbs: 1 | 2, ppr: number, set: ValueSet): FormatKey {
  return valueSetKey(numQbs, ppr, set);
}

/**
 * Normalized name + position key. FantasyCalc and Sleeper sometimes
 * disagree on suffixes ("Jr.", "II"), apostrophes, or accented chars.
 * Strip non-letters, lowercase, suffix the position so "Mike Williams"
 * (WR) and "Mike Williams" (DE) don't collide.
 */
function nameKey(name: string, position: string | null): string {
  const cleanName = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .replace(/[^a-z]/g, "");
  const cleanPos = (position ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  return `${cleanName}|${cleanPos}`;
}

async function fetchValues(
  numQbs: 1 | 2,
  ppr: number,
  set: ValueSet,
): Promise<CacheEntry> {
  const url = `${FANTASYCALC_BASE}/values/current?isDynasty=${set === "dynasty"}&numQbs=${numQbs}&numTeams=12&ppr=${ppr}`;
  // 15s timeout per SECURITY.md. A hanging FantasyCalc otherwise ties
  // up the Vercel function for the full maxDuration of any caller
  // (Coach / briefings / hub), so a slow upstream becomes an
  // availability incident.
  const res = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(
      `FantasyCalc ${set} values (${numQbs}QB, ppr=${ppr}) failed: ${res.status}`,
    );
  }
  const json = (await res.json()) as unknown;
  const parsed = fantasyCalcResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `FantasyCalc values did not match schema: ${parsed.error.message}`,
    );
  }

  // Build a Sleeper-name lookup so we can fall back when FantasyCalc's
  // sleeperId field is missing (it often is for older entries). Single
  // pass over the player cache; ~10k entries.
  const allSleeper = await __dumpAllPlayers();
  const sleeperByNameKey = new Map<string, { id: string; team: string | null }>();
  for (const p of allSleeper) {
    const fullName =
      `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() ||
      p.full_name ||
      "";
    if (!fullName) continue;
    const key = nameKey(fullName, p.position ?? null);
    // First occurrence wins; Sleeper often has duplicate name+pos
    // (different team across years). The active-NFL-player filter
    // upstream usually already trimmed retirees.
    if (!sleeperByNameKey.has(key)) {
      sleeperByNameKey.set(key, { id: p.player_id, team: p.team ?? null });
    }
  }

  const { byPlayerId, byNamePosKey, scale_max, pickValues } = normalizeFantasyCalcValues(
    parsed.data,
    (key) => sleeperByNameKey.get(key) ?? null,
  );
  return { byPlayerId, byNamePosKey, fetchedAt: Date.now(), scale_max, pickValues };
}

/**
 * Pure half of the FantasyCalc fetch: raw FantasyCalc entries -> the 0-100
 * normalized PlayerValue maps every surface reads. Exported so the value
 * sanity test (evals/value-sanity.test.ts) runs the exact production
 * normalization against the committed real-league snapshot, offline.
 * `fallbackSleeper` resolves a name+position key when FantasyCalc carries
 * no sleeperId.
 */
export function normalizeFantasyCalcValues(
  entries: FantasyCalcEntry[],
  fallbackSleeper: (key: string) => { id: string; team: string | null } | null = () => null,
): {
  byPlayerId: Map<string, PlayerValue>;
  byNamePosKey: Map<string, PlayerValue>;
  scale_max: number;
  pickValues: Map<string, number>;
} {
  const sleeperByNameKey = { get: fallbackSleeper };
  // Find the top value to normalize to 0-100. Use top-3 average so a
  // single outlier (rookie with anomalous early value) doesn't
  // compress everyone else.
  const sorted = [...entries].sort((a, b) => b.value - a.value);
  const topThree = sorted.slice(0, 3);
  const scaleMax =
    topThree.length > 0
      ? topThree.reduce((s, e) => s + e.value, 0) / topThree.length
      : 1;

  const byPlayerId = new Map<string, PlayerValue>();
  const byNamePosKey = new Map<string, PlayerValue>();
  const pickValues = new Map<string, number>();
  for (const entry of entries) {
    if ((entry.player.position ?? "").toUpperCase() === "PICK") {
      // "2027 1st" (slot unknown) and, for the next draft only,
      // "2027 1st (Late)" etc. (slot by the original owner's finish).
      const m = FANTASYCALC_PICK_NAME.exec(entry.player.name.trim());
      if (m) {
        const tier = m[3] ? (m[3].toLowerCase() as PickTier) : undefined;
        pickValues.set(futurePickKey(m[1], Number(m[2]), tier), Math.max(0, Math.min(100, Math.round((entry.value / scaleMax) * 100))));
      }
      continue;
    }
    const fcName = entry.player.name;
    const fcPos = entry.player.position ?? null;
    const fcTeam = entry.player.maybeTeam ?? null;
    const key = nameKey(fcName, fcPos);
    let sleeperId: string | null = entry.player.sleeperId ?? null;
    let resolvedTeam = fcTeam;
    if (!sleeperId) {
      const match = sleeperByNameKey.get(key);
      if (match) {
        sleeperId = match.id;
        resolvedTeam = resolvedTeam ?? match.team;
      }
    }
    if (!sleeperId) continue;
    const normalized = Math.round((entry.value / scaleMax) * 100);
    const pv: PlayerValue = {
      player_id: sleeperId,
      name: fcName,
      position: fcPos,
      team: resolvedTeam,
      value: Math.max(0, Math.min(100, normalized)),
      raw_value: entry.value,
      overall_rank: entry.overallRank ?? null,
      position_rank: entry.positionRank ?? null,
    };
    byPlayerId.set(sleeperId, pv);
    byNamePosKey.set(key, pv);
  }

  return { byPlayerId, byNamePosKey, scale_max: scaleMax, pickValues };
}

/** FantasyCalc's future pick name, e.g. "2027 1st" or "2027 1st (Late)". */
const FANTASYCALC_PICK_NAME = /^(\d{4}) (\d+)(?:st|nd|rd|th)(?: \((Early|Mid|Late)\))?$/;

export type PickTier = "early" | "mid" | "late";

/** Key for a future rookie pick in `pickValues`; tiered keys exist for the next draft only. */
export function futurePickKey(season: string, round: number, tier?: PickTier): string {
  return tier ? `${season}:${round}:${tier}` : `${season}:${round}`;
}

/**
 * Market value of future rookie picks (season + round, slot unknown) on
 * the same 0-100 scale as players: FantasyCalc prices picks in the same
 * feed as players, so one normalization puts both on one scale. Keyed by
 * `futurePickKey`. `marketById` is the players' market value from the SAME
 * fetch, so a caller can align picks to the scoring seam
 * (`alignPicksToScoring` in value-mode.ts). Empty maps when FantasyCalc is
 * unreachable (callers then name no pick).
 */
export async function resolveFuturePickValues(args: {
  isSuperflex: boolean;
  isPpr: boolean;
  isHalfPpr: boolean;
}): Promise<{ picks: Map<string, number>; marketById: Map<string, number> }> {
  const numQbs = args.isSuperflex ? 2 : 1;
  const ppr = args.isPpr ? 1 : args.isHalfPpr ? 0.5 : 0;
  try {
    // Future rookie picks exist only in leagues that carry over: always the dynasty set.
    const entry = await getPlayerValues({ numQbs, ppr, valueSet: "dynasty" });
    return { picks: entry.pickValues, marketById: new Map([...entry.byPlayerId].map(([id, v]) => [id, v.value])) };
  } catch {
    return { picks: new Map(), marketById: new Map() };
  }
}

export async function getPlayerValues(args: {
  numQbs: 1 | 2;
  ppr: number;
  /** Defaults to the dynasty set; a league caller passes `valueSetFor(snap)`. */
  valueSet?: ValueSet;
}): Promise<CacheEntry> {
  const set = args.valueSet ?? "dynasty";
  const key = formatKey(args.numQbs, args.ppr, set);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) return cached;
  const existing = inflight.get(key);
  if (existing) return existing;
  const promise = fetchValues(args.numQbs, args.ppr, set)
    .then((entry) => {
      cache.set(key, entry);
      return entry;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

/**
 * Resolve a list of Sleeper player_ids to player values, keyed by id.
 * Missing entries are simply absent from the returned map; callers
 * decide whether to fall back to ADP-based proxy or skip entirely.
 *
 * Format args derived from the league snapshot:
 *   isSuperflex → numQbs = 2 (else 1)
 *   isPpr       → ppr = 1
 *   isHalfPpr   → ppr = 0.5
 *   else        → ppr = 0 (standard)
 */
// TE-premium multiplier applied to TE values when the league has
// TE-premium scoring. FantasyCalc's API doesn't expose a TE-premium
// parameter (cache key is numQbs:ppr only), so the values returned
// are standard-PPR baseline. Without this multiplier, the Coach's
// trade-math systematically undervalues TEs in TE-premium leagues:
// Tucker Kraft at value 58 in standard is worth meaningfully more
// in TE-premium, and a Coach proposal that asks 0.6× of his
// standard value would have looked "fair" without the bump.
//
// 1.18 reflects the rough KTC-vs-Sleeper-ADP delta dynasty
// communities observe in moderate TE-premium (1.5 PPR for TEs vs 1
// for WR/RB). Heavy TE-prem (2.0 PPR for TE) trends higher; this is
// a conservative single multiplier rather than a tier-of-bonus
// scheme. Per dynasty-trade-realism-tester 2026-04-25.
const TE_PREMIUM_MULTIPLIER = 1.18;

export async function resolvePlayerValues(args: {
  ids: readonly string[];
  isSuperflex: boolean;
  isPpr: boolean;
  isHalfPpr: boolean;
  isTePremium?: boolean;
  /** Which market to price on (`valueSetFor`); defaults to dynasty. */
  valueSet?: ValueSet;
}): Promise<Map<string, PlayerValue>> {
  const numQbs = args.isSuperflex ? 2 : 1;
  const ppr = args.isPpr ? 1 : args.isHalfPpr ? 0.5 : 0;
  const out = new Map<string, PlayerValue>();
  if (args.ids.length === 0) return out;
  try {
    const entry = await getPlayerValues({ numQbs, ppr, valueSet: args.valueSet });
    for (const id of args.ids) {
      const v = entry.byPlayerId.get(id);
      if (!v) continue;
      if (
        args.isTePremium &&
        typeof v.position === "string" &&
        v.position.toUpperCase() === "TE"
      ) {
        out.set(id, {
          ...v,
          value: v.value * TE_PREMIUM_MULTIPLIER,
          raw_value: v.raw_value * TE_PREMIUM_MULTIPLIER,
        });
      } else {
        out.set(id, v);
      }
    }
  } catch (err) {
    // Non-fatal: callers degrade gracefully if values aren't available.
    console.error("[player-values:fetch]", err instanceof Error ? err.message : err);
  }
  return out;
}
