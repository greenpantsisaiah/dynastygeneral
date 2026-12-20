/**
 * One Sleeper stat line (weekly stats or a weekly projection) scored with a
 * league's own scoring_settings, the way the league's matchup rows score it.
 *
 * Why: the start/sit blend (`expectedPts`, game-day/lineup.ts) mixes a
 * player's season rate, which comes from the league's matchup points (every
 * bonus the league pays), with Sleeper's projection. Read off `pts_ppr` /
 * `pts_half_ppr` / `pts_std`, that projection is Sleeper's default scoring,
 * so in a league that pays per carry, per first down or for long plays the
 * two numbers are on different scales. A newly added player (projection
 * alone, no games for this roster) then loses to an established one by the
 * gap between the scales, not by football (Isaiah, 777., 2026-12-20:
 * Anthony Richardson at 17.7 "expected" against Cam Ward at 19.9, with Ward's
 * 28.5 a game in 777. scoring folded into his side only).
 *
 * Rule: sum stat x points over every key the league scores and the line
 * carries. A line without offensive stat keys (a captured fixture trimmed to
 * points, a kicker or a defense, whose scoring keys are bucketed in ways the
 * line does not mirror) falls back to the reception-scoring points field, the
 * old read. Position-only bonuses (bonus_rec_te and kin) need the position,
 * which the line does not carry, and are left out on both kinds of line.
 */

/** Stat keys that mark an offensive stat line we can score from its parts. */
const OFFENSE_KEYS = ["pass_att", "pass_yd", "rush_att", "rush_yd", "rec", "rec_yd", "rec_tgt"] as const;
/** Keys that mark a kicker or team defense line: scored from Sleeper's points field. */
const NON_OFFENSE_KEYS = ["fga", "fgm", "xpa", "xpm", "pts_allow", "def_td", "sack", "def_st_td"] as const;
/** Scoring keys that depend on the player's position (not on the line), so they are not summed. */
const POSITION_BONUS = /^bonus_rec_(te|rb|wr|qb)$|^bonus_fd_(te|rb|wr|qb)$/;

/**
 * Offensive stat keys leagues score, kept by fixture captures
 * (scripts/capture-sleeper-weeks.ts) so snapshot replay scores lines the way
 * production does. A key missing here only means a replayed line scores it 0.
 */
export const CAPTURED_STAT_KEYS = [
  "pass_att", "pass_cmp", "pass_inc", "pass_yd", "pass_td", "pass_int", "pass_int_td", "pass_2pt", "pass_fd", "pass_sack",
  "rush_att", "rush_yd", "rush_td", "rush_2pt", "rush_fd", "rec", "rec_tgt", "rec_yd", "rec_td", "rec_2pt", "rec_fd",
  "fum", "fum_lost", "pass_td_40p", "pass_td_50p", "pass_cmp_40p", "rush_40p", "rush_td_40p", "rush_td_50p", "rec_40p",
  "rec_td_40p", "rec_td_50p", "bonus_pass_yd_300", "bonus_pass_yd_400", "bonus_rush_yd_100", "bonus_rush_yd_200",
  "bonus_rec_yd_100", "bonus_rec_yd_200", "bonus_rush_rec_yd_100", "bonus_rush_rec_yd_200",
] as const;

export type LeagueScoring = Record<string, unknown> | null | undefined;

/** The reception-scoring points field for a league (1 PPR, 0.5 half, else standard). */
export function pointsField(rec: number): "pts_ppr" | "pts_half_ppr" | "pts_std" {
  return rec >= 1 ? "pts_ppr" : rec >= 0.5 ? "pts_half_ppr" : "pts_std";
}

/** The league's reception points (0 when unset). */
export function recOf(scoring: LeagueScoring): number {
  const v = scoring?.rec;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * THE league-scored points for one stat line. `scoring` is the league's
 * scoring_settings; a bare number is a reception value only (the old read,
 * kept for callers with no league, such as the drop-call "will he play" gate).
 * Returns null when the line has neither scorable stats nor a points field.
 */
export function leagueStatPoints(stats: Record<string, unknown> | null | undefined, scoring: LeagueScoring | number): number | null {
  if (!stats) return null;
  const rec = typeof scoring === "number" ? scoring : recOf(scoring);
  const field = stats[pointsField(rec)];
  const fallback = typeof field === "number" && Number.isFinite(field) ? field : null;
  if (typeof scoring === "number" || !scoring) return fallback;
  const num = (k: string) => (typeof stats[k] === "number" && Number.isFinite(stats[k]) ? (stats[k] as number) : null);
  if (!OFFENSE_KEYS.some((k) => num(k) != null) || NON_OFFENSE_KEYS.some((k) => num(k) != null)) return fallback;
  let total = 0;
  for (const [k, v] of Object.entries(scoring)) {
    if (typeof v !== "number" || !Number.isFinite(v) || v === 0 || POSITION_BONUS.test(k)) continue;
    const s = num(k);
    if (s != null) total += s * v;
  }
  return Math.round(total * 100) / 100;
}
