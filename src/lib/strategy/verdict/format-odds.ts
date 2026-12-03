/**
 * One printed odds number (engine slice 2, issue #255).
 *
 * Every simulated chance the product prints (playoff odds, league-win odds,
 * a single game's win chance) goes through this file, so the same number
 * never reads "15%" in a headline and "17%" in an analyst line below it.
 *
 * Rule: round to the nearest 5, keep printed values inside 5..95, and say
 * "under 2%" / "over 98%" at the ends so nothing reads as certain. The
 * simulator's sampling noise is a few points, so finer steps would print
 * noise as signal.
 *
 * Not odds: an average team's share (1 in N) and a roster's retained value
 * are definitions, not estimates. They print to the whole percent.
 */

const LOW = 0.02;
const HIGH = 0.98;

function step5(p: number): number {
  return Math.min(95, Math.max(5, Math.round((p * 100) / 5) * 5));
}

/** The probability the reader sees, as a 0..1 number. Labels gated on odds read this. */
export function printedPct(p: number): number {
  if (p < LOW) return 0;
  if (p > HIGH) return 1;
  return step5(p) / 100;
}

/**
 * The probability as printed. `style: "symbol"` gives "<2%" / ">98%" (tables,
 * compact rows); the default gives "under 2%" / "over 98%" (sentences).
 */
export function formatOdds(p: number, opts: { style?: "words" | "symbol" } = {}): string {
  const symbol = opts.style === "symbol";
  if (p < LOW) return symbol ? "<2%" : "under 2%";
  if (p > HIGH) return symbol ? ">98%" : "over 98%";
  return `${step5(p)}%`;
}

/** A definitional share (an average team's 1 in N, retained value): whole percent. */
export function formatShare(p: number): string {
  return `${Math.round(p * 100)}%`;
}
