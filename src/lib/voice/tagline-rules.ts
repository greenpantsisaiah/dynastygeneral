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
  { phrase: "inactives come out", why: "2026-12-02 Isaiah: status filler (\"Inactives come out Sun at 10:30 AM CT\"); put the time on the move: \"By 10:30 AM CT: if X sits, start Y\"" },
  { phrase: "check the inactives", why: "2026-12-02 design-qa on #329 (OR20): \"Check the inactives for X and Y\" recites status; say the move: \"if X is ruled out by 1:35 PM CT, start Y\"" },
  { phrase: "inactives news", why: "2026-12-02 design-qa on #329 (OR20): \"Check the inactives news for your 5 starters\" is a count with no move" },
  { phrase: "pending news", why: "2026-12-02 OR20: \"No change yet, pending news\" says nothing; the if-ruled-out move follows" },
  { phrase: "worth monitoring", why: "2026-12-04 design-qa on #392 (OR20): a Questionable bench player \"worth monitoring\" is filler; say \"nothing changes\" or the if-ruled-out move" },
  { phrase: "lets you swap", why: "2026-12-02 Isaiah: \"Sleeper lets you swap each until kickoff\" is filler every Sleeper user knows" },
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
  if (line.includes("\u2014")) return "em dash";
  if (!/\d/.test(line) && !POSITION.test(line)) return "no fact: a tagline must carry a number or a position";
  return null;
}

/**
 * Status recital (Isaiah, 2026-12-02): "Christian Watson (Questionable, 777.),
 * Carnell Tate (Questionable, 12 Man.) ... are listed for the Sun 12:00 PM CT
 * games" restates Sleeper's injury tags without a move. "Useless fluff that
 * makes this feel too AI." A player belongs in copy inside the move about him
 * ("if X sits, start Y"), not in a roll call of tags. Matches two or more
 * "Name (Status" parentheticals, the "are listed for the" roll-call verb, or
 * a bare "check the inactives / inactives news / X's status" with no move
 * (design-qa on #329: the first lint missed that wording).
 * Run over rendered text; null when clean.
 */
const TAG = "(?:Questionable|Doubtful|Out|IR|Probable|Suspended)";
export function statusRecital(text: string): string | null {
  const tags = text.match(new RegExp(`[A-Z][\\w.'-]+(?: [A-Z][\\w.'-]+)* \\(${TAG}\\b`, "g")) ?? [];
  if (tags.length >= 2) return `status roll call: ${tags.slice(0, 3).join("; ")}`;
  const listed = text.match(/\b(?:is|are) listed (?:for|as) |\bcheck the inactives\b|\binactives news\b|\bpending news\b|\bcheck [A-Z][\w.' -]*'s status\b/i);
  if (listed) return `status roll call: "${listed[0].trim()}"`;
  return null;
}
