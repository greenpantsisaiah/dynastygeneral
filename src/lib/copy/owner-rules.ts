/**
 * Machine-checkable owner rules (docs/team/OWNER_RULES.md), shared by every
 * renderer test (email, /home, league page). Pure functions over visible
 * text; renderers call them in their fixture tests.
 */

/**
 * OR5: a status word must name the action. Isaiah, gameday4 and again on
 * gameday5 (2026-11-28): a bare "Set" label reads as both an order and a
 * conclusion. Banned: the label forms "Lineup: Set:", "Lineup: Not yet."
 * and the bare sentence "Lineup set." Allowed: conclusions that say the
 * lineup IS set ("every lineup is set", "Optimal lineup is set", "Already
 * set") and the verb ("set a backup").
 *
 * This is the ONE definition. The email send lint (`BANNED` in
 * `src/lib/email/trade-desk/lint.ts`) spreads AMBIGUOUS_STATUS_RULES, so the
 * lint and this helper cannot disagree.
 */
export const AMBIGUOUS_STATUS_RULES: Array<[RegExp, string]> = [
  [/(^|[:\n.]\s*)(Set|Not yet)\s*[:.]/, "an ambiguous status label (\"Set:\" or \"Not yet.\"); say \"Already optimal\" or \"Make 1 swap\""],
  [/(^|[.:!?]\s+)lineup set\b/i, "the ambiguous sentence \"Lineup set\"; say \"Already optimal\" or \"No changes needed\""],
];

export function ambiguousStatus(text: string): string | null {
  for (const [re] of AMBIGUOUS_STATUS_RULES) {
    const m = text.match(re);
    if (m) return m[0].trim();
  }
  return null;
}

/**
 * OR6: a headline states how many actions are recommended, including zero
 * ("0 changes", "No changes", "2 swaps", "1 fix").
 */
const ACTION_COUNT =
  /\b(\d+|no|zero|one|two|three|four|five)\s+(changes?|swaps?|moves?|fix(es)?|actions?|trades?|claims?)\b/i;

export function headlineHasActionCount(headline: string): boolean {
  return ACTION_COUNT.test(headline);
}

/**
 * OR6, tightened after Isaiah had to repeat it on gameday5 (2026-11-28):
 * "This STILL doesn't tell me how many decisions I need to make with the
 * top panel." A count tucked at the end ("Lineup set. 1 fix below.") does
 * not pass. The hero panel's FIRST sentence states the decision count with
 * the word "decision": "1 decision today", "No decisions today",
 * "2 decisions before 3:05 PM CT".
 */
const DECISION_COUNT_LEAD = /^\W*(\d+|no|zero|one|two|three|four|five)\s+decisions?\b/i;

export function heroOpensWithDecisionCount(heroText: string): boolean {
  const firstSentence = heroText.trim().split(/(?<=[.:])\s/)[0] ?? "";
  return DECISION_COUNT_LEAD.test(firstSentence);
}

/**
 * OR7: words per fact. A fact is a number (percent, score, record, points),
 * or an action count. Isaiah's model sentence runs 6 words per fact:
 * "Your biggest game: 95% to make playoffs with a win, 55% without, only 35%
 * to win, ZERO CHANGES for your best attempt at it."
 */
export const WORDS_PER_FACT_BUDGET = 9;

export function factCount(text: string): number {
  const numbers = text.match(/\d+(\.\d+)?%?/g) ?? [];
  // A record like 7-4 or a score like 162.0 to 87.3 counts once per number,
  // which is fine: each one is a fact the reader can use.
  const actions = text.match(new RegExp(ACTION_COUNT.source, "gi")) ?? [];
  // Action counts that start with a digit are already counted as numbers.
  const wordActions = actions.filter((a) => !/^\d/.test(a));
  return numbers.length + wordActions.length;
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

export function wordsPerFact(text: string): number {
  const facts = factCount(text);
  return facts === 0 ? Infinity : wordCount(text) / facts;
}
