/**
 * One rounding rule for a two-story split (client-safe, pure). The first
 * story is rounded to a whole percent and the second is 100 minus it, so the
 * two printed numbers always add to 100 ("18% / 82%", never "18% / 83%").
 */
export function splitPcts(pA: number, pB: number): { a: number; b: number } {
  const total = pA + pB;
  const share = total > 0 ? pA / total : 0.5;
  const a = Math.min(100, Math.max(0, Math.round(share * 100)));
  return { a, b: 100 - a };
}
