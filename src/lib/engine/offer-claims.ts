/**
 * Claim checks for the trade check (#269). `grounding.ts` checks digits; a
 * sentence with no new digits passes whether or not it is true. On
 * 2026-11-28 the verdict said "two years away" and "a late 3rd" about a 2027
 * 3rd (slot unknown, draft about five months out), called a rookie
 * "established", and read the motives of a manager nobody named. These
 * checks hold timing, slot, experience and motive words to the facts in the
 * Offer values block (`offer-values.ts`).
 *
 * Pure. A failure is fed back through the same retry as an invented number
 * (`groundingFeedback`), and a voice or bullet that still fails is rebuilt or
 * dropped by the caller.
 */
import { countNoun } from "@/lib/voice/count-noun";
import type { GroundingIssue } from "./grounding";
import type { OfferValues, PricedPiece } from "./offer-values";

const NUM_WORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const NUM = "(\\d+|one|two|three|four|five|six)";

function numOf(s: string): number {
  return NUM_WORD[s.toLowerCase()] ?? Number(s);
}

function escape(t: string): string {
  return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termsFor(p: PricedPiece): string[] {
  const t = new Set<string>();
  if (p.kind === "pick" && p.pick) {
    const r = p.pick.round;
    const ord = `${r}${r === 1 ? "st" : r === 2 ? "nd" : r === 3 ? "rd" : "th"}`;
    t.add(ord);
    const word = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh"][r];
    if (word) t.add(word);
    t.add("pick");
  } else if (p.kind === "player") {
    const base = p.label.replace(/\s*\(.*\)\s*$/, "").toLowerCase().trim();
    t.add(base);
    const last = base.split(" ").filter((w) => !/^(jr|sr|ii|iii|iv|v)\.?$/.test(w)).pop();
    if (last && last.length >= 4) t.add(last);
  }
  return [...t];
}

function names(clause: string, p: PricedPiece): boolean {
  const c = clause.toLowerCase();
  return termsFor(p).some((t) => new RegExp(`(^|[^a-z0-9])${escape(t)}([^a-z0-9]|$)`).test(c));
}

const PICK_SLOT = /\b(late|early|mid|middle)\b(?![- ]*(april|may|june|july|summer|spring|season|week|november|december|january|february|march|august|september|october|round))/i;
const VETERAN = /\b(established|veteran|proven|seasoned|battle-tested|known commodity|track record)\b/i;
const ROOKIE_WORD = /\b(rookie|first-year|sophomore|second-year)\b/i;
const COUNTERPARTY = /\b(the (other )?manager|this manager|that manager|the other side|other side|the opponent|your opponent|the offerer|offerer|the sender|sender|sending|the owner|they|their|them|he|she)\b/i;
const MOTIVE =
  /\b(undervalu\w*|overvalu\w*|lowball\w*|fleec\w*|dump\w*|desperate|desperately|angling|trying to|looking to|wants? to|hoping to|needs? to (move|cash|sell|dump)|believes?|thinks?|is (rebuilding|contending|tanking)|are (rebuilding|contending|tanking)|motive[sd]?|sell(ing)? high|cashing out)\b/i;

function clausesOf(text: string): string[] {
  return text.split(/[.!?;](?=\s|$)/).filter((c) => c.trim());
}

/** Wrong claims about timing, slot, experience and motive, per output field. Empty when every claim fits the facts. */
export function checkOfferFacts(
  fields: Array<{ field: string; text: string | null | undefined }>,
  offer: OfferValues,
): GroundingIssue[] {
  const pieces = [...offer.send, ...offer.receive];
  const picks = pieces.filter((p) => p.kind === "pick" && p.pick);
  const players = pieces.filter((p) => p.kind === "player" && p.yearsExp != null);
  const issues: GroundingIssue[] = [];
  for (const f of fields) {
    if (!f.text) continue;
    const claims: string[] = [];
    for (const clause of clausesOf(f.text)) {
      const c = clause.trim();
      // Slot: "late 3rd" on a pick whose slot is unknown.
      for (const p of picks) {
        if (p.pick!.slotKnown || !names(c, p)) continue;
        const m = c.match(PICK_SLOT);
        if (m) claims.push(`"${m[0]}" about ${p.label}, whose slot is unknown`);
      }
      // Timing: "two years away", "a year out", "N months away".
      if (picks.length > 0) {
        const yr = [...c.matchAll(new RegExp(`\\b${NUM}[- ]years?[- ]?(away|out|off|wait|from now)\\b`, "gi"))].map((m) => numOf(m[1]));
        if (/\ba year (away|out|off)\b/i.test(c)) yr.push(1);
        for (const n of yr) {
          const fits = picks.some((p) => Math.abs(n - p.pick!.monthsAway / 12) <= 0.6);
          if (!fits) claims.push(`"${countNoun(n, "year")} away", but the nearest pick is about ${countNoun(picks.map((p) => p.pick!.monthsAway).sort((a, b) => a - b)[0], "month")} from its draft`);
        }
        for (const m of c.matchAll(new RegExp(`\\b${NUM}[- ]months?[- ]?(away|out|off|from now)\\b`, "gi"))) {
          const n = numOf(m[1]);
          if (!picks.some((p) => Math.abs(n - p.pick!.monthsAway) <= 1)) claims.push(`"${n} months away", not the draft dates in the offer facts`);
        }
      }
      // Experience: "established" on a rookie or second-year, "rookie" on a veteran.
      for (const p of players) {
        if (!names(c, p)) continue;
        if (p.yearsExp! <= 1 && VETERAN.test(c)) claims.push(`"${c.match(VETERAN)![0]}" about ${p.label}, who has ${p.yearsExp} NFL seasons played`);
        if (p.yearsExp! >= 3 && ROOKIE_WORD.test(c)) claims.push(`"${c.match(ROOKIE_WORD)![0]}" about ${p.label}, who has ${p.yearsExp} NFL seasons played`);
      }
      // Motive: nobody named the sender, so there is no read on their side.
      if (!offer.offerer && COUNTERPARTY.test(c) && MOTIVE.test(c)) {
        claims.push(`a motive for the other manager ("${c.match(MOTIVE)![0]}"), but "Offer sent by" is not given`);
      }
    }
    if (claims.length > 0) issues.push({ field: f.field, numbers: [], claims, text: f.text });
  }
  return issues;
}

/**
 * Motive claims alone, for an offer that could not be priced: nobody named
 * the sender, so any read of the other manager's motives is invented.
 */
export function checkMotiveClaims(fields: Array<{ field: string; text: string | null | undefined }>): GroundingIssue[] {
  const issues: GroundingIssue[] = [];
  for (const f of fields) {
    if (!f.text) continue;
    const claims = clausesOf(f.text)
      .map((c) => c.trim())
      .filter((c) => COUNTERPARTY.test(c) && MOTIVE.test(c))
      .map((c) => `a motive for the other manager ("${c.match(MOTIVE)![0]}"), but "Offer sent by" is not given`);
    if (claims.length > 0) issues.push({ field: f.field, numbers: [], claims, text: f.text });
  }
  return issues;
}
