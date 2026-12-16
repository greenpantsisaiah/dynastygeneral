/**
 * Count nouns and lists (issues #633, #572): the one place a printed count
 * picks its singular or plural, and the one place a list of names is joined.
 *
 * `pluralize(1, "week")` is "week", `pluralize(2, "week")` is "weeks";
 * `countNoun(1, "week")` is "1 week". Pass the plural for irregular nouns
 * (`countNoun(2, "person", "people")`). `joinList` joins names; past `max`
 * it prints the first `max` and a count of the rest, so a 15-league manager
 * never gets a run-on sentence.
 */

export function pluralize(n: number, singular: string, plural?: string): string {
  return n === 1 ? singular : (plural ?? `${singular}s`);
}

export function countNoun(n: number, singular: string, plural?: string): string {
  return `${n} ${pluralize(n, singular, plural)}`;
}

/**
 * "A", "A and B", "A, B and C". `conjunction: null` is for names that may
 * themselves contain "and" (league names, "9 Amateurs and 1 Pro"): plain
 * commas, never a word that reads as part of a name. Past `max` (default
 * no cap) the rest is summarized: "A, B, C and 11 more" (or "A, B, C, +11
 * more" with no conjunction).
 */
export function joinList(items: readonly string[], opts: { max?: number; conjunction?: "and" | "or" | null } = {}): string {
  const { max = Infinity, conjunction = "and" } = opts;
  const xs = [...items];
  if (xs.length > max) {
    const hidden = xs.length - max;
    const head = xs.slice(0, max).join(", ");
    return conjunction ? `${head} ${conjunction} ${hidden} more` : `${head}, +${hidden} more`;
  }
  if (xs.length <= 1) return xs.join("");
  if (!conjunction) return xs.join(", ");
  return `${xs.slice(0, -1).join(", ")} ${conjunction} ${xs.at(-1)}`;
}

/**
 * The reader's leagues as a phrase (Isaiah 2026-12-15, a one-league reader got
 * "across your 1 league" and "alive in 1 league"): one league is named, more
 * are counted. `acrossLeagues(["777."])` is "in 777."; three names give
 * "across your 3 leagues". `yourLeagues` is the bare noun: "777." or "your 3 leagues".
 */
export function yourLeagues(names: readonly string[]): string {
  return names.length === 1 ? names[0].trim() : `your ${countNoun(names.length, "league")}`;
}
export function acrossLeagues(names: readonly string[]): string {
  return names.length === 1 ? `in ${names[0].trim()}` : `across your ${countNoun(names.length, "league")}`;
}
