/**
 * Which managers have stopped playing. A roster that scored 0.0 in each of
 * the last 2 finished weeks, while most of the league scored, has not set a
 * lineup since (abandoned team). Seen live 2026-11: "W 174.3-0.0". One zero
 * week alone is a forgotten Sunday, not an abandoned team.
 *
 * Such a manager will not answer a trade offer, so trade surfaces never
 * name them as a buyer or seller (issue #240). Pure; callers pass the
 * season matchups they already fetched.
 */

import type { SleeperMatchup } from "@/lib/sleeper/schemas";

/**
 * Finished weeks looked back over. Two, so one missed lineup (a busy week,
 * a forgotten Sunday) never marks a manager inactive; only a zero in both.
 */
export const INACTIVE_LOOKBACK_WEEKS = 2;

/**
 * Roster ids that scored 0.0 in EVERY one of the last `lookback` finished
 * weeks (weeks `throughWeek - lookback + 1` to `throughWeek`). A week counts
 * only when most rosters scored (so an unplayed week never flags anyone), and
 * all `lookback` weeks must count: with fewer finished weeks nobody is flagged.
 */
export function inactiveRosterIds(
  matchupsByWeek: Record<number, SleeperMatchup[] | undefined>,
  throughWeek: number,
  lookback = INACTIVE_LOOKBACK_WEEKS,
): Set<number> {
  const zeroWeeks = new Map<number, number>();
  let counted = 0;
  for (let w = throughWeek; w > throughWeek - lookback && w >= 1; w--) {
    const rows = matchupsByWeek[w] ?? [];
    const scored = rows.filter((r) => (r.points ?? 0) > 0).length;
    if (rows.length === 0 || scored * 2 <= rows.length) continue;
    counted++;
    for (const r of rows) if ((r.points ?? 0) <= 0) zeroWeeks.set(r.roster_id, (zeroWeeks.get(r.roster_id) ?? 0) + 1);
  }
  const out = new Set<number>();
  if (counted < lookback) return out;
  for (const [id, n] of zeroWeeks) if (n >= lookback) out.add(id);
  return out;
}
