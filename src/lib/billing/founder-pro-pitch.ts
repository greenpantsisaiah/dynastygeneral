import { FOUNDER_PRO, FOUNDER_PRO_ADDS, FOUNDER_PRO_PRICE_LOCK, founderProPrice, founderProRenewalTerms } from "@/lib/billing/founder-pro";
import { FOUNDER_PRO_LINES } from "@/lib/landing/pricing-includes";

/**
 * The Founder Pro pitch, one shape for every place it closes a message (the
 * welcome email, the /home strip). Isaiah 2026-12-15 on the welcome email's
 * close: "That CTA is weak." It was the price and "See Founder Pro", with no
 * reason to act and no tie to the reader.
 *
 * Written for the reader we have (docs/team/STYLE_GUIDE.md "Who we write
 * for": men 30 to 50, cynical, allergic to mush): free first so it never
 * reads as bait, then the price stated as a straight question tied to the
 * reader's own leagues, then what the money buys, then one action that goes
 * to checkout (a 14-day trial), with the renewal terms under it.
 *
 * Every sentence traces to the claims register: C-029 verbatim, the question
 * C-065, what it buys C-066 (`FOUNDER_PRO_ADDS`), the price lock and seat
 * cap from C-028, the action and terms `founderProRenewalTerms`.
 * Locked by evals/cta-copy.test.ts.
 */
export interface FounderProPitch {
  /** "Worth $10 a month for an analyst on all 8 of your leagues?" */
  head: string;
  /**
   * C-029, then C-066 (`FOUNDER_PRO_ADDS` with "It" for "Founder Pro", the
   * head already named it), then C-028's price lock and seat cap. The head
   * carries the monthly price and the terms carry both prices, so C-028's
   * price sentence is not printed a third time (render 2026-12-15 read
   * "Founder Pro" three times in one paragraph).
   */
  lines: string[];
  /** The one action: starts checkout for the monthly plan with the trial. */
  cta: string;
  /** Plan the action checks out (GET /api/checkout?plan=...). */
  plan: "pro_monthly";
  /** Renewal terms printed under the action (FTC ROSCA). */
  terms: string;
}

const line = (claim: string) => FOUNDER_PRO_LINES.find((l) => l.claim === claim)!.text;

export function founderProPitch(leagueCount: number): FounderProPitch {
  const leagues = leagueCount > 1 ? `all ${leagueCount} of your leagues` : "your league";
  return {
    head: `Worth ${founderProPrice("pro_monthly")} a month for an analyst on ${leagues}?`,
    lines: [line("C-029"), FOUNDER_PRO_ADDS.replace(/^Founder Pro /, "It "), `${FOUNDER_PRO_PRICE_LOCK} First ${FOUNDER_PRO.seats} accounts only.`],
    cta: `Start the ${FOUNDER_PRO.trialDays}-day free trial`,
    plan: "pro_monthly",
    terms: founderProRenewalTerms("elsewhere"),
  };
}

/** The action's link: one tap into checkout (a signed-out reader signs in first, then lands in Stripe). */
export function founderProCheckoutHref(appUrl: string, plan: FounderProPitch["plan"] = "pro_monthly"): string {
  return `${appUrl.replace(/\/$/, "")}/api/checkout?plan=${plan}`;
}
