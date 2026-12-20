/**
 * THE sentence that names what the engine's expected points were built from (OR39, #858, #860).
 *
 * `expectedPts` (lineup.ts) is 75% Sleeper projection plus 25% shrunk season rate for a player with
 * MIN_GAMES or more on this roster, and Sleeper's projection alone for anyone else (a pickup, a rookie,
 * a free agent). Every surface that prints an expected-points comparison (start/sit swaps, close calls,
 * the season-leader hold, waiver claims and their hold lines) names its inputs through this one builder,
 * so the inputs a line names always produce the number it prints (design-qa on #858: "expects Mitchell to
 * score 8.6 ... reads Sleeper's projections (8.2 and 3.9)" while 8.6 also blended his 10.4 a game).
 */
import { MIN_GAMES, type PpgRead } from "./lineup";
import { countNoun } from "@/lib/voice/count-noun";

/** One side of a comparison: the name as the line prints it, Sleeper's projection, his rate on this roster. */
export interface BlendSide {
  name: string;
  proj: number;
  /**
   * Games and the shrunk rate on this roster. The line prints the shrunk rate, the number expectedPts
   * actually blends, as "the engine's season rate" (never "averages": an average is only ever raw,
   * and 777. Cam Ward's raw 28.5 a game blends as 25.0).
   */
  ppg: Pick<PpgRead, "games" | "shrunk"> | null;
  /** Not on this roster at all (a waiver add): he has no games for you by definition. */
  freeAgent?: boolean;
}

const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
/** True when expectedPts blends his season rate (the same test expectedPts applies). */
export const blendsRate = (s: { ppg: Pick<PpgRead, "games"> | null }) => !!s.ppg && s.ppg.games >= MIN_GAMES;
/** Why a side reads Sleeper's projection alone: "Roush has 1 game for you", "Okonkwo is a free agent". */
const aloneWhy = (s: BlendSide) =>
  s.freeAgent ? `${s.name} is a free agent` : `${s.name} has ${s.ppg && s.ppg.games > 0 ? countNoun(s.ppg.games, "game") : "no games"} for you`;

/**
 * "It blends Sleeper's projections (11.5 and 7.3) with the engine's season rates (12.4 and 10.1 a game)."
 * "It blends Sleeper's 8.2 for Mitchell with his season rate of 10.0 a game; Roush has 1 game for you, so his 3.9 is Sleeper's alone."
 * "Okonkwo is a free agent and Spann-Ford has 1 game for you, so both are Sleeper's projections (Okonkwo 9.3, Spann-Ford 1.1)."
 */
export function blendInputs(a: BlendSide, b: BlendSide): string {
  const ra = blendsRate(a), rb = blendsRate(b);
  if (ra && rb) return `It blends Sleeper's projections (${fmt1(a.proj)} and ${fmt1(b.proj)}) with the engine's season rates (${fmt1(a.ppg!.shrunk)} and ${fmt1(b.ppg!.shrunk)} a game).`;
  if (ra || rb) {
    const r = ra ? a : b, u = ra ? b : a;
    return `It blends Sleeper's ${fmt1(r.proj)} for ${r.name} with his season rate of ${fmt1(r.ppg!.shrunk)} a game; ${aloneWhy(u)}, so his ${fmt1(u.proj)} is Sleeper's alone.`;
  }
  const both = `both are Sleeper's projections (${a.name} ${fmt1(a.proj)}, ${b.name} ${fmt1(b.proj)})`;
  if (!a.freeAgent && !b.freeAgent) return `Neither has ${MIN_GAMES} games for you, so ${both}.`;
  return `${aloneWhy(a)} and ${aloneWhy(b)}, so ${both}.`;
}
