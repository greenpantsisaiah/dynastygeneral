/**
 * The count line over the three analysts. Only a voice with its own stance
 * counts: a voice rebuilt from facts carries none, and copying the verdict's
 * stance onto it would turn one verdict into "all three agree". Pure.
 */
import type { AnalystTake } from "./schemas";

export const TAKE_LABEL: Record<NonNullable<AnalystTake["stance"]>, string> = {
  accept: "Take it",
  counter: "Counter",
  decline: "Pass",
  wait: "Wait",
};

export function analystHeader(takes: AnalystTake[]): string | null {
  const stanced = takes.filter((t): t is AnalystTake & { stance: NonNullable<AnalystTake["stance"]> } => !!t.stance);
  if (stanced.length === 0) return null;
  const counts = new Map<string, number>();
  for (const t of stanced) counts.set(t.stance, (counts.get(t.stance) ?? 0) + 1);
  if (counts.size > 1) {
    const split = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([s, n]) => `${n} ${TAKE_LABEL[s as keyof typeof TAKE_LABEL].toLowerCase()}`)
      .join(", ");
    return `They split: ${split}.`;
  }
  const word = TAKE_LABEL[stanced[0].stance].toLowerCase();
  if (stanced.length === 1) return `One analyst gives a call: ${word}.`;
  return `${stanced.length === 3 ? "All three say" : "Both say"} ${word}.`;
}
