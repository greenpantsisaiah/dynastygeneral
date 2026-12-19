/**
 * The three Library authors: the same three analysts who argue on every
 * keep-or-sell call (`src/lib/strategy/verdict/voices.ts`). Each is a
 * policy inside the engine, not a person, and every post says so
 * (Google's byline guidance, and a cynical reader trusts the plain version
 * more; Isaiah approved the honest byline 2026-12-19).
 *
 * Names and colors match the league page card (`contend-or-sell-card.tsx`):
 * one cast everywhere.
 */

import type { AnalystId } from "./types";

export type LibraryAuthor = {
  id: AnalystId;
  name: string;
  /** What he weighs, in one sentence. Stated from the policy in voices.ts. */
  weighs: string;
  /** What he writes about in the Library. */
  beat: string;
  dot: string;
  text: string;
};

export const LIBRARY_AUTHORS: Record<AnalystId, LibraryAuthor> = {
  moneyballer: {
    id: "moneyballer",
    name: "The Moneyballer",
    weighs:
      "Prices everything in value points and sells when the offseason drop you avoid beats the title chance you give up. One title is worth 100 value points, about one elite player.",
    beat: "Age curves, trade prices, what a player keeps by August.",
    dot: "bg-blue-400",
    text: "text-blue-300",
  },
  strategist: {
    id: "strategist",
    name: "The Strategist",
    weighs:
      "Plays the multi-year window: how much of the roster's value survives the offseason, and whether this season is a real shot.",
    beat: "The six dynasty plans, rebuild timing, rookie draft slots.",
    dot: "bg-violet-400",
    text: "text-violet-300",
  },
  gambler: {
    id: "gambler",
    name: "The Gambler",
    weighs:
      "Chases the title. Keeps pushing while your title odds are at or near an average team's share, and cashes chips only on a long shot.",
    beat: "Title odds, playoff weeks, when to swing.",
    dot: "bg-amber-500",
    text: "text-amber-400",
  },
};

/** Rotation order for the series: Moneyballer, Strategist, Gambler. */
export const AUTHOR_ROTATION: AnalystId[] = ["moneyballer", "strategist", "gambler"];

/** The byline note every analyst post carries, word for word. */
export function authorDisclosure(id: AnalystId): string {
  return `${LIBRARY_AUTHORS[id].name} is one of Dynasty General's three analysts: a rule inside the engine, not a person. AI drafted this post from the engine's own numbers, and Isaiah, who built Dynasty General, reviews the series.`;
}
