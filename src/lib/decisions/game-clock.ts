/**
 * Where one league's game stands against the clock (#979): not started, in
 * progress, every starter kicked off, or played. One read for the season
 * strip, the plan cards and the /home tiles, so none of them prints "before
 * kickoff" or a pregame win chance for a game that has started.
 *
 * The lineup panel sets it from each starter's kickoff and Sleeper's own
 * points (`leagueGameClock`). A league the panel does not read (best ball)
 * falls back to the football week (`weekPhase`), with no score.
 */
import { weekPhase } from "@/lib/decisions/week-clock";

/** Hours after kickoff an NFL game is counted as played (the look-back's rule reads this too). */
export const GAME_FINAL_HOURS = 4;

export interface GameClock {
  /** live: a starter on either side has kicked off. locked: every one of yours has. final: every starter on both sides has played. */
  state: "pregame" | "live" | "locked" | "final";
  /** Sleeper's points for this week's game, once it has any. */
  score: { mine: number; theirs: number } | null;
  /** This week's score alone decides a playoff game: false in a round played over two weeks. */
  decides?: boolean;
  /** Once started: false when no starter still to play can be swapped or filled (a lone kicker with no other on the bench). */
  settable?: boolean;
  /** Only the other side has kicked off: your whole lineup is still open. */
  untouched?: boolean;
}

export const PREGAME: GameClock = { state: "pregame", score: null };

/** The clock from each side's starter kickoffs (null = no game this week) and Sleeper's points. */
export function leagueGameClock(args: {
  mine: ReadonlyArray<Date | null>;
  theirs: ReadonlyArray<Date | null>;
  points?: { mine?: number | null; theirs?: number | null } | null;
  now: Date;
  decides?: boolean;
  settable?: boolean;
}): GameClock {
  const t = args.now.getTime();
  const at = (ds: ReadonlyArray<Date | null>) => ds.flatMap((d) => (d ? [d.getTime()] : []));
  const mine = at(args.mine);
  const all = [...mine, ...at(args.theirs)];
  if (!all.some((k) => k <= t)) return PREGAME;
  const state = all.every((k) => k + GAME_FINAL_HOURS * 3_600_000 <= t) ? "final" : mine.every((k) => k <= t) ? "locked" : "live";
  const a = args.points?.mine;
  const b = args.points?.theirs;
  return { state, score: typeof a === "number" && typeof b === "number" && a + b > 0 ? { mine: a, theirs: b } : null, decides: args.decides ?? false, settable: args.settable ?? true, untouched: mine.length > 0 && !mine.some((k) => k <= t) };
}

/** The clock for a league the lineup panel did not read: in progress once a game of the Sunday-to-Monday slate has kicked off. */
function slateClock(now: Date, schedule: { byTeam: ReadonlyMap<string, { at: Date }> } | null | undefined): GameClock {
  if (weekPhase(now) !== "in_progress") return PREGAME;
  const kicks = [...(schedule?.byTeam.values() ?? [])].map((k) => k.at.getTime());
  const t = now.getTime();
  const on = kicks.length === 0 || kicks.some((k) => k <= t && t - k < 36 * 3_600_000);
  return on ? { state: "live", score: null } : PREGAME;
}

/**
 * One league's clock for the week the page is about (`resultsWeek` + 1). A
 * lineup panel for another week (Tuesday, before Sleeper turns its week over)
 * says nothing about this one.
 */
export function gameClockFor(
  inputs: {
    resultsWeek: number;
    lineups: { week: number; clocks?: Record<string, GameClock> } | null;
    schedule?: { byTeam: ReadonlyMap<string, { at: Date }> } | null;
  },
  leagueId: string,
  now: Date,
): GameClock {
  const read = inputs.lineups?.week === inputs.resultsWeek + 1 ? inputs.lineups.clocks?.[leagueId] : undefined;
  return read ?? slateClock(now, inputs.schedule);
}

/** Can anything in this lineup still be changed? Read by every line that tells a manager to set or check one (#979). */
export const canStillSet = (c: GameClock | null | undefined): boolean => !c || c.state === "pregame" || (c.state === "live" && c.settable !== false);

export const hasStarted = (c: GameClock | null | undefined): boolean => !!c && c.state !== "pregame";

/** True when you won this played playoff game, false when you lost, null while it is open, tied or runs a second week. */
export function decidedGame(c: GameClock | null | undefined): boolean | null {
  if (!c || c.state !== "final" || !c.decides || !c.score || c.score.mine === c.score.theirs) return null;
  return c.score.mine > c.score.theirs;
}

const pts = (n: number) => n.toFixed(1);

/** "111.7-134.2", your points first, or null. */
export const scoreLabel = (c: GameClock | null | undefined): string | null => (c?.score ? `${pts(c.score.mine)}-${pts(c.score.theirs)}` : null);

/** "you trail 111.7 to 134.2" while it runs, "you finished behind, 111.7 to 134.2" once played, or null without a score. */
export function scoreWords(c: GameClock): string | null {
  if (!c.score) return null;
  const { mine, theirs } = c.score;
  const nums = `${pts(mine)} to ${pts(theirs)}`;
  if (pts(mine) === pts(theirs)) return c.state === "final" ? `you finished tied, ${nums}` : `you are tied, ${nums}`;
  if (c.state === "final") return `you finished ${mine > theirs ? "ahead" : "behind"}, ${nums}`;
  return `you ${mine > theirs ? "lead" : "trail"} ${nums}`;
}

/** The note beside a started game: "in progress, you trail", "played, you finished ahead". */
export function clockNote(c: GameClock): string {
  const w = scoreWords(c);
  return `${c.state === "final" ? "played" : "in progress"}${w ? `, ${w.replace(/,? [\d.]+ to [\d.]+$/, "")}` : ""}`;
}
