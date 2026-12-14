/**
 * The three analysts rebuilt from the priced offer (#268). When one voice
 * fails the number or claim check after the retry, only that voice is
 * replaced, so the row never disappears. Every number and fact below comes
 * from the Offer values block (`renderOfferValues`), so the replacement
 * passes the same check it was rebuilt for. Pure.
 */
import { offerFairness } from "@/lib/strategy/verdict/ask";
import type { AnalystTake, TradeAction } from "./schemas";
import { countNoun } from "@/lib/voice/count-noun";
import { SLOT_ELIGIBLE, SLOT_LABEL } from "@/lib/email/game-day/lineup";
import type { Position } from "@/lib/strategy/archetypes/schema";
import { experienceFact, gamesWindow, type OfferValues, type PricedPiece } from "./offer-values";

export const VOICE_ORDER: AnalystTake["voice"][] = ["moneyball", "strategist", "gambler"];

const labels = (xs: PricedPiece[]) => xs.map((p) => p.label).join(", ") || "nothing";

/** The Moneyballer's stance from the priced gap: inside or above the band takes it, below counters, a partial price waits. */
export function moneyballStance(o: OfferValues): TradeAction {
  if (!o.complete || o.ratio == null) return "wait";
  return o.ratio >= 1 - o.band_pct / 100 ? "accept" : "counter";
}

const baseName = (p: PricedPiece) => p.label.replace(/\s*\(.*\)\s*$/, "");
const listNames = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * The Strategist's roster read: where the best player coming in lands in the
 * user's starting lineup (slots from the game-day lineup canonical,
 * `SLOT_ELIGIBLE` / `SLOT_LABEL`), after the players going out leave it.
 * Returns null when the read has nothing to say (no lineup loaded, no
 * position).
 */
export function lineupReadLine(o: OfferValues): string | null {
  const incoming = o.receive.filter((p) => p.kind === "player").sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  if (incoming.length === 0) return o.receive.length > 0 ? "You receive only picks, so your lineup does not change." : null;
  const lineup = o.lineup;
  if (!lineup || lineup.slots.length === 0) return null;
  const target = incoming[0];
  const pos = target.pos as Position | null | undefined;
  if (!pos) return null;
  const name = baseName(target);
  const leaving = new Set(o.send.filter((p) => p.kind === "player").map(baseName));
  const fits = lineup.slots.filter((s) => (SLOT_ELIGIBLE[s.slot] ?? []).includes(pos));
  if (fits.length === 0) return `${name} plays a position your lineup does not start.`;
  const opened = fits.find((s) => leaving.has(s.name));
  if (opened) return `${name} takes the ${SLOT_LABEL[opened.slot] ?? opened.slot} spot ${opened.name} leaves.`;
  const stay = fits.filter((s) => !leaving.has(s.name));
  const weakest = [...stay].sort((x, y) => (x.value ?? Infinity) - (y.value ?? Infinity))[0];
  if (!weakest) return `${name} plays a position your lineup does not start.`;
  const slotWord = SLOT_LABEL[weakest.slot] ?? weakest.slot;
  // A slot claim is a start/sit claim, so it rests on points, never on dynasty trade value
  // (CANONICAL_SOURCES "Start/sit comparison"; #332). With recent points for both players the line
  // prints the two averages and no lineup verb, so it cannot disagree with the lineup row.
  if (target.perGame != null && weakest.perGame != null) {
    return `${name} averaged ${target.perGame.toFixed(1)} points a game ${gamesWindow(target.recentWeeks)}; ${weakest.name} averaged ${weakest.perGame.toFixed(1)} ${gamesWindow(weakest.recentWeeks).replace("over his last", "over")}, your weakest ${slotWord} starter.`;
  }
  if (target.value != null && weakest.value != null) {
    const cmp = target.value > weakest.value ? "outvalues" : target.value < weakest.value ? "is valued below" : "is valued level with";
    return `${name} ${cmp} ${weakest.name}, your weakest ${slotWord} starter, by trade value (${target.value} vs ${weakest.value}). There are no recent points to compare.`;
  }
  return `${name} has no trade value on file to set against ${weakest.name}, your weakest ${slotWord} starter.`;
}

/** The Gambler's one short read: the timing or experience fact the offer turns on. */
export function gamblerLine(o: OfferValues): string {
  const facts: string[] = [];
  const rookie = o.receive.find((p) => p.kind === "player" && p.yearsExp != null);
  if (rookie) facts.push(rookie.yearsExp! <= 0 ? `${baseName(rookie)} is in his rookie season` : `${baseName(rookie)} has ${experienceFact(rookie.yearsExp!)}`);
  const pick = [...o.send.map((p) => ({ p, own: true })), ...o.receive.map((p) => ({ p, own: false }))].find((x) => x.p.pick);
  if (pick?.p.pick) {
    facts.push(pick.p.pick.monthsAway === 0 ? `${pick.own ? "your" : "the"} ${pick.p.label} rookie draft is this month` : `${pick.own ? "your" : "the"} ${pick.p.label} is about ${countNoun(pick.p.pick.monthsAway, "month")} from its rookie draft`);
  }
  if (facts.length === 0) return `Neither side carries a timing or experience fact to price, so the odds rest on the totals.`;
  const line = facts.slice(0, 2).join("; ");
  return `${line[0].toUpperCase()}${line.slice(1)}.`;
}

/**
 * One rebuilt voice. The Moneyballer's stance comes from its own fact (the
 * priced gap). The Strategist and Gambler are facts with NO stance: copying
 * the verdict's stance would count one verdict as three analysts agreeing.
 */
export function templateTake(voice: AnalystTake["voice"], o: OfferValues): AnalystTake {
  if (voice === "moneyball") {
    const priced = o.send_total > 0 && o.receive_total > 0;
    const line = priced
      ? `You send ${o.send_total} and receive ${o.receive_total} on the 0-100 trade scale: ${offerFairness(o.send_total, o.receive_total, "incoming")}${o.complete ? "" : ", with the unpriced pieces left out"}.`
      : `Part of this offer has no value on file, so the price is unpriced and the total is partial.`;
    return { voice, stance: moneyballStance(o), line };
  }
  if (voice === "strategist") {
    return { voice, line: lineupReadLine(o) ?? `Your lineup is not loaded, so there is no roster read on ${labels(o.receive)}.` };
  }
  return { voice, line: gamblerLine(o) };
}

/**
 * Keep the voices that passed, rebuild the ones that failed (in the order
 * moneyball, strategist, gambler). Without a priced offer a failed voice is
 * dropped, never invented.
 */
export function repairAnalysts(
  analysts: AnalystTake[] | null | undefined,
  failing: ReadonlySet<AnalystTake["voice"]>,
  offer: OfferValues | null,
): AnalystTake[] | null {
  if (!analysts) return null;
  const out: AnalystTake[] = [];
  for (const voice of VOICE_ORDER) {
    const kept = analysts.find((a) => a.voice === voice);
    if (kept && !failing.has(voice)) out.push(kept);
    else if (kept && offer) out.push(templateTake(voice, offer));
  }
  return out.length > 0 ? out : null;
}
