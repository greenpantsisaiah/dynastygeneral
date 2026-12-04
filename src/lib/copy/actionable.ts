/**
 * Actionable intelligence checks (docs/team/ACTIONABLE_INTELLIGENCE.md).
 *
 * Every surfaced item is a MOVE (who, what, where, by when, why) or a HOLD
 * ("no change, because X"), never both and never neither. These are the parts
 * of that rule a machine can see in rendered text. Pure functions over visible
 * copy, shared by every renderer test (email, /home, league page) and by
 * scripts/audit-actionable.ts, which runs them over rendered output.
 *
 * Origin: Isaiah, 2026-11-29, on the game-day panel: "it says spend my time on
 * 12 Man, opens the app not the DG page for 12 Man ... but also says I'm good,
 * so what time / action am I spending?"
 */

/** A no-action verdict. Matching one of these means the item is a hold. */
export const HOLD =
  /\b(nothing to (fix|do|change)|no changes?( needed)?|needs? no changes?|zero changes|already (optimal|your best|set)|no (sale|trade|move)s? (is |are )?worth|no (trade|move|change|sale)s? (needed|this week)|nothing to (trade|buy or sell)|no decisions?)\b/i;

/** A call to act: a verb that sends the user somewhere or asks for a move. */
export const CALL_TO_ACT =
  /\b([Ss]pend your time on|[Ff]ocus on|[Yy]our priority is|[Ss]tart [A-Z]|[Bb]ench [A-Z]|[Ss]wap [A-Z]|[Pp]ut [A-Z][^.;]{0,40}? in\b|[Mm]ake \d+ (changes?|swaps?)|[Oo]ffer [A-Z]|[Cc]laim [A-Z]|[Ff]ix (the|your|lineup)\b|[Aa]ct now)/;

/** A stance verdict word (an analyst's call). Counts as a verdict for AI1, not as a move. */
const VERDICT = /\b(keep|sell|hold|buy|lean|pass|ride|bench|trade|start|swap|claim|offer|replace|put|fill)\b/i;

/** Priority aimed at a place rather than a decision ("Spend your time on 12 Man."). */
const PRIORITY_ON = /\b(?:spend your time on|focus on|your priority is)\s+([^.;:]+?)\s*(?:[.;:]|$)/i;

export interface Finding {
  rule: "AI1" | "AI2" | "AI3" | "AI4" | "AI5" | "AI6" | "AI8";
  detail: string;
}

/**
 * AI2: one item pairs a call to act with a no-action verdict. Pass every
 * visible string of ONE item (headline, body, button label, button sub-line).
 * Do not pass an outvoted analyst's dissent here: competing voices are allowed
 * to disagree with the item's verdict (the C2 principle); that is judged.
 */
export function actAndHoldTogether(itemParts: string[]): Finding | null {
  const text = itemParts.join(" \n ");
  const act = text.match(CALL_TO_ACT);
  const hold = text.match(HOLD);
  if (act && hold) return { rule: "AI2", detail: `"${act[0]}" sits with "${hold[0]}" in the same item` };
  return null;
}

/**
 * AI6 + AI2: a priority line that names a league whose own action says there
 * is nothing to do. This is the exact 2026-11-29 screen: "Spend your time on
 * 12 Man." above "Open 12 Man. →" / "nothing to fix".
 */
export function priorityOnHeldTarget(priority: string, actions: { name: string; label: string; sub?: string | null }[]): Finding | null {
  const m = priority.match(PRIORITY_ON);
  if (!m) return null;
  const target = norm(m[1]);
  for (const a of actions) {
    if (!target.includes(norm(a.name)) && !norm(a.name).includes(target)) continue;
    const said = `${a.label} ${a.sub ?? ""}`;
    if (HOLD.test(said) || !CALL_TO_ACT.test(`${a.label}`) && !/\b(fix|check)\b/i.test(a.label)) {
      return { rule: "AI6", detail: `priority "${m[0].trim()}" points at ${a.name}, whose action says "${said.trim()}"` };
    }
  }
  return null;
}

