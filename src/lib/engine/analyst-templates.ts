/**
 * The three analysts rebuilt from the priced offer (#268). When one voice
 * fails the number or claim check after the retry, only that voice is
 * replaced, so the row never disappears. Every number and fact below comes
 * from the Offer values block (`renderOfferValues`), so the replacement
 * passes the same check it was rebuilt for. Pure.
 */
import { offerFairness } from "@/lib/strategy/verdict/ask";
import type { AnalystTake, TradeAction } from "./schemas";
import { experienceFact, pickFactLine, type OfferValues, type PricedPiece } from "./offer-values";

export const VOICE_ORDER: AnalystTake["voice"][] = ["moneyball", "strategist", "gambler"];

const labels = (xs: PricedPiece[]) => xs.map((p) => p.label).join(", ") || "nothing";

/** The Moneyballer's stance from the priced gap: inside or above the band takes it, below counters, a partial price waits. */
export function moneyballStance(o: OfferValues): TradeAction {
  if (!o.complete || o.ratio == null) return "wait";
  return o.ratio >= 1 - o.band_pct / 100 ? "accept" : "counter";
}

function pieceFacts(o: OfferValues): string[] {
  return [...o.send, ...o.receive].flatMap((p) =>
    p.pick ? [`${p.label}: ${pickFactLine(p.pick)}`] : p.yearsExp != null ? [`${p.label.replace(/\s*\(.*\)\s*$/, "")}: ${experienceFact(p.yearsExp)}`] : [],
  );
}

export function templateTake(voice: AnalystTake["voice"], o: OfferValues, action: TradeAction): AnalystTake {
  if (voice === "moneyball") {
    const priced = o.send_total > 0 && o.receive_total > 0;
    const line = priced
      ? `You send ${o.send_total} and receive ${o.receive_total} on the 0-100 trade scale: ${offerFairness(o.send_total, o.receive_total)}${o.complete ? "" : ", with the unpriced pieces left out"}.`
      : `Part of this offer has no value on file, so the price is unpriced and the total is partial.`;
    return { voice, stance: moneyballStance(o), line };
  }
  if (voice === "strategist") {
    return {
      voice,
      stance: action,
      line: `You send ${labels(o.send)} and receive ${labels(o.receive)}; check the swap against your starting lineup before you sign off.`,
    };
  }
  const facts = pieceFacts(o);
  return {
    voice,
    stance: action,
    line: facts.length > 0 ? `Variance sits in the timing and experience: ${facts.join("; ")}.` : `Variance sits in the ages and roles of ${labels(o.receive)}.`,
  };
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
  action: TradeAction,
): AnalystTake[] | null {
  if (!analysts) return null;
  const out: AnalystTake[] = [];
  for (const voice of VOICE_ORDER) {
    const kept = analysts.find((a) => a.voice === voice);
    if (kept && !failing.has(voice)) out.push(kept);
    else if (kept && offer) out.push(templateTake(voice, offer, action));
  }
  return out.length > 0 ? out : null;
}
