/**
 * Whether Founder Pro is on sale, read once on the server. Every surface
 * (pricing, account, checkout, /home, the welcome email, the homepage price
 * line) asks this one question with the one flag unit, so they flip together.
 */

import { flagOn } from "@/lib/flags/server";
import { FOUNDER_PRO_FLAG_UNIT } from "@/lib/billing/founder-pro";

export function founderProOpen(): boolean {
  return flagOn("founder_pro_offer", FOUNDER_PRO_FLAG_UNIT);
}
