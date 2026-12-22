/**
 * A playoff game that is played but that Sleeper has not posted yet (#979,
 * design-qa on #1028). All day Monday the bracket still reads "alive", so a
 * team that lost 111.7 to 134.2 also read "still in the title race" with a 30%
 * title chance. `loadWeekInputs` settles each league once, on the league
 * itself, so the /home tile, the week table, the season strip and the plan
 * cards all read the same outcome.
 */
import { decidedGame, type GameClock } from "@/lib/decisions/game-clock";
import type { DeskLeague } from "@/lib/email/trade-desk/model";

/** "You lost round 1 to yardmaster9000, 111.7 to 134.2. Your title run ends once Sleeper posts it." */
export function decidedLine(game: { round: number; final: boolean; opponent: string | null }, clock: GameClock): string | null {
  const won = decidedGame(clock);
  if (won == null || !clock.score) return null;
  const what = game.final ? "the title game" : `round ${game.round}`;
  const who = game.opponent ? ` ${won ? "against" : "to"} ${game.opponent}` : "";
  const next = !won
    ? "Your title run ends once Sleeper posts it."
    : game.final
      ? "The title is yours once Sleeper posts it."
      : "You advance once Sleeper posts it, and your title chance updates with it.";
  return `You ${won ? "won" : "lost"} ${what}${who}, ${clock.score.mine.toFixed(1)} to ${clock.score.theirs.toFixed(1)}. ${next}`;
}

/** The league with its played playoff game settled, or the same league when nothing is decided. */
export function settleLeague(l: DeskLeague, clock: GameClock): DeskLeague {
  const p = l.playoff;
  if (!p || p.status.kind !== "alive") return l;
  const line = decidedLine({ round: p.status.round, final: p.status.final, opponent: p.opponent ?? null }, clock);
  if (!line) return l;
  const won = decidedGame(clock);
  const kind = !won ? ("eliminated" as const) : p.status.final ? ("champion" as const) : ("alive" as const);
  const b = l.character?.bracket;
  return {
    ...l,
    note: l.note === p.line ? line : l.note,
    titleField: null,
    playoff: { ...p, status: { ...p.status, kind }, line, decided: line, odds: null, game: { line, win_pct: null } },
    character: l.character && b
      ? { ...l.character, bracket: { ...b, kind, title_pct: null, game: { line, win_pct: null }, decided: { title_pct: won ? b.title_pct : null } } }
      : l.character,
  };
}
