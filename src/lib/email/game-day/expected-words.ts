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
import { MIN_GAMES, recentDiffers, type PpgRead } from "./lineup";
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
  ppg: (Pick<PpgRead, "games" | "shrunk"> & Partial<Pick<PpgRead, "raw" | "recent">>) | null;
  /** Not on this roster at all (a waiver add): he has no games for you by definition. */
  freeAgent?: boolean;
  /** Unrostered now but his rate comes from games he played for this roster earlier (a dropped player). */
  wasYours?: boolean;
}

/**
 * THE one-decimal formatter for points (expected points, projections, rates). One value prints one way on
 * every line: `toFixed(1)` alone printed Raheim Sanders's 3.65 projection as 3.6 in the expected-points
 * sentence and 3.7 in the inputs sentence beside it (design-qa on #865).
 */
export const pts1 = (n: number) => {
  const t = (Math.round(n * 10) / 10).toFixed(1);
  // A backup QB or a bye really is expected to score zero. "0.0" is the brief lint's sign of a broken number and
  // holds the whole email, so a true zero prints "0" ("12.4 over your 2nd-best QB, Jalon Daniels (0)").
  return Number(t) === 0 ? "0" : t;
};
const fmt1 = pts1;

/**
 * A season rate that no longer describes his role never stands alone (#1022, OR39; Isaiah on Sam LaPorta, Dec 20:
 * "Laporta keeps scoring almost nothing ... any reason Laporta would get 10"). When recentDiffers (lineup.ts), the
 * printed rate carries his last RECENT_RATE_WEEKS weeks: "his season rate of 8.4 a game (5.4 over his last 8 games)".
 */
type RecentInput = Partial<Pick<PpgRead, "raw" | "recent">>;
export function recentRateWords(ppg: RecentInput | null | undefined): string | null {
  const r = ppg?.recent;
  if (!ppg || !r || !recentDiffers(ppg)) return null;
  return `${fmt1(r.raw)} over his last ${r.games === 1 ? "game" : countNoun(r.games, "game")}`;
}
/** " (8.4 over his last 4 games)" after a printed season rate, or "". */
export const recentAside = (ppg: RecentInput | null | undefined) => {
  const w = recentRateWords(ppg);
  return w ? ` (${w})` : "";
};
/** ", 8.4 over his last 4 games" inside a parenthesis that already holds the rate, or "". */
export const recentClause = (ppg: RecentInput | null | undefined) => {
  const w = recentRateWords(ppg);
  return w ? `, ${w}` : "";
};
/** True when expectedPts blends his season rate (the same test expectedPts applies). */
export const blendsRate = (s: { ppg: Pick<PpgRead, "games"> | null }) => !!s.ppg && s.ppg.games >= MIN_GAMES;
/**
 * Unrostered today: a waiver add, or a player this roster dropped earlier. Either way the line says "is a
 * free agent"; "has 2 games for you" reads as if he were on the team (#983, Jayden Daniels in Imaginary Football).
 */
const unrostered = (s: BlendSide) => !!s.freeAgent || !!s.wasYours;
/** Why a side reads Sleeper's projection alone: "Roush has 1 game for you", "Okonkwo is a free agent". */
const aloneWhy = (s: BlendSide) =>
  unrostered(s) ? `${s.name} is a free agent` : `${s.name} has ${s.ppg && s.ppg.games > 0 ? countNoun(s.ppg.games, "game") : "no games"} for you`;
/** Where a dropped player's rate came from: " (3 games on your roster earlier this season)". */
const wasYoursNote = (s: BlendSide) => (s.wasYours && s.ppg ? ` (${countNoun(s.ppg.games, "game")} on your roster earlier this season)` : "");
/** "Young 19.1 and 17.4": his projection, then his season rate. */
const blendedSide = (s: BlendSide) => `${s.name}${wasYoursNote(s)} ${fmt1(s.proj)} and ${fmt1(s.ppg!.shrunk)}${recentAside(s.ppg)}`;

/**
 * Every number sits beside its player's name, in the order the caller passes the sides (the order the
 * line before it named them; design-qa on #865: unlabeled pairs read in reverse after "Cousins starts ...").
 *
 * "It blends each player's Sleeper projection with his season rate: Cousins 18.3 and 16.4, Young 19.1 and 17.4."
 * "It blends Sleeper's 8.2 for Mitchell with his season rate of 10.0 a game; Roush has 1 game for you, so his 3.9 is Sleeper's alone."
 * "Okonkwo is a free agent and Spann-Ford has 1 game for you, so both are Sleeper's projections (Okonkwo 9.3, Spann-Ford 1.1)."
 */
export function blendInputs(a: BlendSide, b: BlendSide): string {
  const ra = blendsRate(a), rb = blendsRate(b);
  if (ra && rb) return `It blends each player's Sleeper projection with his season rate: ${blendedSide(a)}, ${blendedSide(b)}.`;
  if (ra || rb) {
    const r = ra ? a : b, u = ra ? b : a;
    return `It blends Sleeper's ${fmt1(r.proj)} for ${r.name}${wasYoursNote(r)} with his season rate of ${fmt1(r.ppg!.shrunk)} a game${recentAside(r.ppg)}; ${aloneWhy(u)}, so his ${fmt1(u.proj)} is Sleeper's alone.`;
  }
  const both = `both are Sleeper's projections (${a.name} ${fmt1(a.proj)}, ${b.name} ${fmt1(b.proj)})`;
  if (!unrostered(a) && !unrostered(b)) return `Neither has ${MIN_GAMES} games for you, so ${both}.`;
  return `${aloneWhy(a)} and ${aloneWhy(b)}, so ${both}.`;
}
