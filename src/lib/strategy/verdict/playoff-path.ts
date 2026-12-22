/**
 * A bracket team's path, written once (issue #644): seed, bye, this round's
 * opponent, the chance to win this game and the title chance. Every number
 * comes from the DeskPlayoff the brief already builds (title_odds@v3 through
 * loadPlayoffOdds / teamPlayoffOdds, seed through bracketSeeds, opponent
 * through managerLabel), printed through the same fmtPct, so /home, the
 * league page strip, the plan card and the brief print one set of numbers.
 */

import type { DeskPlayoff } from "@/lib/email/trade-desk/model";
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { gameChancePhrase } from "@/lib/strategy/verdict/format-odds";
import { hasStarted, type GameClock } from "@/lib/decisions/game-clock";

/** A bracket chance is run on finished weeks, so once this week's games are on it is dated to last week's scores. */
export const BEFORE_GAMES = "as of last week's scores";

export interface PlayoffPath {
  /** "Seed 2" or null when the seed is unknown. */
  seed: string | null;
  /** Round 1 bye. */
  bye: boolean;
  /** Where the team plays: "round 1 vs Mud Crabs", "round 2, opponent set after the reseed", "first-round bye". */
  game: string;
  /** "62% to win this game by season strength" (gameChancePhrase) or null (bye, open slot, sim declined, or the game has started). */
  gamePct: string | null;
  /** "20% to win the title" or null when the sim declined. */
  titlePct: string | null;
  /** One sentence: the whole path. */
  line: string;
}

/** `numbers: false` drops the chances (the brief's plan section prints none; its table row carries them). Null unless the team is still in the title race (alive or on a bye). `clock` drops the game chance once this game has started and dates the title chance (#979). */
export function playoffPath(p: DeskPlayoff | null | undefined, opts: { numbers?: boolean; clock?: GameClock | null } = {}): PlayoffPath | null {
  const numbers = opts.numbers !== false;
  if (!p) return null;
  const st = p.status;
  if (st.kind !== "alive" && st.kind !== "bye") return null;
  if (p.decided) return { seed: p.seed != null ? `Seed ${p.seed}` : null, bye: false, game: `won round ${st.round}`, gamePct: null, titlePct: null, line: p.decided };
  const odds = p.odds && p.odds.alive ? p.odds : null;
  const seed = p.seed != null ? `Seed ${p.seed}` : null;
  let game: string;
  if (st.kind === "bye") {
    const nx = st.next;
    game = `${st.round <= 1 ? "first-round bye" : "bye"}${nx ? ` (${nx.final ? "the title game" : `round ${nx.round}`} is week ${nx.week})` : ""}`;
  } else if (st.final) {
    game = p.opponent ? `title game vs ${p.opponent}` : "title game, opponent set after the reseed";
  } else {
    game = p.opponent ? `round ${st.round} vs ${p.opponent}` : `round ${st.round}, opponent set after the reseed`;
  }
  const started = st.kind === "alive" && hasStarted(opts.clock);
  const gamePct = numbers && !started && odds && odds.game_win_pct != null ? gameChancePhrase(odds.game_win_pct, { style: "symbol" }) : null;
  const titlePct = numbers && odds ? `${fmtPct(odds.title_pct)} to win the title` : null;
  const parts = seed ? `${seed}, ${game}` : game.charAt(0).toUpperCase() + game.slice(1);
  const nums = [gamePct, titlePct && started ? `${titlePct} ${BEFORE_GAMES}` : titlePct].filter(Boolean).join(", ");
  return { seed, bye: st.kind === "bye", game, gamePct, titlePct, line: `${parts}${nums ? `: ${nums}` : ""}.` };
}

/**
 * A team outside the title race in a playoff week (issue #719): consolation,
 * placement, eliminated or champion. The note is the brief's own line for
 * the team (`DeskPlayoff.line`: `playoffStatusLine`, or the next-season read
 * for an eliminated team), so the league page and the email say one thing.
 * Null for a team still in the title race (`playoffPath`) or an unposted bracket.
 */
export function outOfTitleRace(p: DeskPlayoff | null | undefined): { value: string; note: string } | null {
  if (!p) return null;
  const k = p.status.kind;
  if (k === "champion") return { value: "Won", note: p.line };
  if (k !== "consolation" && k !== "eliminated") return null;
  return { value: "Out", note: p.line };
}
