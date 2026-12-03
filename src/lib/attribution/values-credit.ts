/**
 * Market-value credit (FantasyCalc).
 *
 * Every player value the product shows starts from FantasyCalc's market
 * value (the prior inside `scoringValueFor`, `src/lib/players/value-mode.ts`),
 * so every page and email that shows a value, or a number built from one
 * (trade asks, claims, drops, ranks), carries this credit.
 *
 * FantasyCalc's terms (effective 2026-10-10, as quoted from the site bundle
 * in public repos; their page is client-rendered): apps under 1,000 monthly
 * active users may use the values free with a prominent "FantasyCalc" credit
 * that links to fantasycalc.com, at least one link visible outside any login
 * or paywall, and no implied partnership or endorsement. At or above 1,000
 * MAU needs written permission. Decision record: issue #360.
 *
 * One credit, every surface. `evals/values-credit.test.tsx` fails if the site
 * footer or an email builder drops it.
 */

export const FANTASYCALC_URL = "https://fantasycalc.com";

/** The visible words. Plain fact, no implied endorsement. */
export const VALUES_CREDIT_TEXT = "Player market values from FantasyCalc";

/** Plain-text form for text emails (the URL spelled out). */
export const VALUES_CREDIT_PLAIN = `${VALUES_CREDIT_TEXT} (${FANTASYCALC_URL}).`;

/** HTML form for emails. `color` matches the surrounding footer text. */
export function valuesCreditHtml(color: string): string {
  return `Player market values from <a href="${FANTASYCALC_URL}" style="color:${color};">FantasyCalc</a>.`;
}
