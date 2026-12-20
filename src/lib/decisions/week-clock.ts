/**
 * Which part of the football week the clock is in, for the labels on /home
 * and the league page (issue #256, F3 "advice without a clock").
 *
 * The weekly brief reads "Week 11 is in, Week 12 ahead" because it is sent
 * on Tuesday, when Week 11 just finished and Week 12 has not kicked off.
 * /home reuses those labels all week. On Sunday night Week 12 is being
 * played, and "Week 12 ahead" is the stale half of the F3 class.
 *
 * The one rule (Chicago time, the league clock the email uses):
 * - results: Tuesday and Wednesday. The last week just finished.
 * - pregame: Thursday through Saturday morning. The next week has not
 *   started.
 * - in_progress: Sunday from 7 AM CT (the earliest kickoff, London games)
 *   through Monday night. The "ahead" week is being played.
 *
 * `resultsWeek` stays the canonical `lastCompletedWeek` (verdict/weeks.ts);
 * this module only decides how to word it against the clock. It never
 * invents a week number.
 */

const TZ = "America/Chicago";

export type WeekPhase = "results" | "pregame" | "in_progress";

/** Weekday ("Mon".."Sun") and hour (0..23) in Chicago time. */
export function chicagoParts(now: Date): { weekday: string; hour: number } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", hourCycle: "h23" });
  const p = f.formatToParts(now);
  return {
    weekday: p.find((x) => x.type === "weekday")?.value ?? "",
    hour: Number(p.find((x) => x.type === "hour")?.value ?? 0),
  };
}

export function weekPhase(now: Date): WeekPhase {
  const { weekday, hour } = chicagoParts(now);
  if (weekday === "Mon") return "in_progress";
  if (weekday === "Sun") return hour >= 7 ? "in_progress" : "pregame";
  if (weekday === "Tue" || weekday === "Wed") return "results";
  return "pregame";
}

/** "izzydabomb · Week 11 is in · Week 12 ahead", or "... · Week 12 in progress" once its games are on. */
export function weekKicker(args: { ownerName: string; resultsWeek: number; aheadWeek: number; now: Date }): string {
  const parts =
    weekPhase(args.now) === "in_progress"
      ? [args.ownerName, `Week ${args.aheadWeek} in progress`, `Week ${args.resultsWeek} final`]
      : [args.ownerName, `Week ${args.resultsWeek} is in`, `Week ${args.aheadWeek} ahead`];
  return parts.filter(Boolean).join(" · ");
}

/** "Week 12 final" once the next week is being played; plain "Week 12" while it is the brief's own week. */
export function resultsWeekLabel(args: { resultsWeek: number; now: Date }): string {
  return weekPhase(args.now) === "in_progress" ? `Week ${args.resultsWeek} final` : `Week ${args.resultsWeek}`;
}

/** Longest league name the one-line kicker prints whole at 390px; longer names cut at a word. */
export const KICKER_LEAGUE_MAX = 16;

function shortLeague(name: string): string {
  const n = name.trim();
  if (n.length <= KICKER_LEAGUE_MAX) return n;
  const cut = n.slice(0, KICKER_LEAGUE_MAX + 1).replace(/\s+\S*$/, "");
  return `${(cut.length >= 6 ? cut : n.slice(0, KICKER_LEAGUE_MAX)).trimEnd()}…`;
}

/**
 * The week in one line for the top of /home (#657): the results week's
 * record and its largest printed playoff swing (`weekSwing`, the same pick the
 * brief's "The biggest swing" line makes). "Wk 13: 4-3 · 12 Man. playoffs 40%
 * to 10%". Null when no league moved 5 points, so the clock kicker stays.
 */
export function weekSwingKicker(args: {
  resultsWeek: number;
  record: { wins: number; losses: number; ties: number };
  swing: { leagueName: string; before: number; now: number } | null;
  pct: (p: number) => string;
}): string | null {
  if (!args.swing) return null;
  const r = args.record;
  const rec = r.wins + r.losses + r.ties > 0 ? `: ${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}` : "";
  return `Wk ${args.resultsWeek}${rec} · ${shortLeague(args.swing.leagueName)} playoffs ${args.pct(args.swing.before)} \u2192 ${args.pct(args.swing.now)}`;
}

/**
 * "+5 wk 13", or a minus sign and 30 (the week table's notation); null when the
 * printed chance did not move, which prints nothing, as in the week table
 * (design-qa on #894: "held wk 13" read as playoffs held in week 13).
 */
export function playoffChangeLabel(c: { delta: number; week: number }): string | null {
  if (c.delta === 0) return null;
  return `${c.delta > 0 ? "+" : "\u2212"}${Math.abs(c.delta)} wk ${c.week}`;
}
