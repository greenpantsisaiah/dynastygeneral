/**
 * The offer the user states in a Coach turn, priced before the model runs
 * (issue #761, three layers per INVARIANTS "Three-layer fixes").
 *
 * Bug class: 2026-12-14, Isaiah's Loveland question (test-set r019). Coach
 * priced "Allen + Strange + Washington = 28.0, Loveland 42.6", then said the
 * deal was "lopsided in his favor" for the other manager. Its own numbers
 * had Isaiah receiving 52% more. The direction lived only in the model's
 * prose, so it could come out backwards.
 *
 *   - `buildLiveOffer` reads which named players are the user's (he sends
 *     them) and which are one other manager's (he receives them) from the
 *     live rosters, prices both sides on the trade-pricing scale, and words
 *     the direction with the pasted-offer check's own sentence
 *     (`offerFairness(..., "incoming")`).
 *   - Post-model: `findOfferDirectionIssue` catches a reply that says the
 *     deal favors the other side when the sums say the user receives more
 *     (or the reverse); the route logs `[coach:offer-direction]` (opens an
 *     incident) and appends `offerDirectionCorrection`.
 *
 * Not shown to the model. A `[LIVE OFFER]` block plus a prompt rule was
 * tried and lost the Max-plan paired gate on 2026-12-20 (r019 twice, r018,
 * both orders: base 6 of 6): framed as "you receive 53% more", Coach read
 * the gap as outside the fair band and padded the user's own side. With the
 * pick pricing fixed (#608 replacement), the unprompted model stated the
 * direction right in every sample, so the check is the guard and the prompt
 * stays as it is.
 *
 * Ownership decides the side, not grammar: "send all three for Loveland",
 * "I'd get Slayton for Waddle" and "he offered X for my Y" all resolve the
 * same way. A pick in the message is not priced here (its side is
 * ambiguous in words), so the block says the sides exclude it.
 */
import { FAIR_BAND, offerFairness } from "@/lib/strategy/verdict/ask";
import { findPlayerMentions, type ManagerIdentity, type RosteredPlayer } from "./league-identity";

/** A turn that names a deal: trade words plus at least one player on each side. */
const TRADE_WORDS_RE = /\b(trade|offer|offered|send|sending|give|giving|get|getting|receive|receiving|swap|for)\b/i;
/** A rookie pick named in words ("2027 1st", "his 2nd", "1.04"): left out of the sums. */
const PICK_RE = /\b(20\d\d\s+(1st|2nd|3rd|4th|first|second|third|fourth)|(1st|2nd|3rd|4th|first|second|third|fourth)[- ]round(er)?|\d\.\d\d)\b/i;

export interface LiveOfferPiece {
  name: string;
  /** Trade-pricing value on the 0-100 scale, or null when unpriced. */
  value: number | null;
}

