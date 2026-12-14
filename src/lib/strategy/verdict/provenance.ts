/**
 * The keep-or-sell card's "what the model counts" lines (Layer 3), built
 * from the prediction registry and the simulator's own gap list so a model
 * change updates the copy. Issue #565: the card said "No injuries ... are
 * modeled yet" while the v2 sim already took today's Out / IR starters off
 * their roster's mean, and it printed internal ids like title_odds_delta@v2.
 */

import { predictionLabel } from "@/lib/predictions/registry";
import { SIM_KNOWN_GAPS } from "./season-sim";

export interface ProvenanceLines {
  /** "Registered predictions (...): playoff odds, title odds." or null when none has a label. */
  predictions: string | null;
  /** What the sim counts about injuries today. */
  absences: string;
  /** What it does not model yet. */
  gaps: string;
}

function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function provenanceLines(p: { prediction_types: string[]; known_absences: number }): ProvenanceLines {
  const labels = p.prediction_types
    .map(predictionLabel)
    .filter((l): l is string => l != null);
  const n = p.known_absences;
  return {
    predictions: labels.length
      ? `Registered predictions, all hypotheses until the ledger scores them: ${labels.join(", ")}.`
      : null,
    absences:
      `Players who have started this season and are listed Out, IR, PUP or suspended on Sleeper come off their team's weekly average for the weeks they miss` +
      (n > 0 ? ` (${n} in this league right now).` : " (none in this league right now)."),
    gaps: `Not modeled yet: ${listWords(SIM_KNOWN_GAPS)}.`,
  };
}
