/**
 * Draft-capital reader (CANONICAL).
 *
 * Returns a `Sleeper player_id -> NFL overall draft pick` map, sourced
 * from production `player_signals.draft_pick_no` (populated by
 * `scripts/ingest-unlock-signals.ts`, founder-authorized 2026-05-26). The
 * inflection rookie-debut card's "Draft capital" signal reads this; the
 * signal renders `data_missing` when the map has no entry for a player.
 *
 * Built from the canonical `getPlayerSignalsMap()`, which already carries
 * the column, so draft capital costs no read of its own (#1018: a cold
 * instance paged the same table twice). That reader owns the 24-hour cache,
 * the in-flight dedupe and the failure log; a failed read gives an empty map.
 *
 * Server-only (the signals reader uses the service-role client). Never
 * imported in client components.
 *
 * Registered in `CANONICAL_SOURCES.md`. No surface re-reads
 * `player_signals.draft_pick_no` directly; consume this map.
 */

import { getPlayerSignalsMap } from "@/lib/players/player-signals";

type SignalsMap = Awaited<ReturnType<typeof getPlayerSignalsMap>>;

let built: { from: SignalsMap; map: Map<string, number> } | null = null;

export async function getDraftPickMap(): Promise<Map<string, number>> {
  const signals = await getPlayerSignalsMap();
  if (built?.from === signals) return built.map;
  const map = new Map<string, number>();
  for (const [id, row] of signals) {
    if (row.draft_pick_no != null) map.set(id, row.draft_pick_no);
  }
  built = { from: signals, map };
  return map;
}
