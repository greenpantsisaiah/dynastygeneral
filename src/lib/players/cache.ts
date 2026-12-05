import { sleeperPlayerSchema, type SleeperPlayer } from "@/lib/sleeper/schemas";
import { playerPosition } from "@/lib/strategy/archetypes/schema";

/**
 * Player metadata cache.
 *
 * Sleeper's /players/nfl dump is ~5MB and should be pulled at most once per
 * day (per Sleeper's guidance). This module fetches lazily on first use,
 * stores in memory, and refreshes after TTL.
 *
 * TTL is configurable via the PLAYERS_CACHE_TTL_MINUTES env var. Default
 * is 60 minutes (down from the original 24h) so the NFL Draft window
 * (rookies flipping team:null -> drafted state hourly) doesn't show
 * day-stale data. During a serverless cold start the cache is empty
 * regardless, so the actual upstream call rate is bounded by warm-instance
 * lifetime rather than TTL.
 *
 * For immediate refresh (e.g. between draft rounds), call
 * `forceRefreshPlayers()` from the admin endpoint instead of waiting for
 * TTL.
 *
 * Never ship this map to the client. It is server-only. Use the lookup
 * helpers to resolve a small number of player_ids per request.
 */

const DEFAULT_TTL_MINUTES = 60;
const TTL_MINUTES = (() => {
  const raw = process.env.PLAYERS_CACHE_TTL_MINUTES;
  if (!raw) return DEFAULT_TTL_MINUTES;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TTL_MINUTES;
})();
const TTL_MS = TTL_MINUTES * 60 * 1000;
const BASE = "https://api.sleeper.app/v1";

type CacheEntry = {
  players: Map<string, SleeperPlayer>;
  fetchedAt: number;
  /** Lazily built by `positionalSearchRanks`, once per cache entry. */
  positionalRanks?: Map<string, number>;
};

let cache: CacheEntry | null = null;
let inflight: Promise<CacheEntry> | null = null;

// Per-entry parse with skip-on-fail. The Sleeper /players/nfl payload
// is ~5MB with 10k+ rows, and during the NFL Draft window rookies
// flip state in real time (team:null → drafted, status churn, new
// rows added). An all-or-nothing safeParse on the whole record was
// rejecting the entire payload when any single row was non-conforming
// (e.g. a new IDP entry missing player_id, an `age` arriving as a
// string). That poisoned the cache for the full 60-min TTL and
// silently emptied every downstream surface (snapshot, ranks,
// windows, contender, opponents) on every league hub. Per INVARIANTS
// rookie data is unstable mid-draft; we now log + drop bad rows
// instead of failing the whole fetch. Cap the warn log at a small
// number to avoid log floods if the schema needs a real update.
const MAX_PARSE_WARNINGS = 5;

