/**
 * Tagline rules for the one-line team characterizations (the /home team
 * tile note, the welcome email tile, the homepage sample).
 *
 * VOICE RULE (Isaiah 2026-11-28): copy that sounds like AI causes
 * distrust; cut any line with no fact. On 2026-11-29 "This season is the
 * whole story." was still live under every redraft tile a day after the
 * rule was written, because the rule lived only in project memory and no
 * check enforced it. This module is the enforcement: `evals/tagline-lint.test.ts`
 * fails the build when a banned phrase appears in source or a generated
 * tile note carries no fact.
 */

/**
 * Phrases banned from user-facing copy. Lowercase; matched
 * case-insensitively as substrings. Add a phrase here the moment Isaiah
 * (or the customer council) flags one, with the date.
 */
export const BANNED_PHRASES: ReadonlyArray<{ phrase: string; why: string }> = [
  { phrase: "whole story", why: "2026-11-28 voice rule: \"This season is the whole story\" says nothing" },
  { phrase: "teams, read", why: "2026-11-28 voice rule: \"Your 8 teams, read\" headline" },
  { phrase: "best room:", why: "2026-11-28 voice rule: \"Best room\" label reads as AI" },
  { phrase: "war year", why: "2026-11-29 design-qa: product jargon; say \"Title window opens YEAR\"" },
  { phrase: "analysts, one decision", why: "2026-11-30 design-qa (AI6): slogan with no fact; say what the analysts do" },
  { phrase: "the argument, not just the verdict", why: "2026-11-30 design-qa (AI6): AI-coded contrast line with no fact" },
];

/**
 * Banned shapes a plain substring misses because the source builds them
 * from a template (`Your ${teams}, read`). Matched against source text.
 */
export const BANNED_PATTERNS: ReadonlyArray<{ pattern: RegExp; why: string }> = [
  { pattern: /teams?"?\)?\}?`?,\s*read\b/i, why: "2026-11-28 voice rule: \"Your 8 teams, read\" (found still live in the welcome email 2026-11-29)" },
];

const POSITION = /\b(QB|RB|WR|TE|K|DST|DEF)\b/;

/**
 * Null when the tagline is acceptable, else the reason it fails: a banned
 * phrase, an em dash, or no fact at all (no number and no position).
 */
export function taglineProblem(line: string): string | null {
  const low = line.toLowerCase();
  for (const b of BANNED_PHRASES) if (low.includes(b.phrase)) return `banned phrase "${b.phrase}" (${b.why})`;
  for (const b of BANNED_PATTERNS) if (b.pattern.test(line)) return `banned shape ${b.pattern} (${b.why})`;
  if (line.includes("—")) return "em dash";
  if (!/\d/.test(line) && !POSITION.test(line)) return "no fact: a tagline must carry a number or a position";
  return null;
}