/** "1 decision", "two decisions", "3 moves", "No decisions" -> number, or null when no count. */
export function decisionCount(text: string): number | null {
  const m = text.match(/\b(\d+|no|zero|one|two|three|four|five)\s+(decisions?|moves?|changes? to make|fix(es)?)\b/i);
  if (!m) return null;
  const w = m[1].toLowerCase();
  const words: Record<string, number> = { no: 0, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5 };
  return w in words ? words[w] : Number(w);
}

/**
 * AI3: a headline that counts one or more decisions must not also carry
 * no-change language. "1 decision to make today (777.). Big game: 12 Man. ...;
 * 12 Man. needs no changes." fails. Say the move; leave holds to the rows.
 */
export function countContradictsHold(headline: string): Finding | null {
  const n = decisionCount(headline);
  if (n === null || n === 0) return null;
  const rest = headline.replace(/\b(\d+|one|two|three|four|five)\s+(decisions?|moves?|fix(es)?)\b/i, "");
  const hold = rest.match(HOLD);
  return hold ? { rule: "AI3", detail: `counts ${n} decision(s) and also says "${hold[0]}"` } : null;
}

/** AI6: a positive count must name the first move (a verb and a player), not only a place. */
export function countNamesNoMove(headline: string): Finding | null {
  const n = decisionCount(headline);
  if (!n) return null;
  return CALL_TO_ACT.test(headline) ? null : { rule: "AI6", detail: `counts ${n} decision(s) but names no move` };
}

/**
 * AI5: an item that points elsewhere instead of answering ("See the Gambler
 * above", "as noted below"). Restate the verdict in a few words instead.
 */
export function crossReference(text: string): Finding | null {
  const m =
    text.match(/\bsee (the )?[\w' ]{1,30}? (above|below)\b/i) ??
    text.match(/\b(as )?(noted|mentioned|shown|explained|covered) (above|below)\b/i) ??
    text.match(/\b(details|more) (above|below)\b/i);
  return m ? { rule: "AI5", detail: `points elsewhere: "${m[0]}"` } : null;
}

/**
 * AI1: a summary line (headline, tagline, card subtitle) with no fact and no
 * move and no hold: a filler line like "This season is everything." A fact here is a number;
 * a move is a call to act; a hold is a no-action verdict.
 */
export function factlessLine(text: string): Finding | null {
  const t = text.trim();
  if (!t) return null;
  if (/\d/.test(t) || CALL_TO_ACT.test(t) || HOLD.test(t) || VERDICT.test(t)) return null;
  return { rule: "AI1", detail: `no number, move or verdict: "${t}"` };
}

/**
 * AI4: a button or link that names a league must land on that league, on our
 * own page. sleeper.com links fail on a phone: Sleeper's app opens the
 * last-viewed league and has no league deep link.
 */
export function linkLandsOnNamedLeague(label: string, href: string, leagues: { name: string; id: string }[]): Finding | null {
  const named = leagues.filter((l) => norm(label).includes(norm(l.name)));
  if (named.length === 0) return null;
  const l = named.sort((a, b) => b.name.length - a.name.length)[0];
  if (/^https?:\/\/([\w-]+\.)?sleeper\.(com|app)\b/i.test(href)) return { rule: "AI4", detail: `"${label}" opens Sleeper (${href}), which lands on the last league viewed, not ${l.name}` };
  if (!href.includes(l.id)) return { rule: "AI4", detail: `"${label}" does not carry ${l.name}'s league id (${href})` };
  return null;
}

/**
 * AI8: a slogan standing in for a number or a move. "That is a live ticket;
 * ride it." is the QUALITY_BAR bad example word for word, and shipped in the
 * Gambler's redraft line until #250 (issue #228). Say the number or the move.
 */
export const SLOGAN = /\b(live ticket|ride (it|him|her|them)\b|play to win)/i;
export function sloganLine(text: string): Finding | null {
  const m = text.match(SLOGAN);
  return m ? { rule: "AI8", detail: `slogan in place of a number or a move: "${m[0]}"` } : null;
}

/** All headline checks in one call. */
export function headlineFindings(headline: string): Finding[] {
  return [countContradictsHold(headline), countNamesNoMove(headline), crossReference(headline)].filter((f): f is Finding => f !== null);
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
}
