/**
 * Which managers have stopped playing. A roster that scored 0.0 in a
 * finished week while most of the league scored did not set a lineup
 * (abandoned team, empty lineup). Seen live 2026-11: "W 174.3-0.0".
 *
 * Such a manager will not answer a trade offer, so trade surfaces never
 * name them as a buyer or seller (issue #240). Pure; callers pass the
 * season matchups they already fetched.
 */

import type { SleeperMatchup } from "@/lib/sleeper/schemas";

/** Finished weeks looked back over. Two, so one bad week of a busy manager is not enough unless it is a zero. */
export const INACTIVE_LOOKBACK_WEEKS = 2;

/**
 * Roster ids that scored 0.0 in any of the last `lookback` finished weeks
 * (weeks `throughWeek - lookback + 1` to `throughWeek`), counting only weeks
 * where most rosters scored (so an unplayed week never flags anyone).
 */
export function inactiveRosterIds(
  matchupsByWeek: Record<number, SleeperMatchup[] | undefined>,
  throughWeek: number,
  lookback = INACTIVE_LOOKBACK_WEEKS,
): Set<number> {
  const out = new Set<number>();
  for (let w = throughWeek; w > throughWeek - lookback && w >= 1; w--) {
    const rows = matchupsByWeek[w] ?? [];
    const scored = rows.filter((r) => (r.points ?? 0) > 0).length;
    if (rows.length === 0 || scored * 2 <= rows.length) continue;
    for (const r of rows) if ((r.points ?? 0) <= 0) out.add(r.roster_id);
  }
  return out;
}
