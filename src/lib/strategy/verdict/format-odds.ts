/**
 * One printed odds number (engine slice 2, issue #255).
 *
 * Every simulated chance the product prints (playoff odds, league-win odds,
 * a single game's win chance) goes through this file, so the same number
 * never reads "15%" in a headline and "17%" in an analyst line below it.
 *
 * Rule: round to the nearest 5, keep printed values inside 5..95, and say
 * "under 2%" / "over 98%" at the ends so nothing reads as certain. A chance
 * that would round to 0 or 100 but is not past the ends prints "under 5%" /
 * "over 95%", never "5%" / "95%" (a 2.1% chance is not a 5% chance). The
 * simulator's sampling noise is a few points, so finer steps would print
 * noise as signal.
 *
 * Not odds: an average team's share (1 in N) and a roster's retained value
 * are definitions, not estimates. They print to the whole percent.
 */
import { countNoun } from "@/lib/voice/count-noun";

/** Below this a chance prints "under 2%" (and a team reads as out). */
export const PRINTED_LOW = 0.02;
const LOW = PRINTED_LOW;
const HIGH = 0.98;
/** Below this a chance rounds to 0 on the 5-point grid; above NEAR_HIGH, to 100. */
const NEAR_LOW = 0.025;
const NEAR_HIGH = 0.975;

function step5(p: number): number {
  return Math.min(95, Math.max(5, Math.round((p * 100) / 5) * 5));
}

/** The probability the reader sees, as a 0..1 number. Labels gated on odds read this. */
export function printedPct(p: number): number {
  if (p < LOW) return 0;
  if (p > HIGH) return 1;
  // "under 5%" sits below every 5-point value and above "under 2%".
  if (p < NEAR_LOW) return LOW;
  if (p > NEAR_HIGH) return HIGH;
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
  if (p < NEAR_LOW) return symbol ? "<5%" : "under 5%";
  if (p > NEAR_HIGH) return symbol ? ">95%" : "over 95%";
  return `${step5(p)}%`;
}

/** A definitional share (an average team's 1 in N, retained value): whole percent. */
export function formatShare(p: number): string {
  return `${Math.round(p * 100)}%`;
}

/**
 * The one sentence every surface prints for a team still in the title race
 * (title_odds@v3, #324): "60% to win this game by season strength, 25% to win the title." The
 * game chance is named only for this week's title-path game
 * (teamPlayoffOdds.game_win_pct); when both round to the same number (the
 * title game) it reads "55% to win this game and the title, by season strength." Null for a team
 * out of the race or a declined sim.
 */
/**
 * The basis every printed playoff game chance names (#861 slice 3, OR39).
 * `matchup_win_odds@v2` reads each team's season scoring mean and the known
 * absences, not the two lineups set this week, so a chance printed without
 * its basis reads as if it saw them (Isaiah, Dec 19: "55% odds to win, my
 * opponent has a player right now predicted at 0 points"). Until the
 * lineup-based `matchup_win_odds@v3` clears its bar, the printed number says
 * what it is.
 */
export const GAME_CHANCE_BASIS = "by season strength";

/** "60% to win this game by season strength": the one phrase for a printed game chance. */
export function gameChancePhrase(p: number, opts: { style?: "words" | "symbol" } = {}): string {
  return `${formatOdds(p, opts)} to win this game ${GAME_CHANCE_BASIS}`;
}

export function playoffOddsSentence(
  o: { title_pct: number; alive: boolean; game_win_pct: number | null } | null | undefined,
  opts: { style?: "words" | "symbol" } = {},
): string | null {
  if (!o || !o.alive) return null;
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const title = formatOdds(o.title_pct, opts);
  if (o.game_win_pct == null) return `${cap(title)} to win the title.`;
  const game = formatOdds(o.game_win_pct, opts);
  return game === title ? `${cap(game)} to win this game and the title, ${GAME_CHANCE_BASIS}.` : `${cap(gameChancePhrase(o.game_win_pct, opts))}, ${title} to win the title.`;
}

/**
 * A change in a simulated chance, in whole percentage points, said one way on every surface (#196 round 2:
 * the brief printed "-1 pts" and the league card "0.6 pts" for one title change; voices said "1 points").
 * Under half a point reads "under 1 point".
 */
export function oddsPointsWords(delta: number): string {
  const n = Math.round(Math.abs(delta) * 100);
  return n < 1 ? "under 1 point" : countNoun(n, "point");
}