async function fetchPlayers(): Promise<CacheEntry> {
  // 20s timeout: slightly longer than the standard 15s because the
  // /players/nfl payload is ~5MB and slow cold starts on Sleeper have
  // been observed at 10-12s. This route bypasses `sleeperGet` (which
  // applies its own timeout) so we set one explicitly here per
  // SECURITY.md.
  const res = await fetch(`${BASE}/players/nfl`, {
    // Prevent Next.js from baking this into a static cache; our in-memory
    // TTL is the source of truth.
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Sleeper /players/nfl failed: ${res.status}`);
  }
  const json = (await res.json()) as unknown;
  if (json === null || typeof json !== "object" || Array.isArray(json)) {
    throw new Error(
      "Sleeper /players/nfl returned non-object payload; cache fetch aborted",
    );
  }
  const players = new Map<string, SleeperPlayer>();
  let bad = 0;
  let warned = 0;
  for (const [id, raw] of Object.entries(json as Record<string, unknown>)) {
    const r = sleeperPlayerSchema.safeParse(raw);
    if (r.success) {
      players.set(id, r.data);
    } else {
      bad++;
      if (warned < MAX_PARSE_WARNINGS) {
        warned++;
        console.warn(
          `[players:skip] ${id}: ${r.error.issues[0]?.message ?? "unknown"}`,
        );
      }
    }
  }
  if (bad > 0) {
    console.warn(
      `[players:cache] skipped ${bad} non-conforming row(s) of ${players.size + bad} total`,
    );
  }
  return { players, fetchedAt: Date.now() };
}

async function getCache(): Promise<CacheEntry> {
  const fresh = cache && Date.now() - cache.fetchedAt < TTL_MS;
  if (fresh && cache) return cache;
  if (inflight) return inflight;
  inflight = fetchPlayers()
    .then((entry) => {
      cache = entry;
      return entry;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function resolvePlayers(
  ids: readonly string[],
): Promise<Map<string, SleeperPlayer>> {
  if (ids.length === 0) return new Map();
  const { players } = await getCache();
  const out = new Map<string, SleeperPlayer>();
  for (const id of ids) {
    const p = players.get(id);
    if (p) out.set(id, p);
  }
  return out;
}

export async function resolvePlayer(
  id: string,
): Promise<SleeperPlayer | null> {
  const { players } = await getCache();
  return players.get(id) ?? null;
}

/**
 * Position rank by Sleeper search_rank across the WHOLE player pool:
 * 1 = the best-ranked QB (or RB, WR, ...) in the NFL, not in one league.
 * `search_rank` is a global rank over every position, so "search_rank <=
 * 12" is NOT "a top-12 RB" (no TE ever ranks inside the top 6 overall).
 * The archetype fit signals read "top N at position" through this map
 * (snapshot `position_ranks`). Bug 2026-12-05: the global rank made every
 * "no elite TE" gate pass for every team and every "elite TE" signal fail,
 * so TE Tandem / TE Streamer labeled nearly every roster. Players with no
 * positive search_rank or no fantasy position get no rank.
 */
export async function positionalSearchRanks(): Promise<Map<string, number>> {
  const entry = await getCache();
  if (entry.positionalRanks) return entry.positionalRanks;
  const byPos = new Map<string, Array<{ id: string; rank: number }>>();
  for (const [id, p] of entry.players) {
    const pos = playerPosition(p);
    if (!pos || typeof p.search_rank !== "number" || p.search_rank <= 0) continue;
    const list = byPos.get(pos) ?? [];
    list.push({ id, rank: p.search_rank });
    byPos.set(pos, list);
  }
  const out = new Map<string, number>();
  for (const list of byPos.values()) {
    list.sort((a, b) => a.rank - b.rank);
    list.forEach((x, i) => out.set(x.id, i + 1));
  }
  entry.positionalRanks = out;
  return out;
}

/**
 * Internal: dump the full cached player pool as an array. Server-only.
 * Consumers should filter/rank before returning to the client. The full
 * pool is thousands of entries.
 */
export async function __dumpAllPlayers(): Promise<SleeperPlayer[]> {
  const { players } = await getCache();
  return [...players.values()];
}

/**
 * Force a fresh pull from Sleeper, bypassing TTL. Used by the admin
 * refresh endpoint during the NFL Draft window when rookies flip from
 * team:null to drafted state and we don't want to wait on TTL.
 *
 * Reuses the `inflight` lock so two concurrent admin POSTs don't
 * issue two concurrent ~5MB Sleeper pulls. Per security-audit
 * 2026-04-24 LOW: moot with one admin email today, but harden now
 * before the allow-list grows.
 *
 * Returns the number of players in the new cache and the elapsed ms so
 * callers can surface the result to the admin.
 */
export async function forceRefreshPlayers(): Promise<{
  count: number;
  elapsed_ms: number;
  fetched_at: string;
}> {
  const start = Date.now();
  // Piggyback on an already-running fetch if one is in flight; else
  // start a fresh one and replace the cache atomically.
  const promise =
    inflight ??
    fetchPlayers()
      .then((entry) => {
        cache = entry;
        return entry;
      })
      .finally(() => {
        inflight = null;
      });
  if (!inflight) inflight = promise;
  const entry = await promise;
  return {
    count: entry.players.size,
    elapsed_ms: Date.now() - start,
    fetched_at: new Date(entry.fetchedAt).toISOString(),
  };
}

/**
 * Cache state for diagnostics. Returns null when nothing is cached yet.
 */
export function getCacheStatus(): {
  player_count: number;
  fetched_at: string;
  age_ms: number;
  ttl_minutes: number;
} | null {
  if (!cache) return null;
  return {
    player_count: cache.players.size,
    fetched_at: new Date(cache.fetchedAt).toISOString(),
    age_ms: Date.now() - cache.fetchedAt,
    ttl_minutes: TTL_MINUTES,
  };
}

export type HumanPlayer = {
  id: string;
  name: string;
  position: string | null;
  team: string | null;
  age: number | null;
  yearsExp: number | null;
};

export function humanize(p: SleeperPlayer): HumanPlayer {
  const combined = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
  const name = p.full_name ?? (combined || p.player_id);
  return {
    id: p.player_id,
    name: name || p.player_id,
    position: p.position ?? null,
    team: p.team ?? null,
    age: typeof p.age === "number" ? p.age : null,
    yearsExp: typeof p.years_exp === "number" ? p.years_exp : null,
  };
}

export function formatPlayerShort(p: HumanPlayer): string {
  const parts: string[] = [p.name];
  const tail: string[] = [];
  if (p.position) tail.push(p.position);
  if (p.team) tail.push(p.team);
  if (p.age != null) tail.push(`age ${p.age}`);
  if (tail.length) parts.push(`(${tail.join(", ")})`);
  return parts.join(" ");
}
