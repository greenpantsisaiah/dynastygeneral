/**
 * NFL draft day of an overall pick (CANONICAL for inflection copy).
 *
 * Day 1 is round 1 (picks 1 to 32), Day 2 is rounds 2 and 3 (picks 33 to
 * about 100), Day 3 is round 4 on. Comp picks move the true end of round 3
 * by a few picks a year, so with only an overall pick the Day 2 / Day 3
 * line is drawn at DAY_2_LAST_PICK and the copy names the range ("picks 51
 * to 100"), never a day it cannot know. When the draft round is known it
 * wins (`draftDayOf(pick, { round })`). Issue #253: every pick over 50 read
 * "Day 3 tier", so picks 53 to 100 were mislabelled.
 *
 * Tiers and directions are unchanged (hit rate steps down by round,
 * Massey-Thaler 2013); only the words are fixed.
 */

export const DAY_1_LAST_PICK = 32;
export const DAY_2_LAST_PICK = 100;
export const TOP_15_LAST_PICK = 15;
export const TOP_50_LAST_PICK = 50;

export type DraftDay = 1 | 2 | 3;

export function draftDayOf(pick: number, opts: { round?: number | null } = {}): DraftDay {
  const round = opts.round;
  if (round != null && round >= 1) return round === 1 ? 1 : round <= 3 ? 2 : 3;
  if (pick <= DAY_1_LAST_PICK) return 1;
  if (pick <= DAY_2_LAST_PICK) return 2;
  return 3;
}

export type DraftCapitalRead = {
  direction: "story_a" | "neutral" | "story_b";
  observation: string;
};

/** The "Draft capital" scorecard row for an overall pick. */
export function draftCapitalRead(
  pick: number,
  opts: { round?: number | null } = {},
): DraftCapitalRead {
  if (pick <= TOP_15_LAST_PICK) {
    return { direction: "story_a", observation: `Drafted at pick ${pick} (top-15; high hit-rate tier).` };
  }
  if (pick <= TOP_50_LAST_PICK) {
    return { direction: "neutral", observation: `Drafted at pick ${pick} (picks 16 to 50; moderate tier).` };
  }
  const day = draftDayOf(pick, opts);
  const tier =
    day === 3
      ? "Day 3, round 4 on; lower hit rate"
      : "Day 2, rounds 2 and 3; lower hit rate";
  return { direction: "story_b", observation: `Drafted at pick ${pick} (${tier}).` };
}