export interface LiveOffer {
  counterparty: string;
  send: LiveOfferPiece[];
  receive: LiveOfferPiece[];
  send_value: number;
  receive_value: number;
  /** offerFairness(send, receive, "incoming"): the one direction sentence. */
  line: string;
  /** Who gains by more than the fairness band: "you", "them", or "even". */
  favors: "you" | "them" | "even";
  /** False when a named piece is unpriced or a pick was named. */
  complete: boolean;
  picks_named: boolean;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildLiveOffer(args: {
  message: string;
  players: RosteredPlayer[];
  identities: ManagerIdentity[];
  myRosterId: number | null;
  valueOf: (playerId: string) => number | null | undefined;
}): LiveOffer | null {
  const { message, myRosterId } = args;
  if (myRosterId == null || !TRADE_WORDS_RE.test(message)) return null;
  const mentions = findPlayerMentions(message, args.players);
  // A last name that matches several rostered players is a guess, unless
  // the first name is in the message too ("Lequint Allen Jr" picks LeQuint
  // Allen Jr. over Josh Allen). Otherwise leave it out.
  const byMention = new Map<string, typeof mentions>();
  for (const m of mentions) byMention.set(m.mention, [...(byMention.get(m.mention) ?? []), m]);
  const words = new Set(message.toLowerCase().match(/[a-z']+/g) ?? []);
  // A surname alone counts only when it is capitalized as a name: "young
  // talent" is not Bryce Young (r015, Sweat91's 2028 1st).
  const asName = (last: string) => new RegExp(`(^|[^A-Za-z])${escapeRe(last[0].toUpperCase() + last.slice(1))}([^A-Za-z]|$)`).test(message);
  const sure = [...byMention.values()]
    .map((list) => {
      if (list[0].mention !== list[0].name && !asName(list[0].mention)) return null;
      if (list.length === 1) return list[0];
      const named = list.filter((m) => words.has(m.name.split(/\s+/)[0].toLowerCase().replace(/[^a-z']/g, "")));
      return named.length === 1 ? named[0] : null;
    })
    .filter((m): m is (typeof mentions)[number] => m != null && m.roster_id != null);
  const send = sure.filter((m) => m.roster_id === myRosterId);
  const theirs = sure.filter((m) => m.roster_id !== myRosterId);
  const others = new Set(theirs.map((m) => m.roster_id));
  // One counterparty only: players from two other teams are not one deal.
  if (send.length === 0 || theirs.length === 0 || others.size !== 1) return null;
  const rid = theirs[0].roster_id!;
  const counterparty = args.identities.find((i) => i.roster_id === rid)?.display ?? `Roster ${rid}`;
  const piece = (m: { player_id: string; name: string }): LiveOfferPiece => {
    const v = args.valueOf(m.player_id);
    return { name: m.name, value: typeof v === "number" && Number.isFinite(v) ? round1(v) : null };
  };
  const sendPieces = send.map(piece);
  const receivePieces = theirs.map(piece);
  const sum = (ps: LiveOfferPiece[]) => round1(ps.reduce((s, p) => s + (p.value ?? 0), 0));
  const send_value = sum(sendPieces);
  const receive_value = sum(receivePieces);
  if (!(send_value > 0) || !(receive_value > 0)) return null;
  // A pick counts as part of the deal only in a sentence that names what the
  // user receives ("their 2027 1st and Loveland for Allen"). A pick named as
  // motive elsewhere ("so his 1st round pick of mine is 1st") is not a piece.
  const sentences = message.split(/(?<=[.?!])\s+/);
  const picks_named = sentences.some((t) => PICK_RE.test(t) && receivePieces.some((p) => sentenceNames(t, p.name)));
  const favors = receive_value > send_value * (1 + FAIR_BAND) ? "you" : send_value > receive_value * (1 + FAIR_BAND) ? "them" : "even";
  return {
    counterparty,
    send: sendPieces,
    receive: receivePieces,
    send_value,
    receive_value,
    line: offerFairness(send_value, receive_value, "incoming"),
    favors,
    complete: !picks_named && [...sendPieces, ...receivePieces].every((p) => p.value != null),
    picks_named,
  };
}

/** Phrases that say the deal favors the other manager / the user. */
const FAVORS_THEM_RE = /\b(in (his|their|her) favor|favors (him|them|her)|lopsided (for|toward|towards|in favor of) (him|them|her)|(he|they|she) (wins|win) (this|the) (deal|trade)|you(?:'re| are) overpaying|you overpay)\b/i;
const FAVORS_YOU_RE = /\b(in your favor|favors you|lopsided (for|toward|towards|in favor of) you|you win (this|the) (deal|trade)|(he|she|they)(?:'s| is| are|'re) overpaying)\b/i;

export interface OfferDirectionIssue {
  said: "favors_them" | "favors_you";
  offer: LiveOffer;
}

/**
 * A reply that calls the deal one-sided for the wrong side. Only fires when
 * the block's own sums clear the fairness band the other way, so a close
 * deal described either way is left alone.
 */
export function findOfferDirectionIssue(reply: string, offer: LiveOffer | null): OfferDirectionIssue | null {
  if (!offer || !offer.complete) return null;
  const nameRe = new RegExp(`\\b(in ${escapeRe(offer.counterparty)}'s favor|favors ${escapeRe(offer.counterparty)})`, "i");
  if (offer.favors === "you" && (FAVORS_THEM_RE.test(reply) || nameRe.test(reply))) return { said: "favors_them", offer };
  if (offer.favors === "them" && FAVORS_YOU_RE.test(reply)) return { said: "favors_you", offer };
  return null;
}

export function offerDirectionCorrection(issue: OfferDirectionIssue | null): string {
  if (!issue) return "";
  const o = issue.offer;
  return `\n\nCorrection on the trade direction: you send ${o.send.map((p) => p.name).join(", ")} (${o.send_value} value) and receive ${o.receive.map((p) => p.name).join(", ")} (${o.receive_value} value), so ${o.line}. The deal favors ${o.favors === "you" ? "you" : o.counterparty}, not the other side.`;
}

function sentenceNames(sentence: string, name: string): boolean {
  const t = sentence.toLowerCase();
  const parts = name.toLowerCase().split(/\s+/).filter((w) => !/^(jr|sr|ii|iii|iv)\.?$/.test(w));
  const last = parts[parts.length - 1] ?? "";
  return last.length > 0 && new RegExp(`\\b${escapeRe(last)}\\b`).test(t);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
