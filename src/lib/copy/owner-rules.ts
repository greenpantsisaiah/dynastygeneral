/**
 * Machine-checkable owner rules (docs/team/OWNER_RULES.md), shared by every
 * renderer test (email, /home, league page). Pure functions over visible
 * text; renderers call them in their fixture tests.
 */

/**
 * OR5: a status word must name the action. "Lineup: Set" left Isaiah unsure
 * whether he was already set or had to set it (2026-11-28). Say "No changes
 * needed" or "Make 1 swap" instead.
 */
const AMBIGUOUS_STATUS = /(^|[:\n.]\s*)(Set|Not yet|OK|Okay|Good|Fine|Done|Ready|Locked)\s*[:.]/;

// "Already set" and "Optimal lineup is set" are conclusions and pass;
// a bare "Lineup set" reads as an order (Isaiah, gameday5, repeated).
const AMBIGUOUS_PHRASE = /\b(?<!already\s)(?<!optimal\s)(lineup|roster|status)\s*(:|is)?\s*(set|ok|okay|good|fine|done|ready|locked)\b/i;

export function ambiguousStatus(text: string): string | null {
  const m = text.match(AMBIGUOUS_STATUS);
  if (m) return m[2];
  const p = text.match(AMBIGUOUS_PHRASE);
  return p ? p[0] : null;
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
